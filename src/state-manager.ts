// State manager for reading/writing project state

import * as fs from "fs/promises";
import * as path from "path";
import TOML from "toml";
import { ProjectState, Event, EventType } from "./types.js";

export class StateManager {
  private statePath: string;
  private eventsPath: string;
  private state: ProjectState | null = null;
  private onChange?: (state: ProjectState) => void;

  constructor(projectRoot: string) {
    this.statePath = path.join(projectRoot, "state.toml");
    this.eventsPath = path.join(projectRoot, "events.jsonl");
  }

  /** Set a callback that fires after every state save (e.g. to push UI updates) */
  setOnChange(callback: (state: ProjectState) => void): void {
    this.onChange = callback;
  }

  // Load state from disk
  async loadState(): Promise<ProjectState> {
    const content = await fs.readFile(this.statePath, "utf-8");
    const parsed = TOML.parse(content);
    // TOML parser returns Date objects for datetime values; convert them to
    // ISO strings so the state is plain JSON-serializable (needed for capnweb RPC).
    this.state = this.normalizeDates(parsed) as ProjectState;
    // Normalize arrays that TOML omits when empty
    this.state.tasks = this.state.tasks || [];
    this.state.messages = this.state.messages || [];
    this.state.agents = this.state.agents || [];
    this.state.phase_contracts = this.state.phase_contracts || [];
    this.state.repo_state = this.state.repo_state || [];
    return this.state;
  }

  // Save state to disk
  async saveState(state: ProjectState): Promise<void> {
    this.state = state;
    const tomlContent = this.serializeToml(state);
    await fs.writeFile(this.statePath, tomlContent, "utf-8");
    this.onChange?.(state);
  }

  // Get current state (cached)
  async getState(): Promise<ProjectState> {
    if (!this.state) {
      await this.loadState();
    }
    return this.state!;
  }

  // Update state and save
  async updateState(updater: (state: ProjectState) => void): Promise<void> {
    if (!this.state) {
      await this.loadState();
    }
    updater(this.state!);
    await this.saveState(this.state!);
  }

  // Log event to events.jsonl
  async logEvent(
    type: EventType,
    actor: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    if (!this.state) {
      await this.loadState();
    }

    const event: Event = {
      event_id: this.state!.next_event_id,
      timestamp: new Date().toISOString(),
      type,
      actor,
      data,
    };

    const eventLine = JSON.stringify(event) + "\n";
    await fs.appendFile(this.eventsPath, eventLine, "utf-8");

    // Increment event counter
    this.state!.next_event_id += 1;
    await this.saveState(this.state!);
  }

  // Read all events
  async readEvents(): Promise<Event[]> {
    try {
      const content = await fs.readFile(this.eventsPath, "utf-8");
      const lines = content
        .trim()
        .split("\n")
        .filter((line) => line.length > 0);
      return lines.map((line) => JSON.parse(line) as Event);
    } catch (error: any) {
      if (error.code === "ENOENT") {
        return [];
      }
      throw error;
    }
  }

  // Helper: serialize object to TOML format
  /** Recursively convert Date objects to ISO strings */
  private normalizeDates(obj: any): any {
    if (obj instanceof Date) {
      return obj.toISOString();
    }
    if (Array.isArray(obj)) {
      return obj.map((item) => this.normalizeDates(item));
    }
    if (obj !== null && typeof obj === "object") {
      const result: any = {};
      for (const [key, value] of Object.entries(obj)) {
        result[key] = this.normalizeDates(value);
      }
      return result;
    }
    return obj;
  }

  private serializeToml(obj: any, indent = 0): string {
    const lines: string[] = [];
    const indentStr = "  ".repeat(indent);

    for (const [key, value] of Object.entries(obj)) {
      if (value === null || value === undefined) {
        continue;
      }

      if (Array.isArray(value)) {
        if (value.length === 0) {
          lines.push(`${indentStr}${key} = []`);
        } else if (typeof value[0] === "object" && !Array.isArray(value[0])) {
          // Array of tables
          for (const item of value) {
            lines.push(`${indentStr}[[${key}]]`);
            lines.push(this.serializeToml(item, indent + 1));
          }
        } else {
          // Array of primitives
          const items = value.map((v) => this.formatValue(v)).join(", ");
          lines.push(`${indentStr}${key} = [${items}]`);
        }
      } else if (typeof value === "object") {
        lines.push(`${indentStr}[${key}]`);
        lines.push(this.serializeToml(value, indent + 1));
      } else {
        lines.push(`${indentStr}${key} = ${this.formatValue(value)}`);
      }
    }

    return lines.join("\n");
  }

  private formatValue(value: any): string {
    if (typeof value === "string") {
      return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
    }
    if (typeof value === "boolean") {
      return value ? "true" : "false";
    }
    if (typeof value === "number") {
      return String(value);
    }
    return String(value);
  }
}
