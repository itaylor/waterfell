// Phase executor - runs hiring sessions and team execution for each phase
//
// This is the core orchestration layer that:
// 1. Runs a hiring session (agentic-loop) where the manager writes phase artifacts and hires team
// 2. Runs team execution (agentic-team) where the manager assigns tasks and the team works
// 3. Persists all state changes to Waterfell's state.toml format
// 4. Handles BigBoss blocked agents
// 5. Auto-transitions to the next phase on goal completion

import { runAgentSession } from "@itaylor/agentic-loop";
import type { ModelConfig } from "@itaylor/agentic-loop";
import { createAgentTeam } from "@itaylor/agentic-team";
import type {
  AgentTeam,
  AgentTeamState,
  Task as TeamTask,
  TeamMessage,
  TeamMember,
} from "@itaylor/agentic-team";
import type { Tool } from "ai";
import { z } from "zod";

import { StateManager } from "./state-manager.js";
import { AgentContextAssembler } from "./agent-context.js";
import { TranscriptManager } from "./transcript-manager.js";
import { getAllowedTools, filterTools } from "./tool-filter.js";
import {
  teamTaskToWaterfallTask,
  teamMessageToWaterfallMessage,
  persistTaskBrief,
  persistTaskCompletion,
  persistTeamMessage,
  persistConversationHistory,
  createTaskIdGenerator,
  createMessageIdGenerator,
  reconstructTeamState,
} from "./state-bridge.js";
import type {
  ProjectState,
  AgentRecord,
  WorkspaceConfig,
  RolesConfig,
  PhasesConfig,
  ToolPolicyConfig,
  RoleDefinition,
} from "./types.js";
import { isBigBoss } from "./types.js";

// ─── Public types ────────────────────────────────────────────────────────────

export interface PhaseExecutorConfig {
  waterfellRoot: string;
  projectId: string;
  stateManager: StateManager;
  workspace: WorkspaceConfig;
  roles: RolesConfig;
  phases: PhasesConfig;
  toolPolicy: ToolPolicyConfig;
  modelConfig: ModelConfig;
  agentContextAssembler: AgentContextAssembler;
  /** MCP domain tools shared across all agents (file ops, search, etc.) */
  domainTools: Record<string, Tool>;
  /** Called when an agent asks BigBoss a question (team is paused) */
  onBigBossQuestion?: (info: BigBossQuestion) => void;
  /** Called on transcript updates for UI streaming */
  onTranscriptUpdate?: (metadata: any) => void;
  /** Logger */
  logger?: Logger;
}

export interface BigBossQuestion {
  agentId: string;
  messageId: string;
  question: string;
}

export interface PhaseResult {
  /** Whether the phase goal was completed */
  complete: boolean;
  /** Agents blocked on external input (BigBoss) */
  blockedAgents: BigBossQuestion[];
  /** The active AgentTeam instance (for delivering replies and resuming) */
  team?: AgentTeam;
  /** Total iterations the team ran */
  iterations: number;
  /** Agents taken offline during the run (repeated failures or turn cap) */
  parkedAgents: string[];
  /** Whether the run ended because the team was stopped */
  stopped: boolean;
  /** The phase that was executed */
  phase: string;
  /** Whether we auto-transitioned to the next phase */
  transitioned: boolean;
  /** The next phase (if transitioned) */
  nextPhase?: string;
}

interface Logger {
  error: (message: string, ...args: any[]) => void;
  info: (message: string, ...args: any[]) => void;
  trace: (message: string, ...args: any[]) => void;
}

const defaultLogger: Logger = {
  error: (msg, ...args) => console.error(`[phase-executor] ${msg}`, ...args),
  info: (msg, ...args) => console.info(`[phase-executor] ${msg}`, ...args),
  trace: (msg, ...args) => console.debug(`[phase-executor] ${msg}`, ...args),
};

// ─── Main entry point ────────────────────────────────────────────────────────

