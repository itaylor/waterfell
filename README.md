# Waterfell

Agent-orchestrated waterfall development system.

## What is Waterfell?

Waterfell is an orchestrator for AI agent teams that intentionally uses a waterfall-style development process. With AI agents operating at machine speed, the rigor and explicit decision-making of waterfall becomes an advantage rather than a liability.

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Build

```bash
npm run build
```

### 3. Initialize workspace

```bash
node dist/index.js init
```

This creates:
- `config/` - workspace configuration (repos, roles, phases, tool policies)
- `imperatives/` - Big Boss global rules
- `projects/` - where project state lives
- `repos/` - where you clone your repositories
- `roles/` - role charters and memories

### 4. Configure your repos

Edit `config/workspace.toml` to add your repositories, then clone them into `repos/`.

### 5. Create a project

```bash
node dist/index.js create-project "My Project Name"
```

This creates:
- Project state and directory structure
- Project branches in all repos
- The Manager agent

### 6. Run a phase (or the whole project)

```bash
# Execute the current phase (hiring session + team execution)
node dist/index.js run-phase <project-id>

# Or run all phases to completion
node dist/index.js run-project <project-id>
```

Each phase runs in two stages:
1. **Hiring session** — The Manager writes phase artifacts (charter, contract) and hires team members via a single agentic-loop call.
2. **Team execution** — The Manager assigns tasks and the team works autonomously via agentic-team, until the phase goal is complete or agents are blocked waiting for Big Boss input.

### 7. Answer agent questions

If agents ask Big Boss questions, execution pauses. Check your inbox and reply:

```bash
node dist/index.js inbox <project-id>
node dist/index.js reply <project-id> <message-id> "Your answer"
```

Replying automatically resumes team execution.

### 8. Build and start the UI (optional but recommended)

```bash
cd ui
npm install
npm run build
cd ..
```

### 9. Start the server

```bash
node dist/index.js start-server [port]
```

The server provides:
- HTTP API for phase execution and replies
- WebSocket API for Big Boss UI (capnweb)
- Static file serving for the UI at `http://localhost:3001`

### 10. Check project status

```bash
node dist/index.js status <project-id>
```

## Architecture

- **Orchestrator** (`orchestrator.ts`) — Deterministic state machine. Manages project state, configuration, and delegates phase execution.
- **Phase Executor** (`phase-executor.ts`) — Runs hiring sessions (agentic-loop) and team execution (agentic-team) for each phase. Handles phase transitions automatically.
- **State Bridge** (`state-bridge.ts`) — Bidirectional conversion between agentic-team's `AgentTeamState` and Waterfell's TOML/Markdown state format, with perfect round-trip fidelity.
- **MCP Tools Factory** (`mcp-tools.ts`) — Creates shared MCP clients (file ops via agent-mcp, web search via Tavily) once per phase, shared across all agents.
- **@waterfell/agentic-team** — Reusable library for coordinating agent teams. Manager assigns tasks, team members execute, with built-in ask/tell messaging and suspension/resumption.
- **@waterfell/agentic-loop** — Reusable library for single-agent multi-turn LLM conversations with tool calling.
- **State Manager** (`state-manager.ts`) — Reads/writes `state.toml` and `events.jsonl`.
- **Agent Context Assembler** (`agent-context.ts`) — Builds system prompts for agent sessions, including role charters, memories, phase contracts, and workspace context.
- **Project Creator** (`project-creator.ts`) — Implements the bootstrap sequence (project state, repo branches, Manager agent).
- **Tool Filter** (`tool-filter.ts`) — Enforces role/phase-based tool policies.
- **HTTP Server** (`server.ts`) — Express server with phase execution and reply endpoints.

## Key Concepts

