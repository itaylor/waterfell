// WaterfellTestClient: capnweb API client for use in automated tests.
//
// Mirrors what the browser UI does — connects via WebSocket, implements
// BigBossUINotifications locally to capture push events, and exposes
// typed waitFor helpers so tests can assert on async state transitions
// without polling loops or fixed sleeps.

import { WebSocket } from "ws";
import { newWebSocketRpcSession } from "capnweb";
import type {
  BigBossAPI,
  BigBossUINotifications,
  TranscriptMetadata,
} from "../../src/api-types.js";
import type { ProjectState } from "../../src/types.js";

// ─── Captured event types ─────────────────────────────────────────────────────

export interface ProjectStateEvent {
  projectId: string;
  state: ProjectState;
  receivedAt: Date;
}

export interface TranscriptUpdateEvent {
  projectId: string;
  agentName: string;
  day: number;
  metadata: TranscriptMetadata;
  receivedAt: Date;
}

export interface ExecutionErrorEvent {
  projectId: string;
  error: string;
  receivedAt: Date;
}

// ─── Internal waiter ─────────────────────────────────────────────────────────

interface Waiter {
  predicate: () => boolean;
  resolve: () => void;
  reject: (err: Error) => void;
  timeoutHandle: NodeJS.Timeout;
  label: string;
}

// ─── Client ──────────────────────────────────────────────────────────────────

export class WaterfellTestClient {
  /** The capnweb API stub — call server methods directly on this. */
  readonly api: BigBossAPI;

  // ── Append-only event logs (for after-the-fact assertions) ──────────────

  readonly projectStateUpdates: ProjectStateEvent[] = [];
  readonly transcriptUpdates: TranscriptUpdateEvent[] = [];
  readonly executionErrors: ExecutionErrorEvent[] = [];

  // ── Latest state per projectId (most recent push wins) ──────────────────

  private readonly latestStates = new Map<string, ProjectState>();

  // ── Pending waitFor registrations ────────────────────────────────────────

  private readonly waiters = new Set<Waiter>();

  private readonly ws: WebSocket;
  private closed = false;

  private constructor(ws: WebSocket, api: BigBossAPI) {
    this.ws = ws;
    this.api = api;
  }

  // ─── Factory ─────────────────────────────────────────────────────────────

