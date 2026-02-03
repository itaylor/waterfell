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
  private uiNotifications: BigBossUINotifications | null = null;

  constructor(waterfellRoot: string, orchestrator: Orchestrator) {
    super();
    this.waterfellRoot = waterfellRoot;
    this.orchestrator = orchestrator;
  }

  // Set the UI notifications stub for server->client calls
  setUINotifications(ui: BigBossUINotifications) {
    this.uiNotifications = ui;
  }

  // Get callback for transcript updates
  getTranscriptUpdateCallback() {
    return async (
      projectId: string,
      agentName: string,
      day: number,
      metadata: TranscriptMetadata,
    ) => {
      if (this.uiNotifications) {
        try {
          await this.uiNotifications.onTranscriptUpdate(
            projectId,
            agentName,
            day,
            metadata,
          );
        } catch (error) {
          console.error("Error sending transcript update to UI:", error);
        }
      }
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

      // Auto-start the Manager agent to begin the bootstrap task
      try {
        const state = await this.orchestrator.getProjectState();
        const manager = state.agents.find((a) => a.role === "manager");
        if (manager) {
          console.log(`Auto-starting Manager agent: ${manager.name}`);
          // Trigger agent execution asynchronously (don't wait for it)
          this.orchestrator
            .runAgentSession(
              manager.name,
              "Begin working on your bootstrap task.",
            )
            .catch((err) => {
              console.error(`Failed to auto-start Manager: ${err.message}`);
            });
        }
      } catch (err: any) {
        console.error(
          `Failed to auto-start Manager after project creation: ${err.message}`,
        );
      }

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

      // Load the original question content
      const questionPath = path.join(
        this.waterfellRoot,
        originalMessage.message_path,
      );
      let originalQuestion = "";
      try {
        const content = await fs.readFile(questionPath, "utf-8");
        // Extract just the message content (skip the header)
        const lines = content.split("\n");
        const messageStart = lines.findIndex((l) => l.trim() === "") + 1;
        originalQuestion = lines.slice(messageStart).join("\n").trim();
      } catch (err) {
        console.error(
          `Could not load original question ${originalMessage.message_path}`,
        );
      }

      // Send reply as BigBoss
      await this.orchestrator.tell(
        "BigBoss",
        originalMessage.from,
        reply,
        messageId,
      );

      // Auto-resume the agent's session now that their ask is answered
      const agentName = originalMessage.from;
      console.log(`Auto-resuming ${agentName} after answering their ask`);

      // Include context about what was asked
      const resumeMessage = originalQuestion
        ? `Your question was answered by Big Boss.

Original question: ${originalQuestion}

Big Boss reply: ${reply}

You may now continue with your task.`
        : `Your ask has been answered by Big Boss: ${reply}`;

      // Run asynchronously so the UI response isn't blocked
      this.orchestrator
        .runAgentSession(agentName, resumeMessage)
        .catch((err) => {
          console.error(
            `Failed to auto-resume ${agentName} after reply: ${err.message}`,
          );
        });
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
