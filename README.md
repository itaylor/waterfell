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

This runs the bootstrap sequence from the spec:
- Creates project state and directory structure
- Creates project branches in all repos
- Instantiates the Manager agent
- Creates the bootstrap task T-0000

### 6. Generate agent context

```bash
node dist/index.js generate-context <project-id> <agent-name>
```

This outputs the agent context (system prompt) for the agent.

### 7. Check project status

```bash
node dist/index.js status <project-id>
```

## Architecture

- **Orchestrator** (TypeScript) - Deterministic state machine that maintains canonical state
- **State Manager** - Reads/writes `state.toml` and `events.jsonl`
- **Agent Context Assembler** - Builds system prompts for agent sessions
- **Project Creator** - Implements bootstrap sequence

## Key Concepts

- **Phases**: requirements → design → architecture → execution_planning → implementation → test_fix → acceptance
- **Agents**: LLM contexts with roles (Manager, Architect, UI Engineer, etc.)
- **Tasks**: Work units assigned to agents
- **Agent Context**: The system prompt given to an agent session, containing all context
- **State**: All canonical state lives in `state.toml` (TOML for structure, Markdown for narrative)

## Development

```bash
npm run dev    # Watch mode
npm run build  # Build once
```

## Status

✅ **Core orchestrator + LLM integration working!**

Implemented:
- ✅ Project creation and bootstrap sequence (A.11)
- ✅ State management (state.toml + events.jsonl)
- ✅ Agent context assembly
- ✅ Phase and task state machines
- ✅ Agent instantiation and lifecycle
- ✅ Config system (workspace, roles, phases, tool policies)
- ✅ CLI interface
- ✅ LLM integration (OpenAI SDK with Ollama support)
- ✅ Agent execution with full context awareness

Working example:
```bash
./waterfell.sh init
./waterfell.sh create-project "My Project"
./waterfell.sh status <project-id>
./waterfell.sh generate-context <project-id> <agent-name>
./waterfell.sh run-agent <project-id> <agent-name> "Your message"
```

Configuration (environment variables):
- `OPENAI_API_KEY` - API key (default: "ollama" for local)
- `OPENAI_BASE_URL` - Base URL (default: "http://127.0.0.1:11434/v1")
- `OPENAI_MODEL` - Model name (default: "gpt-oss:20b-128k")

Next steps:
- MCP tool integration (coordination tools + agent-mcp)
- Tool calling support for agent actions
- Multi-turn agent conversations
- UI for Big Boss interaction
- Tool gating based on role/phase policies
