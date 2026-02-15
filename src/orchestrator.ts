// Core orchestrator - the deterministic state machine at the heart of Waterfell

import * as path from "path";
import * as fs from "fs/promises";
import { ConfigLoader } from "./config-loader.js";
import { StateManager } from "./state-manager.js";
import { ProjectCreator } from "./project-creator.js";
import { AgentContextAssembler } from "./agent-context.js";
import { runWaterfellAgentSession } from "./agent-session-wrapper.js";
import { createCoordinationTools } from "./coordination-tools.js";
import { filterToolsByPolicy } from "./tool-filter.js";
import {
  CreateProjectRequest,
  ProjectState,
  AgentRecord,
  TaskRecord,
  WorkspaceConfig,
  RolesConfig,
  PhasesConfig,
  ToolPolicyConfig,
  TaskStatus,
} from "./types.js";

export class Orchestrator {
  private waterfellRoot: string;
  private configLoader: ConfigLoader;
  private projectCreator: ProjectCreator;
  private agentContextAssembler: AgentContextAssembler;

  // Cached configs
  private workspace: WorkspaceConfig | null = null;
  private roles: RolesConfig | null = null;
  private phases: PhasesConfig | null = null;
  private toolPolicy: ToolPolicyConfig | null = null;

  // Current project state
  private stateManager: StateManager | null = null;

  constructor(waterfellRoot: string) {
    this.waterfellRoot = waterfellRoot;
    this.configLoader = new ConfigLoader(waterfellRoot);
    this.projectCreator = new ProjectCreator(waterfellRoot);
    this.agentContextAssembler = new AgentContextAssembler(waterfellRoot);
  }

  // Initialize orchestrator by loading configs
  async initialize(): Promise<void> {
    console.log("Initializing orchestrator...");
    const configs = await this.configLoader.loadAllConfigs();
    this.workspace = configs.workspace;
    this.roles = configs.roles;
    this.phases = configs.phases;
    this.toolPolicy = configs.toolPolicy;

    await this.projectCreator.initialize();
    console.log("Orchestrator initialized");
  }

  // Create a new project (implements bootstrap sequence)
  async createProject(request: CreateProjectRequest): Promise<string> {
    if (!this.workspace || !this.roles || !this.phases) {
      throw new Error("Orchestrator not initialized");
    }

    const result = await this.projectCreator.createProject(request);
    this.stateManager = result.stateManager;

    return result.projectId;
  }

  // Load an existing project
  async loadProject(projectId: string): Promise<void> {
    const projectRoot = path.join(this.waterfellRoot, "projects", projectId);
    this.stateManager = new StateManager(projectRoot);
    await this.stateManager.loadState();
    console.log(`Loaded project: ${projectId}`);
  }