/**
 * Execute a phase from start to finish:
 * 1. Run hiring session (manager writes artifacts + hires team)
 * 2. Run team execution (manager assigns tasks, team works)
 * 3. On goal complete, transition to next phase
 *
 * Returns when goal is complete or team is blocked on BigBoss input.
 */
export async function executePhase(
  config: PhaseExecutorConfig,
): Promise<PhaseResult> {
  const logger = config.logger || defaultLogger;
  const state = await config.stateManager.getState();
  const phase = state.current_phase;

  logger.info(`Starting phase execution: ${phase}`);

  // Step 1: Run hiring session
  logger.info("Step 1: Running hiring session...");
  await runHiringSession(config, state, phase);

  // Reload state after hiring session (agents were added)
  const stateAfterHiring = await config.stateManager.loadState();

  // Step 2: Run team execution
  logger.info("Step 2: Running team execution...");
  const teamResult = await runTeamExecution(config, stateAfterHiring, phase);

  // Step 3: Handle result
  if (teamResult.complete) {
    logger.info(`Phase ${phase} goal complete. Transitioning...`);
    const nextPhase = await transitionToNextPhase(config, phase);
    return {
      complete: true,
      blockedAgents: [],
      team: teamResult.team,
      iterations: teamResult.iterations,
      parkedAgents: teamResult.parkedAgents,
      stopped: teamResult.stopped,
      phase,
      transitioned: !!nextPhase,
      nextPhase,
    };
  }

  logIncompleteRun(logger, phase, teamResult);
  return {
    complete: false,
    blockedAgents: teamResult.blockedAgents,
    team: teamResult.team,
    iterations: teamResult.iterations,
    parkedAgents: teamResult.parkedAgents,
    stopped: teamResult.stopped,
    phase,
    transitioned: false,
  };
}

/**
 * Resume a phase after BigBoss replies have been delivered.
 * Call team.deliverMessageReply() first, then call this.
 */
export async function resumePhaseExecution(
  config: PhaseExecutorConfig,
  team: AgentTeam,
): Promise<PhaseResult> {
  const logger = config.logger || defaultLogger;
  const state = await config.stateManager.getState();
  const phase = state.current_phase;

  logger.info(`Resuming phase execution: ${phase}`);

  const result = await team.run();

  if (result.complete) {
    logger.info(`Phase ${phase} goal complete after resume. Transitioning...`);
    const nextPhase = await transitionToNextPhase(config, phase);
    return {
      complete: true,
      blockedAgents: [],
      team,
      iterations: result.iterations,
      parkedAgents: result.parkedAgents,
      stopped: result.stopped,
      phase,
      transitioned: !!nextPhase,
      nextPhase,
    };
  }

  const blockedQuestions = await extractBigBossQuestions(config, result);
  const incomplete = {
    complete: false,
    blockedAgents: blockedQuestions,
    team,
    iterations: result.iterations,
    parkedAgents: result.parkedAgents,
    stopped: result.stopped,
  };
  logIncompleteRun(logger, phase, incomplete);
  return {
    ...incomplete,
    phase,
    transitioned: false,
  };
}

/**
 * Run a full project from its current phase through all remaining phases.
 * Returns when all phases are complete or a phase is blocked on BigBoss.
 */
export async function runProject(
  config: PhaseExecutorConfig,
): Promise<PhaseResult> {
  const logger = config.logger || defaultLogger;
  let state = await config.stateManager.getState();

  logger.info(
    `Running project ${config.projectId} from phase: ${state.current_phase}`,
  );

  while (true) {
    const result = await executePhase(config);

    if (!result.complete) {
      // Blocked on BigBoss — return to caller
      return result;
    }

    if (!result.transitioned) {
      // No more phases — project complete
      logger.info("All phases complete!");
      return result;
    }

    // Reload state for next phase
    state = await config.stateManager.loadState();
    logger.info(`Continuing to next phase: ${state.current_phase}`);
  }
}

// ─── Hiring session ──────────────────────────────────────────────────────────

/**
 * Run the hiring session for a phase.
 * The manager reviews the phase, writes artifacts (charter, contract), and hires team members.
 */
