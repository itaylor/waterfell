# Waterfell Spec Changes: Ask/Tell Communication Model

## Summary

Updated the agent communication model from `ask`/`instruct` to `ask`/`tell` with proper message state tracking and agent blocking semantics.

## Key Changes

### 1. Replaced `instruct` with `tell`

**Before:**
- `ask` - ask another agent or Big Boss
- `instruct` - imperative instruction (Manager/Big Boss only)

**After:**
- `ask` - ask another agent or Big Boss (all roles)
- `tell` - send message, either as reply or unsolicited (all roles)

### 2. Added Message State Tracking

New state structure in `state.toml`:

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

### 3. Added Agent Blocking on Ask

New field in agent records:

```toml
[[agents]]
name = "Bailey#1"
role = "backend_engineer"
status = "active"
waiting_for_message_id = ""  # set to message ID when blocked on ask
# ... other fields
```

### 4. Ask/Tell Flow

**When agent asks a question:**
1. Message created with `status="pending"`
2. Calling agent's `waiting_for_message_id` set
3. Agent session **ends** (blocked)
4. Incoming messages accumulate but are not delivered while waiting
5. When answered via `tell`, ask status → `"answered"`
6. Agent's `waiting_for_message_id` cleared
7. Next session includes original conversation + answer + accumulated messages
8. Agent continues working

**When agent tells:**
1. Message created with `status="delivered"`
2. If replying to an ask (`in_reply_to` set), that ask status → `"answered"`
3. If target is waiting for this reply, they are unblocked
4. If target has active session, message injected as next user message
5. If target has no active session, message queues for next session

### 5. Big Boss Integration

- Big Boss gets web UI (not CLI) for viewing/responding to asks
- When agent asks Big Boss, it works identically to agent-to-agent asks
- Big Boss uses `tell` to respond
- When Big Boss asks an agent, agent uses `tell` to respond

### 6. Design Rationale

**Symmetry:** Big Boss and agents communicate the same way (async messages)

**Clarity:** `ask` = request information, `tell` = provide information

**Blocking:** Agents wait for answers before proceeding, preventing context thrashing

**Flexibility:** Any agent can `tell` any other agent (with role charter guidance on proper usage)

**Simplicity:** Unified message model instead of separate mechanisms for different communication types

## Implementation Notes

### Message Delivery
- Active session: inject as next user message in conversation
- No active session: queue for next session start after system prompt
- Waiting agent: accumulate but don't deliver until unblocked

### Tool Policies
Both `ask` and `tell` available to all agents in all phases (default policy).
Role charters provide guidance on appropriate usage to avoid disruption.

### File Structure
Message content stored in markdown files at:
`projects/<project_id>/messages/M-<id>.md`

### Status Values
- **Asks**: `"pending"` → `"answered"`
- **Tells**: always `"delivered"`

## Updated Sections in Spec

- A.2.2 Coordination MCP tools
- A.7.1 Canonical State Files (added messages to expected contents)
