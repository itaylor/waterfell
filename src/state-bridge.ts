// State bridge: bidirectional conversion between AgentTeamState and Waterfell ProjectState
//
// This module converts between the agentic-team library's in-memory state format
// and Waterfell's persistent TOML-based state format with perfect fidelity.

import type {
  AgentTeamState,
  AgentState,
  Task as TeamTask,
  TeamMessage,
  Message,
} from "@waterfell/agentic-team";

import type {
  ProjectState,
  TaskRecord,
  MessageRecord,
  AgentRecord,
} from "./types.js";

import * as fs from "fs/promises";
import * as path from "path";

// ─── Waterfell → AgentTeamState (for resumption) ─────────────────────────────

export interface ReconstructOptions {
  /** The waterfell root directory (for reading message/task files) */
  waterfellRoot: string;
  /** The project state to convert */
  projectState: ProjectState;
  /** The phase to reconstruct state for */
  phase: string;
  /** Directory where agent conversation histories are stored */
  conversationHistoryDir?: string;
}

/**
 * Reconstruct an AgentTeamState from Waterfell's ProjectState.
 * Used when resuming a team after a restart.
 */
export async function reconstructTeamState(
  options: ReconstructOptions,
): Promise<AgentTeamState> {
  const { waterfellRoot, projectState, phase } = options;

  // Convert tasks for this phase
  const tasks = await Promise.all(
    projectState.tasks
      .filter((t) => t.phase === phase)
      .map((t) => waterfallTaskToTeamTask(t, waterfellRoot)),
  );

  // Convert messages
  const messages = await Promise.all(
    (projectState.messages || []).map((m) =>
      waterfallMessageToTeamMessage(m, waterfellRoot),
    ),
  );

  // Build agent states
  const agentStates = new Map<string, AgentState>();

  for (const agent of projectState.agents) {
    if (agent.status !== "active") continue;

    const conversationHistory = await loadConversationHistory(
      waterfellRoot,
      projectState.project_id,
      agent.name,
      phase,
    );

    const agentState: AgentState = {
      id: agent.name,
      role: agent.role,
      status: agentStatusToTeamStatus(agent),
      currentTask: agent.current_task_id || undefined,
      blockedOn: agent.waiting_for_message_id || undefined,
      conversationHistory,
    };

    agentStates.set(agent.name, agentState);
  }

  // Determine if goal is complete by checking phase status
  const phaseContract = projectState.phase_contracts.find(
    (pc) => pc.phase === phase,
  );
  const goalComplete = phaseContract?.status === "complete";

  return {
    tasks,
    messages,
    agentStates,
    goalComplete,
    goalSummary: undefined, // Could load from phase summary file if needed
  };
}

// ─── AgentTeamState → Waterfell ProjectState updates (for persistence) ───────

/**
 * Convert an agentic-team Task to a Waterfell TaskRecord.
 * Used in callbacks when tasks are created/updated.
 */
export function teamTaskToWaterfallTask(
  task: TeamTask,
  phase: string,
  projectId: string,
  scopeRepos: string[] = [],
): TaskRecord {
  return {
    id: task.id,
    title: task.title,
    phase,
    status: teamTaskStatusToWaterfallStatus(task.status),
    assignee: task.assignee,
    scope_repos: scopeRepos,
    depends_on: [],
    brief_path: `projects/${projectId}/tasks/${task.id}/brief.md`,
    notes_path: `projects/${projectId}/tasks/${task.id}/notes.md`,
    created_at: task.createdAt,
    created_by: task.createdBy,
    completed_at: task.completedAt,
  };
}

/**
 * Convert an agentic-team TeamMessage to a Waterfell MessageRecord.
 * Used in callbacks when messages are sent.
 */
export function teamMessageToWaterfallMessage(
  message: TeamMessage,
  projectId: string,
): MessageRecord {
  return {
    id: message.id,
    from: message.from,
    to: message.to,
    type: message.type,
    message_path: `projects/${projectId}/messages/${message.id}.md`,
    created_at: message.createdAt,
    status: teamMessageStatusToWaterfallStatus(message.status),
    in_reply_to: message.inReplyTo,
  };
}