async function runHiringSession(
  config: PhaseExecutorConfig,
  state: ProjectState,
  phase: string,
): Promise<void> {
  const logger = config.logger || defaultLogger;

  // Find the manager agent
  const manager = state.agents.find(
    (a) => a.role === "manager" && a.status === "active",
  );
  if (!manager) {
    throw new Error("No active manager agent found");
  }

  // Build the manager's system prompt for hiring
  const hiringPrompt = await buildHiringPrompt(config, state, manager, phase);

  // Create hiring-specific tools
  const hiringTools = createHiringTools(config, state);

  // Filter domain tools by policy for the manager
  const allowedToolNames = getAllowedTools({
    role: "manager",
    phase,
    toolPolicy: config.toolPolicy,
  });
  const filteredDomainTools = filterTools(
    config.domainTools,
    allowedToolNames,
  ) as Record<string, Tool>;

  // Merge domain tools + hiring tools
  const allTools: Record<string, Tool> = {
    ...filteredDomainTools,
    ...hiringTools,
  };

  logger.info(`Hiring session tools: ${Object.keys(allTools).join(", ")}`);

  // Initialize transcript for this hiring session
  const transcript = new TranscriptManager(
    config.projectId,
    manager.name,
    manager.day,
    config.onTranscriptUpdate,
  );
  await transcript.initialize();

  // Run the hiring session as a single agentic-loop call
  const result = await runAgentSession(config.modelConfig, {
    systemPrompt: hiringPrompt,
    tools: allTools as any,
    initialMessage: buildHiringInitialMessage(state, phase),
    maxTurns: 30,
    callbacks: {
      onAssistantMessage: async (
        _sessionId: string,
        text: string,
        turn: number,
      ) => {
        await transcript.addEntry("assistant_text", text, { turn });
      },
      onToolCall: async (_sessionId: string, info: any) => {
        logger.trace(`  Hiring tool call: ${info.toolName}`);
        const content = `# Tool Call: ${info.toolName}\n\n\`\`\`json\n${JSON.stringify(info.args, null, 2)}\n\`\`\``;
        await transcript.addEntry("tool_call", content, {
          turn: info.turn,
          tool_name: info.toolName,
        });
      },
      onToolResult: async (_sessionId: string, info: any) => {
        const content = `# Tool Result: ${info.toolName}\n\n\`\`\`json\n${JSON.stringify(info.result, null, 2)}\n\`\`\``;
        await transcript.addEntry("tool_result", content, {
          turn: info.turn,
          tool_name: info.toolName,
        });
      },
      onComplete: async () => {
        await transcript.complete();
      },
    },
  });

  logger.info(
    `Hiring session complete: ${result.totalTurns} turns, reason: ${result.completionReason}`,
  );
  if (result.completionReason === "error") {
    throw new Error(
      `Hiring session for phase ${phase} failed: ${result.error instanceof Error ? result.error.message : String(result.error)}`,
      { cause: result.error },
    );
  }

  // Declare the phase contract as active (the manager wrote it during the hiring session)
  const currentState = await config.stateManager.getState();
  const contract = currentState.phase_contracts.find(
    (pc) => pc.phase === phase,
  );
  if (contract && contract.status === "not_started") {
    await config.stateManager.updateState((s) => {
      const c = s.phase_contracts.find((pc) => pc.phase === phase);
      if (c) {
        c.status = "active";
        c.declared_by = manager.name;
        c.declared_at = new Date().toISOString();
      }
    });
    await config.stateManager.logEvent(
      "phase_contract_declared",
      manager.name,
      { phase },
    );
  }

  // Increment manager's day after hiring session
  await config.stateManager.updateState((s) => {
    const mgr = s.agents.find((a) => a.name === manager.name);
    if (mgr) {
      mgr.day += 1;
    }
  });
}

// ─── Team execution ──────────────────────────────────────────────────────────

interface TeamExecutionResult {
  complete: boolean;
  blockedAgents: BigBossQuestion[];
  team: AgentTeam;
  iterations: number;
  parkedAgents: string[];
  stopped: boolean;
}

