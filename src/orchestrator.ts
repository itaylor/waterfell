// Core orchestrator - the deterministic state machine at the heart of Waterfell
//
// Refactored to delegate phase execution to phase-executor.
// The orchestrator manages project state, configuration, and coordinates
// the overall project lifecycle. Phase execution (hiring + team work) is
// handled by the phase-executor module.

import * as path from "path";
import * as fs from "fs/promises";
import { ConfigLoader } from "./config-loader.js";
import { StateManager } from "./state-manager.js";
import { ProjectCreator } from "./project-creator.js";
import { AgentContextAssembler } from "./agent-context.js";
import { createMCPTools, type MCPToolSet } from "./mcp-tools.js";
import { getModelConfig } from "./model-config.js";
import {
  executePhase,
  resumePhaseExecution,
  runProject,
  type PhaseExecutorConfig,
  type PhaseResult,
  type BigBossQuestion,
} from "./phase-executor.js";
import type { AgentTeam } from "@itaylor/agentic-team";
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

  // Active MCP tools (shared across agents in a phase)
  private mcpTools: MCPToolSet | null = null;

  // Active team instance (for delivering replies)
  private activeTeam: AgentTeam | null = null;

  // Callbacks for UI notifications
  private onBigBossQuestion?: (info: BigBossQuestion) => void;
  private onTranscriptUpdate?: (metadata: any) => void;
  private onProjectStateUpdate?: (state: ProjectState) => void;

  constructor(waterfellRoot: string) {
    this.waterfellRoot = waterfellRoot;
    this.configLoader = new ConfigLoader(waterfellRoot);
    this.projectCreator = new ProjectCreator(waterfellRoot);
    this.agentContextAssembler = new AgentContextAssembler(waterfellRoot);
  }

  // ─── Initialization ──────────────────────────────────────────────────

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

  /**
   * Set UI notification callbacks
   */
  setCallbacks(callbacks: {
    onBigBossQuestion?: (info: BigBossQuestion) => void;
    onTranscriptUpdate?: (metadata: any) => void;
    onProjectStateUpdate?: (state: ProjectState) => void;
  }): void {
    this.onBigBossQuestion = callbacks.onBigBossQuestion;
    this.onTranscriptUpdate = callbacks.onTranscriptUpdate;
    this.onProjectStateUpdate = callbacks.onProjectStateUpdate;
  }

  // ─── Project lifecycle ───────────────────────────────────────────────

  /**
   * Create a new project (implements bootstrap sequence from spec A.11).
   * Creates project state, repo branches, manager agent.
   */
  async createProject(request: CreateProjectRequest): Promise<string> {
    if (!this.workspace || !this.roles || !this.phases) {
      throw new Error("Orchestrator not initialized");
    }

    const result = await this.projectCreator.createProject(request);
    this.stateManager = result.stateManager;
    this.wireStateManagerOnChange();

    return result.projectId;
  }

  /**
   * Load an existing project by ID.
   */
  async loadProject(projectId: string): Promise<void> {
    const projectRoot = path.join(this.waterfellRoot, "projects", projectId);
    this.stateManager = new StateManager(projectRoot);
    await this.stateManager.loadState();
    this.wireStateManagerOnChange();
    console.log(`Loaded project: ${projectId}`);
  }

  /** Wire the state manager's onChange to push project state updates to the UI */
  private wireStateManagerOnChange(): void {
    if (this.stateManager && this.onProjectStateUpdate) {
      const callback = this.onProjectStateUpdate;
      this.stateManager.setOnChange((state) => callback(state));
    }
  }

  /**
   * Get current project state.
   */
  async getProjectState(): Promise<ProjectState> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }
    return await this.stateManager.getState();
  }

  // ─── Phase execution (delegated to phase-executor) ───────────────────

  /**
   * Execute the current phase of the loaded project.
   * Runs hiring session + team execution. Returns when complete or blocked on BigBoss.
   */
  async executeCurrentPhase(): Promise<PhaseResult> {
    const config = await this.buildPhaseExecutorConfig();

    try {
      const result = await executePhase(config);
      this.activeTeam = result.team || null;
      return result;
    } finally {
      await this.closeMCPTools();
    }
  }

  /**
   * Run the project from the current phase through all remaining phases.
   * Returns when all phases are complete or blocked on BigBoss.
   */
  async runFullProject(): Promise<PhaseResult> {
    const config = await this.buildPhaseExecutorConfig();

    try {
      const result = await runProject(config);
      this.activeTeam = result.team || null;
      return result;
    } finally {
      await this.closeMCPTools();
    }
  }

  /**
   * Deliver a BigBoss reply and resume execution.
   * Call this after a phase execution returns with blocked agents.
   */
  async deliverReplyAndResume(
    messageId: string,
    replyContent: string,
  ): Promise<PhaseResult> {
    if (!this.activeTeam) {
      throw new Error(
        "No active team to deliver reply to. Run executeCurrentPhase first.",
      );
    }

    // Deliver the reply to the blocked agent
    const delivered = await this.activeTeam.deliverMessageReply(
      messageId,
      replyContent,
    );
    if (!delivered) {
      throw new Error(`No pending message with ID ${messageId} to reply to.`);
    }

    // Resume execution
    const config = await this.buildPhaseExecutorConfig();

    try {
      const result = await resumePhaseExecution(config, this.activeTeam);
      this.activeTeam = result.team || null;
      return result;
    } finally {
      await this.closeMCPTools();
    }
  }

  /**
   * Get the active team instance (for direct interaction if needed).
   */
  getActiveTeam(): AgentTeam | null {
    return this.activeTeam;
  }

  // ─── State queries ───────────────────────────────────────────────────

  /**
   * Get list of active agents in the current project.
   */
  async getActiveAgents(): Promise<AgentRecord[]> {
    if (!this.stateManager) {
      throw new Error("No project loaded");
    }
    const state = await this.stateManager.getState();
    return state.agents.filter((a) => a.status === "active");
  }

  /**
   * Get list of tasks, optionally filtered.
   */
  async getTasks(filter?: {
    status?: TaskStatus;
    assignee?: string;
    phase?: string;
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
    if (filter?.phase) {
      tasks = tasks.filter((t) => t.phase === filter.phase);
    }

    return tasks;
  }

  /**
   * Generate agent context (system prompt) for an agent.
   */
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

  /**
   * Get tool policy config.
   */
  getToolPolicy(): ToolPolicyConfig | null {
    return this.toolPolicy;
  }

  /**
   * Get the state manager (for direct state access from API server, etc.)
   */
  getStateManager(): StateManager | null {
    return this.stateManager;
  }

  /**
   * Get the waterfell root directory path.
   */
  getWaterfellRoot(): string {
    return this.waterfellRoot;
  }

  // ─── State mutations (used by API server for direct state ops) ───────

  /**
   * Instantiate a new agent with the given role.
   */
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

    const agentName = this.allocateName(roleDef, state);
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

    // Create log directories
    const logPath = path.join(this.waterfellRoot, agent.log_path);
    const summariesPath = path.join(this.waterfellRoot, agent.summaries_path);
    await fs.mkdir(logPath, { recursive: true });
    await fs.mkdir(summariesPath, { recursive: true });

    console.log(`Instantiated agent: ${agentName} (${roleId})`);
    return agentName;
  }

  /**
   * Complete a phase and transition to the next.
   */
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

    const currentPhaseDef = this.phases.phases.find((p) => p.id === phase);
    if (!currentPhaseDef) {
      throw new Error(`Phase definition for ${phase} not found`);
    }

    const nextPhaseDef = this.phases.phases.find(
      (p) => p.order === currentPhaseDef.order + 1,
    );

    await this.stateManager.updateState((s) => {
      const c = s.phase_contracts.find((pc) => pc.phase === phase);
      if (c) {
        c.status = "complete";
      }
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

  /**
   * Retire an agent.
   */
  async retireAgent(agentName: string): Promise<void> {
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

    await this.stateManager.logEvent("agent_retired", "Orchestrator", {
      agent_name: agentName,
    });

    console.log(`Agent ${agentName} retired`);
  }

  // ─── Private helpers ─────────────────────────────────────────────────

  /**
   * Build the PhaseExecutorConfig from current orchestrator state.
   * Creates MCP tools if not already open.
   */
  private async buildPhaseExecutorConfig(): Promise<PhaseExecutorConfig> {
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

    // Create shared MCP tools for the phase if not already open
    if (!this.mcpTools) {
      console.log("Creating shared MCP tools for phase execution...");
      this.mcpTools = await createMCPTools();
      console.log(
        `MCP tools available: ${Object.keys(this.mcpTools.tools).join(", ")}`,
      );
    }

    const modelConfig = getModelConfig();

    return {
      waterfellRoot: this.waterfellRoot,
      projectId: state.project_id,
      stateManager: this.stateManager,
      workspace: this.workspace,
      roles: this.roles,
      phases: this.phases,
      toolPolicy: this.toolPolicy,
      modelConfig,
      agentContextAssembler: this.agentContextAssembler,
      domainTools: this.mcpTools.tools as any,
      onBigBossQuestion: this.onBigBossQuestion,
      onTranscriptUpdate: this.onTranscriptUpdate,
    };
  }

  /**
   * Release everything the orchestrator holds outside this process: the MCP
   * clients, and with them the agent-mcp child process (which removes its
   * docker_shell container when it exits). Safe to call more than once and
   * while a phase is running (its tool calls then fail).
   */
  async shutdown(): Promise<void> {
    await this.closeMCPTools();
  }

  /**
   * Close MCP tools to release resources.
   */
  private async closeMCPTools(): Promise<void> {
    const tools = this.mcpTools;
    if (tools) {
      // Clear first so a concurrent shutdown doesn't close the clients twice.
      this.mcpTools = null;
      console.log("Closing shared MCP tools...");
      await tools.close();
    }
  }

  /**
   * Allocate a unique name for an agent from the role's name pool.
   */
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
}