  /**
   * Connect to a running Waterfell server and return a ready client.
   * Rejects if the WebSocket doesn't open within `timeoutMs`.
   */
  static async connect(
    port: number,
    timeoutMs = 5000,
  ): Promise<WaterfellTestClient> {
    const url = `ws://localhost:${port}/api/ws`;
    const ws = new WebSocket(url);

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        ws.close();
        reject(
          new Error(
            `WebSocket connection to ${url} timed out after ${timeoutMs}ms`,
          ),
        );
      }, timeoutMs);

      ws.once("open", () => {
        clearTimeout(timer);
        resolve();
      });

      ws.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    // `client` is assigned synchronously after the session is created.
    // Notifications only fire on future async ticks, so the closure is safe.
    let client!: WaterfellTestClient;

    const notifications: BigBossUINotifications = {
      async onProjectStateUpdate(projectId, state) {
        client.projectStateUpdates.push({
          projectId,
          state,
          receivedAt: new Date(),
        });
        client.latestStates.set(projectId, state);
        client.checkWaiters();
      },

      async onTranscriptUpdate(projectId, agentName, day, metadata) {
        client.transcriptUpdates.push({
          projectId,
          agentName,
          day,
          metadata,
          receivedAt: new Date(),
        });
        client.checkWaiters();
      },

      async onExecutionError(projectId, error) {
        client.executionErrors.push({
          projectId,
          error,
          receivedAt: new Date(),
        });
        client.checkWaiters();
      },
    };

    const api = newWebSocketRpcSession(
      ws as any,
      notifications,
    ) as unknown as BigBossAPI;
    client = new WaterfellTestClient(ws, api);

    return client;
  }

  // ─── State accessors ─────────────────────────────────────────────────────

  /** Latest pushed project state for `projectId`, or undefined if not yet received. */
  getLatestProjectState(projectId: string): ProjectState | undefined {
    return this.latestStates.get(projectId);
  }

  /** All execution errors received for a project, in order. */
  getExecutionErrors(projectId: string): ExecutionErrorEvent[] {
    return this.executionErrors.filter((e) => e.projectId === projectId);
  }

  /** All transcript updates for a specific agent day, in order. */
  getTranscriptUpdates(
    projectId: string,
    agentName: string,
    day: number,
  ): TranscriptUpdateEvent[] {
    return this.transcriptUpdates.filter(
      (e) =>
        e.projectId === projectId &&
        e.agentName === agentName &&
        e.day === day,
    );
  }

  // ─── waitFor helpers ─────────────────────────────────────────────────────

  /**
   * Resolves when `predicate()` returns true, or rejects after `timeoutMs`.
   * The predicate is checked immediately and after every push event.
   */
  waitFor(
    predicate: () => boolean,
    timeoutMs = 10_000,
    label = "condition",
  ): Promise<void> {
    if (predicate()) return Promise.resolve();

    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        predicate,
        resolve,
        reject,
        label,
        timeoutHandle: setTimeout(() => {
          this.waiters.delete(waiter);
          reject(
            new Error(`waitFor("${label}") timed out after ${timeoutMs}ms`),
          );
        }, timeoutMs),
      };
      this.waiters.add(waiter);
    });
  }

  /**
   * Resolves with the matching `ProjectState` once the predicate is satisfied.
   */
  async waitForProjectState(
    projectId: string,
    predicate: (state: ProjectState) => boolean,
    timeoutMs = 10_000,
    label = "project state",
  ): Promise<ProjectState> {
    await this.waitFor(
      () => {
        const s = this.latestStates.get(projectId);
        return s !== undefined && predicate(s);
      },
      timeoutMs,
      `${projectId}: ${label}`,
    );
    return this.latestStates.get(projectId)!;
  }

  /**
   * Resolves once a project state push arrives with the given current phase.
   */
  waitForPhase(
    projectId: string,
    phase: string,
    timeoutMs = 10_000,
  ): Promise<ProjectState> {
    return this.waitForProjectState(
      projectId,
      (s) => s.current_phase === phase,
      timeoutMs,
      `phase=${phase}`,
    );
  }

  /**
   * Resolves once an active agent with the given name appears in project state.
   */
  waitForAgent(
    projectId: string,
    agentName: string,
    timeoutMs = 10_000,
  ): Promise<ProjectState> {
    return this.waitForProjectState(
      projectId,
      (s) => s.agents.some((a) => a.name === agentName && a.status === "active"),
      timeoutMs,
      `agent=${agentName}`,
    );
  }

  /**
   * Resolves once an execution error arrives for the project.
   * Returns the error string.
   */
  async waitForExecutionError(
    projectId: string,
    timeoutMs = 10_000,
  ): Promise<string> {
    await this.waitFor(
      () => this.executionErrors.some((e) => e.projectId === projectId),
      timeoutMs,
      `${projectId}: execution error`,
    );
    const events = this.getExecutionErrors(projectId);
    return events[events.length - 1].error;
  }

  /**
   * Resolves once a transcript update arrives for the given agent/day.
   */
  async waitForTranscriptUpdate(
    projectId: string,
    agentName: string,
    day: number,
    timeoutMs = 10_000,
  ): Promise<TranscriptMetadata> {
    await this.waitFor(
      () =>
        this.transcriptUpdates.some(
          (e) =>
            e.projectId === projectId &&
            e.agentName === agentName &&
            e.day === day,
        ),
      timeoutMs,
      `transcript: ${agentName} day ${day}`,
    );
    const updates = this.getTranscriptUpdates(projectId, agentName, day);
    return updates[updates.length - 1].metadata;
  }

  // ─── Lifecycle ────────────────────────────────────────────────────────────

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;

    // Reject all pending waiters so tests fail fast instead of hanging
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timeoutHandle);
      waiter.reject(new Error(`WaterfellTestClient closed while waiting for "${waiter.label}"`));
    }
    this.waiters.clear();

    this.ws.close();

    await new Promise<void>((resolve) => {
      if (this.ws.readyState === WebSocket.CLOSED) {
        resolve();
      } else {
        this.ws.once("close", resolve);
      }
    });
  }

  // ─── Private ─────────────────────────────────────────────────────────────

  private checkWaiters(): void {
    for (const waiter of this.waiters) {
      try {
        if (waiter.predicate()) {
          clearTimeout(waiter.timeoutHandle);
          this.waiters.delete(waiter);
          waiter.resolve();
        }
      } catch (err) {
        // A predicate that throws counts as not-yet-satisfied; log and skip
        console.error(`waitFor predicate "${waiter.label}" threw:`, err);
      }
    }
  }
}
