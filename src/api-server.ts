// Capnweb RPC server implementation for Big Boss UI

import { RpcTarget } from "capnweb";
import * as fs from "fs/promises";
import * as path from "path";
import { execSync } from "child_process";
import { Orchestrator } from "./orchestrator.js";
import type {
  BigBossAPI,
  BigBossUINotifications,
  ProjectListItem,
  CreateProjectRequest,
  CreateProjectResult,
  PendingMessage,
  AgentRunResult,
  WorkspaceConfigData,
  RepoInfo,
  AddRepoRequest,
  CloneRepoResult,
  TranscriptMetadata,
} from "./api-types.js";
import * as TOML from "@iarna/toml";
import { TranscriptManager } from "./transcript-manager.js";
import type { ProjectState } from "./types.js";
import { isBigBoss } from "./types.js";

function logError<T extends (...args: any[]) => Promise<any>>(fn: T): T {
  return (async (...args: any[]) => {
    try {
      return await fn(...args);
    } catch (error: any) {
      console.error(`RPC method error:`, error);
      throw error;
    }
  }) as T;
}

export class BigBossAPIServer extends RpcTarget implements BigBossAPI {
  private orchestrator: Orchestrator;
  private waterfellRoot: string;
  private uiClients: Set<BigBossUINotifications> = new Set();

  constructor(waterfellRoot: string, orchestrator: Orchestrator) {
    super();
    this.waterfellRoot = waterfellRoot;
    this.orchestrator = orchestrator;
  }

  // Register a UI client for server->client calls
  addUIClient(ui: BigBossUINotifications) {
    this.uiClients.add(ui);
  }

  // Deregister a UI client
  removeUIClient(ui: BigBossUINotifications) {
    this.uiClients.delete(ui);
  }

  // Broadcast to all connected UI clients, ignoring individual failures
  private async broadcast(
    fn: (ui: BigBossUINotifications) => Promise<void>,
  ): Promise<void> {
    await Promise.allSettled([...this.uiClients].map((ui) => fn(ui)));
  }

  // Get callback for transcript updates.
  // TranscriptManager calls this with just metadata; we extract the routing fields from it.
  getTranscriptUpdateCallback() {
    return async (metadata: TranscriptMetadata) => {
      await this.broadcast((ui) =>
        ui.onTranscriptUpdate(
          metadata.project_id,
          metadata.agent_name,
          metadata.agent_day,
          metadata,
        ),
      );
    };
  }

  // Get callback for project state updates.
  // Wired to StateManager.onChange so every state save pushes to the UI.
  getProjectStateUpdateCallback() {
    return async (state: ProjectState) => {
      await this.broadcast((ui) =>
        ui.onProjectStateUpdate(state.project_id, state),
      );
    };
  }

