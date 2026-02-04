// Project creator implementing the bootstrap sequence from spec A.11

import * as fs from "fs/promises";
import * as path from "path";
import { execSync } from "child_process";
import { StateManager } from "./state-manager.js";
import { ConfigLoader } from "./config-loader.js";
import {
  CreateProjectRequest,
  ProjectState,
  RepoState,
  PhaseContract,
  AgentRecord,
  TaskRecord,
  WorkspaceConfig,
  RolesConfig,
  PhasesConfig,
  RoleDefinition,
} from "./types.js";

export class ProjectCreator {
  private waterfellRoot: string;
  private configLoader: ConfigLoader;
  private workspace: WorkspaceConfig | null = null;
  private roles: RolesConfig | null = null;
  private phases: PhasesConfig | null = null;

  constructor(waterfellRoot: string) {
    this.waterfellRoot = waterfellRoot;
    this.configLoader = new ConfigLoader(waterfellRoot);
  }

  async initialize() {
    const configs = await this.configLoader.loadAllConfigs();
    this.workspace = configs.workspace;
    this.roles = configs.roles;
    this.phases = configs.phases;
  }

  // Main entry point: create a new project
  async createProject(
    request: CreateProjectRequest,
  ): Promise<{ projectId: string; stateManager: StateManager }> {
    if (!this.workspace || !this.roles || !this.phases) {
      throw new Error(
        "ProjectCreator not initialized. Call initialize() first.",
      );
    }

    // Generate project ID
    const projectId = this.generateProjectId();
    const projectRoot = path.join(this.waterfellRoot, "projects", projectId);

    console.log(`Creating project: ${projectId}`);

    // Step 1: Create canonical project state
    const state = await this.createCanonicalState(projectId, request);

    // Create project directory structure
    await fs.mkdir(projectRoot, { recursive: true });

    // Initialize state manager
    const stateManager = new StateManager(projectRoot);
    await stateManager.saveState(state);

    // Log project creation event
    await stateManager.logEvent("project_created", "BigBoss", {
      project_id: projectId,
      project_name: request.project_name,
    });

    // Step 2: Prepare repo workspace
    await this.prepareRepoWorkspace(state, stateManager);

    // Step 3: Materialize initial narrative placeholders
    await this.materializeNarrativePlaceholders(state);

    // Step 4: Instantiate Manager agent
    const managerName = await this.instantiateManager(state, stateManager);

    // Step 5: Create Manager's bootstrap task
    await this.createBootstrapTask(projectId, managerName, state, stateManager);

    console.log(`Project ${projectId} created successfully`);
    console.log(`Manager agent: ${managerName}`);

    return { projectId, stateManager };
  }

  // Step 1: Create canonical project state
  private async createCanonicalState(
    projectId: string,
    request: CreateProjectRequest,
  ): Promise<ProjectState> {
    if (!this.workspace || !this.phases) {
      throw new Error("Configs not loaded");
    }

    // Deactivate any currently active projects (not implemented yet, for now assume one project)

    // Determine which repos to include
    const repoIds =
      request.repo_subset || this.workspace.repos.map((r) => r.id);

    // Create initial phase contracts (all not_started)
    const phaseContracts: PhaseContract[] = this.phases.phases.map((phase) => ({
      phase: phase.id,
      status: "not_started",
      contract_path: `projects/${projectId}/phase/${String(phase.order).padStart(2, "0")}-${phase.id}/contract.md`,
    }));

    const now = new Date().toISOString();
    const firstPhase = this.phases.phases[0];

    const state: ProjectState = {
      project_id: projectId,
      project_name: request.project_name,
      created_at: now,
      active: true,
      current_phase: firstPhase.id,
      phase_entered_at: now,
      project_branch: `${this.workspace.default_project_branch_prefix}${projectId}`,
      repo_ids: repoIds,

      big_boss_imperatives_path: "imperatives/big_boss.md",
      project_charter_path: `projects/${projectId}/project.md`,
      glossary_path: `projects/${projectId}/glossary.md`,
      risk_register_path: `projects/${projectId}/risk_register.md`,
      events_path: `projects/${projectId}/events.jsonl`,
      next_event_id: 1,

      repo_state: [],
      phase_contracts: phaseContracts,
      agents: [],
      tasks: [],
    };

    return state;
  }