/**
 * Convert a Waterfell TaskRecord to an agentic-team Task.
 * Used when reconstructing team state for resumption.
 */
export async function waterfallTaskToTeamTask(
  task: TaskRecord,
  waterfellRoot: string,
): Promise<TeamTask> {
  const brief = await loadFileContent(waterfellRoot, task.brief_path);
  const completionSummary = task.notes_path
    ? await loadFileContent(waterfellRoot, task.notes_path)
    : undefined;

  return {
    id: task.id,
    title: task.title,
    brief: brief || "",
    assignee: task.assignee,
    createdBy: task.created_by,
    status: waterfallTaskStatusToTeamStatus(task.status),
    createdAt: task.created_at,
    completedAt: task.completed_at,
    completionSummary: completionSummary || undefined,
  };
}

/**
 * Convert a Waterfell MessageRecord to an agentic-team TeamMessage.
 * Used when reconstructing team state for resumption.
 */
export async function waterfallMessageToTeamMessage(
  message: MessageRecord,
  waterfellRoot: string,
): Promise<TeamMessage> {
  const content = await loadFileContent(waterfellRoot, message.message_path);

  return {
    id: message.id,
    from: message.from,
    to: message.to,
    type: message.type,
    content: content || "",
    status: waterfallMessageStatusToTeamStatus(message.status),
    inReplyTo: message.in_reply_to,
    createdAt: message.created_at,
  };
}

// ─── Persistence helpers (write team artifacts to Waterfell file structure) ───

/**
 * Persist a team task's brief as a markdown file in Waterfell's file hierarchy.
 */
export async function persistTaskBrief(
  waterfellRoot: string,
  projectId: string,
  task: TeamTask,
): Promise<void> {
  const briefPath = path.join(
    waterfellRoot,
    `projects/${projectId}/tasks/${task.id}/brief.md`,
  );
  await fs.mkdir(path.dirname(briefPath), { recursive: true });
  await fs.writeFile(briefPath, task.brief, "utf-8");
}

/**
 * Persist a team task's completion summary as a notes file.
 */
export async function persistTaskCompletion(
  waterfellRoot: string,
  projectId: string,
  task: TeamTask,
): Promise<void> {
  if (!task.completionSummary) return;

  const notesPath = path.join(
    waterfellRoot,
    `projects/${projectId}/tasks/${task.id}/notes.md`,
  );
  await fs.mkdir(path.dirname(notesPath), { recursive: true });

  const content = `# Task Completion: ${task.id}\n\n**Completed at:** ${task.completedAt}\n**Completed by:** ${task.assignee}\n\n## Summary\n\n${task.completionSummary}\n`;
  await fs.writeFile(notesPath, content, "utf-8");
}

/**
 * Persist a team message as a markdown file.
 */
export async function persistTeamMessage(
  waterfellRoot: string,
  projectId: string,
  message: TeamMessage,
): Promise<void> {
  const messagePath = path.join(
    waterfellRoot,
    `projects/${projectId}/messages/${message.id}.md`,
  );
  await fs.mkdir(path.dirname(messagePath), { recursive: true });

  const header = `From: ${message.from}\nTo: ${message.to}\nType: ${message.type}\nCreated: ${message.createdAt}`;
  const replyLine = message.inReplyTo
    ? `\nIn-Reply-To: ${message.inReplyTo}`
    : "";
  const content = `${header}${replyLine}\n\n---\n\n${message.content}\n`;
  await fs.writeFile(messagePath, content, "utf-8");
}

/**
 * Save an agent's conversation history to disk for resumption.
 */