  // Get current project state
  async getProjectState(): Promise<ProjectState> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }
    return await this.stateManager.getState();
  }

  // Generate agent context for an agent
  async generateAgentContext(agentName: string): Promise<string> {
    if (
      !this.stateManager ||
      !this.workspace ||
      !this.roles ||
      !this.phases ||
      !this.toolPolicy
    ) {
      throw new Error("Orchestrator not fully initialized");
    }

    const state = await this.stateManager.getState();
    const agent = state.agents.find((a) => a.name === agentName);
    if (!agent) {
      throw new Error(`Agent ${agentName} not found`);
    }

    return await this.agentContextAssembler.assembleContext(
      state,
      agent,
      this.workspace,
      this.roles,
      this.phases,
      this.toolPolicy,
    );
  }

  // Tool call handlers

  // Instantiate a new agent
  async instantiateAgent(
    roleId: string,
    scopeRepos: string[],
    requestedBy: string,
  ): Promise<string> {
    if (!this.stateManager || !this.roles) {
      throw new Error("Orchestrator not initialized");
    }

    const state = await this.stateManager.getState();
    const roleDef = this.roles.roles.find((r) => r.id === roleId);
    if (!roleDef) {
      throw new Error(`Role ${roleId} not found`);
    }

    // Allocate name
    const agentName = this.allocateName(roleDef, state);

    // Create agent record
    const now = new Date().toISOString();
    const agent: AgentRecord = {
      name: agentName,
      role: roleId,
      status: "active",
      day: 1,
      day_status: "ok",
      scope_repos: scopeRepos,
      current_task_id: "",
      waiting_for_message_id: "",
      instantiated_at: now,
      instantiated_by: requestedBy,
      log_path: `projects/${state.project_id}/logs/agents/${agentName}`,
      summaries_path: `projects/${state.project_id}/logs/agents/${agentName}/summaries`,
    };

    await this.stateManager.updateState((s) => {
      s.agents.push(agent);
    });

    await this.stateManager.logEvent("agent_instantiated", requestedBy, {
      agent_name: agentName,
      role: roleId,
      scope_repos: scopeRepos,
    });

    console.log(`Instantiated agent: ${agentName} (${roleId})`);
    return agentName;
  }

  // Assign a task to an agent
  async assignTask(
    title: string,
    brief: string,
    assignee: string,
    phase: string,
    scopeRepos: string[],
    dependsOn: string[],
    createdBy: string,
  ): Promise<string> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }

    const state = await this.stateManager.getState();

    // Generate task ID
    const taskId = this.generateTaskId(state);

    const now = new Date().toISOString();
    const task: TaskRecord = {
      id: taskId,
      title,
      phase,
      status: "queued",
      assignee,
      scope_repos: scopeRepos,
      depends_on: dependsOn,
      brief_path: `projects/${state.project_id}/tasks/${taskId}/brief.md`,
      notes_path: `projects/${state.project_id}/tasks/${taskId}/notes.md`,
      created_at: now,
      created_by: createdBy,
    };

    await this.stateManager.updateState((s) => {
      s.tasks.push(task);

      // Only set as current task if agent doesn't have one already
      // Otherwise leave it queued
      const agent = s.agents.find((a) => a.name === assignee);
      if (agent && !agent.current_task_id) {
        agent.current_task_id = taskId;
      }
    });

    await this.stateManager.logEvent("task_created", createdBy, {
      task_id: taskId,
      title,
      assignee,
    });

    console.log(`Created task: ${taskId} for ${assignee}`);

    // Write task brief to file
    const briefPath = path.join(this.waterfellRoot, task.brief_path);
    await fs.mkdir(path.dirname(briefPath), { recursive: true });
    await fs.writeFile(
      briefPath,
      `# Task Brief — ${taskId}: ${title}\n\n${brief}`,
      "utf-8",
    );
    console.log(`Wrote task brief to ${task.brief_path}`);

    // Auto-start the agent to work on this task if they don't have a current task
    const agent = state.agents.find((a) => a.name === assignee);
    if (
      agent &&
      agent.status === "active" &&
      agent.current_task_id === taskId
    ) {
      console.log(`Auto-starting agent ${assignee} for task ${taskId}`);

      // Activate the task
      await this.activateTask(taskId, createdBy);

      // Run agent asynchronously with brief in initial message
      const initialMessage = `You have been assigned a new task: ${title} (${taskId})

# Task Brief

${brief}

Begin working on this task.`;

      this.runAgentSession(assignee, initialMessage).catch((err) => {
        console.error(`Failed to auto-start agent ${assignee}: ${err.message}`);
      });
    } else if (
      agent &&
      agent.current_task_id &&
      agent.current_task_id !== taskId
    ) {
      console.log(
        `Task ${taskId} queued for ${assignee} (currently working on ${agent.current_task_id})`,
      );
    }

    return taskId;
  }

  // Transition task to active
  async activateTask(taskId: string, actor: string): Promise<void> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }

    await this.stateManager.updateState((s) => {
      const task = s.tasks.find((t) => t.id === taskId);
      if (!task) {
        throw new Error(`Task ${taskId} not found`);
      }
      if (task.status !== "queued" && task.status !== "blocked") {
        throw new Error(
          `Cannot activate task ${taskId} from status ${task.status}`,
        );
      }
      task.status = "active";

      // Update agent's current task
      const agent = s.agents.find((a) => a.name === task.assignee);
      if (agent) {
        agent.current_task_id = taskId;
      }
    });

    await this.stateManager.logEvent("task_state_changed", actor, {
      task_id: taskId,
      new_status: "active",
    });
  }

  // Mark task as done
  async markTaskComplete(
    taskId: string,
    actor: string,
    completionSummary: string,
  ): Promise<void> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }

    let task: TaskRecord | undefined;
    let taskCreator: string | undefined;

    await this.stateManager.updateState((s) => {
      task = s.tasks.find((t) => t.id === taskId);
      if (!task) {
        throw new Error(`Task ${taskId} not found`);
      }
      if (task.status !== "active") {
        throw new Error(
          `Cannot complete task ${taskId} from status ${task.status}`,
        );
      }
      task.status = "done";
      task.completed_at = new Date().toISOString();
      taskCreator = task.created_by;

      // Clear the agent's current task
      const agent = s.agents.find((a) => a.name === actor);
      if (agent && agent.current_task_id === taskId) {
        agent.current_task_id = "";
      }
    });

    // Check for queued tasks for this agent and start the next one
    const state = await this.stateManager.getState();
    const actorAgent = state.agents.find((a) => a.name === actor);
    if (actorAgent && !actorAgent.current_task_id) {
      // Find next queued task for this agent
      const nextTask = state.tasks.find(
        (t) => t.assignee === actor && t.status === "queued",
      );

      if (nextTask) {
        console.log(
          `Agent ${actor} completed ${taskId}, starting next queued task ${nextTask.id}`,
        );

        // Set as current task and activate
        await this.stateManager.updateState((s) => {
          const agent = s.agents.find((a) => a.name === actor);
          if (agent) {
            agent.current_task_id = nextTask.id;
          }
        });

        await this.activateTask(nextTask.id, "Orchestrator");

        // Load the brief to include in initial message
        const briefPath = path.join(this.waterfellRoot, nextTask.brief_path);
        let brief = "";
        try {
          const briefContent = await fs.readFile(briefPath, "utf-8");
          // Remove the "# Task Brief — " header line if present
          brief = briefContent.replace(/^# Task Brief[^\n]*\n+/, "");
        } catch (error) {
          brief = "(Brief not found)";
        }

        // Start agent on next task
        const initialMessage = `You have been assigned a new task: ${nextTask.title} (${nextTask.id})

# Task Brief

${brief}

Begin working on this task.`;

        this.runAgentSession(actor, initialMessage).catch((err) => {
          console.error(`Failed to auto-start agent ${actor}: ${err.message}`);
        });
      }
    }

    // Save completion summary to task notes
    if (task) {
      const notesPath = path.join(this.waterfellRoot, task.notes_path);
      const completionNote = `
## Completion Summary

**Completed by**: ${actor}
**Completed at**: ${task.completed_at}

${completionSummary}
`;

      try {
        // Append to existing notes or create new file
        await fs.appendFile(notesPath, completionNote, "utf-8");
      } catch (error) {
        // If file doesn't exist, create it with the completion note
        await fs.mkdir(path.dirname(notesPath), { recursive: true });
        await fs.writeFile(notesPath, completionNote, "utf-8");
      }
    }

    await this.stateManager.logEvent("task_state_changed", actor, {
      task_id: taskId,
      new_status: "done",
    });

    console.log(`Task ${taskId} marked as done by ${actor}`);

    // Auto-notify the Manager (task creator) about completion
    if (task && taskCreator && taskCreator !== actor) {
      const notificationMessage = `Task ${taskId} («${task.title}») has been completed.\n\n${completionSummary}`;
      await this.tell(actor, taskCreator, notificationMessage, undefined);
      console.log(`Sent completion notification to ${taskCreator}`);
    }
  }

  // Accept task (Manager or Big Boss only)
  async acceptTask(taskId: string, actor: string): Promise<void> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }

    await this.stateManager.updateState((s) => {
      const task = s.tasks.find((t) => t.id === taskId);
      if (!task) {
        throw new Error(`Task ${taskId} not found`);
      }
      if (task.status !== "done") {
        throw new Error(
          `Cannot accept task ${taskId} from status ${task.status}`,
        );
      }
      task.status = "accepted";
      task.accepted_at = new Date().toISOString();
    });

    await this.stateManager.logEvent("task_state_changed", actor, {
      task_id: taskId,
      new_status: "accepted",
    });

    console.log(`Task ${taskId} accepted by ${actor}`);
  }

  // Block task
  async blockTask(
    taskId: string,
    actor: string,
    reason: string,
  ): Promise<void> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }

    await this.stateManager.updateState((s) => {
      const task = s.tasks.find((t) => t.id === taskId);
      if (!task) {
        throw new Error(`Task ${taskId} not found`);
      }
      if (task.status !== "active") {
        throw new Error(
          `Cannot block task ${taskId} from status ${task.status}`,
        );
      }
      task.status = "blocked";
    });

    await this.stateManager.logEvent("task_state_changed", actor, {
      task_id: taskId,
      new_status: "blocked",
      reason,
    });

    console.log(`Task ${taskId} blocked by ${actor}: ${reason}`);
  }

  // Declare phase contract (Manager only)
  async declarePhaseContract(phase: string, actor: string): Promise<void> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }

    await this.stateManager.updateState((s) => {
      const contract = s.phase_contracts.find((pc) => pc.phase === phase);
      if (!contract) {
        throw new Error(`Phase ${phase} not found`);
      }
      if (contract.status !== "not_started") {
        throw new Error(`Phase ${phase} already declared`);
      }
      contract.status = "active";
      contract.declared_by = actor;
      contract.declared_at = new Date().toISOString();
    });

    await this.stateManager.logEvent("phase_contract_declared", actor, {
      phase,
    });

    console.log(`Phase contract declared for ${phase} by ${actor}`);
  }

  // Complete phase (Manager only)
  async completePhase(phase: string, actor: string): Promise<void> {
    if (!this.stateManager || !this.phases) {
      throw new Error("Orchestrator not initialized");
    }

    const state = await this.stateManager.getState();
    const contract = state.phase_contracts.find((pc) => pc.phase === phase);
    if (!contract) {
      throw new Error(`Phase ${phase} not found`);
    }
    if (contract.status !== "active") {
      throw new Error(
        `Cannot complete phase ${phase} with status ${contract.status}`,
      );
    }

    // Find next phase
    const currentPhaseDef = this.phases.phases.find((p) => p.id === phase);
    if (!currentPhaseDef) {
      throw new Error(`Phase definition for ${phase} not found`);
    }

    const nextPhaseDef = this.phases.phases.find(
      (p) => p.order === currentPhaseDef.order + 1,
    );

    await this.stateManager.updateState((s) => {
      contract.status = "complete";
      if (nextPhaseDef) {
        s.current_phase = nextPhaseDef.id;
        s.phase_entered_at = new Date().toISOString();
      }
    });

    await this.stateManager.logEvent("phase_completed", actor, {
      phase,
      next_phase: nextPhaseDef?.id || "none",
    });

    console.log(`Phase ${phase} completed by ${actor}`);
  }

  // Skip phase (Manager only)
  async skipPhase(phase: string, actor: string, reason: string): Promise<void> {
    if (!this.stateManager || !this.phases) {
      throw new Error("Orchestrator not initialized");
    }

    const state = await this.stateManager.getState();
    const contract = state.phase_contracts.find((pc) => pc.phase === phase);
    if (!contract) {
      throw new Error(`Phase ${phase} not found`);
    }

    // Find next phase
    const currentPhaseDef = this.phases.phases.find((p) => p.id === phase);
    if (!currentPhaseDef) {
      throw new Error(`Phase definition for ${phase} not found`);
    }

    const nextPhaseDef = this.phases.phases.find(
      (p) => p.order === currentPhaseDef.order + 1,
    );

    await this.stateManager.updateState((s) => {
      contract.status = "skipped";
      if (nextPhaseDef) {
        s.current_phase = nextPhaseDef.id;
        s.phase_entered_at = new Date().toISOString();
      }
    });

    await this.stateManager.logEvent("phase_skipped", actor, {
      phase,
      reason,
      next_phase: nextPhaseDef?.id || "none",
    });

    console.log(`Phase ${phase} skipped by ${actor}: ${reason}`);
  }

  // Increment agent day
  async incrementAgentDay(agentName: string): Promise<void> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }

    await this.stateManager.updateState((s) => {
      const agent = s.agents.find((a) => a.name === agentName);
      if (!agent) {
        throw new Error(`Agent ${agentName} not found`);
      }
      agent.day += 1;
      agent.day_status = "ok";
    });

    await this.stateManager.logEvent("day_ended", agentName, {
      agent_name: agentName,
      new_day: (await this.stateManager.getState()).agents.find(
        (a) => a.name === agentName,
      )!.day,
    });

    console.log(`Agent ${agentName} day incremented`);
  }

  // Retire agent
  async retireAgent(agentName: string, actor: string): Promise<void> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }

    await this.stateManager.updateState((s) => {
      const agent = s.agents.find((a) => a.name === agentName);
      if (!agent) {
        throw new Error(`Agent ${agentName} not found`);
      }
      agent.status = "inactive";
    });

    await this.stateManager.logEvent("agent_retired", actor, {
      agent_name: agentName,
    });

    console.log(`Agent ${agentName} retired by ${actor}`);
  }

  // Ask another agent or Big Boss
  async ask(fromAgent: string, to: string, question: string): Promise<string> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }

    const state = await this.stateManager.getState();

    // Verify from agent exists
    const agent = state.agents.find((a) => a.name === fromAgent);
    if (!agent) {
      throw new Error(`Agent ${fromAgent} not found`);
    }

    // Generate message ID
    const messageId = this.generateMessageId(state);
    const now = new Date().toISOString();

    // Create message record
    await this.stateManager.updateState((s) => {
      if (!s.messages) {
        s.messages = [];
      }

      s.messages.push({
        id: messageId,
        from: fromAgent,
        to,
        type: "ask",
        message_path: `projects/${s.project_id}/messages/${messageId}.md`,
        created_at: now,
        status: "pending",
      });

      // Set agent to waiting
      const waitingAgent = s.agents.find((a) => a.name === fromAgent);
      if (waitingAgent) {
        waitingAgent.waiting_for_message_id = messageId;
      }
    });

    // Write message content to file
    const messagePath = path.join(
      this.waterfellRoot,
      "projects",
      state.project_id,
      "messages",
      `${messageId}.md`,
    );
    await fs.mkdir(path.dirname(messagePath), { recursive: true });
    await fs.writeFile(
      messagePath,
      `# Message ${messageId}\n\nFrom: ${fromAgent}\nTo: ${to}\nType: ask\n\n${question}\n`,
    );

    await this.stateManager.logEvent("message_sent", fromAgent, {
      message_id: messageId,
      to,
      type: "ask",
    });

    console.log(`Ask sent from ${fromAgent} to ${to}: ${messageId}`);
    return messageId;
  }

  // Tell another agent or Big Boss
  async tell(
    fromAgent: string,
    to: string,
    message: string,
    inReplyTo?: string,
  ): Promise<string> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }

    const state = await this.stateManager.getState();

    // Verify from agent exists (or is BigBoss)
    if (fromAgent !== "BigBoss") {
      const agent = state.agents.find((a) => a.name === fromAgent);
      if (!agent) {
        throw new Error(`Agent ${fromAgent} not found`);
      }
    }

    // Generate message ID
    const messageId = this.generateMessageId(state);
    const now = new Date().toISOString();

    // Create message record
    await this.stateManager.updateState((s) => {
      if (!s.messages) {
        s.messages = [];
      }

      s.messages.push({
        id: messageId,
        from: fromAgent,
        to,
        type: "tell",
        message_path: `projects/${s.project_id}/messages/${messageId}.md`,
        created_at: now,
        status: "delivered",
        in_reply_to: inReplyTo,
      });

      // If this is a reply to an ask, mark that ask as answered
      if (inReplyTo) {
        const originalAsk = s.messages?.find((m) => m.id === inReplyTo);
        if (originalAsk && originalAsk.type === "ask") {
          originalAsk.status = "answered";
        }

        // Clear waiting status on the agent who asked
        const waitingAgent = s.agents.find(
          (a) => a.waiting_for_message_id === inReplyTo,
        );
        if (waitingAgent) {
          waitingAgent.waiting_for_message_id = "";
        }
      }
    });

    // Write message content to file
    const messagePath = path.join(
      this.waterfellRoot,
      "projects",
      state.project_id,
      "messages",
      `${messageId}.md`,
    );
    await fs.mkdir(path.dirname(messagePath), { recursive: true });
    await fs.writeFile(
      messagePath,
      `# Message ${messageId}\n\nFrom: ${fromAgent}\nTo: ${to}\nType: tell${inReplyTo ? `\nIn reply to: ${inReplyTo}` : ""}\n\n${message}\n`,
    );

    await this.stateManager.logEvent(
      inReplyTo ? "message_replied" : "message_sent",
      fromAgent,
      {
        message_id: messageId,
        to,
        type: "tell",
        in_reply_to: inReplyTo,
      },
    );

    console.log(
      `Tell sent from ${fromAgent} to ${to}: ${messageId}${inReplyTo ? ` (reply to ${inReplyTo})` : ""}`,
    );

    // Auto-start the recipient agent if they're active and not waiting
    // Managers can be started without a task (for coordination)
    // Other agents need an active task
    const recipientAgent = state.agents.find((a) => a.name === to);
    if (
      recipientAgent &&
      recipientAgent.status === "active" &&
      !recipientAgent.waiting_for_message_id &&
      (recipientAgent.role === "manager" || recipientAgent.current_task_id)
    ) {
      console.log(`Auto-starting agent ${to} to deliver message ${messageId}`);
      // Run agent asynchronously to deliver the message
      this.runAgentSession(
        to,
        `You have received a message from ${fromAgent}. Check your [Pending Messages] section.`,
      ).catch((err) => {
        console.error(`Failed to auto-start agent ${to}:`, err);
      });
    }

    return messageId;
  }

  // Helper: allocate unique agent name
  private allocateName(
    role: { id: string; names: string[] },
    state: ProjectState,
  ): string {
    const usedNames = new Map<string, number>();

    for (const agent of state.agents) {
      if (agent.role === role.id) {
        const match = agent.name.match(/^(.+)#(\d+)$/);
        if (match) {
          const [, name, numStr] = match;
          const num = parseInt(numStr, 10);
          const current = usedNames.get(name) || 0;
          usedNames.set(name, Math.max(current, num));
        }
      }
    }

    for (const name of role.names) {
      const highestNum = usedNames.get(name) || 0;
      return `${name}#${highestNum + 1}`;
    }

    throw new Error(`No available names for role ${role.id}`);
  }

  // Helper: generate task ID
  private generateTaskId(state: ProjectState): string {
    const existingTasks = state.tasks.length;
    const nextNum = existingTasks;
    return `T-${String(nextNum).padStart(4, "0")}`;
  }

  // Helper: generate message ID
  private generateMessageId(state: ProjectState): string {
    const existingMessages = state.messages?.length || 0;
    const nextNum = existingMessages;
    return `M-${String(nextNum).padStart(4, "0")}`;
  }

  // Get list of active agents
  async getActiveAgents(): Promise<AgentRecord[]> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }
    const state = await this.stateManager.getState();
    return state.agents.filter((a) => a.status === "active");
  }

  // Get list of tasks
  async getTasks(filter?: {
    status?: TaskStatus;
    assignee?: string;
  }): Promise<TaskRecord[]> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }
    const state = await this.stateManager.getState();
    let tasks = state.tasks;

    if (filter?.status) {
      tasks = tasks.filter((t) => t.status === filter.status);
    }
    if (filter?.assignee) {
      tasks = tasks.filter((t) => t.assignee === filter.assignee);
    }

    return tasks;
  }

  // Get tool policy config
  getToolPolicy(): ToolPolicyConfig | null {
    return this.toolPolicy;
  }

  // Run an agent session (for auto-starting Manager or manual agent execution)
  async runAgentSession(
    agentName: string,
    initialMessage: string,
    onTranscriptUpdate?: any,
  ): Promise<string> {
    if (!this.stateManager || !this.toolPolicy) {
      throw new Error("Orchestrator not fully initialized");
    }

    const state = await this.stateManager.getState();
    const agent = state.agents.find((a) => a.name === agentName);
    if (!agent) {
      throw new Error(`Agent ${agentName} not found`);
    }

    // Generate agent context
    const agentContext = await this.generateAgentContext(agentName);

    // Create coordination tools
    const coordinationTools = createCoordinationTools({
      orchestrator: this,
      projectId: state.project_id,
      agentName: agentName,
    });

    // Filter tools by policy
    const { getAllowedTools } = await import("./tool-filter.js");
    const allowedToolNames = getAllowedTools({
      role: agent.role,
      phase: state.current_phase,
      toolPolicy: this.toolPolicy,
    });
    console.log(
      `Agent ${agentName} (${agent.role}) allowed tools:`,
      allowedToolNames.join(", "),
    );

    const filteredCoordinationTools = filterToolsByPolicy(coordinationTools, {
      role: agent.role,
      phase: state.current_phase,
      toolPolicy: this.toolPolicy,
    });

    // Run agent session using agentic-loop wrapper
    const result = await runWaterfellAgentSession({
      agentName: agentName,
      agentContext,
      initialMessage,
      coordinationTools: filteredCoordinationTools,
      allowedTools: allowedToolNames,
      projectId: state.project_id,
      agentDay: agent.day,
      maxTurns: 50,
      onTranscriptUpdate,
    });

    return result.finalOutput;
  }
}
