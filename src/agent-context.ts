// Agent context assembler - builds the system prompt for an agent session

import * as fs from "fs/promises";
import * as path from "path";
import {
  ProjectState,
  AgentRecord,
  TaskRecord,
  WorkspaceConfig,
  RolesConfig,
  PhasesConfig,
  ToolPolicyConfig,
} from "./types.js";

export class AgentContextAssembler {
  private waterfellRoot: string;

  constructor(waterfellRoot: string) {
    this.waterfellRoot = waterfellRoot;
  }

  async assembleContext(
    state: ProjectState,
    agent: AgentRecord,
    workspace: WorkspaceConfig,
    roles: RolesConfig,
    _phases: PhasesConfig,
    _toolPolicy: ToolPolicyConfig,
  ): Promise<string> {
    // Find current task (may be null for managers between tasks)
    const task = agent.current_task_id
      ? state.tasks.find((t) => t.id === agent.current_task_id)
      : undefined;

    // 1. Build header
    const header = this.buildHeader(state, agent, task);

    // 2. Load Big Boss imperatives
    const imperatives = await this.loadMarkdown(
      state.big_boss_imperatives_path,
    );

    // 3. Load role charter
    const roleCharter = await this.loadRoleCharter(agent.role, roles);

    // 4. Load phase contract
    const phaseContract = await this.loadPhaseContract(
      state,
      state.current_phase,
    );

    // 5. Load global role memories
    const globalMemories = await this.loadGlobalRoleMemories(agent.role);

    // 6. Load repo-local role memories
    const repoMemories = await this.loadRepoLocalMemories(
      agent.role,
      agent.scope_repos,
      workspace,
    );

    // 7. Load task brief (if agent has a current task)
    const taskBrief = task ? await this.loadMarkdown(task.brief_path) : null;

    // 8. Load previous day summary (if any)
    const previousSummary = await this.loadPreviousDaySummary(agent);

    // 9. Build workspace context
    const workspaceContext = this.buildWorkspaceContext(
      state,
      agent,
      workspace,
    );

    // 10. Build completed tasks context (for managers)
    const completedTasksContext =
      agent.role === "manager" ? this.buildCompletedTasksContext(state) : null;

    // 11. Build phase guidance (for managers)
    const phaseGuidance =
      agent.role === "manager" ? this.buildPhaseGuidance(state) : null;

    // 12. Load pending messages for this agent
    const pendingMessages = await this.loadPendingMessages(state, agent);

    // 13. Assemble final context
    return this.formatContext(
      header,
      imperatives,
      roleCharter,
      phaseContract,
      globalMemories,
      repoMemories,
      taskBrief,
      previousSummary,
      workspaceContext,
      completedTasksContext,
      phaseGuidance,
      pendingMessages,
    );
  }

  private buildHeader(
    state: ProjectState,
    agent: AgentRecord,
    task: TaskRecord | undefined,
  ): string {
    const scopeDesc =
      agent.scope_repos.length > 0
        ? `repo: ${agent.scope_repos.join(", ")}`
        : "project-wide";

    const taskLine = task
      ? `Current Task: ${task.id} — ${task.title}`
      : "Current Task: (none - available for coordination)";

    return `Project: ${state.project_id} — "${state.project_name}"
Phase: ${state.current_phase}
You are: ${agent.role}
Agent: ${agent.name}
Day: ${agent.day}
${taskLine}
Scope: ${scopeDesc}`;
  }

  private async loadMarkdown(relPath: string): Promise<string> {
    try {
      const fullPath = path.join(this.waterfellRoot, relPath);
      return await fs.readFile(fullPath, "utf-8");
    } catch (error: any) {
      if (error.code === "ENOENT") {
        return "(not yet written)";
      }
      throw error;
    }
  }

  private async loadRoleCharter(
    roleId: string,
    roles: RolesConfig,
  ): Promise<string> {
    const roleDef = roles.roles.find((r) => r.id === roleId);
    if (!roleDef) {
      return `Role: ${roleId} (charter not found)`;
    }

    // Try to load from roles/<role_id>/charter.md
    const charterPath = path.join(
      this.waterfellRoot,
      "roles",
      roleId,
      "charter.md",
    );
    try {
      return await fs.readFile(charterPath, "utf-8");
    } catch {
      return `Role: ${roleDef.display_name}
(Charter file not yet created at roles/${roleId}/charter.md)`;
    }
  }

