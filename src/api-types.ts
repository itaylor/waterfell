// API types for capnweb interface between server and Big Boss UI

import type { ProjectState, MessageRecord } from "./types.js";
import type { TranscriptMetadata } from "./transcript-manager.js";

// Main API interface exposed to UI
export interface BigBossAPI {
  // Project management
  listProjects(): Promise<ProjectListItem[]>;
  getProjectState(projectId: string): Promise<ProjectState>;
  createProject(request: CreateProjectRequest): Promise<CreateProjectResult>;

  // Workspace configuration
  getWorkspaceConfig(): Promise<WorkspaceConfigData>;
  addRepo(request: AddRepoRequest): Promise<void>;
  removeRepo(url: string): Promise<void>;
  cloneRepo(url: string): Promise<CloneRepoResult>;

  // Message handling
  getPendingMessages(projectId: string): Promise<PendingMessage[]>;
  getMessageContent(projectId: string, messageId: string): Promise<string>;
  replyToMessage(
    projectId: string,
    messageId: string,
    reply: string,
  ): Promise<void>;

  // Phase execution
  runPhase(projectId: string): Promise<AgentRunResult>;
  runProject(projectId: string): Promise<AgentRunResult>;
  getAgentDayLog(
    projectId: string,
    agentName: string,
    day: number,
  ): Promise<string>;

  // Transcript management
  getTranscriptMetadata(
    projectId: string,
    agentName: string,
    day: number,
  ): Promise<TranscriptMetadata | null>;
  getTranscriptContent(
    projectId: string,
    agentName: string,
    day: number,
    contentFiles: string[],
  ): Promise<Record<string, string>>;

  // State subscriptions (for live updates)
  subscribeToProject(projectId: string): Promise<void>;
  unsubscribeFromProject(projectId: string): Promise<void>;
}

// UI notification interface (implemented by UI, called by server)
export interface BigBossUINotifications {
  // Called when a transcript is updated
  onTranscriptUpdate(
    projectId: string,
    agentName: string,
    day: number,
    metadata: TranscriptMetadata,
  ): Promise<void>;

  // Called when project state changes
  onProjectStateUpdate(projectId: string, state: ProjectState): Promise<void>;

  // Called when background phase execution fails
  onExecutionError(projectId: string, error: string): Promise<void>;
}

// UI -> Server request/response types

export interface ProjectListItem {
  project_id: string;
  project_name: string;
  created_at: string;
  active: boolean;
  current_phase: string;
  agent_count: number;
  pending_message_count: number;
}

export interface CreateProjectRequest {
  project_name: string;
  seed_description?: string;
  imperatives?: string;
  repo_subset?: string[];
  initial_constraints?: string;
}

export interface CreateProjectResult {
  project_id: string;
  success: boolean;
  error?: string;
}

export interface PendingMessage {
  id: string;
  from: string;
  message_path: string;
  created_at: string;
  preview: string; // First 200 chars of message
}

export interface AgentRunResult {
  success: boolean;
  output?: string;
  error?: string;
}

// Server -> UI event types (for subscriptions)

export interface ProjectStateUpdate {
  projectId: string;
  state: ProjectState;
}

export interface NewMessageEvent {
  projectId: string;
  message: MessageRecord;
}

export interface AgentActivityEvent {
  projectId: string;
  agentName: string;
  day: number;
  activity: string;
}

// Transcript types (re-export for convenience)
export type {
  TranscriptMetadata,
  TranscriptEntry,
} from "./transcript-manager.js";

// Workspace configuration types

export interface WorkspaceConfigData {
  repos: RepoInfo[];
}

export interface RepoInfo {
  url: string;
  default_branch?: string;
  cloned: boolean; // Runtime property indicating if repo exists locally
}

export interface AddRepoRequest {
  url: string;
  default_branch?: string;
}

export interface CloneRepoResult {
  success: boolean;
  error?: string;
}