/**
 * Run team execution for a phase using agentic-team.
 */
async function runTeamExecution(
  config: PhaseExecutorConfig,
  state: ProjectState,
  phase: string,
): Promise<TeamExecutionResult> {
  const logger = config.logger || defaultLogger;

  // Find manager
  const manager = state.agents.find(
    (a) => a.role === "manager" && a.status === "active",
  );
  if (!manager) {
    throw new Error("No active manager agent found");
  }

  // Find hired team members (non-manager active agents)
  const teamAgents = state.agents.filter(
    (a) => a.role !== "manager" && a.status === "active",
  );

  logger.info(
    `Team for ${phase}: manager=${manager.name}, members=[${teamAgents.map((a) => `${a.name}(${a.role})`).join(", ")}]`,
  );

  // Build system prompts for all agents
  const managerPrompt = await config.agentContextAssembler.assembleContext(
    state,
    manager,
    config.workspace,
    config.roles,
    config.phases,
    config.toolPolicy,
  );

  // Build team member configs
  const teamMembers: TeamMember[] = (await Promise.all(
    teamAgents.map(async (agent) => {
      const prompt = await config.agentContextAssembler.assembleContext(
        state,
        agent,
        config.workspace,
        config.roles,
        config.phases,
        config.toolPolicy,
      );

      // Filter domain tools by policy for this agent's role
      const allowed = getAllowedTools({
        role: agent.role,
        phase,
        toolPolicy: config.toolPolicy,
      });
      const agentDomainTools = filterTools(
        config.domainTools,
        allowed,
      ) as Record<string, Tool>;

      return {
        id: agent.name,
        role: agent.role,
        systemPrompt: prompt,
        tools: agentDomainTools,
      };
    }),
  )) as any as TeamMember[];

  // Filter domain tools for manager
  const managerAllowed = getAllowedTools({
    role: "manager",
    phase,
    toolPolicy: config.toolPolicy,
  });
  const managerDomainTools = filterTools(
    config.domainTools,
    managerAllowed,
  ) as Record<string, Tool>;

  // Create ID generators that continue from Waterfell's counters
  const generateTaskId = createTaskIdGenerator(state);
  const generateMessageId = createMessageIdGenerator(state);

  // Try to load existing team state for resumption
  let resumeFrom: AgentTeamState | undefined;
  const existingPhaseTasks = state.tasks.filter((t) => t.phase === phase);
  if (existingPhaseTasks.length > 0) {
    logger.info("Found existing phase tasks, attempting to resume...");
    try {
      resumeFrom = await reconstructTeamState({
        waterfellRoot: config.waterfellRoot,
        projectState: state,
        phase,
      });
    } catch (err) {
      logger.error("Failed to reconstruct team state, starting fresh", err);
    }
  }

  // Create the team
  // Track active TranscriptManagers so we can complete them when agents finish
  const agentTranscripts = new Map<string, TranscriptManager>();

  const team = createAgentTeam({
    teamId: `${config.projectId}-${phase}`,
    goal: buildPhaseGoal(state, phase),
    modelConfig: config.modelConfig,
    manager: {
      id: manager.name,
      role: "manager",
      systemPrompt: managerPrompt,
      tools: managerDomainTools as any,
    },
    team: teamMembers,
    generateTaskId,
    generateMessageId,
    resumeFrom,
    maxTurnsPerSession: 50,
    logger,
    sessionCallbacksFactory: async (agentId: string) => {
      const agent = state.agents.find((a) => a.name === agentId);
      const transcript = new TranscriptManager(
        config.projectId,
        agentId,
        agent?.day || 1,
        config.onTranscriptUpdate,
      );
      await transcript.initialize();
      agentTranscripts.set(agentId, transcript);

      return {
        onAssistantMessage: async (
          _sessionId: string,
          text: string,
          turn: number,
        ) => {
          await transcript.addEntry("assistant_text", text, { turn });
        },
        onToolCall: async (_sessionId: string, info: any) => {
          const content = `# Tool Call: ${info.toolName}\n\n\`\`\`json\n${JSON.stringify(info.args, null, 2)}\n\`\`\``;
          await transcript.addEntry("tool_call", content, {
            turn: info.turn,
            tool_name: info.toolName,
          });
        },
        onToolResult: async (_sessionId: string, info: any) => {
          const content = `# Tool Result: ${info.toolName}\n\n\`\`\`json\n${JSON.stringify(info.result, null, 2)}\n\`\`\``;
          await transcript.addEntry("tool_result", content, {
            turn: info.turn,
            tool_name: info.toolName,
          });
        },
        onError: async (_sessionId: string, info: any) => {
          console.error(`  Error in ${info.phase}:`, info.error);
          const errorContent = `**Error in ${info.phase}:** ${info.error.message}`;
          await transcript.addEntry("error", errorContent, {
            turn: info.turn,
          });
        },
        onComplete: async () => {
          await transcript.complete();
        },
      };
    },
    callbacks: {
      onTaskCreated: async (task: TeamTask) => {
        logger.info(`Task created: ${task.id} — ${task.title}`);

        // Persist task brief as markdown
        await persistTaskBrief(config.waterfellRoot, config.projectId, task);

        // Add task to Waterfell state
        const waterfallTask = teamTaskToWaterfallTask(
          task,
          phase,
          config.projectId,
          getScopeReposForAgent(state, task.assignee),
        );
        await config.stateManager.updateState((s) => {
          s.tasks.push(waterfallTask);
          // Update assignee's current task if this is their first active task
          const agent = s.agents.find((a) => a.name === task.assignee);
          if (agent && !agent.current_task_id && task.status === "active") {
            agent.current_task_id = task.id;
          }
        });

        await config.stateManager.logEvent("task_created", task.createdBy, {
          task_id: task.id,
          title: task.title,
          assignee: task.assignee,
        });
      },

      onTaskActivated: async (task: TeamTask) => {
        logger.info(`Task activated: ${task.id}`);

        await config.stateManager.updateState((s) => {
          const t = s.tasks.find((wt) => wt.id === task.id);
          if (t) {
            t.status = "active";
          }
          const agent = s.agents.find((a) => a.name === task.assignee);
          if (agent) {
            agent.current_task_id = task.id;
          }
        });

        await config.stateManager.logEvent(
          "task_state_changed",
          "Orchestrator",
          {
            task_id: task.id,
            new_status: "active",
          },
        );
      },

      onTaskCompleted: async (task: TeamTask) => {
        logger.info(`Task completed: ${task.id} by ${task.assignee}`);

        // Persist completion summary
        await persistTaskCompletion(
          config.waterfellRoot,
          config.projectId,
          task,
        );

        await config.stateManager.updateState((s) => {
          const t = s.tasks.find((wt) => wt.id === task.id);
          if (t) {
            t.status = "done";
            t.completed_at = task.completedAt;
          }
          const agent = s.agents.find((a) => a.name === task.assignee);
          if (agent) {
            agent.current_task_id = "";
          }
        });

        await config.stateManager.logEvent(
          "task_state_changed",
          task.assignee,
          {
            task_id: task.id,
            new_status: "done",
          },
        );
      },

      onMessageSent: async (message: TeamMessage) => {
        logger.trace(
          `Message ${message.id}: ${message.from} → ${message.to} (${message.type})`,
        );

        // Persist message as markdown
        await persistTeamMessage(
          config.waterfellRoot,
          config.projectId,
          message,
        );

        // Add to Waterfell state
        const waterfallMsg = teamMessageToWaterfallMessage(
          message,
          config.projectId,
        );
        await config.stateManager.updateState((s) => {
          if (!s.messages) {
            s.messages = [];
          }
          s.messages.push(waterfallMsg);
        });

        await config.stateManager.logEvent("message_sent", message.from, {
          message_id: message.id,
          to: message.to,
          type: message.type,
        });
      },

      onMessageDelivered: async (message: TeamMessage) => {
        await config.stateManager.updateState((s) => {
          const m = s.messages?.find((wm) => wm.id === message.id);
          if (m) {
            m.status = "delivered";
          }
        });
      },

      onAgentBlocked: async (agentId: string, messageId: string) => {
        logger.info(`Agent ${agentId} blocked on message ${messageId}`);

        await config.stateManager.updateState((s) => {
          const agent = s.agents.find((a) => a.name === agentId);
          if (agent) {
            agent.waiting_for_message_id = messageId;
          }
        });
      },

      onAgentUnblocked: async (agentId: string) => {
        logger.info(`Agent ${agentId} unblocked`);

        await config.stateManager.updateState((s) => {
          const agent = s.agents.find((a) => a.name === agentId);
          if (agent) {
            agent.waiting_for_message_id = "";
          }
        });
      },

      onGoalComplete: async (summary: string) => {
        logger.info(`Phase goal complete: ${summary}`);
      },

      onStateChange: async (teamState: AgentTeamState) => {
        // Persist conversation histories for all agents
        for (const [agentName, agentState] of teamState.agentStates) {
          if (agentState.conversationHistory.length > 0) {
            await persistConversationHistory(
              config.waterfellRoot,
              config.projectId,
              agentName,
              phase,
              agentState.conversationHistory,
            );
          }
        }
      },
    },
  });

  // Run the team
  const result = await team.run();

  // Extract BigBoss questions from blocked agents
  const blockedQuestions = await extractBigBossQuestions(config, result);

  // Notify UI about BigBoss questions
  for (const question of blockedQuestions) {
    config.onBigBossQuestion?.(question);
  }

  return {
    complete: result.complete,
    blockedAgents: blockedQuestions,
    team,
    iterations: result.iterations,
    parkedAgents: result.parkedAgents,
    stopped: result.stopped,
  };
}