  private async loadPhaseContract(
    state: ProjectState,
    phaseId: string,
  ): Promise<string> {
    const contract = state.phase_contracts.find((pc) => pc.phase === phaseId);
    if (!contract) {
      return `Phase: ${phaseId} (no contract found)`;
    }

    if (contract.status === "not_started") {
      return `Phase: ${phaseId}
Status: not yet started
No contract declared yet for this phase.`;
    }

    const content = await this.loadMarkdown(contract.contract_path);
    return `Phase: ${phaseId}
Status: ${contract.status}
Declared by: ${contract.declared_by}
Declared at: ${contract.declared_at}

${content}`;
  }

  private async loadGlobalRoleMemories(roleId: string): Promise<string[]> {
    const memoriesDir = path.join(this.waterfellRoot, "roles", roleId);
    const indexPath = path.join(memoriesDir, "index.md");
    const notesDir = path.join(memoriesDir, "notes");

    const memories: string[] = [];

    // Load index if exists
    try {
      await fs.readFile(indexPath, "utf-8");
      memories.push(`- roles/${roleId}/index.md`);
    } catch {
      // No index, that's ok
    }

    // Load all notes
    try {
      const noteFiles = await fs.readdir(notesDir);
      for (const file of noteFiles) {
        if (file.endsWith(".md")) {
          memories.push(`- roles/${roleId}/notes/${file}`);
        }
      }
    } catch {
      // No notes dir, that's ok
    }

    return memories;
  }

  private async loadRepoLocalMemories(
    roleId: string,
    scopeRepos: string[],
    workspace: WorkspaceConfig,
  ): Promise<string[]> {
    if (scopeRepos.length === 0) {
      return [];
    }

    const memories: string[] = [];

    for (const repoId of scopeRepos) {
      const repoConfig = workspace.repos.find((r) => r.id === repoId);
      if (!repoConfig) continue;

      const repoPath = path.join(this.waterfellRoot, repoConfig.local_path);
      const waterfellDir = path.join(repoPath, ".waterfell", "roles", roleId);
      const indexPath = path.join(waterfellDir, "index.md");
      const notesDir = path.join(waterfellDir, "notes");

      try {
        await fs.access(indexPath);
        memories.push(
          `- ${repoConfig.local_path}/.waterfell/roles/${roleId}/index.md`,
        );
      } catch {
        // No index
      }

      try {
        const noteFiles = await fs.readdir(notesDir);
        for (const file of noteFiles) {
          if (file.endsWith(".md")) {
            memories.push(
              `- ${repoConfig.local_path}/.waterfell/roles/${roleId}/notes/${file}`,
            );
          }
        }
      } catch {
        // No notes
      }
    }

    return memories;
  }

  private async loadPreviousDaySummary(
    agent: AgentRecord,
  ): Promise<string | null> {
    if (agent.day === 1) {
      return null;
    }

    const previousDay = agent.day - 1;
    const summaryPath = path.join(
      this.waterfellRoot,
      agent.summaries_path,
      `day-${String(previousDay).padStart(3, "0")}.md`,
    );

    try {
      const content = await fs.readFile(summaryPath, "utf-8");
      return content;
    } catch {
      return null;
    }
  }

  private buildWorkspaceContext(
    state: ProjectState,
    _agent: AgentRecord,
    workspace: WorkspaceConfig,
  ): string {
    const repoPaths: string[] = [];
    for (const repoId of state.repo_ids) {
      const repo = workspace.repos.find((r) => r.id === repoId);
      if (repo) {
        repoPaths.push(`- ${repo.id}: ${repo.local_path}`);
      }
    }

    const repoIdsList = state.repo_ids.join(", ");
    return `Workspace repos are cloned under: ${workspace.repos_root}
Project branch exists locally in ALL repos: ${state.project_branch}

Valid repository IDs for this project: [${repoIdsList}]
(Use these IDs when hiring agents or assigning tasks - NOT the project ID)

Repo paths:
${repoPaths.join("\n")}
Repo-local notes live in: <repo>/.waterfell/
Publication: do not push to remotes unless explicitly instructed by Big Boss.`;
  }

