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

It does **not**:

* Interpret natural language
* Decide what is “done”
* Enforce best practices

Think of it as a **state machine + prompt assembler**.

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

### A.2.2 Coordination MCP tools

| Tool                 | Role              | Semantics                     |
| -------------------- | ----------------- | ----------------------------- |
| `teammates`          | all               | returns active roster         |
| `ask`                | all               | ask another agent or Big Boss |
| `tell`               | all               | send message (reply or unsolicited) |
| `hire_team_member`   | Manager, Big Boss | hire new team member with role |
| `assign_task`        | Manager, Big Boss | creates task with brief       |
| `mark_task_complete` | all               | agent claims completion       |
| `end_the_day`        | all               | produce resumable summary     |
| `complete_phase`     | Manager, Big Boss | complete phase and advance    |
| `git_commit`         | all (if enabled)  | create git commit             |

**`ask` tool semantics:**

When an agent calls `ask(to="AgentName", question="...")`:

1. Orchestrator creates a message record in `state.toml` with:
   * `type="ask"`
   * `status="pending"`
   * `message_path` pointing to message markdown file
2. Orchestrator sets calling agent's `waiting_for_message_id` to the new message ID
3. Agent session **ends** - agent is blocked until answer arrives
4. While waiting, any incoming asks/tells to the waiting agent accumulate but are not delivered
5. When target agent (or Big Boss) sends a `tell` with `in_reply_to=<message_id>`, the ask status changes to `"answered"`
6. Orchestrator clears `waiting_for_message_id` on the calling agent
7. Next time calling agent runs, their context includes:
   * Original conversation history
   * Their ask and the answer
   * Any other messages that arrived while waiting (in order)
8. Agent continues working and can respond to any asks they received

**`tell` tool semantics:**

When an agent calls `tell(to="AgentName", message="...", in_reply_to="M-0001")`:

1. Orchestrator creates a message record with:
   * `type="tell"`
   * `status="delivered"`
   * `in_reply_to` field set if this is replying to an ask
   * `message_path` pointing to message markdown file
2. If `in_reply_to` references an ask, that ask's status changes to `"answered"`
3. If target agent is waiting for this message, their `waiting_for_message_id` is cleared
4. If target agent has an active session, message is injected as next user message
5. If target agent has no active session, message queues for their next session start

**Big Boss interaction:**

When an agent asks Big Boss:
* Ask appears in Big Boss web UI
* Big Boss reviews and types response in UI
* Big Boss response is sent via `tell` back to the asking agent
* Agent's session resumes with the answer

When Big Boss asks an agent:
* Works identically to agent-to-agent asks
* Agent receives message in their context and uses `tell` to respond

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

**`assign_task` tool semantics:**

When Manager calls `assign_task(title, brief, assignee, phase, scopeRepos, dependsOn)`:

1. Orchestrator creates task record with `status="queued"`
2. Orchestrator writes brief to task brief file
3. Brief is also included in agent's initial message when they start
4. If assignee has no `current_task_id`:
   * Task immediately transitions to `active`
   * Agent's `current_task_id` is set to this task
   * Agent is auto-started with brief in initial message
5. If assignee already has a `current_task_id`:
   * Task stays in `queued` status
   * When agent completes current task, queued task automatically activates

**`mark_task_complete` tool semantics:**

When an agent calls `mark_task_complete(taskId, completionSummary)`:

1. Orchestrator marks task as `done`
2. Orchestrator saves completion summary to task notes file
3. Orchestrator clears agent's `current_task_id`
4. Orchestrator sends automatic `tell` to task creator (Manager) with completion notification
5. Orchestrator checks for queued tasks assigned to this agent
6. If queued task found, it becomes the agent's new `current_task_id` and agent is auto-started

**`complete_phase` tool semantics:**

When Manager calls `complete_phase(phase, summary)`:

1. Orchestrator marks phase as `complete` in state
2. Orchestrator transitions project to next phase
3. Summary is logged for phase completion record

**Usage guidance:**

* Use `ask` when you need information to proceed with your work
* Use `tell` to reply to asks or share important updates
* Avoid excessive unsolicited tells - respect others' focus
* Use `assign_task` with detailed briefs - include Objective, Required Actions, Deliverables, Definition of Done
* Call `complete_phase` when all phase objectives are met
* Role charters provide specific guidance on communication patterns

---

## A.3 Phase Transition Rules

### A.3.1 Phase State Machine

Phases have exactly four orchestrator-visible states:

```text
not_started → active → complete
                     → skipped
```

Rules:

* Only **Manager** can initiate transitions
* Orchestrator does not evaluate completion
* `skipped` must be explicitly declared

---

### A.3.2 Transition API (conceptual)

| Action                   | Actor   | Effect           |
| ------------------------ | ------- | ---------------- |
| `complete_phase`         | Manager | phase → complete, advance to next |
| `skip_phase`             | Manager | phase → skipped, advance to next  |