// ─── Hiring tools ────────────────────────────────────────────────────────────

/**
 * Create the tools available during a hiring session.
 * Just hire_team_member — coordination tools are not needed since it's a single-agent session.
 */
function createHiringTools(
  config: PhaseExecutorConfig,
  _state: ProjectState,
): Record<string, Tool> {
  const hireTeamMemberParams = z.object({
    role: z.string().describe("Role ID (e.g. 'engineer', 'architect')"),
    scopeRepos: z
      .array(z.string())
      .describe("Repository IDs this agent will work in"),
  });

  return {
    hire_team_member: {
      description:
        "Hire a new team member with a specific role. The team member will be available for task assignment during team execution.",
      inputSchema: hireTeamMemberParams,
      execute: async (args: z.infer<typeof hireTeamMemberParams>) => {
        const { role, scopeRepos } = args;

        // Validate role exists
        const roleDef = config.roles.roles.find((r) => r.id === role);
        if (!roleDef) {
          const validRoles = config.roles.roles.map((r) => r.id).join(", ");
          return `ERROR: Unknown role "${role}". Valid roles: ${validRoles}`;
        }

        // Validate repo IDs
        const currentState = await config.stateManager.getState();
        const validRepoIds = currentState.repo_ids;
        const invalidRepos = scopeRepos.filter(
          (r) => !validRepoIds.includes(r),
        );
        if (invalidRepos.length > 0) {
          return `ERROR: Invalid repository IDs: [${invalidRepos.join(", ")}]. Valid repos: [${validRepoIds.join(", ")}]`;
        }

        // Check for duplicate
        const scopeKey = scopeRepos.sort().join(",");
        const existing = currentState.agents.find((a) => {
          if (a.role !== role || a.status !== "active") return false;
          return a.scope_repos.sort().join(",") === scopeKey;
        });
        if (existing) {
          return `ERROR: Already have ${existing.name} with role ${role} for repos [${scopeRepos.join(", ")}]. Use existing agent.`;
        }

        // Allocate name and create agent
        const agentName = allocateName(roleDef, currentState);
        const now = new Date().toISOString();
        const managerName =
          currentState.agents.find(
            (a) => a.role === "manager" && a.status === "active",
          )?.name || "Orchestrator";

        const agent: AgentRecord = {
          name: agentName,
          role,
          status: "active",
          day: 1,
          day_status: "ok",
          scope_repos: scopeRepos,
          current_task_id: "",
          waiting_for_message_id: "",
          instantiated_at: now,
          instantiated_by: managerName,
          log_path: `projects/${config.projectId}/logs/agents/${agentName}`,
          summaries_path: `projects/${config.projectId}/logs/agents/${agentName}/summaries`,
        };

        await config.stateManager.updateState((s) => {
          s.agents.push(agent);
        });

        await config.stateManager.logEvent("agent_instantiated", managerName, {
          agent_name: agentName,
          role,
          scope_repos: scopeRepos,
        });

        return `Team member ${agentName} hired with role ${role} for repos [${scopeRepos.join(", ")}].`;
      },
    } as Tool,
  };
}