  // Step 2: Prepare repo workspace
  private async prepareRepoWorkspace(
    state: ProjectState,
    stateManager: StateManager,
  ): Promise<void> {
    if (!this.workspace) {
      throw new Error("Workspace config not loaded");
    }

    const repoStates: RepoState[] = [];

    for (const repoId of state.repo_ids) {
      const repoConfig = this.workspace.repos.find((r) => r.id === repoId);
      if (!repoConfig) {
        throw new Error(`Repo ${repoId} not found in workspace config`);
      }

      const repoPath = path.join(this.waterfellRoot, repoConfig.local_path);

      // Check if repo exists
      try {
        await fs.access(repoPath);
      } catch {
        throw new Error(
          `Repo ${repoId} not found at ${repoPath}. Please clone it first.`,
        );
      }

      // Get base SHA
      const baseSha = execSync(`git -C ${repoPath} rev-parse HEAD`, {
        encoding: "utf-8",
      }).trim();

      // Create project branch
      const branchName = state.project_branch;
      try {
        execSync(`git -C ${repoPath} checkout -b ${branchName}`, {
          encoding: "utf-8",
        });
        console.log(`Created branch ${branchName} in ${repoId}`);
      } catch (error: any) {
        if (error.message.includes("already exists")) {
          execSync(`git -C ${repoPath} checkout ${branchName}`, {
            encoding: "utf-8",
          });
          console.log(`Checked out existing branch ${branchName} in ${repoId}`);
        } else {
          throw error;
        }
      }

      repoStates.push({
        repo_id: repoId,
        base_branch: repoConfig.default_branch,
        base_sha: baseSha,
        checked_out_branch: branchName,
        last_sync_at: new Date().toISOString(),
      });
    }

    await stateManager.updateState((s) => {
      s.repo_state = repoStates;
    });

    await stateManager.logEvent("workspace_prepared", "Orchestrator", {
      repos: state.repo_ids,
      branch: state.project_branch,
    });
  }

  // Step 3: Materialize initial narrative placeholders
  private async materializeNarrativePlaceholders(
    state: ProjectState,
  ): Promise<void> {
    const files = [
      state.project_charter_path,
      state.glossary_path,
      state.risk_register_path,
    ];

    // Add phase contract and summary paths
    for (const contract of state.phase_contracts) {
      files.push(contract.contract_path);
      const summaryPath = contract.contract_path.replace(
        "contract.md",
        "summary.md",
      );
      files.push(summaryPath);
    }

    for (const filePath of files) {
      const fullPath = path.join(this.waterfellRoot, filePath);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });

      // Create empty file if it doesn't exist
      try {
        await fs.access(fullPath);
      } catch {
        await fs.writeFile(fullPath, "", "utf-8");
      }
    }

    console.log(`Created ${files.length} narrative placeholder files`);
  }

  // Step 4: Instantiate Manager agent
  private async instantiateManager(
    state: ProjectState,
    stateManager: StateManager,
  ): Promise<string> {
    if (!this.roles) {
      throw new Error("Roles config not loaded");
    }

    const managerRole = this.roles.roles.find((r) => r.id === "manager");
    if (!managerRole) {
      throw new Error("Manager role not found in roles.toml");
    }

    // Allocate name
    const managerName = this.allocateName(managerRole, state);

    const now = new Date().toISOString();
    const agent: AgentRecord = {
      name: managerName,
      role: "manager",
      status: "active",
      day: 1,
      day_status: "ok",
      scope_repos: [],
      current_task_id: "",
      waiting_for_message_id: "",
      instantiated_at: now,
      instantiated_by: "Orchestrator",
      log_path: `projects/${state.project_id}/logs/agents/${managerName}`,
      summaries_path: `projects/${state.project_id}/logs/agents/${managerName}/summaries`,
    };

    await stateManager.updateState((s) => {
      s.agents.push(agent);
    });

    await stateManager.logEvent("agent_instantiated", "Orchestrator", {
      agent_name: managerName,
      role: "manager",
    });

    // Create log directories
    const logPath = path.join(this.waterfellRoot, agent.log_path);
    const summariesPath = path.join(this.waterfellRoot, agent.summaries_path);
    await fs.mkdir(logPath, { recursive: true });
    await fs.mkdir(summariesPath, { recursive: true });

    return managerName;
  }

  // Step 5: Create Manager's bootstrap task
  private async createBootstrapTask(
    projectId: string,
    managerName: string,
    state: ProjectState,
    stateManager: StateManager,
  ): Promise<void> {
    const taskId = "T-0000";
    const now = new Date().toISOString();

    const task: TaskRecord = {
      id: taskId,
      title: "Bootstrap: draft charter, requirements contract, and hire team",
      phase: state.current_phase,
      status: "active",
      assignee: managerName,
      scope_repos: [],
      depends_on: [],
      brief_path: `projects/${projectId}/tasks/${taskId}/brief.md`,
      notes_path: `projects/${projectId}/tasks/${taskId}/notes.md`,
      created_at: now,
      created_by: "Orchestrator",
    };

    await stateManager.updateState((s) => {
      s.tasks.push(task);
      const manager = s.agents.find((a) => a.name === managerName);
      if (manager) {
        manager.current_task_id = taskId;
      }
    });

    await stateManager.logEvent("task_created", "Orchestrator", {
      task_id: taskId,
      title: task.title,
    });

    await stateManager.logEvent("task_assigned", "Orchestrator", {
      task_id: taskId,
      assignee: managerName,
    });

    // Create task directories and placeholder files
    const taskDir = path.join(
      this.waterfellRoot,
      `projects/${projectId}/tasks/${taskId}`,
    );
    await fs.mkdir(taskDir, { recursive: true });

    // Load available roles from config
    const rolesList = this.roles!.roles.map(
      (r) => `- ${r.id}: ${r.display_name}`,
    ).join("\n");

    const briefContent = `# Task Brief — ${taskId}: ${task.title}

## Objective
Bootstrap the project by:
1. Creating foundational documents (charter and requirements phase contract)
2. Hiring the team needed for requirements gathering
3. Assigning requirements-gathering tasks (NOT implementation tasks)

Remember: We are in the REQUIREMENTS phase. The goal is to understand what needs to be done, not to do it yet.

## Available Roles
${rolesList}

## Required Actions (in order)

### Step 1: Write Project Documents
Use \`create_file\` tool to write these files with actual content:

1. **Project Charter** (${state.project_charter_path})
   - Goals: What we're trying to achieve
   - Non-goals: What's explicitly out of scope
   - Constraints: Technical/business limitations
   - Success metrics: How we'll know we succeeded

2. **Requirements Phase Contract** (${state.phase_contracts[0].contract_path})
   - Phase objectives: What questions need answering in requirements
   - Required evidence: What artifacts prove requirements are complete
   - Expected roles: Who will work on requirements gathering

### Step 2: Hire Team Members
Use \`hire_team_member\` tool to hire appropriate roles from the list above.
- Choose roles based on what's needed for requirements gathering
- Hire each role only ONCE
- If you get "Already have agent" error, that role is already hired - skip it

### Step 3: Assign Requirements-Gathering Tasks
Use \`assign_task\` tool to create tasks for requirements work. The \`assign_task\` tool now requires a \`brief\` parameter with the full task description.

**IMPORTANT**: Requirements phase tasks should focus on UNDERSTANDING, not BUILDING:

Good requirements tasks:
- "Research current dependency versions and document findings"
- "Identify breaking changes between React 18 and 19"
- "Create compatibility matrix for React/immer combinations"
- "Document current usage patterns in codebase"
- "List migration blockers and risks"

BAD tasks for requirements phase:
- ❌ "Upgrade React to version 19" (this is implementation)
- ❌ "Update package.json" (this is implementation)
- ❌ "Fix breaking changes" (this is test_fix phase)

Each task brief should include:
- **Objective**: What question needs answering
- **Required Actions**: Specific research/documentation steps
- **Deliverables**: What artifacts to create (usually documents)
- **Definition of Done**: Clear completion criteria

### Step 4: Complete Bootstrap
Call \`mark_task_complete\` with a summary of what was accomplished.

## Definition of Done
- ✓ Charter file exists with goals, non-goals, constraints, and success metrics
- ✓ Phase contract file exists and declares requirements phase objectives
- ✓ Team members hired using \`hire_team_member\` tool
- ✓ Requirements-gathering tasks created and assigned using \`assign_task\` tool (with full briefs)
- ✓ All assigned tasks focus on understanding/documenting, NOT implementing
- ✓ This task (T-0000) marked complete with \`mark_task_complete\`

## Context
Project: ${state.project_name}

## Critical Reminders
- WRITE the charter and contract files FIRST using \`create_file\` - don't just plan them
- REQUIREMENTS phase = understanding and planning, not building
- Each \`assign_task\` call MUST include a detailed \`brief\` parameter
- Don't assign implementation work until we reach the implementation phase
- Use the tools - writing about what should happen is not sufficient
`;

    await fs.writeFile(
      path.join(this.waterfellRoot, task.brief_path),
      briefContent,
      "utf-8",
    );
    await fs.writeFile(
      path.join(this.waterfellRoot, task.notes_path),
      "",
      "utf-8",
    );

    console.log(`Created bootstrap task ${taskId} for ${managerName}`);
  }

  // Helper: allocate unique name for agent
  private allocateName(role: RoleDefinition, state: ProjectState): string {
    const usedNames = new Map<string, number>();

    // Find all used names for this role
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

    // Find first available name
    for (const name of role.names) {
      const highestNum = usedNames.get(name) || 0;
      return `${name}#${highestNum + 1}`;
    }

    throw new Error(`No available names for role ${role.id}`);
  }

  // Helper: generate project ID
  private generateProjectId(): string {
    const date = new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const time =
      String(date.getHours()).padStart(2, "0") +
      String(date.getMinutes()).padStart(2, "0");
    return `P-${year}${month}${day}-${time}`;
  }
}