  // Get callback for execution errors from background phase runs.
  getExecutionErrorCallback() {
    return async (projectId: string, error: string) => {
      await this.broadcast((ui) => ui.onExecutionError(projectId, error));
    };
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
            (m) => isBigBoss(m.to) && m.status === "pending",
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

      // Push initial project state to all connected clients so the UI
      // sidebar updates immediately without waiting for a subsequent save.
      const initialState = await this.orchestrator.getProjectState();
      await this.broadcast((ui) =>
        ui.onProjectStateUpdate(projectId, initialState),
      );

      return {
        project_id: projectId,
        success: true,
      };
    })();
  }

  async getWorkspaceConfig(): Promise<WorkspaceConfigData> {
    return logError(async () => {
      const configPath = path.join(
        this.waterfellRoot,
        "config",
        "workspace.toml",
      );
      const content = await fs.readFile(configPath, "utf-8");
      const config = TOML.parse(content) as any;

      const reposRoot = config.repos_root || "repos";

      // Check which repos are actually cloned
      const repos: RepoInfo[] = [];
      for (const repo of config.repo || []) {
        // Derive local path from URL
        const urlParts = repo.url.split("/");
        const repoName = urlParts[urlParts.length - 1].replace(/\.git$/, "");
        const repoPath = path.join(this.waterfellRoot, reposRoot, repoName);

        let cloned = false;
        try {
          await fs.access(path.join(repoPath, ".git"));
          cloned = true;
        } catch {
          // Not cloned
        }

        repos.push({
          url: repo.url,
          default_branch: repo.default_branch,
          cloned,
        });
      }

      return {
        repos,
      };
    })();
  }

  async addRepo(request: AddRepoRequest): Promise<void> {
    return logError(async () => {
      const configPath = path.join(
        this.waterfellRoot,
        "config",
        "workspace.toml",
      );
      const content = await fs.readFile(configPath, "utf-8");
      const config = TOML.parse(content) as any;

      // Check if repo URL already exists
      const existing = (config.repo || []).find(
        (r: any) => r.url === request.url,
      );
      if (existing) {
        throw new Error(`Repository with URL '${request.url}' already exists`);
      }

      // Derive ID and display name from URL
      const urlParts = request.url.split("/");
      const repoName = urlParts[urlParts.length - 1].replace(/\.git$/, "");
      const reposRoot = config.repos_root || "repos";

      // Add new repo
      if (!config.repo) {
        config.repo = [];
      }
      config.repo.push({
        id: repoName,
        display_name: repoName,
        url: request.url,
        default_branch: request.default_branch || "main",
        local_path: `${reposRoot}/${repoName}`,
        tags: [],
      });

      // Write back to file
      await fs.writeFile(configPath, TOML.stringify(config), "utf-8");
    })();
  }

  async removeRepo(url: string): Promise<void> {
    return logError(async () => {
      const configPath = path.join(
        this.waterfellRoot,
        "config",
        "workspace.toml",
      );
      const content = await fs.readFile(configPath, "utf-8");
      const config = TOML.parse(content) as any;

      // Filter out the repo by URL
      if (config.repo) {
        const initialLength = config.repo.length;
        config.repo = config.repo.filter((r: any) => r.url !== url);
        if (config.repo.length === initialLength) {
          throw new Error(`Repository with URL '${url}' not found`);
        }
      }

      // Write back to file
      await fs.writeFile(configPath, TOML.stringify(config), "utf-8");
    })();
  }

  async cloneRepo(url: string): Promise<CloneRepoResult> {
    return logError(async () => {
      const configPath = path.join(
        this.waterfellRoot,
        "config",
        "workspace.toml",
      );
      const content = await fs.readFile(configPath, "utf-8");
      const config = TOML.parse(content) as any;

      // Find the repo by URL
      const repo = (config.repo || []).find((r: any) => r.url === url);
      if (!repo) {
        return {
          success: false,
          error: `Repository with URL '${url}' not found in workspace configuration`,
        };
      }

      const reposRoot = config.repos_root || "repos";
      const urlParts = url.split("/");
      const repoName = urlParts[urlParts.length - 1].replace(/\.git$/, "");
      const repoPath = path.join(this.waterfellRoot, reposRoot, repoName);

      // Check if already cloned
      try {
        await fs.access(path.join(repoPath, ".git"));
        return {
          success: false,
          error: "Repository is already cloned",
        };
      } catch {
        // Not cloned, proceed
      }

      // Create parent directory if needed
      await fs.mkdir(path.dirname(repoPath), { recursive: true });

      // Clone the repository
      try {
        execSync(`git clone ${url} ${repoPath}`, {
          encoding: "utf-8",
          stdio: "pipe",
        });

        return {
          success: true,
        };
      } catch (error: any) {
        return {
          success: false,
          error: error.message || "Failed to clone repository",
        };
      }
    })();
  }

  async getPendingMessages(projectId: string): Promise<PendingMessage[]> {
    return logError(async () => {
      await this.orchestrator.loadProject(projectId);
      const state = await this.orchestrator.getProjectState();

      const pendingMessages =
        state.messages?.filter(
          (m) => isBigBoss(m.to) && m.status === "pending",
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

      if (!isBigBoss(originalMessage.to)) {
        throw new Error(`Message ${messageId} is not for BigBoss`);
      }

      if (originalMessage.status !== "pending") {
        throw new Error(`Message ${messageId} has already been answered`);
      }

      // Deliver reply and resume team execution
      console.log(
        `Delivering BigBoss reply to ${originalMessage.from} and resuming...`,
      );

      // Run asynchronously so the UI response isn't blocked
      const onError = this.getExecutionErrorCallback();
      this.orchestrator
        .deliverReplyAndResume(messageId, reply)
        .then((result) => {
          console.log(
            `Phase resumed after reply: complete=${result.complete}, blocked=${result.blockedAgents.length}`,
          );
        })
        .catch((err: any) => {
          console.error(`Failed to resume after reply:`, err);
          onError(projectId, err?.message || String(err)).catch(() => {});
        });
    })();
  }

  async runPhase(projectId: string): Promise<AgentRunResult> {
    return logError(async () => {
      await this.orchestrator.loadProject(projectId);

      // Run phase execution asynchronously
      const onError = this.getExecutionErrorCallback();
      this.orchestrator
        .executeCurrentPhase()
        .then((result) => {
          console.log(
            `Phase ${result.phase} complete=${result.complete}, blocked=${result.blockedAgents.length}`,
          );
        })
        .catch((err: any) => {
          console.error(`Phase execution failed:`, err);
          onError(projectId, err?.message || String(err)).catch(() => {});
        });

      return {
        success: true,
        output: `Phase execution initiated`,
      };
    })();
  }

  async runProject(projectId: string): Promise<AgentRunResult> {
    return logError(async () => {
      await this.orchestrator.loadProject(projectId);

      // Run all phases asynchronously
      const onError = this.getExecutionErrorCallback();
      this.orchestrator
        .runFullProject()
        .then((result) => {
          console.log(
            `Project run complete=${result.complete}, blocked=${result.blockedAgents.length}`,
          );
        })
        .catch((err: any) => {
          console.error(`Project execution failed:`, err);
          onError(projectId, err?.message || String(err)).catch(() => {});
        });

      return {
        success: true,
        output: `Project execution initiated`,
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

  async getTranscriptMetadata(
    projectId: string,
    agentName: string,
    day: number,
  ): Promise<TranscriptMetadata | null> {
    return logError(async () => {
      const dayStr = String(day).padStart(3, "0");
      const transcriptDir = path.join(
        this.waterfellRoot,
        "projects",
        projectId,
        "logs",
        "agents",
        agentName,
        `day-${dayStr}`,
      );

      const transcriptPath = path.join(transcriptDir, "transcript.toml");

      // Check if transcript exists before trying to load it
      // (agent may be hired but not yet started)
      try {
        await fs.access(transcriptPath);
      } catch {
        return null;
      }

      return await TranscriptManager.load(transcriptDir);
    })();
  }

  async getTranscriptContent(
    projectId: string,
    agentName: string,
    day: number,
    contentFiles: string[],
  ): Promise<Record<string, string>> {
    return logError(async () => {
      const dayStr = String(day).padStart(3, "0");
      const transcriptDir = path.join(
        this.waterfellRoot,
        "projects",
        projectId,
        "logs",
        "agents",
        agentName,
        `day-${dayStr}`,
      );

      return await TranscriptManager.readContentFiles(
        transcriptDir,
        contentFiles,
      );
    })();
  }

  async subscribeToProject(projectId: string): Promise<void> {
    return logError(async () => {
      console.log(`Subscribed to project ${projectId}`);
    })();
  }

  async unsubscribeFromProject(projectId: string): Promise<void> {
    return logError(async () => {
      console.log(`Unsubscribed from project ${projectId}`);
    })();
  }
}
