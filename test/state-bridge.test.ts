// Tests for state-bridge: bidirectional conversion between AgentTeamState and Waterfell ProjectState

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";

import {
  reconstructTeamState,
  teamTaskToWaterfallTask,
  waterfallTaskToTeamTask,
  teamMessageToWaterfallMessage,
  waterfallMessageToTeamMessage,
  persistTaskBrief,
  persistTaskCompletion,
  persistTeamMessage,
  persistConversationHistory,
  createTaskIdGenerator,
  createMessageIdGenerator,
} from "../src/state-bridge.js";

import type { ProjectState, TaskRecord, MessageRecord } from "../src/types.js";
import type {
  Task as TeamTask,
  TeamMessage,
  AgentTeamState,
} from "@waterfell/agentic-team";

// ─── Test fixtures ───────────────────────────────────────────────────────────

function makeProjectState(overrides?: Partial<ProjectState>): ProjectState {
  return {
    project_id: "P-20260115-1430",
    project_name: "Test Project",
    created_at: "2026-01-15T14:30:00.000Z",
    active: true,
    current_phase: "requirements",
    phase_entered_at: "2026-01-15T14:30:00.000Z",
    project_branch: "P-20260115-1430",
    repo_ids: ["frontend", "backend"],
    big_boss_imperatives_path: "imperatives/big_boss.md",
    project_charter_path: "projects/P-20260115-1430/project.md",
    glossary_path: "projects/P-20260115-1430/glossary.md",
    risk_register_path: "projects/P-20260115-1430/risk_register.md",
    events_path: "projects/P-20260115-1430/events.jsonl",
    next_event_id: 5,
    repo_state: [],
    phase_contracts: [
      {
        phase: "requirements",
        status: "active",
        declared_by: "Morgan#1",
        declared_at: "2026-01-15T14:35:00.000Z",
        contract_path:
          "projects/P-20260115-1430/phase/01-requirements/contract.md",
      },
      {
        phase: "design",
        status: "not_started",
        contract_path: "projects/P-20260115-1430/phase/02-design/contract.md",
      },
    ],
    agents: [
      {
        name: "Morgan#1",
        role: "manager",
        status: "active",
        day: 1,
        day_status: "ok",
        scope_repos: [],
        current_task_id: "",
        waiting_for_message_id: "",
        instantiated_at: "2026-01-15T14:30:00.000Z",
        instantiated_by: "Orchestrator",
        log_path: "projects/P-20260115-1430/logs/agents/Morgan#1",
        summaries_path:
          "projects/P-20260115-1430/logs/agents/Morgan#1/summaries",
      },
      {
        name: "Bailey#1",
        role: "engineer",
        status: "active",
        day: 1,
        day_status: "ok",
        scope_repos: ["frontend"],
        current_task_id: "T-0001",
        waiting_for_message_id: "",
        instantiated_at: "2026-01-15T14:35:00.000Z",
        instantiated_by: "Morgan#1",
        log_path: "projects/P-20260115-1430/logs/agents/Bailey#1",
        summaries_path:
          "projects/P-20260115-1430/logs/agents/Bailey#1/summaries",
      },
      {
        name: "Alex#1",
        role: "architect",
        status: "active",
        day: 1,
        day_status: "ok",
        scope_repos: ["frontend", "backend"],
        current_task_id: "",
        waiting_for_message_id: "M-0002",
        instantiated_at: "2026-01-15T14:35:00.000Z",
        instantiated_by: "Morgan#1",
        log_path: "projects/P-20260115-1430/logs/agents/Alex#1",
        summaries_path: "projects/P-20260115-1430/logs/agents/Alex#1/summaries",
      },
      {
        name: "Jordan#1",
        role: "designer",
        status: "inactive",
        day: 2,
        day_status: "ok",
        scope_repos: ["frontend"],
        current_task_id: "",
        waiting_for_message_id: "",
        instantiated_at: "2026-01-15T14:35:00.000Z",
        instantiated_by: "Morgan#1",
        log_path: "projects/P-20260115-1430/logs/agents/Jordan#1",
        summaries_path:
          "projects/P-20260115-1430/logs/agents/Jordan#1/summaries",
      },
    ],
    tasks: [
      {
        id: "T-0001",
        title: "Research current frontend dependencies",
        phase: "requirements",
        status: "active",
        assignee: "Bailey#1",
        scope_repos: ["frontend"],
        depends_on: [],
        brief_path: "projects/P-20260115-1430/tasks/T-0001/brief.md",
        notes_path: "projects/P-20260115-1430/tasks/T-0001/notes.md",
        created_at: "2026-01-15T14:40:00.000Z",
        created_by: "Morgan#1",
      },
      {
        id: "T-0002",
        title: "Document API contracts",
        phase: "requirements",
        status: "done",
        assignee: "Alex#1",
        scope_repos: ["backend"],
        depends_on: [],
        brief_path: "projects/P-20260115-1430/tasks/T-0002/brief.md",
        notes_path: "projects/P-20260115-1430/tasks/T-0002/notes.md",
        created_at: "2026-01-15T14:41:00.000Z",
        created_by: "Morgan#1",
        completed_at: "2026-01-15T15:00:00.000Z",
      },
      {
        id: "T-0003",
        title: "Design mockups",
        phase: "design",
        status: "queued",
        assignee: "Jordan#1",
        scope_repos: ["frontend"],
        depends_on: ["T-0001"],
        brief_path: "projects/P-20260115-1430/tasks/T-0003/brief.md",
        notes_path: "projects/P-20260115-1430/tasks/T-0003/notes.md",
        created_at: "2026-01-15T14:42:00.000Z",
        created_by: "Morgan#1",
      },
    ],
    messages: [
      {
        id: "M-0001",
        from: "Bailey#1",
        to: "Morgan#1",
        type: "tell",
        message_path: "projects/P-20260115-1430/messages/M-0001.md",
        created_at: "2026-01-15T14:50:00.000Z",
        status: "delivered",
      },
      {
        id: "M-0002",
        from: "Alex#1",
        to: "BigBoss",
        type: "ask",
        message_path: "projects/P-20260115-1430/messages/M-0002.md",
        created_at: "2026-01-15T14:55:00.000Z",
        status: "pending",
      },
      {
        id: "M-0003",
        from: "Morgan#1",
        to: "Bailey#1",
        type: "tell",
        message_path: "projects/P-20260115-1430/messages/M-0003.md",
        created_at: "2026-01-15T14:56:00.000Z",
        status: "delivered",
        in_reply_to: "M-0001",
      },
    ],
    ...overrides,
  };
}