// ─── Prompt builders ─────────────────────────────────────────────────────────

async function buildHiringPrompt(
  config: PhaseExecutorConfig,
  state: ProjectState,
  manager: AgentRecord,
  phase: string,
): Promise<string> {
  // Get the full agent context from the assembler (includes memories, imperatives, etc.)
  const baseContext = await config.agentContextAssembler.assembleContext(
    state,
    manager,
    config.workspace,
    config.roles,
    config.phases,
    config.toolPolicy,
  );

  const rolesList = config.roles.roles
    .map((r) => `- ${r.id}: ${r.display_name}`)
    .join("\n");

  const reposList = state.repo_ids
    .map((id) => {
      const repo = config.workspace.repos.find((r) => r.id === id);
      return `- ${id}: ${repo?.display_name || id}`;
    })
    .join("\n");

  const phaseContract = state.phase_contracts.find((pc) => pc.phase === phase);
  const contractPath = phaseContract?.contract_path || "";

  const isFirstPhase = phase === config.phases.phases[0]?.id;

  const hiringInstructions = `
[Hiring Session Instructions]

You are in a HIRING SESSION for the "${phase}" phase. Your job is to prepare this phase and hire the team.

${
  isFirstPhase
    ? `## Step 1: Write Project Foundations
Since this is the first phase, write these documents using create_file:
1. **Project Charter** (${state.project_charter_path}) — Goals, non-goals, constraints, success metrics
2. **Phase Contract** (${contractPath}) — Phase objectives, required evidence, expected roles

`
    : `## Step 1: Write Phase Contract
Write the phase contract using create_file:
- **Phase Contract** (${contractPath}) — Phase objectives, required evidence, expected roles

Review the output from previous phases to inform this contract.

`
}## Step 2: Hire Team Members
Use the hire_team_member tool to hire agents for this phase.

Available roles:
${rolesList}

Available repositories:
${reposList}

Choose roles appropriate for the "${phase}" phase work. Each hire call creates an agent that will be available during team execution.

## Step 3: Complete
When you've written the necessary documents and hired your team, call task_complete with a summary of what you prepared and who you hired.

## Important
- WRITE the documents using create_file, don't just plan them
- Hire agents appropriate for the phase's needs
- Call task_complete when done — this ends the hiring session and starts team execution
`;

  return baseContext + "\n" + hiringInstructions;
}

