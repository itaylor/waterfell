// Main entry point and CLI for Waterfell orchestrator

import { Orchestrator } from "./orchestrator.js";
import { WaterfellServer } from "./server.js";
import type { PhaseResult } from "./phase-executor.js";

import * as path from "path";
import * as fs from "fs/promises";
import { isBigBoss } from "./types.js";

/**
 * Run `cleanup` once on SIGINT/SIGTERM, then exit with the conventional
 * 128+signal code. A second signal, or cleanup taking longer than 10s, exits
 * immediately.
 */
function installShutdownHandlers(cleanup: () => Promise<void>): void {
  let shuttingDown = false;
  const onSignal = async (signal: NodeJS.Signals) => {
    const code = signal === "SIGINT" ? 130 : 143;
    if (shuttingDown) {
      process.exit(code);
    }
    shuttingDown = true;
    console.log(`\nReceived ${signal}, shutting down...`);
    const timer = setTimeout(() => {
      console.error("Shutdown timed out, exiting");
      process.exit(code);
    }, 10_000);
    try {
      await cleanup();
    } catch (err) {
      console.error("Error during shutdown:", err);
    }
    clearTimeout(timer);
    process.exit(code);
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  // Default to current directory as waterfell root
  const waterfellRoot = process.cwd();

  const orchestrator = new Orchestrator(waterfellRoot);

  // On SIGINT/SIGTERM, release the MCP clients (and the agent-mcp child
  // process) before exiting. `start-server` replaces the cleanup with
  // server.stop(), which also does this.
  let cleanup: () => Promise<void> = () => orchestrator.shutdown();
  installShutdownHandlers(() => cleanup());

  try {
    switch (command) {
      case "start-server":
        const port = parseInt(args[1] || "3000");
        const server = new WaterfellServer({
          port,
          waterfellRoot,
        });
        cleanup = () => server.stop();
        await server.start();
        console.log("\nPress Ctrl+C to stop the server");
        break;

      case "init":
        await initWorkspace(waterfellRoot);
        break;

      case "create-project":
        await orchestrator.initialize();
        const projectName = args[1] || "Untitled Project";
        const projectId = await orchestrator.createProject({
          project_name: projectName,
          seed_description: args[2],
        });
        console.log(`\nProject created: ${projectId}`);
        console.log(
          `Next: Generate agent context for the Manager to begin work.`,
        );
        break;

      case "generate-context":
        const loadProjectId = args[1];
        if (!loadProjectId) {
          console.error(
            "Usage: waterfell generate-context <project-id> <agent-name>",
          );
          process.exit(1);
        }
        await orchestrator.initialize();
        await orchestrator.loadProject(loadProjectId);
        const agentName = args[2];
        if (!agentName) {
          const agents = await orchestrator.getActiveAgents();
          console.log("Active agents:");
          agents.forEach((a) => console.log(`  - ${a.name} (${a.role})`));
          process.exit(0);
        }
        const context = await orchestrator.generateAgentContext(agentName);
        console.log("\n--- AGENT CONTEXT ---\n");
        console.log(context);
        break;

      case "run-phase":
        const runPhaseProjectId = args[1];
        if (!runPhaseProjectId) {
          console.error("Usage: waterfell run-phase <project-id>");
          process.exit(1);
        }
        await orchestrator.initialize();
        await orchestrator.loadProject(runPhaseProjectId);

        const phaseState = await orchestrator.getProjectState();
        console.log(
          `\nRunning phase: ${phaseState.current_phase} for project ${runPhaseProjectId}`,
        );

        const phaseResult = await orchestrator.executeCurrentPhase();
        printPhaseResult(phaseResult);
        break;

      case "run-project":
        const runFullProjectId = args[1];
        if (!runFullProjectId) {
          console.error("Usage: waterfell run-project <project-id>");
          process.exit(1);
        }
        await orchestrator.initialize();
        await orchestrator.loadProject(runFullProjectId);

        console.log(`\nRunning all phases for project ${runFullProjectId}`);

        const fullResult = await orchestrator.runFullProject();
        printPhaseResult(fullResult);
        break;

      case "status":
        const statusProjectId = args[1];
        if (!statusProjectId) {
          console.error("Usage: waterfell status <project-id>");
          process.exit(1);
        }
        await orchestrator.initialize();
        await orchestrator.loadProject(statusProjectId);
        const state = await orchestrator.getProjectState();
        console.log(`\nProject: ${state.project_name} (${state.project_id})`);
        console.log(`Phase: ${state.current_phase}`);
        console.log(`Branch: ${state.project_branch}`);
        console.log(`\nAgents: ${state.agents.length}`);
        state.agents.forEach((a) => {
          console.log(`  - ${a.name} (${a.role}) - Day ${a.day} - ${a.status}`);
        });
        console.log(`\nTasks: ${state.tasks.length}`);
        state.tasks.forEach((t) => {
          console.log(`  - ${t.id}: ${t.title} [${t.status}] -> ${t.assignee}`);
        });
        break;

      case "inbox":
        const inboxProjectId = args[1];
        if (!inboxProjectId) {
          console.error("Usage: waterfell inbox <project-id>");
          process.exit(1);
        }
        await orchestrator.initialize();
        await orchestrator.loadProject(inboxProjectId);
        const inboxState = await orchestrator.getProjectState();
        const pendingAsks = (inboxState.messages || []).filter(
          (m) => isBigBoss(m.to) && m.status === "pending",
        );

        if (pendingAsks.length === 0) {
          console.log("\nNo pending questions for Big Boss.");
        } else {
          console.log(
            `\nPending questions for Big Boss (${pendingAsks.length}):\n`,
          );
          for (const ask of pendingAsks) {
            const messagePath = path.join(waterfellRoot, ask.message_path);
            const content = await fs.readFile(messagePath, "utf-8");
            console.log(`--- ${ask.id} from ${ask.from} ---`);
            console.log(content);
            console.log();
          }
          console.log(
            `\nTo reply: waterfell reply <project-id> <message-id> "Your answer"`,
          );
        }
        break;

      case "reply":
        const replyProjectId = args[1];
        const replyMessageId = args[2];
        const replyMessage = args[3];

        if (!replyProjectId || !replyMessageId || !replyMessage) {
          console.error(
            "Usage: waterfell reply <project-id> <message-id> <message>",
          );
          process.exit(1);
        }

        await orchestrator.initialize();
        await orchestrator.loadProject(replyProjectId);

        // Get the original message to know who asked
        const replyState = await orchestrator.getProjectState();
        const originalAsk = (replyState.messages || []).find(
          (m) => m.id === replyMessageId,
        );

        if (!originalAsk) {
          console.error(`Message ${replyMessageId} not found`);
          process.exit(1);
        }

        console.log(
          `\nDelivering reply to ${originalAsk.from} and resuming...`,
        );

        const resumeResult = await orchestrator.deliverReplyAndResume(
          replyMessageId,
          replyMessage,
        );

        printPhaseResult(resumeResult);
        break;

      case "help":
      default:
        console.log(`
Waterfell Orchestrator

Commands:
  start-server [port]                     Start HTTP server (default port: 3000)
  init                                    Initialize workspace structure
  create-project <name> [desc]            Create a new project
  run-phase <project>                     Execute the current phase (hiring + team)
  run-project <project>                   Run all phases to completion
  generate-context <project> <agent>      Generate agent context for agent
  status <project>                        Show project status
  inbox <project>                         Show pending asks for Big Boss
  reply <project> <message-id> <message>  Reply to an ask and resume
  help                                    Show this help
        `);
        break;
    }
  } catch (error: any) {
    console.error("Error:", error.message);
    if (error.stack) {
      console.error(error.stack);
    }
    process.exit(1);
  }
}

function printPhaseResult(result: PhaseResult): void {
  console.log(`\n--- Phase Result ---`);
  console.log(`  Phase: ${result.phase}`);
  console.log(`  Complete: ${result.complete}`);
  console.log(`  Iterations: ${result.iterations}`);
  console.log(`  Transitioned: ${result.transitioned}`);
  if (result.nextPhase) {
    console.log(`  Next phase: ${result.nextPhase}`);
  }
  if (result.stopped) {
    console.log(`  Stopped: true`);
  }
  if (result.parkedAgents.length > 0) {
    console.log(
      `  Agents taken offline: ${result.parkedAgents.join(", ")}`,
    );
  }
  if (result.blockedAgents.length > 0) {
    console.log(`\n  Blocked agents (waiting for BigBoss):`);
    for (const blocked of result.blockedAgents) {
      console.log(`    - ${blocked.agentId} (message ${blocked.messageId})`);
      console.log(`      Question: ${blocked.question.substring(0, 200)}`);
    }
    console.log(
      `\n  Use: waterfell reply <project-id> <message-id> "Your answer"`,
    );
  }
}

async function initWorkspace(root: string) {
  console.log("Initializing Waterfell workspace...");

  // Create directory structure
  await fs.mkdir(path.join(root, "config"), { recursive: true });
  await fs.mkdir(path.join(root, "imperatives"), { recursive: true });
  await fs.mkdir(path.join(root, "projects"), { recursive: true });
  await fs.mkdir(path.join(root, "repos"), { recursive: true });
  await fs.mkdir(path.join(root, "roles", "manager"), { recursive: true });

  // Create sample workspace.toml
  const workspaceToml = `version = 1
workspace_name = "My Workspace"
repos_root = "repos"
default_project_branch_prefix = "P-"
default_base_branch = "main"

[[repo]]
id = "example"
display_name = "Example Repo"
url = "https://github.com/example/example.git"
default_branch = "main"
local_path = "repos/example"
tags = []
`;

  await fs.writeFile(
    path.join(root, "config", "workspace.toml"),
    workspaceToml,
  );

  // Create sample roles.toml
  const rolesToml = `version = 1
unique_names_across_roles = true

[[role]]
id = "manager"
display_name = "Manager"
names = ["Morgan", "Maya", "Miles"]

[[role]]
id = "architect"
display_name = "Architect"
names = ["Alice", "Arthur", "Aria"]

[[role]]
id = "ui_engineer"
display_name = "UI Engineer"
names = ["Uma", "Ulysses", "Unity"]

[[role]]
id = "backend_engineer"
display_name = "Backend Engineer"
names = ["Bailey", "Blake", "Brook"]

[[role]]
id = "qa_engineer"
display_name = "QA Engineer"
names = ["Quinn", "Quincy", "Quill"]

[[role]]
id = "devops_engineer"
display_name = "DevOps Engineer"
names = ["Oscar", "Olive", "Owen"]
`;

  await fs.writeFile(path.join(root, "config", "roles.toml"), rolesToml);

  // Create sample phases.toml
  const phasesToml = `version = 1

[[phase]]
id = "requirements"
order = 1
display_name = "Requirements"

[[phase]]
id = "design"
order = 2
display_name = "Design"

[[phase]]
id = "architecture"
order = 3
display_name = "Architecture"

[[phase]]
id = "execution_planning"
order = 4
display_name = "Execution Planning"

[[phase]]
id = "implementation"
order = 5
display_name = "Implementation"

[[phase]]
id = "test_fix"
order = 6
display_name = "Test + Fix"

[[phase]]
id = "acceptance"
order = 7
display_name = "Acceptance"
`;

  await fs.writeFile(path.join(root, "config", "phases.toml"), phasesToml);

  // Create sample tool_policies.toml
  const toolPoliciestoml = `version = 1
default_allow = ["list_dir", "read_file", "search_text"]

[[policy]]
role = "manager"
phase = "*"
allow = ["teammates", "ask", "assign_task", "instruct", "mark_task_complete", "end_the_day", "complete_phase"]

[[policy]]
role = "*"
phase = "*"
allow = ["ask", "mark_task_complete", "end_the_day"]
`;

  await fs.writeFile(
    path.join(root, "config", "tool_policies.toml"),
    toolPoliciestoml,
  );

  // Create sample big boss imperatives
  const imperatives = `# Big Boss Imperatives

These are the global rules that apply to all projects and all agents.

## MUST Rules
- MUST keep changes local-only (no pushing to remotes) unless explicitly instructed by the Big Boss.
- MUST ask before adding new dependencies.
- MUST write clear, maintainable code.

## MUST NOT Rules
- MUST NOT modify files outside of assigned scope.
- MUST NOT make architectural decisions without consulting the Architect role.
`;

  await fs.writeFile(
    path.join(root, "imperatives", "big_boss.md"),
    imperatives,
  );

  // Create sample manager charter
  const managerCharter = `# Manager Role Charter

You run the Waterfell process.

## Responsibilities
- Own phase governance: ensure each phase has a Phase Contract and a clear completion summary.
- Own dispatch: instantiate agents and assign tasks.
- Own coordination: resolve disputes, request clarification, and route questions.
- Escalate to Big Boss when policy/scope/tradeoffs require human judgment.

## Operating Rules
- Prefer clarity over speed when writing contracts/briefs. Make ambiguity explicit.
- Use \`ask\` early if the Big Boss's intent is unclear.
- Keep tasks small and well-scoped; one agent should have one active task at a time.

## Tool Discipline
- You can ask other agents and the Big Boss for input.
- You can create tasks and instruct agents, but do not "do the work" yourself unless necessary.
- You may use repo exploration tools to understand scope, but delegate implementation.
`;

  await fs.writeFile(
    path.join(root, "roles", "manager", "charter.md"),
    managerCharter,
  );

  console.log("Workspace initialized!");
  console.log("\nNext steps:");
  console.log("1. Edit config files as needed");
  console.log("2. Clone your repos into repos/");
  console.log('3. Run: waterfell create-project "My Project"');
}

main();
