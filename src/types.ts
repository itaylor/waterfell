// Core type definitions for Waterfell orchestrator

// Phase states
export type PhaseStatus = "not_started" | "active" | "complete" | "skipped";

// Task states
export type TaskStatus =
  | "queued"
  | "active"
  | "done"
  | "accepted"
  | "blocked"
  | "rejected";

// Agent statuses
export type AgentStatus = "active" | "inactive";
export type DayStatus = "ok" | "forced_wrap" | "error";

// Workspace configuration (workspace.toml)
export interface WorkspaceConfig {
  version: number;
  workspace_name: string;
  repos_root: string;
  default_project_branch_prefix: string;
  default_base_branch: string;
  repos: RepoConfig[];
}

export interface RepoConfig {
  id: string;
  display_name: string;
  url: string;
  default_branch: string;
  local_path: string;
  tags: string[];
}

// Role configuration (roles.toml)
export interface RolesConfig {
  version: number;
  unique_names_across_roles: boolean;
  roles: RoleDefinition[];
}

export interface RoleDefinition {
  id: string;
  display_name: string;
  names: string[];
}

// Phase configuration (phases.toml)
export interface PhasesConfig {
  version: number;
  phases: PhaseDefinition[];
}

export interface PhaseDefinition {
  id: string;
  order: number;
  display_name: string;
}

// Tool policy configuration (tool_policies.toml)
export interface ToolPolicyConfig {
  version: number;
  default_allow: string[];
  policies: ToolPolicy[];
}

export interface ToolPolicy {
  role: string;
  phase: string;
  allow: string[];
  deny?: string[];
}

// Project state (state.toml) - flexible schema
export interface ProjectState {
  project_id: string;
  project_name: string;
  created_at: string;
  active: boolean;
  current_phase: string;
  phase_entered_at: string;
  project_branch: string;
  repo_ids: string[];

  // Artifact paths
  big_boss_imperatives_path: string;
  project_charter_path: string;
  glossary_path: string;
  risk_register_path: string;
  events_path: string;
  next_event_id: number;

  // Collections
  repo_state: RepoState[];
  phase_contracts: PhaseContract[];
  agents: AgentRecord[];
  tasks: TaskRecord[];
  messages?: MessageRecord[];
}

export interface RepoState {
  repo_id: string;
  base_branch: string;
  base_sha: string;
  checked_out_branch: string;
  last_sync_at: string;
}

export interface PhaseContract {
  phase: string;
  status: PhaseStatus;
  declared_by?: string;
  declared_at?: string;
  contract_path: string;
  summary_path?: string;
}

export interface AgentRecord {
  name: string;
  role: string;
  status: AgentStatus;
  day: number;
  day_status: DayStatus;
  scope_repos: string[];
  current_task_id: string;
  waiting_for_message_id: string;
  instantiated_at: string;
  instantiated_by: string;
  log_path: string;
  summaries_path: string;
}

export interface TaskRecord {
  id: string;
  title: string;
  phase: string;
  status: TaskStatus;
  assignee: string;
  scope_repos: string[];
  depends_on: string[];
  brief_path: string;
  notes_path: string;
  created_at: string;
  created_by: string;
  completed_at?: string;
  accepted_at?: string;
}

export interface MessageRecord {
  id: string;
  from: string;
  to: string;
  type: "ask" | "tell";
  message_path: string;
  created_at: string;
  status: "pending" | "answered" | "delivered";
  in_reply_to?: string;
}

// Event log (events.jsonl)
export interface Event {
  event_id: number;
  timestamp: string;
  type: EventType;
  actor: string;
  data: Record<string, unknown>;
}

export type EventType =
  | "project_created"
  | "workspace_prepared"
  | "project_artifacts_initialized"
  | "agent_instantiated"
  | "agent_retired"
  | "task_created"
  | "task_assigned"
  | "task_state_changed"
  | "phase_contract_declared"
  | "phase_contract_amended"
  | "phase_completed"
  | "phase_skipped"
  | "day_ended"
  | "message_sent"
  | "message_replied";

// Agent context components
export interface AgentContext {
  header: AgentContextHeader;
  big_boss_imperatives: string;
  role_charter: string;
  phase_contract_snapshot: string;
  global_role_memories: string[];
  repo_local_role_memories: string[];
  task_brief: string;
  previous_day_summary?: string;
  workspace_context: WorkspaceContext;
  how_to_proceed: string;
}

export interface AgentContextHeader {
  project_id: string;
  project_name: string;
  phase: string;
  agent_name: string;
  role: string;
  day: number;
  current_task_id: string;
  scope_repos: string[];
}

export interface WorkspaceContext {
  repos_root: string;
  project_branch: string;
  repo_paths: Record<string, string>;
  active_branch: string;
  waterfell_notes_root: string;
  publication_policy: string;
}

// MCP tool call types
export interface ToolCall {
  tool: string;
  parameters: Record<string, unknown>;
}

export interface ToolResult {
  success: boolean;
  data?: unknown;
  error?: string;
}

// Project creation request
export interface CreateProjectRequest {
  project_name: string;
  seed_description?: string;
  repo_subset?: string[];
  initial_constraints?: string;
}

// Name allocation tracking
export interface NamePool {
  role_id: string;
  available_names: string[];
  allocated_names: Map<string, number>; // name -> highest number used
}

/**
 * The `ask` tool's `to` field is free-form, so models address the human as
 * "BigBoss", "Big Boss", "big_boss", etc. Match all of them.
 */
export function isBigBoss(recipient: string | undefined): boolean {
  return !!recipient && /^big[\s_-]*boss$/i.test(recipient.trim());
}