function buildHiringInitialMessage(state: ProjectState, phase: string): string {
  return `Please prepare the "${phase}" phase. Write the necessary phase documents, then hire the team members you'll need. Call task_complete when the hiring session is done.

Project: ${state.project_name}
Current phase: ${phase}`;
}

function buildPhaseGoal(state: ProjectState, phase: string): string {
  const phaseDescriptions: Record<string, string> = {
    requirements:
      "Complete requirements gathering: research, document requirements, identify constraints and risks. Do NOT implement code.",
    design:
      "Complete design phase: create design documents, API specs, component plans. Do NOT write production code.",
    architecture:
      "Complete architecture phase: define system architecture, infrastructure decisions, testing strategy.",
    execution_planning:
      "Complete execution planning: create detailed task breakdown for implementation, identify dependencies.",
    implementation:
      "Complete implementation: write code, update dependencies, create documentation.",
    test_fix:
      "Complete testing and fixing: run tests, fix bugs, verify functionality, address edge cases.",
    acceptance:
      "Complete acceptance: final review, verify all objectives met, document lessons learned.",
  };

  const description =
    phaseDescriptions[phase] || `Complete the ${phase} phase.`;

  return `${description}\n\nProject: ${state.project_name}`;
}

// ─── Phase transition ────────────────────────────────────────────────────────

