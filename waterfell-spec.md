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
* Declares phase contracts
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
* Prepares agent runtime contexts (“runtime packets”)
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

### 5.1 Agent Identity

* Agents are identified by **human-readable names**, e.g. `Alice#1`
* The name *is* the canonical identity within a project
* No UUIDs are used anywhere
* Names are guaranteed unique per project
* “Day” (context window count) is a property, not part of the name

History is immutable; agents are never renamed retroactively.

---

### 5.2 Agent Lifecycle

* Manager instantiates agents
* Orchestrator prepares the runtime packet
* Agents work until they end the day or complete tasks
* Agents may be retired but remain in history

---

## 6. Runtime Packet (Agent Context)

A **runtime packet** is the *first prompt* in a new agent context window.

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
            summaries/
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
| `assign_task`        | Manager, Big Boss | creates task                  |
| `mark_task_complete` | all               | agent claims completion       |
| `instruct`           | Manager, Big Boss | imperative instruction        |
| `end_the_day`        | all               | produce resumable summary     |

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
| `declare_phase_contract` | Manager | phase → active   |
| `amend_phase_contract`   | Manager | no state change  |
| `complete_phase`         | Manager | phase → complete |
| `skip_phase`             | Manager | phase → skipped  |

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

* `queued → active` (Manager)
* `active → blocked` (Agent or Manager)
* `active → done` (Agent)
* `done → accepted` (Manager)
* `done → rejected` (Manager)
* `blocked → active` (Manager)

No implicit transitions.

---

### A.4.2 Task invariants

* Task belongs to exactly one phase
* Task assignee is exactly one agent
* Dependencies must be acyclic
* Orchestrator enforces transition legality only

---

## A.5 Agent Lifecycle

### A.5.1 Agent instantiation

Triggered by Manager.

Orchestrator:

* Allocates unique name
* Assigns role
* Sets `day = 1`
* Prepares runtime packet
* Records agent in `state.toml`

---

### A.5.2 Day increment

Triggered by `end_the_day`.

Effects:

* Agent summary written to markdown
* `day += 1`
* New runtime packet generated
* Previous runtime packet excluded from summary

---

### A.5.3 Retirement

Agent remains in state forever.

```toml
status = "inactive"
```

No deletion.

---

## A.6 Runtime Packet Assembly Algorithm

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
5. Load global role memory index + selected notes
6. Load repo-local memory index + selected notes
7. Load task brief markdown
8. Load previous-day summary (if any)
9. Emit structured prompt in fixed section order

**Guarantee**

* Deterministic ordering
* No markdown parsing
* Size bounded by memory selection rules

---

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

---

## End of Technical Appendix

This appendix, combined with the prior architectural document, defines **Waterfell v1** at sufficient fidelity to implement the orchestrator, agent runtime, and UI without ambiguity.