- **Phases**: requirements → design → architecture → execution_planning → implementation → test_fix → acceptance
- **Hiring Session**: A single agentic-loop call where the Manager writes phase artifacts and hires team members before team execution begins.
- **Team Execution**: An agentic-team run where the Manager assigns tasks and team members work autonomously until the phase goal is complete.
- **Agents**: LLM contexts with roles (Manager, Architect, Engineer, etc.). System prompts are assembled by Waterfell with memories and context; agentic-team stays generic.
- **Tasks**: Work units assigned by the Manager to team members. Task IDs are continuous across phases (`T-0001`, `T-0002`, ...).
- **State**: All canonical state lives in `state.toml` (TOML for structure, Markdown for narrative). Agentic-team state is persisted to this format via callbacks and can be reconstructed for resumption.
- **Messages**: Ask/tell communication between agents and Big Boss. Agents suspend when waiting for replies and resume when answered.

## Phase Execution Flow

```
Project Created (Manager exists)
       │
       ▼
┌─────────────────────────────────────┐
│  For each phase:                    │
│                                     │
│  1. Hiring Session (agentic-loop)   │
│     • Manager writes charter/contract│
│     • Manager hires team members    │
│     • Manager calls task_complete   │
│                                     │
│  2. Team Execution (agentic-team)   │
│     • Manager assigns tasks         │
│     • Team members work             │
│     • Ask/tell messaging            │
│     • BigBoss questions → pause     │
│     • Manager calls task_complete   │
│       when phase goal is met        │
│                                     │
│  3. Auto-transition to next phase   │
└─────────────────────────────────────┘
```

## CLI Commands

```
start-server [port]                     Start HTTP server (default port: 3000)
init                                    Initialize workspace structure
create-project <name> [desc]            Create a new project
run-phase <project>                     Execute the current phase (hiring + team)
run-project <project>                   Run all phases to completion
generate-context <project> <agent>      Show agent context (system prompt)
status <project>                        Show project status
inbox <project>                         Show pending asks for Big Boss
reply <project> <message-id> <message>  Reply to an ask and resume execution
help                                    Show help
```

## HTTP API

```
POST /api/projects/:projectId/run-phase     Execute the current phase
POST /api/projects/:projectId/run-project   Run all phases to completion
POST /api/projects/:projectId/reply         Deliver BigBoss reply and resume
     Body: { "messageId": "M-0001", "reply": "Your answer" }
GET  /health                                Health check
```

The capnweb WebSocket API at `/api/ws` provides the full Big Boss UI interface (project listing, state queries, message handling, transcript streaming).

## Development

```bash
npm run dev    # Dev mode: runs server (port 3001) and UI (port 3002) with hot reload
npm run build  # Build once
```

In dev mode:
- Server runs on `http://localhost:3001` with auto-restart on code changes
- UI runs on `http://localhost:3002` with Parcel dev server (React dev mode + hot reload)
- Access the UI at `http://localhost:3002`
- UI automatically connects to API server at port 3001

## Testing

```bash
# State bridge tests (bidirectional conversion fidelity)
node --import tsx --test test/state-bridge.test.ts

# Agentic-team tests
cd packages/agentic-team && npm test

# Agentic-loop tests
cd packages/agentic-loop && npm test
```

## Configuration

Environment variables:
- `AI_PROVIDER` — LLM provider: `ollama`, `openai`, or `anthropic` (default: `ollama`)
- `AI_MODEL` — Model name (default varies by provider)
- `AI_API_KEY` — API key for OpenAI/Anthropic (not needed for Ollama)
- `OLLAMA_BASE_URL` — Ollama server URL (default: `http://127.0.0.1:11434`)
- `AGENT_MCP_DOCKER_IMAGE` — Docker image for agent-mcp (default: `node:24`)
- `TAVILY_API_KEY` — API key for Tavily web search (optional)

## Documentation

- [Waterfell Specification](waterfell-spec.md) — Complete architecture specification
- [Agentic Team README](packages/agentic-team/README.md) — Team coordination library
- [Agentic Loop README](packages/agentic-loop/README.md) — Single-agent loop library