async function transitionToNextPhase(
  config: PhaseExecutorConfig,
  currentPhase: string,
): Promise<string | undefined> {
  const currentPhaseDef = config.phases.phases.find(
    (p) => p.id === currentPhase,
  );
  if (!currentPhaseDef) {
    throw new Error(`Phase definition for ${currentPhase} not found`);
  }

  const nextPhaseDef = config.phases.phases.find(
    (p) => p.order === currentPhaseDef.order + 1,
  );

  await config.stateManager.updateState((s) => {
    const contract = s.phase_contracts.find((pc) => pc.phase === currentPhase);
    if (contract) {
      contract.status = "complete";
    }

    if (nextPhaseDef) {
      s.current_phase = nextPhaseDef.id;
      s.phase_entered_at = new Date().toISOString();
    }
  });

  const managerName =
    (await config.stateManager.getState()).agents.find(
      (a) => a.role === "manager" && a.status === "active",
    )?.name || "Orchestrator";

  await config.stateManager.logEvent("phase_completed", managerName, {
    phase: currentPhase,
    next_phase: nextPhaseDef?.id || "none",
  });

  const logger = config.logger || defaultLogger;
  logger.info(
    `Phase ${currentPhase} complete. Next: ${nextPhaseDef?.id || "none (project complete)"}`,
  );

  return nextPhaseDef?.id;
}

// ─── Helper functions ────────────────────────────────────────────────────────

/**
 * Log why a team run ended without completing the phase goal.
 */
function logIncompleteRun(
  logger: Logger,
  phase: string,
  result: {
    blockedAgents: unknown[];
    parkedAgents: string[];
    stopped: boolean;
  },
): void {
  if (result.stopped) {
    logger.info(`Phase ${phase} stopped before its goal was complete`);
  } else if (result.blockedAgents.length > 0) {
    logger.info(
      `Phase ${phase} paused — ${result.blockedAgents.length} agent(s) blocked on BigBoss`,
    );
  } else {
    logger.error(
      `Phase ${phase} made no further progress without completing its goal` +
        (result.parkedAgents.length > 0
          ? ` (agents taken offline: ${result.parkedAgents.join(", ")})`
          : ""),
    );
  }
}

/**
 * Extract BigBoss questions from a team run result.
 */
async function extractBigBossQuestions(
  config: PhaseExecutorConfig,
  result: {
    blockedAgents: Array<{ agentId: string; messageId: string }>;
  },
): Promise<BigBossQuestion[]> {
  const questions: BigBossQuestion[] = [];
  const state = await config.stateManager.getState();

  for (const blocked of result.blockedAgents) {
    const msg = state.messages?.find((m) => m.id === blocked.messageId);
    if (msg && isBigBoss(msg.to)) {
      // Load message content from disk
      let question = "(question not found)";
      try {
        const fs = await import("fs/promises");
        const path = await import("path");
        const fullPath = path.join(config.waterfellRoot, msg.message_path);
        question = await fs.readFile(fullPath, "utf-8");
      } catch {
        // Use message path as fallback
        question = `See ${msg.message_path}`;
      }

      questions.push({
        agentId: blocked.agentId,
        messageId: blocked.messageId,
        question,
      });
    }
  }

  return questions;
}

/**
 * Allocate a unique name for an agent from the role's name pool.
 */
function allocateName(role: RoleDefinition, state: ProjectState): string {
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

/**
 * Get scope repos for an agent by name from project state.
 */
function getScopeReposForAgent(
  state: ProjectState,
  agentName: string,
): string[] {
  const agent = state.agents.find((a) => a.name === agentName);
  return agent?.scope_repos || [];
}
