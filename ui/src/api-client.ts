// Capnweb API client setup for Big Boss UI

import { initCapnWebSocket } from "@itaylor/react-capnweb/websocket";
import type {
  BigBossAPI,
  BigBossUINotifications,
  TranscriptMetadata,
} from "../../src/api-types";
import {
  setConnectionStatus,
  setTranscriptMetadata,
  setProjectState,
  setProjectIds,
  setExecutionError,
  clearProjectRunning,
} from "./State";
import type { ProjectState } from "../../src/types";

// Determine WebSocket URL based on current location
// In dev mode, Parcel serves on 3002 but API is on 3001
const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
const isDev = process.env.NODE_ENV !== "production";
const wsHost = isDev ? "localhost:3001" : window.location.host;
const wsUrl = `${wsProtocol}//${wsHost}/api/ws`;

console.log("Connecting to WebSocket:", wsUrl);

// Bootstrap all project states from the server.
// Called on connect (and reconnect) so the sidebar is always current.
async function bootstrapProjects(api: BigBossAPI): Promise<void> {
  try {
    const items = await api.listProjects();
    const ids = items.map((p) => p.project_id);
    setProjectIds(ids);

    // Fetch full state for each project so sidebar data is complete
    await Promise.allSettled(
      ids.map(async (id) => {
        try {
          const state = await api.getProjectState(id);
          setProjectState(id, state);
        } catch (err) {
          console.error(`Failed to load project state for ${id}:`, err);
        }
      }),
    );
  } catch (err) {
    console.error("Failed to bootstrap project list:", err);
  }
}

// Implement UI notifications interface for server->client calls
const uiNotifications: BigBossUINotifications = {
  async onTranscriptUpdate(
    projectId: string,
    agentName: string,
    day: number,
    metadata: TranscriptMetadata,
  ): Promise<void> {
    console.log(`Transcript update: ${projectId} / ${agentName} / day ${day}`);
    setTranscriptMetadata(projectId, agentName, day, metadata);
  },

  async onProjectStateUpdate(
    projectId: string,
    state: ProjectState,
  ): Promise<void> {
    console.log(`Project state update: ${projectId}`);
    setProjectState(projectId, state);
    // A state push means execution has progressed — clear the running spinner
    clearProjectRunning(projectId);
  },

  async onExecutionError(projectId: string, error: string): Promise<void> {
    console.error(`Execution error for ${projectId}:`, error);
    setExecutionError(projectId, error);
    clearProjectRunning(projectId);
  },
};

// Initialize capnweb WebSocket connection
export const {
  useCapnWeb,
  useCapnWebQuery,
  getCapnWebStub,
  close: closeConnection,
  useConnectionState,
} = initCapnWebSocket<BigBossAPI>(wsUrl, {
  localMain: uiNotifications,
  timeout: 10000,
  retries: 10,
  backoffStrategy: (retryCount: number) => {
    // Exponential backoff: 1s, 2s, 4s, 8s, 16s, max 30s
    return Math.min(1000 * Math.pow(2, retryCount - 1), 30000);
  },
  onConnected: () => {
    console.log("Connected to Waterfell server");
    setConnectionStatus("connected");
    // Bootstrap project list every time we (re)connect
    bootstrapProjects(getCapnWebStub());
  },
  onDisconnected: (reason?: string) => {
    console.warn("Disconnected from server:", reason);
    setConnectionStatus("disconnected");
  },
  onReconnecting: (attempt: number) => {
    console.log(`Reconnecting to server (attempt ${attempt})...`);
    setConnectionStatus("reconnecting");
  },
  onReconnectFailed: () => {
    console.error("Failed to reconnect to server after all retries");
    setConnectionStatus("disconnected");
  },
});