  private buildCompletedTasksContext(state: ProjectState): string {
    const recentlyCompleted = state.tasks
      .filter((t) => t.status === "done" && t.completed_at)
      .sort(
        (a, b) =>
          new Date(b.completed_at!).getTime() -
          new Date(a.completed_at!).getTime(),
      )
      .slice(0, 10); // Show up to 10 most recent

    if (recentlyCompleted.length === 0) {
      return "No tasks completed yet.";
    }

    const lines = recentlyCompleted.map((t) => {
      const completedAt = new Date(t.completed_at!);
      const now = new Date();
      const hoursAgo = Math.floor(
        (now.getTime() - completedAt.getTime()) / (1000 * 60 * 60),
      );
      const timeAgo =
        hoursAgo < 1
          ? "just now"
          : hoursAgo < 24
            ? `${hoursAgo}h ago`
            : `${Math.floor(hoursAgo / 24)}d ago`;

      return `- ${t.id}: ${t.title} (completed by ${t.assignee}, ${timeAgo})`;
    });

    return lines.join("\n");
  }

  private async loadPendingMessages(
    state: ProjectState,
    agent: AgentRecord,
  ): Promise<string | null> {
    if (!state.messages || state.messages.length === 0) {
      return null;
    }

    // Find messages to this agent that are delivered or pending
    const agentMessages = state.messages
      .filter(
        (m) =>
          m.to === agent.name &&
          (m.status === "delivered" || m.status === "pending"),
      )
      .sort(
        (a, b) =>
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
      );

    if (agentMessages.length === 0) {
      return null;
    }

    const messageTexts = await Promise.all(
      agentMessages.map(async (m) => {
        const messagePath = path.join(this.waterfellRoot, m.message_path);
        try {
          const content = await fs.readFile(messagePath, "utf-8");
          const typeLabel = m.type === "ask" ? "Question" : "Message";
          return `## ${typeLabel} from ${m.from} (${m.id})

${content}`;
        } catch (error) {
          return `## ${m.type} from ${m.from} (${m.id})

[Error loading message: ${error}]`;
        }
      }),
    );

    return messageTexts.join("\n\n");
  }

  private buildPhaseGuidance(state: ProjectState): string {
    const currentPhase = state.current_phase;

    const phaseDescriptions: Record<string, string> = {
      requirements: `**REQUIREMENTS PHASE** - Focus: Understanding and documenting what needs to be done
- Research current state (versions, dependencies, patterns)
- Document requirements, constraints, and risks
- Create specifications and compatibility matrices
- Identify blockers and migration paths
- DO NOT implement changes yet - only gather information`,

      design: `**DESIGN PHASE** - Focus: Planning the solution architecture
- Design API changes and interfaces
- Plan component restructuring
- Create migration strategies
- Document design decisions
- DO NOT write production code yet`,

      architecture: `**ARCHITECTURE PHASE** - Focus: Technical infrastructure decisions
- Define system architecture
- Plan build/deployment changes
- Design testing strategy
- Document technical approach`,

      execution_planning: `**EXECUTION PLANNING PHASE** - Focus: Breaking work into implementation tasks
- Create detailed implementation task breakdown
- Identify dependencies between tasks
- Assign work to team members
- Prepare for implementation phase`,

      implementation: `**IMPLEMENTATION PHASE** - Focus: Writing and integrating code
- Update dependencies
- Implement code changes
- Update documentation
- Create migration guides`,

      test_fix: `**TEST & FIX PHASE** - Focus: Validation and bug fixing
- Run all tests
- Fix failing tests and breaking changes
- Verify functionality
- Address edge cases`,

      acceptance: `**ACCEPTANCE PHASE** - Focus: Final validation and delivery
- Final review of all changes
- Verify all objectives met
- Document lessons learned
- Prepare for release`,
    };

    const guidance =
      phaseDescriptions[currentPhase] || `Current phase: ${currentPhase}`;

    return `## Current Phase: ${currentPhase}

${guidance}

**When assigning tasks, ensure they match the current phase's focus.**`;
  }