export async function persistConversationHistory(
  waterfellRoot: string,
  projectId: string,
  agentName: string,
  phase: string,
  messages: Message[],
): Promise<void> {
  const historyDir = path.join(
    waterfellRoot,
    `projects/${projectId}/conversations/${phase}`,
  );
  await fs.mkdir(historyDir, { recursive: true });

  const historyPath = path.join(historyDir, `${agentName}.json`);
  await fs.writeFile(historyPath, JSON.stringify(messages, null, 2), "utf-8");
}

// ─── ID generation helpers ───────────────────────────────────────────────────

/**
 * Create a task ID generator that continues from Waterfell's existing task counter.
 * Pass this to AgentTeamConfig.generateTaskId for continuous IDs.
 */
export function createTaskIdGenerator(
  projectState: ProjectState,
): (existingTasks: TeamTask[]) => string {
  // Start from the highest existing task ID in waterfell state
  let counter = projectState.tasks.reduce((max, task) => {
    const num = parseInt(task.id.replace("T-", ""), 10);
    return isNaN(num) ? max : Math.max(max, num);
  }, 0);

  return (_existingTasks: TeamTask[]): string => {
    counter++;
    return `T-${String(counter).padStart(4, "0")}`;
  };
}

/**
 * Create a message ID generator that continues from Waterfell's existing message counter.
 * Pass this to AgentTeamConfig.generateMessageId for continuous IDs.
 */
export function createMessageIdGenerator(
  projectState: ProjectState,
): (existingMessages: TeamMessage[]) => string {
  let counter = (projectState.messages || []).reduce((max, msg) => {
    const num = parseInt(msg.id.replace("M-", ""), 10);
    return isNaN(num) ? max : Math.max(max, num);
  }, 0);

  return (_existingMessages: TeamMessage[]): string => {
    counter++;
    return `M-${String(counter).padStart(4, "0")}`;
  };
}

// ─── Status conversion helpers ───────────────────────────────────────────────

function teamTaskStatusToWaterfallStatus(
  status: TeamTask["status"],
): TaskRecord["status"] {
  switch (status) {
    case "queued":
      return "queued";
    case "active":
      return "active";
    case "completed":
      return "done";
    default:
      return "queued";
  }
}

function waterfallTaskStatusToTeamStatus(
  status: TaskRecord["status"],
): TeamTask["status"] {
  switch (status) {
    case "queued":
      return "queued";
    case "active":
      return "active";
    case "done":
    case "accepted":
      return "completed";
    case "blocked":
      return "queued"; // Treat blocked as queued for agentic-team
    case "rejected":
      return "queued";
    default:
      return "queued";
  }
}

function teamMessageStatusToWaterfallStatus(
  status: TeamMessage["status"],
): MessageRecord["status"] {
  switch (status) {
    case "pending":
      return "pending";
    case "delivered":
      return "delivered";
    default:
      return "pending";
  }
}

function waterfallMessageStatusToTeamStatus(
  status: MessageRecord["status"],
): TeamMessage["status"] {
  switch (status) {
    case "pending":
      return "pending";
    case "answered":
    case "delivered":
      return "delivered";
    default:
      return "pending";
  }
}

function agentStatusToTeamStatus(
  agent: AgentRecord,
): AgentState["status"] {
  if (agent.waiting_for_message_id) {
    return "blocked";
  }
  if (agent.current_task_id) {
    return "working";
  }
  return "idle";
}

// ─── File I/O helpers ────────────────────────────────────────────────────────

async function loadFileContent(
  waterfellRoot: string,
  relativePath: string,
): Promise<string | null> {
  try {
    const fullPath = path.join(waterfellRoot, relativePath);
    return await fs.readFile(fullPath, "utf-8");
  } catch (error: any) {
    if (error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function loadConversationHistory(
  waterfellRoot: string,
  projectId: string,
  agentName: string,
  phase: string,
): Promise<Message[]> {
  const historyPath = path.join(
    waterfellRoot,
    `projects/${projectId}/conversations/${phase}/${agentName}.json`,
  );
  try {
    const content = await fs.readFile(historyPath, "utf-8");
    return JSON.parse(content) as Message[];
  } catch {
    return [];
  }
}
