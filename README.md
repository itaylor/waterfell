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
- Hires the Manager agent
- Creates the bootstrap task T-0000 (includes charter, contract, and hiring team)

### 6. Build and start the UI (optional but recommended)

```bash
cd ui
npm install
npm run build
cd ..
```

### 7. Start the server

```bash
node dist/index.js start-server [port]
```

The server provides:
- HTTP API for running agents
- WebSocket API for Big Boss UI (capnweb)
- Static file serving for the UI at `http://localhost:3001`

### 8. Check project status

```bash
node dist/index.js status <project-id>
```

## Architecture

For detailed information on the agentic loop integration, see [docs/agentic-loop-integration.md](docs/agentic-loop-integration.md).

- **Orchestrator** (TypeScript) - Deterministic state machine that maintains canonical state
- **HTTP Server** (Express) - Provides API for running agents and UI integration
- **Agent Session Wrapper** - Integrates @waterfell/agentic-loop library with Waterfell tools and persistence
- **@waterfell/agentic-loop** - Reusable agentic loop library (multi-turn conversations with tool calling)
- **State Manager** - Reads/writes `state.toml` and `events.jsonl`
- **Agent Context Assembler** - Builds system prompts for agent sessions
- **Project Creator** - Implements bootstrap sequence
- **Tool Filter** - Enforces role/phase-based tool policies

## Key Concepts

- **Phases**: requirements → design → architecture → execution_planning → implementation → test_fix → acceptance
- **Agents**: LLM contexts with roles (Manager, Architect, UI Engineer, etc.)
- **Tasks**: Work units assigned to agents
- **Agent Context**: The system prompt given to an agent session, containing all context
- **State**: All canonical state lives in `state.toml` (TOML for structure, Markdown for narrative)
- **Messages**: Ask/tell communication between agents and Big Boss, tracked in state with blocking
- **Day Logs**: Full conversation logs for each agent's work day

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

## Status

✅ **Full multi-agent system working end-to-end!**

Implemented:
- ✅ Project creation and bootstrap sequence (A.11)
- ✅ State management (state.toml + events.jsonl)
- ✅ Agent context assembly with full history
- ✅ Phase and task state machines
- ✅ Agent lifecycle (hiring, day tracking, retirement)
- ✅ Config system (workspace, roles, phases, tool policies)
- ✅ HTTP server for agent execution
- ✅ LLM integration (OpenAI, Anthropic, Ollama via @waterfell/agentic-loop)
- ✅ **Multi-turn agent conversations** with tool calling
- ✅ **Agentic loop library** - Extracted to reusable @waterfell/agentic-loop package
- ✅ **Tool policy enforcement** (role/phase-based filtering)
- ✅ **Coordination tools**: ask, tell, teammates, hire_team_member, assign_task, mark_task_complete, end_the_day, complete_phase
- ✅ **File operation tools** via agent-mcp (list_dir, read_file, create_file, apply_patch, etc.)
- ✅ **Structured transcript logging** - TOML metadata with separate content files for streamability and resume support
- ✅ **Real-time transcript streaming** - WebSocket push notifications to UI via capnweb
- ✅ **Message system** - ask/tell with agent blocking on pending asks
- ✅ **Big Boss UI** - React app with capnweb WebSocket communication

Working example:
```bash
# Initialize workspace
node dist/index.js init

# Create a project
node dist/index.js create-project "My Project"

# Start the server
node dist/index.js start-server 3001

# Run the Manager agent (in another terminal or via curl)
curl -X POST 'http://localhost:3001/api/projects/<project-id>/agents/Morgan%231/run' \
  -H "Content-Type: application/json" \
  -d '{"message": "Please complete your bootstrap task."}'

# Check status
node dist/index.js status <project-id>
```

Configuration (environment variables):
- `AI_PROVIDER` - LLM provider: "ollama", "openai", or "anthropic" (default: "ollama")
- `AI_MODEL` - Model name (default varies by provider)
- `AI_API_KEY` - API key for OpenAI/Anthropic (not needed for Ollama)
- `OLLAMA_BASE_URL` - Ollama server URL (default: "http://127.0.0.1:11434")
- `AGENT_MCP_DOCKER_IMAGE` - Docker image for agent-mcp (default: "node:24")
- `TAVILY_API_KEY` - API key for Tavily web search (optional)

What works now:
- Manager agent completes bootstrap (creates charter, contract, hires team)
- Manager hires other agents (UI Engineer, Backend Engineer, etc.)
- Manager assigns tasks to team members
- Agents ask Big Boss questions (blocking until answered)
- Full multi-turn conversations with tool calls
- Day logs capture all agent activity
- **Big Boss UI** - web interface for managing projects and answering agent questions

Next steps:
- Multi-project support (UI already supports it)
- Agent-to-agent communication (delivering tells to active sessions)
- Summary generation on end_the_day (agentic-loop supports this via callbacks)
- Phase contract declaration and transitions
- UI components for viewing structured transcripts
- Session resumption (agentic-loop supports this - needs integration)

## Documentation

- [Agentic Loop Integration Guide](docs/agentic-loop-integration.md) - Advanced features and configuration
- [Migration Complete](MIGRATION_COMPLETE.md) - Details of the agentic-loop migration
- [Waterfell Specification](waterfell-spec.md) - Complete architecture specification
