# Waterfell: Design & Architecture Specification

## 1. Philosophy and Design Goals

### 1.1 Core Philosophy

**Waterfell** is an agent-orchestrated software development system that intentionally revives a *waterfall-style development process*, adapted for an environment where most contributors are highly capable AI agents rather than humans.

The core belief is:

> The rigor, explicit decision-making, and checkpointing of waterfall development produced good software historically — it was abandoned mainly because it was too slow for human teams.
>
> With AI agents operating at machine speed, that tradeoff reverses.

Waterfell aims to:

* Preserve **clarity, traceability, and intentionality**
* Avoid the chaos and fragility of unstructured multi-agent swarms
* Keep a **human (the Big Boss)** in control of goals and tradeoffs
* Make *all state inspectable, auditable, and human-readable*

---

### 1.2 Non-Goals

Waterfell explicitly does **not**:

* Define how software is versioned, released, or deployed externally
* Enforce Agile/Scrum practices
* Replace the human decision-maker
* Automatically “do the right thing” without explicit instruction

Waterfell is a **development control plane**, not a deployment platform.  Integration environments are treated as external systems. Waterfell records how they are accessed and used, and Waterfell agents may interact with them, but Waterfell does not manage them itself.

---

## 2. High-Level Architecture

### 2.1 Major Components

Waterfell consists of four major conceptual layers:

#### 1) **Big Boss (Human)**

* Owns goals, constraints, and non-negotiable rules
* Approves tradeoffs the system cannot resolve
* Decides if/when work is published externally
* Observes agent output streams and project status via UI

#### 2) **Manager (LLM Agent)**

* Runs the waterfall process
* Completes phases when objectives are met
* Instantiates other agents
* Assigns tasks
* Decides when phases are complete
* Asks the Big Boss questions when judgment is required

The Manager is the *process authority*, not the system authority.

---

#### 3) **Orchestrator (Code, not an agent)**

The orchestrator is a deterministic system, not an AI.

It:

* Maintains canonical project state
* Enforces phase ordering
* Prepares agent contexts (system prompts)
* Gates tool access by role and phase
* Records all state changes
* Delegates phase execution to the **Phase Executor**, which coordinates hiring sessions and team runs

It does **not**:

* Interpret natural language
* Decide what is "done"
* Enforce best practices

Think of it as a **state machine + prompt assembler + phase coordinator**.

---

#### 5) **@waterfell/agentic-team (Library)**

A reusable library for coordinating a team of AI agents working toward a shared goal. During each phase's team execution stage:

* The Manager agent assigns tasks and coordinates the team
* Team members execute tasks autonomously
* Built-in ask/tell messaging handles inter-agent and BigBoss communication
* Agents suspend when blocked and resume when replies arrive
* The library runs an autonomous loop until the goal is complete or agents are blocked on external input

Waterfell uses agentic-team as a generic coordination engine — all Waterfell-specific context (memories, charters, phase contracts) is assembled into system prompts by the orchestrator before being passed to the library.

---

#### 6) **@waterfell/agentic-loop (Library)**

A reusable library for running single-agent multi-turn LLM conversations with tool calling. Used by:

* The hiring session (Manager decides team composition in a single agentic-loop call)
* agentic-team internally (each agent's work session is an agentic-loop call)

---

#### 4) **Agents (LLMs with roles)**

Agents adopt explicit personas and responsibilities, such as:

* Architect
* Designer
* UI Engineer
* Backend Engineer
* QA Engineer
* DevOps Engineer

Agents:

* Have **role-specific global memory**
* Have **repo-local memory**
* Work only on tasks assigned by the Manager
* Interact using explicit tools (MCPs)

---

## 3. Waterfall Process Model

Waterfell uses a **monotonic waterfall lifecycle**:

1. Requirements
2. Design
3. Architecture
4. Execution Planning
5. Implementation
6. Test + Fix
7. Acceptance

Key properties:

* Phases never go backwards
* Knowledge can be amended forward
* Iteration is allowed *within* phases (especially Implementation ↔ Test+Fix)
* Phase completion is a **Manager decision**, not an automated checklist
* Within a phase, there may be **multiple iterations** of task completion.  
* The split between implementation and test+fix is about **focus** and outcomes, not about which code can be modified.  During both phases, tests can be written and code can be changed.  
* In all phases, additional tasks can be added if the Manager deems it necessary to complete the goals.

---

## 4. Phase Contracts

Each phase has a **Phase Contract**, authored by the Manager.

A Phase Contract:

* Defines what objectives apply *for this project*
* Explicitly waives non-applicable objectives
* Defines what evidence will be used to judge completion
* Records open questions and assumptions

Phase Contracts are **human-readable markdown**, but their existence and status are tracked in structured state.

---

## 5. Agent Model

**Important:** Agents are not persistent entities or running processes. They are **runtime contexts** assembled by the orchestrator around LLM calls. Each agent session is a fresh LLM invocation with a carefully constructed agent context (system prompt) that includes role-specific memories, project context, and task details. The goal is to develop specialist knowledge through curated memories, making each agent more effective than trying to cram everything into a single context window.

### 5.1 Agent Identity

* Agents are identified by **human-readable names** in the canonical format: `<Name>#<n>` where `n` is a positive integer (e.g. `Alice#1`, `Morgan#2`)
* The name *is* the canonical identity within a project
* No UUIDs are used anywhere
* Names are guaranteed unique per project
* "Day" (context window count) is a property, not part of the name

History is immutable; agents are never renamed retroactively.

---

### 5.2 Agent Lifecycle

* Manager instantiates agents
* Orchestrator prepares the agent context
* Agents work until they end the day or complete tasks
* Agents may be retired but remain in history

---

### 5.3 Agent “Day” Model

A day represents one agent context window.

A day ends when:

The agent voluntarily calls end_the_day, or

The orchestrator forces a wrap due to context limits

On day end:

The agent produces a resumable summary (markdown)

The orchestrator increments the day counter

The next agent context includes the summary

---


## 6. Agent Context

An **agent context** is the *system prompt* at the start of a new agent session.

It is assembled by the orchestrator and contains, in order:

1. **Header**

   * Project
   * Phase
   * Agent name, role, day
   * Task ID
   * Repo scope

2. **Big Boss Imperatives**

   * Global MUST / MUST NOT rules

3. **Role Charter**

   * What the role optimizes for
   * Coordination and escalation rules
   * Tool usage discipline

4. **Phase Contract Snapshot**

   * Purpose
   * Applicable objectives
   * Waived objectives
   * Relevant open questions

5. **Global Role Memories**

   * Curated role-specific notes

6. **Repo-Local Role Memories**

   * Repo-specific notes for that role

7. **Task Brief**

   * Succinct Manager-authored description
   * Objective, non-goals, deliverables, constraints, DoD

8. **Previous Day Summary** (if any)

   * What was done
   * Current state
   * Next steps
   * Blockers

9. **Workspace Context**

   * Repo locations
   * Active branch
   * Where to write `.waterfell` notes
   * Publication policy (local-only by default)

10. **How to Proceed**

* Explicit instruction to begin or ask questions

## 6.2 Memory Selection Algorithm 

Waterfell uses a deterministic, bounded memory inclusion strategy.

3.1 Memory sources

For any agent instantiation:
Global role memory: `waterfell/roles/<role>/index.md`
Repo-local role memory: `<repo>/.waterfell/roles/<role>/index.md`
Previous day summary (if exists): from `projects/<project>/logs/agents/<agent>/summaries/day-*.md`

3.2 Memory creation rules
When an agent ends its day (for any reason), the following occurs.
A new prompt is created and passed to an LLM that includes the entire context from the previous day, minus the initial system prompt (the agent context).  The LLM is asked to summarize this with a goal of making a concise summary of the day's work that includes key learnings, challenges, and next steps, but omits things like tool calls, file text, thinking tokens, and other details that will not be relevant to future interactions.  This summary is then stored in `projects/<project>/agents/<agent>/summaries/day-*.md`.

---

## 7. Repository and Workspace Model

### 7.1 Workspace Setup

Before any project exists:

* Big Boss configures Waterfell with repo URLs
* Orchestrator clones all repos locally

This is **infrastructure**, not a DevOps responsibility.

---

### 7.2 Project Creation

When a project is created:

* Orchestrator creates a **project branch** in *all repos*
* Branches are local only by default
* `.waterfell/` folders may be written even if no code changes occur

This enables planning-phase repo exploration and memory storage.

Waterfell supports exactly one active project at a time; other projects may exist on disk but are inactive.

---

## 8. State and Storage Model

### 8.1 Canonical Rule

> **If the orchestrator needs to reason about it, it lives in TOML.**
> **If it’s for humans or LLMs to read/write, it’s markdown.**

---

### 8.2 TOML (Canonical, Structured)

Used for:

* Workspace configuration
* Roles and name pools
* Phase definitions
* Tool policies
* **Per-project canonical state**

The orchestrator never parses markdown.

---

### 8.3 Markdown (Narrative Artifacts)

Used for:

* Project charter
* Phase contracts
* Task briefs
* Decisions
* Agent logs and summaries
* Repo-local memories

TOML stores **paths only**, never markdown content.

---

## 9. File Hierarchy (Desired Shape)

### Main Waterfell Repo

```
waterfell/
  config/
    workspace.toml
    roles.toml
    phases.toml
    tool_policies.toml

  imperatives/
    big_boss.md

  projects/
    <project_id>/
      state.toml          # canonical project state
      project.md
      glossary.md
      risk_register.md

      phase/
        01-requirements/
          contract.md
          summary.md
        02-design/
          contract.md
          summary.md
        ...

      tasks/
        T-0001/
          brief.md
          notes.md

      messages/
        M-0001.md            # ask/tell message content
        M-0002.md

      conversations/         # agentic-team conversation histories (for resumption)
        requirements/
          Morgan#1.json
          Bailey#1.json
        design/
          Morgan#1.json
          ...

      decisions/
        D-0001/
          question.md
          answer.md

      logs/
        agents/
          Alice#1/
            day-001/
              transcript.toml    # Structured conversation metadata
              0001-um.md         # Individual content files (4-digit + type code)
              0002-ar.md
              0003-tc.md
              0004-tr.md
              ...
            day-002/
              transcript.toml
              0001-um.md
              ...
            summaries/
              day-001.md
              day-002.md
        orchestrator/

      events.jsonl
```

---

### Per-Repo `.waterfell/`

```
repo/
  .waterfell/
    roles/
      ui_engineer/
        index.md
        notes/
    tasks/
      T-0001/
        notes.md
```

---

## 10. Decisions (Resolved)

* **Waterfall model chosen**
  → AI speed eliminates waterfall’s historical latency cost.

* **Manager instantiates agents**
  → Keeps orchestration intentional and avoids agent sprawl.

* **Orchestrator is not an agent**
  → Determinism, debuggability, and auditability.

* **Agent names are canonical IDs (no UUIDs)**
  → Human readability outweighs rename flexibility; history is immutable.

* **Project branches created in all repos up front**
  → Enables repo-local planning memories even without code changes.

* **Commits allowed locally, pushes never automatic**
  → Big Boss owns publication; Waterfell runs a private dev team.

* **TOML for state, Markdown for communication**
  → Clear boundary between machine logic and human/LLM reasoning.

---

## 11. Status

This document defines:

* The **essence** of Waterfell
* Its governing philosophy
* Its architectural boundaries
* Its data model split
* Its intended developer experience

It is intentionally **not** a full technical schema or implementation spec.

---

# Appendix A: Technical Specification

## A.1 Canonical Configuration Files (TOML)

All TOML files are **machine-authored and machine-consumed**.
Humans may inspect and occasionally edit them, but they are not narrative documents.

### A.1.1 `config/workspace.toml`

**Purpose:**
Defines the workspace and repository registry. Used by the orchestrator to materialize repos and branches.

**Required fields**

```toml
version = 1
workspace_name = "string"
repos_root = "string"              # relative path

default_project_branch_prefix = "string"
default_base_branch = "string"
```

**Repo entries**

```toml
[[repo]]
id = "string"                      # stable identifier
display_name = "string"
url = "string"
default_branch = "string"
local_path = "string"
tags = ["string"]
```

**Invariants**

* `id` is unique
* `local_path` is deterministic
* Orchestrator never infers repo structure dynamically

---

### A.1.2 `config/roles.toml`

**Purpose:**
Defines valid roles and agent name pools.

```toml
version = 1
unique_names_across_roles = true

[[role]]
id = "string"                      # e.g. "ui_engineer"
display_name = "string"
names = ["Alice", "Ava", "Arthur"]
```

**Invariants**

* `id` is stable across projects
* Names are allocated per project and never reused
* Name + numeric suffix is the canonical agent ID

---

### A.1.3 `config/phases.toml`

**Purpose:**
Defines the canonical phase graph.

```toml
version = 1

[[phase]]
id = "string"
order = integer
display_name = "string"
```

**Invariants**

* Phase order is strictly increasing
* Orchestrator enforces monotonic progression
* No branching or conditional phases at the system level

---

### A.1.4 `config/tool_policies.toml`

**Purpose:**
Defines which MCP tools are available to which roles in which phases.

```toml
version = 1

default_allow = ["tool_id"]

[[policy]]
role = "role_id"
phase = "phase_id"
allow = ["tool_id"]
deny = ["tool_id"]        # optional
```

**Resolution rules**

1. Exact `(role, phase)` match
2. `(role, *)` fallback (optional)
3. `default_allow`

**Precedence:**
* `deny` trumps `allow` (if a tool appears in both, it is denied)
* Explicit policy overrides `default_allow`

---

## A.2 MCP Tool Specification

### A.2.1 agent-mcp (primary).  This already exists in ~/code/agent-mcp.

| Tool               | Purpose           | Notes                    |
| ------------------ | ----------------- | ------------------------ |
| `list_dir`         | Directory listing | depth + hidden control   |
| `search_text`      | ripgrep search    | regex supported          |
| `read_excerpt`     | Partial file read | ≤100KB                   |
| `read_file`        | Full file read    | ≤100KB                   |
| `explore_code`     | Symbol extraction | tree-sitter              |
| `apply_patch`      | Code edits        | anchor + drift detection |
| `create_directory` | FS mutation       | parents auto             |
| `create_file`      | FS mutation       | overwrite allowed        |
| `read_file_info`   | Metadata only     | safe                     |
| `delete_file`      | FS mutation       | recursive                |
| `docker_shell`     | Commands          | sandboxed Ubuntu 24.04   |

---

### A.2.2 Coordination tools

Coordination tools are provided by the `@waterfell/agentic-team` library automatically during team execution. During the hiring session, only `hire_team_member` is provided by Waterfell.

**Hiring session tools** (provided by Waterfell's phase-executor):

| Tool                 | Role    | Semantics                             |
| -------------------- | ------- | ------------------------------------- |
| `hire_team_member`   | Manager | hire new team member with role        |
| `task_complete`      | Manager | end the hiring session (built-in)     |

**Team execution tools** (provided automatically by agentic-team):

| Tool                          | Role    | Semantics                                      |
| ----------------------------- | ------- | ---------------------------------------------- |
| `ask`                         | all     | ask another agent or Big Boss (suspends)        |
| `tell`                        | all     | send message (reply or unsolicited)             |
| `get_task_brief`              | members | re-read current task details                    |
| `check_team_status`           | Manager | see all agents and tasks                        |
| `assign_task`                 | Manager | creates task and assigns to team member         |
| `wait_for_task_completions`   | Manager | suspend until assigned tasks complete            |
| `task_complete`               | all     | complete current task (members) or goal (Manager)|

Domain tools (file operations, search, etc.) are provided by MCP clients shared across all agents in the phase, filtered by Waterfell's tool policies.

**`ask` tool semantics:**

When an agent calls `ask(to="AgentName", question="...")`:

1. agentic-team creates a message record with `type="ask"`, `status="pending"`
2. The agent's session **suspends** via agentic-loop's suspension mechanism
3. Waterfell persists the message to `state.toml` and writes message content to markdown via callbacks
4. If the target is another team member: agentic-team delivers the message when that agent runs, and the reply unblocks the asking agent automatically
5. If the target is "BigBoss": `team.run()` returns with `blockedAgents` — execution pauses until BigBoss replies via the UI/CLI
6. When a reply arrives, the asking agent's session resumes with the answer in their conversation history

**`tell` tool semantics:**

When an agent calls `tell(to="AgentName", message="...", inReplyTo="M-0001")`:

1. agentic-team creates a message record with `type="tell"`, `status="delivered"`
2. If `inReplyTo` references an ask, that ask's status changes to `"delivered"` and the blocked agent is unblocked
3. Waterfell persists the message via callbacks

**Big Boss interaction:**

When an agent asks BigBoss:
* `team.run()` returns with the blocked agent info
* The question appears in Big Boss web UI (or CLI inbox)
* Big Boss replies via UI or `waterfell reply <project-id> <message-id> "answer"`
* Waterfell calls `team.deliverMessageReply()` then `team.run()` to resume

**Message state structure:**

Messages are tracked in `state.toml`:

```toml
[[messages]]
id = "M-0001"
from = "Morgan#1"
to = "BigBoss"
type = "ask"  # or "tell"
message_path = "projects/<project_id>/messages/M-0001.md"
created_at = "2026-01-20T10:00:00Z"
status = "pending"  # "pending" | "answered" for asks, "delivered" for tells
in_reply_to = ""    # message ID if replying to an ask
```

Agent records include:

```toml
[[agents]]
name = "Bailey#1"
role = "backend_engineer"
status = "active"
waiting_for_message_id = ""  # set to message ID when blocked on ask
# ... other fields
```

**`assign_task` tool semantics (Manager only, during team execution):**

When Manager calls `assign_task(assignee, title, brief)`:

1. agentic-team creates task with `status="queued"` (or `"active"` if assignee is idle)
2. Waterfell persists the task to `state.toml` and writes the brief to markdown via callbacks
3. If assignee is idle, agentic-team activates the task and runs the agent automatically
4. If assignee is busy, the task queues and activates when the current task completes

**`task_complete` tool semantics:**

When a team member calls `task_complete(summary)`:

1. agentic-team marks the task as `completed`
2. agentic-team sends a notification to the task creator (Manager)
3. If the agent has queued tasks, the next one activates automatically
4. Waterfell persists the completion to `state.toml` via callbacks

When the Manager calls `task_complete(summary)`:

1. agentic-team marks the overall goal as complete
2. `team.run()` returns with `complete: true`
3. Waterfell's phase-executor transitions to the next phase automatically

---

## A.3 Phase Transition Rules

### A.3.1 Phase State Machine

Phases have exactly three orchestrator-visible states:

```text
not_started → active → complete
```

Rules:

* Phase transitions happen automatically: the hiring session marks a phase `active`, and the phase-executor marks it `complete` when the team goal is met.
* Orchestrator does not evaluate completion — this is determined by the Manager calling `task_complete` during team execution.
* If a phase does not apply to a project, the Manager should note this in the phase contract and immediately complete the phase goal. The Manager's role charter should guide this judgment.

---

### A.3.2 Transition API (conceptual)

| Action                   | Actor            | Effect                            |
| ------------------------ | ---------------- | --------------------------------- |
| Phase contract declared  | Phase Executor   | phase → active (during hiring)    |
| Manager calls task_complete | Phase Executor | phase → complete, advance to next |

Note: Phases are automatically made active when the hiring session completes. Phase contracts are planning documents written by the Manager during the hiring session.

---

## A.4 Task State Machine

Tasks are **canonical structured objects** in `state.toml`.

### A.4.1 Task states

agentic-team manages three task states internally:

```text
queued → active → completed
```

These are mapped to Waterfell's `state.toml` representation via the state-bridge:

| agentic-team | state.toml |
|-------------|------------|
| `queued`    | `queued`   |
| `active`    | `active`   |
| `completed` | `done`     |

**Automatic task queuing (handled by agentic-team):**

When a task is assigned to an agent:
- If the agent is idle (no current task), the task immediately transitions to `active`
- If the agent is busy, the task remains `queued`
- When an agent completes their current task, agentic-team automatically activates the next queued task for that agent

---

### A.4.2 Task invariants

* Task belongs to exactly one phase
* Task assignee is exactly one agent
* An agent can have at most one active task at a time
* An agent can have multiple tasks in `queued` status
* agentic-team enforces transition legality and automatic queue processing

**Task dependencies:**

Task briefs may reference other tasks as dependencies (documented in markdown), but neither agentic-team nor the orchestrator enforces dependency tracking. The Manager is responsible for not assigning dependent tasks until prerequisites are completed.

**Task assignment workflow:**

When Manager calls `assign_task(assignee, title, brief)` during team execution:
1. agentic-team creates task record
2. Waterfell persists the task to `state.toml` and writes the brief to markdown (via callbacks)
3. If assignee is idle: task activates immediately, agent runs automatically
4. If assignee is busy: task queues, activates when current task completes

---

## A.5 Agent Lifecycle

### A.5.1 Agent instantiation

Triggered by Manager.

Orchestrator:

* Allocates unique name
* Assigns role
* Sets `day = 1`
* Prepares agent context
* Records agent in `state.toml`

---

### A.5.2 Day increment

Triggered by `end_the_day`.

Effects:

* Agent summary written to markdown
* `day += 1`
* New agent context generated
* Previous agent context excluded from summary

---

### A.5.3 Retirement

Agent remains in state forever.

```toml
status = "inactive"
```

No deletion.

---

## A.6 Agent Context Assembly Algorithm

**Inputs**

* `state.toml`
* role definition
* phase definition
* tool policy
* markdown artifacts (by path)

**Steps**

1. Load canonical state
2. Resolve role + phase tool allowlist
3. Load Big Boss imperatives
4. Load phase contract markdown
5. Load global role memories
6. Load repo-local role memories
7. Load task brief markdown
8. Load previous-day summary (if any)
9. Emit structured prompt in fixed section order

**Guarantee**

* Deterministic ordering
* No markdown parsing
* Size bounded by available context and memory hierarchy

---

### A.6.1 Agent Transcript Structure

Agent conversation transcripts are stored in a structured format that separates metadata from content:

```
projects/<project_id>/logs/agents/<agent_name>/day-<NNN>/
  transcript.toml          # Metadata and structure (append-only)
  0001-um.md              # Content file for first entry (user message)
  0002-ar.md              # Content file for second entry (assistant response)
  0003-tc.md              # Tool call
  0004-tr.md              # Tool result
  ...
```

**Filename format:** `<NNNN>-<TT>.md`
- `NNNN`: 4-digit zero-padded sequence number (0001, 0002, etc.)
- `TT`: Two-character type code

**Type Codes:**

| Code | Type              | Description                           |
|------|-------------------|---------------------------------------|
| `um` | user              | User message/input                    |
| `ar` | assistant_text    | Assistant response (text output)      |
| `at` | assistant_thinking| Assistant internal reasoning/context  |
| `tc` | tool_call         | Tool invocation with arguments        |
| `tr` | tool_result       | Tool execution result                 |
| `er` | error             | Error message or exception            |

**transcript.toml format:**

```toml
version = 1
agent_name = "Morgan#1"
agent_day = 1
project_id = "P-2026-001"
started_at = "2024-01-15T10:30:00Z"
completed_at = "2024-01-15T11:45:00Z"  # Optional, set when day ends

[[entries]]
type = "user"                # user | assistant_text | assistant_thinking | tool_call | tool_result | error
timestamp = "2024-01-15T10:30:00Z"
content_file = "0001-um.md"
turn = 1                     # Optional turn number

[[entries]]
type = "assistant_text"
timestamp = "2024-01-15T10:30:15Z"
content_file = "0002-ar.md"
turn = 1

[[entries]]
type = "tool_call"
timestamp = "2024-01-15T10:30:15Z"
tool_name = "read_file"      # Optional tool name for tool_call/tool_result types
content_file = "0003-tc.md"
turn = 1

[[entries]]
type = "tool_result"
timestamp = "2024-01-15T10:30:16Z"
tool_name = "read_file"
content_file = "0004-tr.md"
turn = 1
```

**Benefits:**
- Append-only TOML enables real-time streaming to UI via WebSocket
- Separate content files allow for resuming conversations
- Structured metadata makes conversation analysis possible
- Content files are individually readable markdown
- Supports incremental loading (metadata first, content on demand)

**Real-time updates:**
- Each time an entry is added, the full transcript.toml is sent to UI via WebSocket
- UI uses immersed-react to manage transcript state
- UI can fetch individual content files on demand via RPC

## A.7 File Hierarchy Constants (Orchestrator-Owned)

These paths are **code constants**, not configurable:

```text
projects/<project_id>/state.toml
projects/<project_id>/phase/<nn>-<phase>/
projects/<project_id>/tasks/<task_id>/
projects/<project_id>/decisions/<decision_id>/
projects/<project_id>/logs/agents/<agent_name>/
repos/<repo_id>/.waterfell/
```

TOML stores **references**, not structure.

---

### A.7.1 Canonical State Files (Flexible Schema)

**`projects/<project_id>/state.toml`**

This file holds the current canonical state of the project. Its schema is intentionally **not rigidly specified** and will evolve as implementation proceeds.

Expected contents include (but are not limited to):
* Project metadata (id, name, created_at, active status)
* Current phase and phase history
* Phase contract records (status, paths)
* Agent records (name, role, status, day, scope, waiting_for_message_id)
* Task records (id, title, phase, status, assignee, dependencies, paths)
* Repo state (branches, base SHAs, last sync times)
* Message/communication state (messages with ask/tell tracking)

The orchestrator owns this file and is the only component that parses it.

**`projects/<project_id>/events.jsonl`**

This file provides an append-only audit trail of significant orchestrator actions.

Each line is a JSON object representing one event. The exact schema will evolve during implementation, but events include types such as:
* `project_created`
* `workspace_prepared`
* `agent_instantiated`
* `task_created`
* `task_assigned`
* `task_state_changed`
* `phase_contract_declared`
* `phase_completed`

Each event will include at minimum: `event_id`, `timestamp`, `type`, `actor`, and event-specific `data`.

The orchestrator appends to this file; no other component writes to it.

---

### A.7.2 Local Git Workflow

**Commit creation:**

* Any agent may create git commits in their repo scope using the `git_commit` tool
* Commits are created as needed based on what the Manager or Big Boss have instructed
* Commit messages are not standardized by the system, but may be governed by Big Boss imperatives (e.g., "MUST reference task IDs in commit messages")
* Orchestrator never auto-commits
* All commits remain local to the project branch

**Push policy:**

* Pushes to remote repos require explicit Big Boss approval
* Default behavior: all work stays local until Big Boss instructs otherwise

---

---

## A.8 Technology Choices

### A.8.1 Orchestrator Core

* **Language:** TypeScript
* **Reason:** async-heavy, MCP-native, strong ecosystem
* **Responsibilities:** state, prompting, gating, logging, phase coordination

---

### A.8.2 Agent Execution

* **Coordination:** `@waterfell/agentic-team` — manages team of agents working toward a phase goal
* **Agent loop:** `@waterfell/agentic-loop` — single-agent multi-turn LLM conversations with tool calling
* **LLM providers:** OpenAI, Anthropic, Ollama (via Vercel AI SDK)
* **Domain tools:** MCP (agent-mcp for file ops, Tavily for web search)
* **Context model:** system prompts assembled by orchestrator with memories, charters, contracts

---

### A.8.3 Performance / Systems Components

* **Language:** Rust
* **Use cases:**

  * repo scanning
  * diffing
  * validation
  * long-running background tasks

---

### A.8.4 UI Layer (Big Boss Interface)

* **Framework:** React
* **Libraries:**

  * `immersed`
  * `type-router-react`
  * `react-capnweb`
* **Focus:** observability, decision routing, live agent streams

---

## A.9 Error Handling Philosophy

* Orchestrator errors are **fatal and explicit**
* Agent errors are **recoverable and logged**
* State corruption halts execution
* No silent fallbacks

---

## A.10 Extensibility Principles

* New roles → add to `roles.toml`
* New phases → add to `phases.toml`
* New tools → add MCP + policy
* No behavior inferred from markdown content



# A.11 Project Bootstrap and Phase Execution

## Preconditions (Workspace is installed)

Before any project exists:

1. **Workspace registry exists** (`config/workspace.toml`, `config/roles.toml`, `config/phases.toml`, `config/tool_policies.toml`).
2. Orchestrator has cloned all repos locally under `repos/`.
3. Orchestrator can write to the Waterfell repo and the repos in the workspace.

No agents exist yet.

---

## Step 0 — Big Boss creates a project

**Trigger:** Big Boss action in UI or CLI: `create-project "Project Name"`

**Big Boss provides (minimum):**

* `project_name`
* Optional seed description (free text)
* Optional repo subset (defaults to all workspace repos)
* Optional initial constraints or priorities

---

## Step 1 — Orchestrator creates canonical project state

**Orchestrator writes:**

* `projects/<project_id>/state.toml` with:

  * `project_id`, `project_name`, `created_at`
  * `active = true`
  * `current_phase = "requirements"`
  * `phase_entered_at = now`
  * `repo_ids = [...]`
  * artifact path pointers

**Orchestrator logs event:**

* `project_created`

---

## Step 2 — Orchestrator prepares repo workspace for the project

For each repo in `repo_ids`:

1. Ensure repo exists at `repos/<repo_id>` and is a valid git repo.
2. Record `base_sha` = HEAD of base branch at time of branching.
3. Create and checkout local project branch.

**Orchestrator logs event:**

* `workspace_prepared`

---

## Step 3 — Orchestrator materializes the initial narrative placeholders

Orchestrator creates empty markdown files if missing:

* `projects/<project_id>/project.md`
* `projects/<project_id>/glossary.md`
* `projects/<project_id>/risk_register.md`
* Phase contract and summary placeholders for all phases

**Orchestrator logs event:**

* `project_artifacts_initialized`

---

## Step 4 — Orchestrator instantiates the Manager agent

* Allocate name from Manager name pool: e.g. `Morgan#1`
* Create agent record in `state.toml`
* Create log directories

**Orchestrator logs event:**

* `agent_instantiated` (role=manager)

No bootstrap task is created. Phase execution is triggered separately.

---

## Step 5 — Phase execution begins

**Trigger:** Big Boss runs `run-phase <project-id>` or `run-project <project-id>` (or via HTTP API).

Each phase executes in two stages:

### Stage 1: Hiring Session (single agentic-loop call)

The Manager runs alone with file tools and the `hire_team_member` tool.

**Manager responsibilities:**

1. **Write phase artifacts** using file tools:
   * For the first phase: write Project Charter (`project.md`) and phase contract
   * For subsequent phases: write the phase contract, informed by previous phase output
2. **Hire team members** using `hire_team_member(role, scopeRepos)`:
   * Orchestrator allocates unique names from the role name pool
   * Agent records are created in `state.toml`
3. **Call `task_complete`** to end the hiring session

**Orchestrator actions after hiring session:**

* Marks the phase contract as `active`
* Increments Manager's day counter

### Stage 2: Team Execution (agentic-team run)

An `AgentTeam` is created with the Manager + all hired team members:

* Each agent receives a system prompt assembled by the orchestrator (with memories, charter, phase contract, workspace context)
* Domain tools (MCP file ops, search) are shared across all agents via a single set of MCP clients
* Tools are filtered per agent by role/phase policy
* Task and message IDs continue from Waterfell's counters for auditability

**Autonomous execution loop (`team.run()`):**

1. Manager assigns tasks to team members via `assign_task`
2. Manager calls `wait_for_task_completions` to suspend while team works
3. Team members work on tasks, using file tools and ask/tell for communication
4. When tasks complete, Manager is notified and resumes
5. Manager reviews, assigns more work, or calls `task_complete` to complete the phase goal

**If agents ask BigBoss:**

* `team.run()` returns with blocked agent info
* Execution pauses until BigBoss replies
* After reply, `team.run()` resumes

**State persistence:**

All state changes are persisted via agentic-team callbacks:
* Tasks → `state.toml` + brief/notes markdown files
* Messages → `state.toml` + message markdown files
* Conversation histories → JSON files for resumption
* The state-bridge module provides bidirectional conversion with full round-trip fidelity

### Stage 3: Phase transition

When `team.run()` returns with `complete: true`:

* Phase is marked complete in `state.toml`
* Project transitions to the next phase
* The cycle repeats from Stage 1 for the new phase

---

## Summary of Responsibilities (clear ownership)

### Orchestrator does (always deterministic)

* project state creation and persistence
* repo cloning + project branch creation
* Manager instantiation
* agent context assembly (system prompts with memories, charters, contracts)
* tool policy enforcement (filtering per role/phase)
* MCP client lifecycle (shared per phase)
* state-bridge: bidirectional conversion between agentic-team state and Waterfell TOML/Markdown
* logging + events
* phase transition

### Phase Executor does (coordination logic)

* runs hiring sessions (agentic-loop)
* creates and runs agent teams (agentic-team)
* persists team state changes via callbacks
* extracts BigBoss questions from blocked agents
* triggers phase transitions on goal completion

### Manager does (agent judgment)

* writes phase artifacts (charter, contracts)
* hires team members
* assigns tasks with detailed briefs
* coordinates team via ask/tell
* decides when phase goal is met
* asks Big Boss questions when judgment is required


## A.12 Examples 

1. Agent contexts (Manager + UI Engineer)
2. Task briefs (simple + cross-repo)
3. Phase contracts (Requirements + Design-skipped + Test+Fix)

They follow the spec: TOML stores paths; these are the **markdown contents** of the artifacts referenced by those paths, and the agent context is the **system prompt text** the orchestrator generates.

---

## 1) Agent context examples

### 1.1 Manager agent context (Day 1, bootstrap)

**(first prompt shown to `Morgan#1`, Manager)**

```text
Project: P-2026-001 — “Faster Search Results”
Phase: requirements
You are: Manager
Agent: Morgan#1
Day: 1
Current Task: T-0000 — Project bootstrap (charter + phase contract)
Scope: project-wide

[Big Boss Imperatives]
- MUST use React for all UI.
- MUST use tabs, not spaces.
- MUST use Jest for JS/TS tests.
- MUST avoid adding new dependencies without asking the Big Boss.
- MUST keep changes local-only (no pushing to remotes) unless explicitly instructed by the Big Boss.

[Role Charter: Manager]
You run the Waterfell process.
- Own phase governance: ensure each phase has a Phase Contract and a clear completion summary.
- Own dispatch: instantiate agents and assign tasks.
- Own coordination: resolve disputes, request clarification, and route questions.
- Escalate to Big Boss when policy/scope/tradeoffs require human judgment.
Operating rules:
- Prefer clarity over speed when writing contracts/briefs. Make ambiguity explicit.
- Use `ask` early if the Big Boss’s intent is unclear.
- Keep tasks small and well-scoped; one agent should have one active task at a time.

[Tool Discipline]
- You can ask other agents and the Big Boss for input.
- You can create tasks and instruct agents, but do not “do the work” yourself unless necessary.
- You may use repo exploration tools to understand scope, but delegate implementation.

[Phase Contract Snapshot]
No contract declared yet for this phase.
Your first responsibility is to draft:
- Project charter (projects/P-2026-001/project.md)
- Requirements phase contract (projects/P-2026-001/phase/01-requirements/contract.md)

[Global Role Memories: Manager]
- roles/manager/index.md (present)
- roles/manager/notes/process_basics.md
- roles/manager/notes/writing_good_task_briefs.md

[Task Brief]
Task ID: T-0000
Objective:
- Produce initial project charter and requirements phase contract suitable for Big Boss review.
Deliverables:
- Draft charter markdown at: projects/P-2026-001/project.md
- Draft Phase Contract at: projects/P-2026-001/phase/01-requirements/contract.md
Definition of Done:
- Charter clearly states goals, non-goals, constraints, and success metrics.
- Contract states which downstream artifacts/phases are required vs likely waived.
- Any ambiguous requirements are converted into explicit open questions to ask the Big Boss.

[Previous Day Summary]
(none)

[Workspace Context]
- Workspace repos are cloned under: repos/
- Project branch exists locally in ALL repos: P-2026-001
- Repo-local notes live in: <repo>/.waterfell/
- Publication: do not push to remotes unless explicitly instructed by Big Boss.

[How to Proceed]
1) Draft the charter and requirements contract.
2) If anything about scope is ambiguous, ask the Big Boss using `ask`.
3) After drafting, assign tasks for the Requirements phase (research, repo exploration, etc.) as needed.
```

---

### 1.2 UI Engineer agent context (Day 2, repo-scoped, with previous day)

**(first prompt shown to `Uma#1`, UI Engineer, continuing work)**

```text
Project: P-2026-001 — “Faster Search Results”
Phase: implementation
You are: UI Engineer
Agent: Uma#1
Day: 2
Current Task: T-0012 — Add loading skeleton for search results page
Scope: repo: webapp

[Big Boss Imperatives]
- MUST use React for all UI.
- MUST use tabs, not spaces.
- MUST use Jest for JS/TS tests.
- MUST avoid adding new dependencies without asking the Big Boss.
- MUST keep changes local-only (no pushing to remotes) unless explicitly instructed by the Big Boss.

[Role Charter: UI Engineer]
You are a senior UI Engineer focused on user interaction and UI correctness.
- Optimize for: correct behavior, consistency with existing UI patterns, maintainable components.
- Coordinate: ask the Designer for UX intent and the Manager for scope clarification.
- Keep changes scoped: avoid drive-by refactors unless required.
Operating rules:
- If you encounter unclear requirements, ask the Manager before guessing.
- If you need API behavior clarified, ask the Backend Engineer or Architect via `ask`.

[Tool Discipline]
- Prefer `search_text` + `read_excerpt` before `read_file`.
- Use `explore_code` to locate relevant components quickly.
- Use `apply_patch` for edits; avoid manual editing outside the tool.
- Run tests via `docker_shell` and log results in your notes.

[Phase Contract Snapshot]
Phase: Implementation
Applicable objectives:
- Implement planned tasks for UI changes
- Record deviations discovered during implementation
Waived objectives:
- (none relevant)
Open questions relevant to you:
- None currently

[Global Role Memories: UI Engineer]
- roles/ui_engineer/index.md
- roles/ui_engineer/notes/component_patterns.md
- roles/ui_engineer/notes/testing_ui_with_jest.md

[Repo-Local Role Memories: webapp]
- repos/webapp/.waterfell/roles/ui_engineer/index.md
- repos/webapp/.waterfell/roles/ui_engineer/notes/search_page_structure.md
- repos/webapp/.waterfell/roles/ui_engineer/notes/ui_style_conventions.md

[Task Brief]
Task ID: T-0012
Brief path: projects/P-2026-001/tasks/T-0012/brief.md
Notes path: projects/P-2026-001/tasks/T-0012/notes.md

[Previous Day Summary]
Summary path: projects/P-2026-001/logs/agents/Uma#1/summaries/day-001.md
Key points:
- Located SearchResultsPage component at src/pages/SearchResultsPage.tsx
- Skeleton should appear when query pending and no results yet
- Created <SearchResultsSkeleton/> component in src/components/search/
- Next steps: wire skeleton into state machine, add Jest test for loading state

[Workspace Context]
Repo path: repos/webapp
Branch: P-2026-001
Repo-local notes: repos/webapp/.waterfell/
Publication: local-only by default; no pushing.

[How to Proceed]
1) Read the task brief and your notes.
2) Implement remaining wiring + tests.
3) If you change UI behavior beyond the brief, ask the Manager before proceeding.
```

---

## 2) Task brief examples

### 2.1 Simple UI task brief

**Path:** `projects/P-2026-001/tasks/T-0012/brief.md`

```markdown
# Task Brief — T-0012: Add loading skeleton for search results page

## Objective
When a search query is submitted and results are still loading, show a visual loading skeleton instead of an empty page or spinner-only UI.

## Non-goals
- Do not redesign the search page.
- Do not change backend API behavior.
- Do not add new UI dependencies.

## Deliverables
- A reusable `SearchResultsSkeleton` component consistent with existing styling.
- Skeleton shown only when:
  - query is pending AND
  - no results are currently displayed
- Unit test(s) verifying skeleton visibility rules.

## Constraints
- React only.
- Tabs not spaces.
- Jest test framework.
- Keep changes limited to `webapp` repo.

## Definition of Done
- Skeleton displays in the correct loading scenarios and does not display otherwise.
- Jest tests pass for affected component(s).
- Notes updated with what changed and where.

## Pointers
- Existing page: `src/pages/SearchResultsPage.tsx`
- Search state hook: `src/hooks/useSearch.ts`
- Existing skeleton patterns: `src/components/common/`
```

---

### 2.2 Cross-repo task brief (UI + API contract alignment)

**Path:** `projects/P-2026-001/tasks/T-0006/brief.md`

```markdown
# Task Brief — T-0006: Add `latencyMs` to search response and surface in UI debug panel

## Objective
Expose backend-measured search latency to support performance validation.

## Non-goals
- Do not change user-facing UI (only debug panel).
- Do not change query behavior or ranking logic.
- Do not add new dependencies.

## Deliverables
Backend (`api` repo):
- Add optional field `latencyMs: number` to the search response payload.
- Update relevant API tests.

UI (`webapp` repo):
- Display `latencyMs` in existing debug panel when present.
- Add Jest unit test for debug panel rendering when latency present/absent.

## Constraints
- Backward compatible: UI must not break if field absent.
- Local branches only; do not push without Big Boss approval.

## Definition of Done
- API returns `latencyMs` and tests pass.
- UI displays `latencyMs` in debug panel and tests pass.
- Task notes include exact files changed.

## Dependencies
- Depends on task T-0005: "Architecture decision D-0003 must be resolved first."

Note: The Manager should not assign this task until T-0005 is accepted.

## Pointers
- API search handler: `src/search/handler.rs`
- Response types: `src/api/types.rs`
- UI debug panel: `src/components/debug/SearchDebugPanel.tsx`
```

---

## 3) Phase contract examples

### 3.1 Requirements phase contract (bootstrap example)

**Path:** `projects/P-2026-001/phase/01-requirements/contract.md`

```markdown
# Phase Contract — Requirements (P-2026-001)

## Phase Purpose
Define the problem, scope boundaries, and success criteria for “Faster Search Results” so downstream phases can proceed with minimal ambiguity.

## Applicable Objectives
- [ ] Define goals, non-goals, constraints, and success metrics
- [ ] Identify impacted repos and owners/roles needed
- [ ] Determine which downstream phases/artifacts are required vs likely waived
- [ ] Convert ambiguous areas into explicit open questions

## Waived Objectives
- None

## Required Evidence
- Updated project charter (`projects/P-2026-001/project.md`)
- List of impacted repos in canonical state (TOML) and reflected in charter
- At least one measurable success metric (e.g. p95 latency reduction target)

## Expected Roles
- Manager (required)
- Architect (recommended)
- DevOps (recommended)
- Backend Engineer (recommended)
- UI Engineer (optional, depending on UI impact)

## Open Questions
- What is the target latency improvement and on which metric? (Big Boss)
- Are we allowed to add instrumentation fields to API responses? (Big Boss)
- Is this change allowed to modify UI behavior, or must it be invisible? (Big Boss)

## Risks & Assumptions
- Risk: performance improvements may require architectural changes in caching/query pipeline.
- Assumption: we can measure latency reliably in current infra.

## Amendments
- 2026-01-20: Initial draft (Morgan#1)
```

---

### 3.2 Design phase contract (explicitly skipping user flows for perf-only change)

**Path:** `projects/P-2026-001/phase/02-design/contract.md`

```markdown
# Phase Contract — Design (P-2026-001)

## Phase Purpose
Confirm whether any user-visible behavior changes are expected and define any required behavior-level contracts for debugging/observability.

## Applicable Objectives
- [ ] Identify whether user-visible behavior changes (UI/UX) are in scope
- [ ] Specify behavior for any new debug/observability surfaces (if applicable)
- [ ] Specify error semantics if API response fields change

## Waived Objectives
- User flows / interaction narratives — this project is performance-only with no UX changes
- Glossary updates — no new user-facing terminology expected

## Required Evidence
- Written statement: “No user-visible UX changes” (in `projects/P-2026-001/phase/02-design/summary.md`)
- If adding debug panel fields: brief behavior spec for debug panel output

## Expected Roles
- Manager
- Designer (optional; only if a new debug surface is added)
- Architect (for feasibility)

## Open Questions
- Is showing latency in a debug panel acceptable? (Big Boss)

## Risks & Assumptions
- Assumption: we can keep all behavior changes invisible except optional debug output.

## Amendments
- 2026-01-20: Initial draft (Morgan#1)
```

---

### 3.3 Test + Fix phase contract (explicit permission to modify code)

**Path:** `projects/P-2026-001/phase/06-test-fix/contract.md`

```markdown
# Phase Contract — Test + Fix (P-2026-001)

## Phase Purpose
Validate that the implemented changes meet acceptance criteria and correct defects discovered during testing.

## Applicable Objectives
- [ ] Run defined test suite(s) and record results
- [ ] Perform integration validation (as defined in Execution Planning)
- [ ] Fix defects uncovered by tests/integration checks
- [ ] Document any known limitations and get Big Boss acceptance if needed

## Waived Objectives
- None

## Required Evidence
- Test summary recorded in `projects/P-2026-001/phase/06-test-fix/summary.md`
- For each high-severity defect: task created + disposition recorded
- Integration validation notes (paths referenced by tasks or summary)

## Expected Roles
- QA Engineer (required)
- DevOps Engineer (required if integration environment involved)
- UI/Backend Engineers (as needed for fixes)
- Manager (required)

## Open Questions
- None

## Risks & Assumptions
- Risk: performance improvements may regress relevance; ensure baseline checks exist.
- Assumption: integration environment access instructions exist and are current.

## Amendments
- 2026-01-22: Initial draft (Morgan#1)
```

---

## 4) End-of-day summary example (bonus, since it’s often needed)

**Path:** `projects/P-2026-001/logs/agents/Uma#1/summaries/day-001.md`

```markdown
# End of Day Summary

## What I did
- Found `SearchResultsPage` and the loading state logic in `useSearch`.
- Implemented `SearchResultsSkeleton` component scaffold under `src/components/search/`.
- Verified it visually using local dev run.

## Current state
- Branch: P-2026-001
- Repos touched: webapp
- Files modified:
  - src/components/search/SearchResultsSkeleton.tsx (new)
  - src/pages/SearchResultsPage.tsx (not yet wired)
- Tests run + results:
  - Not run yet

## Decisions made
- Skeleton should only show when loading AND results list is empty to avoid flicker.

## Next steps
1. Wire skeleton into `SearchResultsPage` rendering logic.
2. Add Jest tests for skeleton visibility rules.
3. Run unit tests and record results in notes.

## Blockers / Questions
- None
```


## End of Technical Appendix

This appendix, combined with the prior architectural document, defines **Waterfell v1** at sufficient fidelity to implement the orchestrator, agent runtime, and UI without ambiguity.