Note: Phases are automatically active when entered. Phase contracts are planning documents but do not require formal declaration.

---

## A.4 Task State Machine

Tasks are **canonical structured objects** in `state.toml`.

### A.4.1 Task states

```text
queued → active → done → accepted
              → blocked
              → rejected
```

**Allowed transitions**

* `queued → active` (Orchestrator - automatic when agent becomes available, or Manager explicitly)
* `active → blocked` (Agent or Manager)
* `active → done` (Agent)
* `done → accepted` (Manager)
* `done → rejected` (Manager)
* `blocked → active` (Manager)

**Automatic task queuing:**

When a task is assigned to an agent:
- If the agent has no `current_task_id`, the task immediately transitions to `active` and the agent is auto-started
- If the agent already has a `current_task_id`, the new task remains `queued`
- When an agent completes their current task (marks it `done`), the orchestrator automatically:
  1. Clears the agent's `current_task_id`
  2. Finds the oldest `queued` task assigned to that agent
  3. Sets it as the agent's `current_task_id` and transitions it to `active`
  4. Auto-starts the agent with the new task

This ensures agents work through their task queue sequentially without transcript overwrites.

---

### A.4.2 Task invariants

* Task belongs to exactly one phase
* Task assignee is exactly one agent
* An agent can have at most one `current_task_id` (active task) at a time
* An agent can have multiple tasks in `queued` status
* Orchestrator enforces transition legality and automatic queue processing

**Task dependencies:**

Task briefs may reference other tasks as dependencies (documented in markdown), but the orchestrator does not enforce dependency tracking. The Manager is responsible for not starting dependent tasks until prerequisite tasks are completed.

**Task assignment workflow:**

When Manager calls `assign_task(title, brief, assignee, ...)`:
1. Orchestrator creates task record with `status="queued"`
2. Orchestrator writes task brief to file
3. If assignee has no current task:
   - Task transitions to `active`
   - Agent's `current_task_id` is set
   - Agent is auto-started with brief in initial message
4. If assignee already has a current task:
   - Task stays `queued`
   - Agent will automatically start it when current task completes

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
* **Responsibilities:** state, prompting, gating, logging

---

### A.8.2 Agent Execution

* **LLM interface:** internal (no Claude Code, no tmux)
* **Protocol:** MCP
* **Context model:** resumable, day-based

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



# A.11 Manager Bootstrap Sequence

## Preconditions (Workspace is installed)

Before any project exists:

1. **Workspace registry exists** (`config/workspace.toml`, `config/roles.toml`, `config/phases.toml`, and optional tool policy definition in code or TOML).
2. Orchestrator has cloned all repos locally under `repos/`.
3. Orchestrator can write to the Waterfell repo and the repos in the workspace.

No agents exist yet.

---

## Step 0 — Big Boss creates a project

**Trigger:** Big Boss action in UI: “Create Project”

**Big Boss provides (minimum):**

* `project_name`
* Optional seed description (free text)
* Optional repo subset (defaults to all workspace repos)
* Optional initial constraints or priorities (these may just be written into `project.md` seed)

---

## Step 1 — Orchestrator creates canonical project state

**Orchestrator writes:**

* `projects/<project_id>/state.toml` with:

  * `project_id`, `project_name`, `created_at`
  * `active = true` (and deactivates any currently active project)
  * `current_phase = "requirements"`
  * `phase_entered_at = now`
  * `repo_ids = [...]`
  * artifact path pointers:

    * `big_boss_imperatives_path`
    * `project_charter_path`
    * `glossary_path`
    * `risk_register_path`
  * `events_path` + `next_event_id`

**Orchestrator logs event:**

* `project_created`

---

## Step 2 — Orchestrator prepares repo workspace for the project

For each repo in `repo_ids`:

1. Ensure repo exists at `repos/<repo_id>` and is a valid git repo.
2. Determine base branch:

   * `default_branch` from workspace config
3. Record `base_sha` = HEAD of base branch at time of branching.
4. Create local branch named `project_branch` (typically `P-<project_id>` or exactly `<project_id>` per config).
5. Checkout the project branch locally.

**Orchestrator updates `state.toml`:**

* `project_branch`
* `[[repo_state]]` entries (repo_id, base_branch, base_sha, checked_out_branch, last_sync_at)

**Orchestrator logs event:**

* `workspace_prepared`

> Note: You’ve chosen to create project branches in *all* repos even if no code is changed, to support `.waterfell/` memory writes during planning. This step makes that possible.

---

## Step 3 — Orchestrator materializes the initial narrative placeholders (optional but helpful)

Even though orchestrator doesn’t parse markdown, it’s useful to create the file scaffolding so the Manager has stable paths to write into.

Orchestrator creates empty markdown files if missing:

* `projects/<project_id>/project.md`
* `projects/<project_id>/glossary.md`
* `projects/<project_id>/risk_register.md`
* `projects/<project_id>/phase/01-requirements/contract.md`
* `projects/<project_id>/phase/01-requirements/summary.md` (may remain empty until completion)

**Orchestrator logs event:**

* `project_artifacts_initialized`

---

## Step 4 — Orchestrator instantiates the Manager agent

**Allocation:**

* Allocate name from Manager name pool: e.g. `Morgan#1`
* Create agent record with:

  * `role="manager"`
  * `status="active"`
  * `day=1`, `day_status="ok"`
  * `scope_repos=[]` (project-wide)
  * `current_task_id=""`
  * log paths

**Orchestrator updates `state.toml`:**

* adds `[[agent]]` record for Manager

**Orchestrator logs event:**

* `agent_instantiated` (role=manager)

---

## Step 5 — Orchestrator creates Manager's bootstrap task(s)

To avoid circularity ("who writes the first contract?"), orchestrator creates an explicit initial task assigned to Manager.

Create task in `state.toml`:

* `T-0000` (or deterministic id)
* title: "Bootstrap: draft charter, requirements contract, and hire team"
* phase: `requirements`
* status: `active`
* assignee: `Morgan#1`
* scope_repos: `[]`
* depends_on: `[]`
* `brief_path = projects/<project_id>/tasks/T-0000/brief.md` (created as placeholder)
* notes path placeholder as well

Orchestrator creates placeholder markdown:

* `projects/<project_id>/tasks/T-0000/brief.md`

The brief includes instructions to:
* Draft the project charter
* Draft the requirements phase contract
* Hire team members with appropriate roles using `hire_team_member` tool

**Orchestrator logs event:**

* `task_created`
* `task_assigned`

---

## Step 6 — Orchestrator builds Manager's agent context and starts the Manager session

Orchestrator generates the agent context for `Morgan#1`:

Includes:

* Header: project, phase=requirements, agent=Manager, day=1, task=T-0000
* Big Boss imperatives (from `imperatives/big_boss.md`)
* Manager role charter + tool discipline
* Phase contract snapshot: “not yet declared”
* Global manager memories (from `roles/manager/...`)
* Task brief pointer (and/or contents, but per your spec, agent context can include content of markdown artifacts for LLM context)
* Workspace context (branches exist locally, no pushing)
* How to proceed

Then the orchestrator begins the Manager’s “Day 1” context.

---

## Step 7 — Manager produces the Requirements artifacts

Now we are in agent land.

**Manager responsibilities in Requirements bootstrap:**

1. Draft/seed the Project Charter:

   * writes to `projects/<project_id>/project.md`
2. Draft Requirements phase contract:

   * writes to `projects/<project_id>/phase/01-requirements/contract.md`
   * This is a planning document outlining phase objectives and approach
3. Optionally seed:

   * glossary
   * risk register

Note: The phase is already active when entered. No formal declaration is needed. The Manager will call `complete_phase` when requirements work is finished and it's time to move to design.

---

## Step 8 — Manager asks Big Boss any open questions

If the contract or charter contains open questions, Manager uses:

* `ask(to="BigBoss", question_path=...)`

Orchestrator:

* creates message record in TOML (canonical)
* routes UI notification
* does not block automatically (blocking is a Manager decision)

---

## Step 9 — Manager hires team members for Requirements work

Now that the contract exists and the initial project framing is present, Manager begins building the team and assigning work.

Manager repeats:

1. `hire_team_member(role=..., scope_repos=...)` to bring on a new team member
2. `assign_task(...)` to that team member

**Critical:** Manager hires team members; orchestrator only prepares them.

### Team member hiring sequence

When Manager hires a team member:

**Orchestrator:**

* allocates unique name from pool, e.g. `Alice#1` (Architect), `Oscar#1` (DevOps)
* creates agent record in `state.toml`
* generates that agent's agent context (role+phase appropriate)
* starts agent session

**Orchestrator logs event:**

* `agent_instantiated`

---

## Step 10 — Manager completes bootstrap task

When charter + requirements contract exist and initial dispatch is underway:

Manager:

* updates `T-0000` notes/evidence markdown (optional)
* calls `mark_task_complete(T-0000)`

Orchestrator:

* sets task state `active → done`

Manager then reviews their own task (or Big Boss does) and:

* marks `done → accepted`

---

## Summary of Responsibilities (clear ownership)

### Orchestrator does (always deterministic)

* project state creation and persistence
* repo cloning + project branch creation
* manager instantiation
* agent context assembly
* tool gating
* logging + events
* message routing / inboxing

### Manager does (agent judgment)

* writes initial narrative artifacts
* writes phase contract document (planning artifact)
* asks Big Boss questions
* completes phase when objectives are met
* hires team members
* assigns tasks
* decides phase completion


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