  private formatContext(
    header: string,
    imperatives: string,
    roleCharter: string,
    phaseContract: string,
    globalMemories: string[],
    repoMemories: string[],
    taskBrief: string | null,
    previousSummary: string | null,
    workspaceContext: string,
    completedTasksContext: string | null,
    phaseGuidance: string | null,
    pendingMessages: string | null,
  ): string {
    const sections: string[] = [];

    sections.push(header);
    sections.push("");

    sections.push("[Big Boss Imperatives]");
    sections.push(imperatives);
    sections.push("");

    sections.push("[Role Charter]");
    sections.push(roleCharter);
    sections.push("");

    sections.push("[Phase Contract Snapshot]");
    sections.push(phaseContract);
    sections.push("");

    if (globalMemories.length > 0) {
      sections.push("[Global Role Memories]");
      sections.push(globalMemories.join("\n"));
      sections.push("");
    }

    if (repoMemories.length > 0) {
      sections.push("[Repo-Local Role Memories]");
      sections.push(repoMemories.join("\n"));
      sections.push("");
    }

    if (taskBrief) {
      sections.push("[Task Brief]");
      sections.push(taskBrief);
      sections.push("");
    }

    if (previousSummary) {
      sections.push("[Previous Day Summary]");
      sections.push(previousSummary);
      sections.push("");
    }

    sections.push("[Workspace Context]");
    sections.push(workspaceContext);
    sections.push("");

    if (completedTasksContext) {
      sections.push("[Recently Completed Tasks]");
      sections.push(completedTasksContext);
      sections.push("");
    }

    if (phaseGuidance) {
      sections.push("[Phase Guidance]");
      sections.push(phaseGuidance);
      sections.push("");
    }

    if (pendingMessages) {
      sections.push("[Pending Messages]");
      sections.push(pendingMessages);
      sections.push("");
    }

    sections.push("[How to Proceed]");
    if (taskBrief) {
      sections.push(
        "1) Read the task brief carefully - it lists required actions.",
      );
      sections.push(
        "2) If anything is unclear, use the `ask` tool to ask the Manager or Big Boss.",
      );
      sections.push("3) Use the available tools to complete your work:");
      sections.push("   - Use `create_file` to write new documents");
      sections.push("   - Use `apply_patch` to modify existing files");
      sections.push(
        "   - Use `hire_team_member` to hire agents (not just mention them)",
      );
      sections.push(
        "   - Use `assign_task` to give work to team members (not just write about it)",
      );
      sections.push("   - Use other tools as needed for your role");
      sections.push(
        "4) When ALL required actions are done, call `mark_task_complete` with a summary of what you accomplished.",
      );
      sections.push(
        "5) If you need to end your day before finishing, call `end_the_day` with a summary.",
      );
    } else {
      sections.push(
        "1) Check your [Pending Messages] for any incoming communications.",
      );
      sections.push(
        "2) Review [Recently Completed Tasks] to see team progress.",
      );
      sections.push(
        "3) Respond to any pending messages or questions using `tell`.",
      );
      sections.push(
        "4) If team members need new tasks, use `assign_task` to create them.",
      );
      sections.push(
        "5) When a phase is complete, use `complete_phase` to advance to the next phase.",
      );
      sections.push(
        "6) When done with coordination, call `end_the_day` with a summary.",
      );
    }
    sections.push("");
    sections.push("IMPORTANT RULES:");
    sections.push("- You MUST call the tools to perform actions");
    sections.push(
      "- Writing text about what should happen is NOT sufficient - you must USE the tools",
    );
    sections.push(
      "- After each tool call completes successfully, proceed to the next required action",
    );
    sections.push(
      "- Do NOT stop until you have called mark_task_complete or end_the_day",
    );
    sections.push("");
    sections.push("Example sequence for a Manager bootstrap task:");
    sections.push("1. Call create_file to write project charter");
    sections.push("2. Call create_file to write phase contract");
    sections.push("3. Call hire_team_member for engineer");
    sections.push("5. Call assign_task to give engineer their first task");
    sections.push("6. Call assign_task to give engineer their second task");
    sections.push(
      "7. Call mark_task_complete with completion summary to finish bootstrap",
    );
    sections.push("");

    return sections.join("\n");
  }
}
