// Capnweb RPC server implementation for Big Boss UI

import { RpcTarget } from "capnweb";
import * as fs from "fs/promises";
import * as path from "path";
import { Orchestrator } from "./orchestrator.js";
import type {
  BigBossAPI,
  ProjectListItem,
  CreateProjectRequest,
  CreateProjectResult,
  PendingMessage,
  AgentRunResult,
} from "./api-types.js";

function logError<T extends (...args: any[]) => Promise<any>>(fn: T): T {
  return (async (...args: any[]) => {
    try {
      return await fn(...args);
    } catch (error: any) {
      console.error(`RPC method error:`, error.message);
      console.error("Stack:", error.stack);
      throw error;
    }
  }) as T;
}

export class BigBossAPIServer extends RpcTarget implements BigBossAPI {
  private orchestrator: Orchestrator;
  private waterfellRoot: string;

  constructor(waterfellRoot: string, orchestrator: Orchestrator) {
    super();
    this.waterfellRoot = waterfellRoot;
    this.orchestrator = orchestrator;
  }

  async listProjects(): Promise<ProjectListItem[]> {
    return logError(async () => {
      const projectsDir = path.join(this.waterfellRoot, "projects");
      const entries = await fs.readdir(projectsDir, { withFileTypes: true });
      const projectDirs = entries.filter((e) => e.isDirectory());

      const projects: ProjectListItem[] = [];

      for (const dir of projectDirs) {
        const projectId = dir.name;

        // Load project to get state
        await this.orchestrator.loadProject(projectId);
        const state = await this.orchestrator.getProjectState();

        // Count pending messages for BigBoss
        const pendingMessages =
          state.messages?.filter(
            (m) => m.to === "BigBoss" && m.status === "pending",
          ) || [];

        projects.push({
          project_id: state.project_id,
          project_name: state.project_name,
          created_at: state.created_at,
          active: state.active,
          current_phase: state.current_phase,
          agent_count: state.agents.filter((a) => a.status === "active").length,
          pending_message_count: pendingMessages.length,
        });
      }
      return projects;
    })();
  }

  async getProjectState(projectId: string) {
    return logError(async () => {
      await this.orchestrator.loadProject(projectId);
      const state = await this.orchestrator.getProjectState();

      // TOML parser may add non-serializable properties
      // Return a clean copy by stringifying and parsing
      return JSON.parse(JSON.stringify(state));
    })();
  }

  async createProject(
    request: CreateProjectRequest,
  ): Promise<CreateProjectResult> {
    return logError(async () => {
      // If imperatives provided, write to imperatives directory
      if (request.imperatives) {
        const imperativesDir = path.join(this.waterfellRoot, "imperatives");
        await fs.mkdir(imperativesDir, { recursive: true });

        // Write imperatives to a file
        const imperativesPath = path.join(imperativesDir, "imperatives.md");
        await fs.writeFile(imperativesPath, request.imperatives);
      }

      const projectId = await this.orchestrator.createProject({
        project_name: request.project_name,
        seed_description: request.seed_description,
        repo_subset: request.repo_subset,
        initial_constraints: request.initial_constraints,
      });

      return {
        project_id: projectId,
        success: true,
      };
    })();
  }

  async getPendingMessages(projectId: string): Promise<PendingMessage[]> {
    return logError(async () => {
      await this.orchestrator.loadProject(projectId);
      const state = await this.orchestrator.getProjectState();

      const pendingMessages =
        state.messages?.filter(
          (m) => m.to === "BigBoss" && m.status === "pending",
        ) || [];

      const result: PendingMessage[] = [];

      for (const msg of pendingMessages) {
        const content = await this.getMessageContent(projectId, msg.id);
        // Extract preview - first 200 chars, remove markdown headers
        const preview = content
          .replace(/^#.*$/gm, "")
          .replace(/\n+/g, " ")
          .trim()
          .substring(0, 200);

        result.push({
          id: msg.id,
          from: msg.from,
          message_path: msg.message_path,
          created_at: msg.created_at,
          preview: preview + (content.length > 200 ? "..." : ""),
        });
      }

      return result;
    })();
  }

  async getMessageContent(
    projectId: string,
    messageId: string,
  ): Promise<string> {
    return logError(async () => {
      const messagePath = path.join(
        this.waterfellRoot,
        "projects",
        projectId,
        "messages",
        `${messageId}.md`,
      );

      try {
        return await fs.readFile(messagePath, "utf-8");
      } catch (err) {
        throw new Error(`Message ${messageId} not found`);
      }
    })();
  }

  async replyToMessage(
    projectId: string,
    messageId: string,
    reply: string,
  ): Promise<void> {
    return logError(async () => {
      await this.orchestrator.loadProject(projectId);
      const state = await this.orchestrator.getProjectState();

      // Find the original message
      const originalMessage = state.messages?.find((m) => m.id === messageId);
      if (!originalMessage) {
        throw new Error(`Message ${messageId} not found`);
      }

      if (originalMessage.to !== "BigBoss") {
        throw new Error(`Message ${messageId} is not for BigBoss`);
      }

      if (originalMessage.status !== "pending") {
        throw new Error(`Message ${messageId} has already been answered`);
      }

      // Send reply as BigBoss
      await this.orchestrator.tell(
        "BigBoss",
        originalMessage.from,
        reply,
        messageId,
      );
    })();
  }

  async runAgent(
    projectId: string,
    agentName: string,
    _message?: string,
  ): Promise<AgentRunResult> {
    return logError(async () => {
      await this.orchestrator.loadProject(projectId);
      const state = await this.orchestrator.getProjectState();

      const agent = state.agents.find((a) => a.name === agentName);
      if (!agent) {
        return {
          success: false,
          error: `Agent ${agentName} not found`,
        };
      }

      // This would typically be called via the HTTP endpoint
      // For now, return success to indicate the request was received
      return {
        success: true,
        output: `Agent ${agentName} execution initiated`,
      };
    })();
  }

  async getAgentDayLog(
    projectId: string,
    agentName: string,
    day: number,
  ): Promise<string> {
    return logError(async () => {
      const logPath = path.join(
        this.waterfellRoot,
        "projects",
        projectId,
        "logs",
        "agents",
        agentName,
        `day-${String(day).padStart(3, "0")}.md`,
      );

      try {
        return await fs.readFile(logPath, "utf-8");
      } catch (err) {
        // Return empty string if log doesn't exist yet
        return "";
      }
    })();
  }

  async subscribeToProject(projectId: string): Promise<void> {
    return logError(async () => {
      // TODO: Implement subscription mechanism for live updates
      console.log(`Subscribed to project ${projectId}`);
    })();
  }

  async unsubscribeFromProject(projectId: string): Promise<void> {
    return logError(async () => {
      // TODO: Implement unsubscribe mechanism
      console.log(`Unsubscribed from project ${projectId}`);
    })();
  }
}