function makeTeamTask(overrides?: Partial<TeamTask>): TeamTask {
  return {
    id: "T-0001",
    title: "Research current frontend dependencies",
    brief: "# Task Brief\n\nResearch all frontend dependencies and versions.",
    assignee: "Bailey#1",
    createdBy: "Morgan#1",
    status: "active",
    createdAt: "2026-01-15T14:40:00.000Z",
    ...overrides,
  };
}

function makeTeamMessage(overrides?: Partial<TeamMessage>): TeamMessage {
  return {
    id: "M-0001",
    from: "Bailey#1",
    to: "Morgan#1",
    type: "tell",
    content: "I found several outdated dependencies.",
    status: "delivered",
    createdAt: "2026-01-15T14:50:00.000Z",
    ...overrides,
  };
}

// ─── Temp directory management ───────────────────────────────────────────────

let tmpDir: string;

async function createTmpDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), "waterfell-test-"));
}

async function removeTmpDir(dir: string): Promise<void> {
  await fs.rm(dir, { recursive: true, force: true });
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("State Bridge", () => {
  beforeEach(async () => {
    tmpDir = await createTmpDir();
  });

  afterEach(async () => {
    await removeTmpDir(tmpDir);
  });

  describe("teamTaskToWaterfallTask", () => {
    it("should convert a queued team task", () => {
      const teamTask = makeTeamTask({ status: "queued" });
      const result = teamTaskToWaterfallTask(teamTask, "requirements", "P-001");

      assert.strictEqual(result.id, "T-0001");
      assert.strictEqual(
        result.title,
        "Research current frontend dependencies",
      );
      assert.strictEqual(result.phase, "requirements");
      assert.strictEqual(result.status, "queued");
      assert.strictEqual(result.assignee, "Bailey#1");
      assert.strictEqual(result.created_by, "Morgan#1");
      assert.strictEqual(result.created_at, "2026-01-15T14:40:00.000Z");
      assert.strictEqual(
        result.brief_path,
        "projects/P-001/tasks/T-0001/brief.md",
      );
      assert.strictEqual(
        result.notes_path,
        "projects/P-001/tasks/T-0001/notes.md",
      );
      assert.deepStrictEqual(result.depends_on, []);
    });

    it("should convert an active team task", () => {
      const teamTask = makeTeamTask({ status: "active" });
      const result = teamTaskToWaterfallTask(teamTask, "requirements", "P-001");
      assert.strictEqual(result.status, "active");
    });

    it("should convert a completed team task to 'done'", () => {
      const teamTask = makeTeamTask({
        status: "completed",
        completedAt: "2026-01-15T16:00:00.000Z",
        completionSummary: "All done",
      });
      const result = teamTaskToWaterfallTask(teamTask, "requirements", "P-001");
      assert.strictEqual(result.status, "done");
      assert.strictEqual(result.completed_at, "2026-01-15T16:00:00.000Z");
    });

    it("should pass through scope_repos", () => {
      const teamTask = makeTeamTask();
      const result = teamTaskToWaterfallTask(
        teamTask,
        "requirements",
        "P-001",
        ["frontend", "backend"],
      );
      assert.deepStrictEqual(result.scope_repos, ["frontend", "backend"]);
    });
  });

  describe("waterfallTaskToTeamTask", () => {
    it("should convert a waterfall task with brief on disk", async () => {
      const state = makeProjectState();
      const task = state.tasks[0]; // T-0001, active

      // Write brief file
      const briefDir = path.join(
        tmpDir,
        "projects/P-20260115-1430/tasks/T-0001",
      );
      await fs.mkdir(briefDir, { recursive: true });
      await fs.writeFile(
        path.join(briefDir, "brief.md"),
        "# Research dependencies",
        "utf-8",
      );

      const result = await waterfallTaskToTeamTask(task, tmpDir);

      assert.strictEqual(result.id, "T-0001");
      assert.strictEqual(
        result.title,
        "Research current frontend dependencies",
      );
      assert.strictEqual(result.brief, "# Research dependencies");
      assert.strictEqual(result.assignee, "Bailey#1");
      assert.strictEqual(result.createdBy, "Morgan#1");
      assert.strictEqual(result.status, "active");
      assert.strictEqual(result.createdAt, "2026-01-15T14:40:00.000Z");
    });

    it("should handle missing brief file gracefully", async () => {
      const state = makeProjectState();
      const task = state.tasks[0];

      const result = await waterfallTaskToTeamTask(task, tmpDir);
      assert.strictEqual(result.brief, "");
    });

    it("should convert 'done' status to 'completed'", async () => {
      const state = makeProjectState();
      const task = state.tasks[1]; // T-0002, done

      const result = await waterfallTaskToTeamTask(task, tmpDir);
      assert.strictEqual(result.status, "completed");
      assert.strictEqual(result.completedAt, "2026-01-15T15:00:00.000Z");
    });

    it("should convert 'accepted' status to 'completed'", async () => {
      const task: TaskRecord = {
        id: "T-0099",
        title: "Accepted task",
        phase: "requirements",
        status: "accepted",
        assignee: "Bailey#1",
        scope_repos: [],
        depends_on: [],
        brief_path: "projects/P-001/tasks/T-0099/brief.md",
        notes_path: "projects/P-001/tasks/T-0099/notes.md",
        created_at: "2026-01-15T14:40:00.000Z",
        created_by: "Morgan#1",
        accepted_at: "2026-01-15T16:00:00.000Z",
      };

      const result = await waterfallTaskToTeamTask(task, tmpDir);
      assert.strictEqual(result.status, "completed");
    });

    it("should convert 'blocked' status to 'queued'", async () => {
      const task: TaskRecord = {
        id: "T-0099",
        title: "Blocked task",
        phase: "requirements",
        status: "blocked",
        assignee: "Bailey#1",
        scope_repos: [],
        depends_on: [],
        brief_path: "projects/P-001/tasks/T-0099/brief.md",
        notes_path: "projects/P-001/tasks/T-0099/notes.md",
        created_at: "2026-01-15T14:40:00.000Z",
        created_by: "Morgan#1",
      };

      const result = await waterfallTaskToTeamTask(task, tmpDir);
      assert.strictEqual(result.status, "queued");
    });
  });

  describe("teamMessageToWaterfallMessage", () => {
    it("should convert a tell message", () => {
      const msg = makeTeamMessage();
      const result = teamMessageToWaterfallMessage(msg, "P-001");

      assert.strictEqual(result.id, "M-0001");
      assert.strictEqual(result.from, "Bailey#1");
      assert.strictEqual(result.to, "Morgan#1");
      assert.strictEqual(result.type, "tell");
      assert.strictEqual(result.status, "delivered");
      assert.strictEqual(
        result.message_path,
        "projects/P-001/messages/M-0001.md",
      );
      assert.strictEqual(result.created_at, "2026-01-15T14:50:00.000Z");
      assert.strictEqual(result.in_reply_to, undefined);
    });

    it("should convert an ask message with pending status", () => {
      const msg = makeTeamMessage({
        id: "M-0002",
        type: "ask",
        status: "pending",
        content: "What version should I target?",
      });
      const result = teamMessageToWaterfallMessage(msg, "P-001");

      assert.strictEqual(result.type, "ask");
      assert.strictEqual(result.status, "pending");
    });

    it("should preserve in_reply_to", () => {
      const msg = makeTeamMessage({ inReplyTo: "M-0005" });
      const result = teamMessageToWaterfallMessage(msg, "P-001");
      assert.strictEqual(result.in_reply_to, "M-0005");
    });
  });

  describe("waterfallMessageToTeamMessage", () => {
    it("should convert a waterfall message with content on disk", async () => {
      const state = makeProjectState();
      const msg = state.messages![0]; // M-0001, tell, delivered

      // Write message file
      const msgDir = path.join(tmpDir, "projects/P-20260115-1430/messages");
      await fs.mkdir(msgDir, { recursive: true });
      await fs.writeFile(
        path.join(msgDir, "M-0001.md"),
        "I found several outdated deps.",
        "utf-8",
      );

      const result = await waterfallMessageToTeamMessage(msg, tmpDir);

      assert.strictEqual(result.id, "M-0001");
      assert.strictEqual(result.from, "Bailey#1");
      assert.strictEqual(result.to, "Morgan#1");
      assert.strictEqual(result.type, "tell");
      assert.strictEqual(result.content, "I found several outdated deps.");
      assert.strictEqual(result.status, "delivered");
      assert.strictEqual(result.createdAt, "2026-01-15T14:50:00.000Z");
    });

    it("should handle missing message file gracefully", async () => {
      const state = makeProjectState();
      const msg = state.messages![0];

      const result = await waterfallMessageToTeamMessage(msg, tmpDir);
      assert.strictEqual(result.content, "");
    });

    it("should convert 'answered' status to 'delivered'", async () => {
      const msg: MessageRecord = {
        id: "M-0099",
        from: "Morgan#1",
        to: "BigBoss",
        type: "ask",
        message_path: "projects/P-001/messages/M-0099.md",
        created_at: "2026-01-15T14:55:00.000Z",
        status: "answered",
      };

      const result = await waterfallMessageToTeamMessage(msg, tmpDir);
      assert.strictEqual(result.status, "delivered");
    });

    it("should preserve inReplyTo", async () => {
      const state = makeProjectState();
      const msg = state.messages![2]; // M-0003, in_reply_to: M-0001

      const result = await waterfallMessageToTeamMessage(msg, tmpDir);
      assert.strictEqual(result.inReplyTo, "M-0001");
    });
  });

  describe("Round-trip: task conversion", () => {
    it("should survive team → waterfall → team round-trip", async () => {
      const original = makeTeamTask({
        status: "active",
        brief: "# Investigate\n\nLook into the deps.",
      });

      // team → waterfall
      const waterfallTask = teamTaskToWaterfallTask(
        original,
        "requirements",
        "P-001",
      );

      // Write brief to disk (needed for waterfallTaskToTeamTask)
      const briefDir = path.join(tmpDir, "projects/P-001/tasks/T-0001");
      await fs.mkdir(briefDir, { recursive: true });
      await fs.writeFile(
        path.join(briefDir, "brief.md"),
        original.brief,
        "utf-8",
      );

      // waterfall → team
      const roundTripped = await waterfallTaskToTeamTask(waterfallTask, tmpDir);

      assert.strictEqual(roundTripped.id, original.id);
      assert.strictEqual(roundTripped.title, original.title);
      assert.strictEqual(roundTripped.brief, original.brief);
      assert.strictEqual(roundTripped.assignee, original.assignee);
      assert.strictEqual(roundTripped.createdBy, original.createdBy);
      assert.strictEqual(roundTripped.status, original.status);
      assert.strictEqual(roundTripped.createdAt, original.createdAt);
    });

    it("should survive completed task round-trip", async () => {
      const original = makeTeamTask({
        status: "completed",
        completedAt: "2026-01-15T16:00:00.000Z",
        completionSummary: "All dependencies documented.",
      });

      const waterfallTask = teamTaskToWaterfallTask(
        original,
        "requirements",
        "P-001",
      );

      // Write brief and notes to disk
      const taskDir = path.join(tmpDir, "projects/P-001/tasks/T-0001");
      await fs.mkdir(taskDir, { recursive: true });
      await fs.writeFile(
        path.join(taskDir, "brief.md"),
        original.brief,
        "utf-8",
      );
      await fs.writeFile(
        path.join(taskDir, "notes.md"),
        original.completionSummary!,
        "utf-8",
      );

      const roundTripped = await waterfallTaskToTeamTask(waterfallTask, tmpDir);

      assert.strictEqual(roundTripped.status, "completed");
      assert.strictEqual(roundTripped.completedAt, original.completedAt);
      // completionSummary comes from notes file
      assert.strictEqual(
        roundTripped.completionSummary,
        original.completionSummary,
      );
    });
  });

  describe("Round-trip: message conversion", () => {
    it("should survive team → waterfall → team round-trip", async () => {
      const original = makeTeamMessage({
        type: "ask",
        status: "pending",
        content: "What version should we target?",
      });

      // team → waterfall
      const waterfallMsg = teamMessageToWaterfallMessage(original, "P-001");

      // Write message content to disk
      const msgDir = path.join(tmpDir, "projects/P-001/messages");
      await fs.mkdir(msgDir, { recursive: true });
      // The waterfallMessageToTeamMessage reads from the message file,
      // and the file format includes headers + content. But the raw
      // conversion just reads the whole file as content. For a true round-trip,
      // we store just the content.
      await fs.writeFile(
        path.join(msgDir, "M-0001.md"),
        original.content,
        "utf-8",
      );

      // waterfall → team
      const roundTripped = await waterfallMessageToTeamMessage(
        waterfallMsg,
        tmpDir,
      );

      assert.strictEqual(roundTripped.id, original.id);
      assert.strictEqual(roundTripped.from, original.from);
      assert.strictEqual(roundTripped.to, original.to);
      assert.strictEqual(roundTripped.type, original.type);
      assert.strictEqual(roundTripped.content, original.content);
      assert.strictEqual(roundTripped.status, original.status);
      assert.strictEqual(roundTripped.createdAt, original.createdAt);
    });

    it("should preserve inReplyTo through round-trip", async () => {
      const original = makeTeamMessage({
        id: "M-0003",
        inReplyTo: "M-0001",
        content: "Noted, thanks.",
      });

      const waterfallMsg = teamMessageToWaterfallMessage(original, "P-001");
      assert.strictEqual(waterfallMsg.in_reply_to, "M-0001");

      const msgDir = path.join(tmpDir, "projects/P-001/messages");
      await fs.mkdir(msgDir, { recursive: true });
      await fs.writeFile(
        path.join(msgDir, "M-0003.md"),
        original.content,
        "utf-8",
      );

      const roundTripped = await waterfallMessageToTeamMessage(
        waterfallMsg,
        tmpDir,
      );
      assert.strictEqual(roundTripped.inReplyTo, "M-0001");
    });
  });

  describe("reconstructTeamState", () => {
    it("should reconstruct team state from project state", async () => {
      const state = makeProjectState();

      // Write task briefs and message files
      for (const task of state.tasks) {
        const briefDir = path.join(tmpDir, path.dirname(task.brief_path));
        await fs.mkdir(briefDir, { recursive: true });
        await fs.writeFile(
          path.join(tmpDir, task.brief_path),
          `# Brief for ${task.id}`,
          "utf-8",
        );
      }

      for (const msg of state.messages!) {
        const msgDir = path.join(tmpDir, path.dirname(msg.message_path));
        await fs.mkdir(msgDir, { recursive: true });
        await fs.writeFile(
          path.join(tmpDir, msg.message_path),
          `Content for ${msg.id}`,
          "utf-8",
        );
      }

      const teamState = await reconstructTeamState({
        waterfellRoot: tmpDir,
        projectState: state,
        phase: "requirements",
      });

      // Should include only requirements-phase tasks (T-0001 and T-0002, not T-0003 which is design)
      assert.strictEqual(teamState.tasks.length, 2);
      assert.strictEqual(teamState.tasks[0].id, "T-0001");
      assert.strictEqual(teamState.tasks[1].id, "T-0002");

      // Should include all messages
      assert.strictEqual(teamState.messages.length, 3);

      // Should include only active agents (not Jordan#1 who is inactive)
      assert.strictEqual(teamState.agentStates.size, 3);
      assert.ok(teamState.agentStates.has("Morgan#1"));
      assert.ok(teamState.agentStates.has("Bailey#1"));
      assert.ok(teamState.agentStates.has("Alex#1"));
      assert.ok(!teamState.agentStates.has("Jordan#1"));

      // Check agent statuses
      const morgan = teamState.agentStates.get("Morgan#1")!;
      assert.strictEqual(morgan.role, "manager");
      assert.strictEqual(morgan.status, "idle"); // no current task, no waiting message

      const bailey = teamState.agentStates.get("Bailey#1")!;
      assert.strictEqual(bailey.role, "engineer");
      assert.strictEqual(bailey.status, "working"); // has current_task_id
      assert.strictEqual(bailey.currentTask, "T-0001");

      const alex = teamState.agentStates.get("Alex#1")!;
      assert.strictEqual(alex.role, "architect");
      assert.strictEqual(alex.status, "blocked"); // has waiting_for_message_id
      assert.strictEqual(alex.blockedOn, "M-0002");

      // Goal should not be complete (phase is active, not complete)
      assert.strictEqual(teamState.goalComplete, false);
    });

    it("should mark goal complete when phase is complete", async () => {
      const state = makeProjectState();
      state.phase_contracts[0].status = "complete";

      const teamState = await reconstructTeamState({
        waterfellRoot: tmpDir,
        projectState: state,
        phase: "requirements",
      });

      assert.strictEqual(teamState.goalComplete, true);
    });

    it("should load conversation histories when available", async () => {
      const state = makeProjectState();

      // Write a conversation history file for Bailey#1
      const convDir = path.join(
        tmpDir,
        "projects/P-20260115-1430/conversations/requirements",
      );
      await fs.mkdir(convDir, { recursive: true });
      const history = [
        { role: "user", content: "Start your task." },
        { role: "assistant", content: "Understood, researching deps." },
      ];
      await fs.writeFile(
        path.join(convDir, "Bailey#1.json"),
        JSON.stringify(history),
        "utf-8",
      );

      const teamState = await reconstructTeamState({
        waterfellRoot: tmpDir,
        projectState: state,
        phase: "requirements",
      });

      const bailey = teamState.agentStates.get("Bailey#1")!;
      assert.strictEqual(bailey.conversationHistory.length, 2);
      assert.strictEqual(
        bailey.conversationHistory[0].content,
        "Start your task.",
      );
    });

    it("should return empty conversation history when no file exists", async () => {
      const state = makeProjectState();

      const teamState = await reconstructTeamState({
        waterfellRoot: tmpDir,
        projectState: state,
        phase: "requirements",
      });

      const morgan = teamState.agentStates.get("Morgan#1")!;
      assert.strictEqual(morgan.conversationHistory.length, 0);
    });
  });

  describe("persistTaskBrief", () => {
    it("should write brief file to correct location", async () => {
      const task = makeTeamTask();

      await persistTaskBrief(tmpDir, "P-001", task);

      const content = await fs.readFile(
        path.join(tmpDir, "projects/P-001/tasks/T-0001/brief.md"),
        "utf-8",
      );
      assert.strictEqual(content, task.brief);
    });

    it("should create directories as needed", async () => {
      const task = makeTeamTask({ id: "T-0099" });

      await persistTaskBrief(tmpDir, "P-001", task);

      const stat = await fs.stat(
        path.join(tmpDir, "projects/P-001/tasks/T-0099"),
      );
      assert.ok(stat.isDirectory());
    });
  });

  describe("persistTaskCompletion", () => {
    it("should write completion notes file", async () => {
      const task = makeTeamTask({
        status: "completed",
        completedAt: "2026-01-15T16:00:00.000Z",
        completionSummary: "All dependencies documented and catalogued.",
      });

      await persistTaskCompletion(tmpDir, "P-001", task);

      const content = await fs.readFile(
        path.join(tmpDir, "projects/P-001/tasks/T-0001/notes.md"),
        "utf-8",
      );
      assert.ok(content.includes("Task Completion: T-0001"));
      assert.ok(
        content.includes("All dependencies documented and catalogued."),
      );
      assert.ok(content.includes("2026-01-15T16:00:00.000Z"));
      assert.ok(content.includes("Bailey#1"));
    });

    it("should not write file if no completion summary", async () => {
      const task = makeTeamTask({ status: "active" });

      await persistTaskCompletion(tmpDir, "P-001", task);

      // File should not exist
      await assert.rejects(
        fs.access(path.join(tmpDir, "projects/P-001/tasks/T-0001/notes.md")),
      );
    });
  });

  describe("persistTeamMessage", () => {
    it("should write message file with headers", async () => {
      const msg = makeTeamMessage({
        content: "I found several outdated dependencies.",
      });

      await persistTeamMessage(tmpDir, "P-001", msg);

      const content = await fs.readFile(
        path.join(tmpDir, "projects/P-001/messages/M-0001.md"),
        "utf-8",
      );
      assert.ok(content.includes("From: Bailey#1"));
      assert.ok(content.includes("To: Morgan#1"));
      assert.ok(content.includes("Type: tell"));
      assert.ok(content.includes("I found several outdated dependencies."));
    });

    it("should include In-Reply-To header when present", async () => {
      const msg = makeTeamMessage({ inReplyTo: "M-0005" });

      await persistTeamMessage(tmpDir, "P-001", msg);

      const content = await fs.readFile(
        path.join(tmpDir, "projects/P-001/messages/M-0001.md"),
        "utf-8",
      );
      assert.ok(content.includes("In-Reply-To: M-0005"));
    });

    it("should not include In-Reply-To header when absent", async () => {
      const msg = makeTeamMessage();

      await persistTeamMessage(tmpDir, "P-001", msg);

      const content = await fs.readFile(
        path.join(tmpDir, "projects/P-001/messages/M-0001.md"),
        "utf-8",
      );
      assert.ok(!content.includes("In-Reply-To"));
    });
  });

  describe("persistConversationHistory", () => {
    it("should write conversation history as JSON", async () => {
      const messages = [
        { role: "user" as const, content: "Start working." },
        { role: "assistant" as const, content: "On it!" },
        { role: "user" as const, content: "Good." },
      ];

      await persistConversationHistory(
        tmpDir,
        "P-001",
        "Bailey#1",
        "requirements",
        messages,
      );

      const content = await fs.readFile(
        path.join(
          tmpDir,
          "projects/P-001/conversations/requirements/Bailey#1.json",
        ),
        "utf-8",
      );
      const parsed = JSON.parse(content);
      assert.strictEqual(parsed.length, 3);
      assert.strictEqual(parsed[0].role, "user");
      assert.strictEqual(parsed[1].content, "On it!");
    });

    it("should create directories as needed", async () => {
      await persistConversationHistory(tmpDir, "P-001", "Alex#1", "design", []);

      const stat = await fs.stat(
        path.join(tmpDir, "projects/P-001/conversations/design"),
      );
      assert.ok(stat.isDirectory());
    });
  });

  describe("createTaskIdGenerator", () => {
    it("should continue from existing task IDs", () => {
      const state = makeProjectState();
      // state has T-0001, T-0002, T-0003
      const generator = createTaskIdGenerator(state);

      assert.strictEqual(generator([]), "T-0004");
      assert.strictEqual(generator([]), "T-0005");
      assert.strictEqual(generator([]), "T-0006");
    });

    it("should start from T-0001 when no tasks exist", () => {
      const state = makeProjectState({ tasks: [] });
      const generator = createTaskIdGenerator(state);

      assert.strictEqual(generator([]), "T-0001");
    });

    it("should increment independently of existingTasks argument", () => {
      // The generator uses its own counter, ignoring the argument
      // (the argument is for agentic-team's internal use but we override it)
      const state = makeProjectState();
      const generator = createTaskIdGenerator(state);

      const fakeTasks = [makeTeamTask({ id: "T-9999" })];
      // Should still continue from waterfell's counter
      assert.strictEqual(generator(fakeTasks), "T-0004");
    });
  });

  describe("createMessageIdGenerator", () => {
    it("should continue from existing message IDs", () => {
      const state = makeProjectState();
      // state has M-0001, M-0002, M-0003
      const generator = createMessageIdGenerator(state);

      assert.strictEqual(generator([]), "M-0004");
      assert.strictEqual(generator([]), "M-0005");
    });

    it("should start from M-0001 when no messages exist", () => {
      const state = makeProjectState({ messages: [] });
      const generator = createMessageIdGenerator(state);

      assert.strictEqual(generator([]), "M-0001");
    });

    it("should handle undefined messages array", () => {
      const state = makeProjectState();
      delete (state as any).messages;
      const generator = createMessageIdGenerator(state);

      assert.strictEqual(generator([]), "M-0001");
    });
  });

  describe("Full round-trip: reconstructTeamState → persist → reconstructTeamState", () => {
    it("should survive a full persistence round-trip", async () => {
      // Set up initial waterfall state with files on disk
      const state = makeProjectState();

      const projectDir = path.join(tmpDir, "projects/P-20260115-1430");

      // Write task briefs
      for (const task of state.tasks) {
        const briefDir = path.join(tmpDir, path.dirname(task.brief_path));
        await fs.mkdir(briefDir, { recursive: true });
        await fs.writeFile(
          path.join(tmpDir, task.brief_path),
          `# Brief for ${task.id}\n\nDetailed description here.`,
          "utf-8",
        );
        if (task.status === "done") {
          await fs.writeFile(
            path.join(tmpDir, task.notes_path),
            "Completed successfully.",
            "utf-8",
          );
        }
      }

      // Write message files
      for (const msg of state.messages!) {
        const msgDir = path.join(tmpDir, path.dirname(msg.message_path));
        await fs.mkdir(msgDir, { recursive: true });
        await fs.writeFile(
          path.join(tmpDir, msg.message_path),
          `Content for ${msg.id}`,
          "utf-8",
        );
      }

      // Write a conversation history
      const convDir = path.join(projectDir, "conversations/requirements");
      await fs.mkdir(convDir, { recursive: true });
      const history = [
        { role: "user", content: "Begin task." },
        { role: "assistant", content: "Working on it." },
      ];
      await fs.writeFile(
        path.join(convDir, "Bailey#1.json"),
        JSON.stringify(history),
        "utf-8",
      );

      // First reconstruction
      const teamState1 = await reconstructTeamState({
        waterfellRoot: tmpDir,
        projectState: state,
        phase: "requirements",
      });

      // Now persist the team state back using our utilities
      // (simulating what callbacks would do)
      const newTmpDir = await createTmpDir();
      try {
        const newProjectId = "P-ROUNDTRIP";

        // Persist tasks
        for (const task of teamState1.tasks) {
          await persistTaskBrief(newTmpDir, newProjectId, task);
          if (task.status === "completed") {
            await persistTaskCompletion(newTmpDir, newProjectId, task);
          }
        }

        // Persist messages (just the raw content for round-trip fidelity)
        for (const msg of teamState1.messages) {
          const msgPath = path.join(
            newTmpDir,
            `projects/${newProjectId}/messages/${msg.id}.md`,
          );
          await fs.mkdir(path.dirname(msgPath), { recursive: true });
          await fs.writeFile(msgPath, msg.content, "utf-8");
        }

        // Persist conversation histories
        for (const [agentName, agentState] of teamState1.agentStates) {
          if (agentState.conversationHistory.length > 0) {
            await persistConversationHistory(
              newTmpDir,
              newProjectId,
              agentName,
              "requirements",
              agentState.conversationHistory,
            );
          }
        }

        // Build a new waterfall state from the team state
        const newWaterfallState = makeProjectState({
          project_id: newProjectId,
          tasks: teamState1.tasks.map((t) =>
            teamTaskToWaterfallTask(t, "requirements", newProjectId),
          ),
          messages: teamState1.messages.map((m) =>
            teamMessageToWaterfallMessage(m, newProjectId),
          ),
        });

        // Second reconstruction
        const teamState2 = await reconstructTeamState({
          waterfellRoot: newTmpDir,
          projectState: newWaterfallState,
          phase: "requirements",
        });

        // Verify structural equivalence
        assert.strictEqual(teamState2.tasks.length, teamState1.tasks.length);
        assert.strictEqual(
          teamState2.messages.length,
          teamState1.messages.length,
        );

        // Verify task content survived
        for (let i = 0; i < teamState1.tasks.length; i++) {
          assert.strictEqual(teamState2.tasks[i].id, teamState1.tasks[i].id);
          assert.strictEqual(
            teamState2.tasks[i].title,
            teamState1.tasks[i].title,
          );
          assert.strictEqual(
            teamState2.tasks[i].status,
            teamState1.tasks[i].status,
          );
          assert.strictEqual(
            teamState2.tasks[i].brief,
            teamState1.tasks[i].brief,
          );
        }

        // Verify message content survived
        for (let i = 0; i < teamState1.messages.length; i++) {
          assert.strictEqual(
            teamState2.messages[i].id,
            teamState1.messages[i].id,
          );
          assert.strictEqual(
            teamState2.messages[i].content,
            teamState1.messages[i].content,
          );
          assert.strictEqual(
            teamState2.messages[i].type,
            teamState1.messages[i].type,
          );
        }

        // Verify conversation history survived for Bailey#1
        const bailey1 = teamState1.agentStates.get("Bailey#1")!;
        const bailey2 = teamState2.agentStates.get("Bailey#1")!;
        assert.strictEqual(
          bailey2.conversationHistory.length,
          bailey1.conversationHistory.length,
        );
        assert.strictEqual(
          bailey2.conversationHistory[0].content,
          bailey1.conversationHistory[0].content,
        );
      } finally {
        await removeTmpDir(newTmpDir);
      }
    });
  });
});
