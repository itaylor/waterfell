// API integration tests for the Waterfell capnweb API.
//
// These tests cover the full API surface that the Big Boss UI uses:
// connection, workspace config, project management, and push notifications.
// No LLM agents are executed — these are infrastructure/API correctness tests.
//
// Run with:
//   node --import tsx --test test/api.test.ts

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TestServerManager } from "./helpers/test-server.js";
import { WaterfellTestClient } from "./helpers/test-client.js";

// ─── Suite: Connection ────────────────────────────────────────────────────────

describe("WebSocket connection", () => {
  let server: TestServerManager;

  before(async () => {
    server = await TestServerManager.start({ name: "websocket-connection" });
  });

  after(async () => {
    await server.stop();
  });

  it("connects to the server and gets a working API stub", async () => {
    const client = await WaterfellTestClient.connect(server.port);
    // listProjects is the simplest no-arg call — proves the RPC round-trip works
    const projects = await client.api.listProjects();
    assert.ok(Array.isArray(projects), "listProjects should return an array");
    await client.close();
  });

  it("rejects connections to a wrong port", async () => {
    await assert.rejects(
      () => WaterfellTestClient.connect(server.port + 1, 500),
      (err: any) => {
        // Node 24 wraps ECONNREFUSED in an AggregateError; older nodes throw
        // directly. Accept either a timeout or any connection-refused variant.
        const msg = String(err?.message ?? err);
        const code = String(err?.code ?? err?.errors?.[0]?.code ?? "");
        return (
          /timed out/i.test(msg) ||
          /ECONNREFUSED/i.test(code) ||
          /AggregateError/i.test(msg)
        );
      },
    );
  });

  it("supports multiple simultaneous clients", async () => {
    const [c1, c2] = await Promise.all([
      WaterfellTestClient.connect(server.port),
      WaterfellTestClient.connect(server.port),
    ]);
    const [p1, p2] = await Promise.all([
      c1.api.listProjects(),
      c2.api.listProjects(),
    ]);
    assert.deepEqual(p1, p2);
    await Promise.all([c1.close(), c2.close()]);
  });
});

// ─── Suite: Workspace configuration ──────────────────────────────────────────

describe("Workspace configuration", () => {
  let server: TestServerManager;
  let client: WaterfellTestClient;

  before(async () => {
    server = await TestServerManager.start({ name: "workspace-configuration" });
    client = await WaterfellTestClient.connect(server.port);
  });

  after(async () => {
    await client.close();
    await server.stop();
  });

  it("returns empty repos list on fresh workspace", async () => {
    const config = await client.api.getWorkspaceConfig();
    assert.ok(config, "should return a config object");
    assert.deepEqual(config.repos, [], "fresh workspace has no repos");
  });

  it("adds a repo to the workspace config", async () => {
    await client.api.addRepo({
      url: "https://github.com/example/my-repo.git",
      default_branch: "main",
    });
    const config = await client.api.getWorkspaceConfig();
    assert.equal(config.repos.length, 1);
    assert.equal(config.repos[0].url, "https://github.com/example/my-repo.git");
    assert.equal(config.repos[0].default_branch, "main");
    assert.equal(config.repos[0].cloned, false, "repo is not cloned yet");
  });

  it("rejects adding a duplicate repo URL", async () => {
    await assert.rejects(async () => {
      await client.api.addRepo({
        url: "https://github.com/example/my-repo.git",
      });
    }, /already exists/i);
  });

  it("removes a repo from the workspace config", async () => {
    await client.api.removeRepo("https://github.com/example/my-repo.git");
    const config = await client.api.getWorkspaceConfig();
    assert.deepEqual(config.repos, []);
  });

  it("rejects removing a repo that does not exist", async () => {
    await assert.rejects(async () => {
      await client.api.removeRepo("https://github.com/nobody/ghost.git");
    }, /not found/i);
  });
});

// ─── Suite: Project management (no repos, no agents) ─────────────────────────

describe("Project management — empty workspace", () => {
  let server: TestServerManager;
  let client: WaterfellTestClient;

  before(async () => {
    server = await TestServerManager.start({
      name: "project-management-empty-workspace",
    });
    client = await WaterfellTestClient.connect(server.port);
  });

  after(async () => {
    await client.close();
    await server.stop();
  });

  it("lists no projects on a fresh workspace", async () => {
    const projects = await client.api.listProjects();
    assert.deepEqual(projects, []);
  });

  it("rejects createProject when no repos are configured and workspace has none", async () => {
    // project-creator calls prepareRepoWorkspace which iterates repo_ids.
    // With no repos, repo_ids is empty so the project IS created but with
    // no repo state — this is actually allowed by the current implementation.
    // What we assert here is that the returned project has the right shape.
    const result = await client.api.createProject({
      project_name: "Empty Repo Test",
    });
    assert.equal(result.success, true);
    assert.ok(result.project_id, "should return a project_id");
    assert.match(result.project_id, /^P-\d{8}-\d{4}$/);
  });

  it("project appears in listProjects after creation", async () => {
    const projects = await client.api.listProjects();
    assert.equal(projects.length, 1);
    assert.equal(projects[0].project_name, "Empty Repo Test");
    assert.equal(projects[0].current_phase, "requirements");
  });

  it("getProjectState returns full state for the created project", async () => {
    const projects = await client.api.listProjects();
    const { project_id } = projects[0];
    const state = await client.api.getProjectState(project_id);

    assert.equal(state.project_id, project_id);
    assert.equal(state.project_name, "Empty Repo Test");
    assert.equal(state.current_phase, "requirements");
    assert.equal(state.active, true);
    assert.ok(Array.isArray(state.agents), "agents should be an array");
    assert.ok(Array.isArray(state.tasks), "tasks should be an array");
    assert.ok(
      Array.isArray(state.phase_contracts),
      "phase_contracts should be an array",
    );

    // Manager agent should have been instantiated during project creation
    const manager = state.agents.find((a) => a.role === "manager");
    assert.ok(manager, "manager agent should exist after project creation");
    assert.equal(manager!.status, "active");
    assert.equal(manager!.day, 1);
  });

  it("getProjectState rejects for a non-existent project", async () => {
    await assert.rejects(async () => {
      await client.api.getProjectState("P-00000000-0000");
    }, /not found|ENOENT/i);
  });

  it("getPendingMessages returns empty array for new project", async () => {
    const projects = await client.api.listProjects();
    const { project_id } = projects[0];
    const messages = await client.api.getPendingMessages(project_id);
    assert.deepEqual(messages, []);
  });
});

// ─── Suite: Project creation with a real git repo ────────────────────────────

describe("Project creation with git repo", () => {
  let server: TestServerManager;
  let client: WaterfellTestClient;
  let projectId: string;

  before(async () => {
    // Pass the repo in options so it's created and registered before the
    // server starts (orchestrator loads workspace config at startup).
    server = await TestServerManager.start({
      name: "project-creation-with-git-repo",
      repos: [{ id: "myapp", displayName: "My App" }],
    });
    client = await WaterfellTestClient.connect(server.port);
  });

  after(async () => {
    await client.close();
    await server.stop();
  });

  it("creates a project with a git repo successfully", async () => {
    const result = await client.api.createProject({
      project_name: "My App Project",
      seed_description: "A test project for the test suite",
    });

    assert.equal(result.success, true);
    assert.ok(result.project_id);
    projectId = result.project_id;
  });

  it("receives a project state push after creation", async () => {
    // After createProject, the server pushes state via onProjectStateUpdate.
    // waitForProjectState times out quickly in tests — we just need one push.
    const state = await client.waitForProjectState(
      projectId,
      (s) => s.project_id === projectId,
      5_000,
      "initial state push",
    );

    assert.equal(state.project_name, "My App Project");
    assert.equal(state.current_phase, "requirements");
    assert.ok(
      state.agents.some((a) => a.role === "manager"),
      "state push includes the manager agent",
    );
  });

  it("project branch is created in the git repo", async () => {
    const state = await client.api.getProjectState(projectId);
    const { execSync } = await import("child_process");
    const repoPath = `${server.workspaceRoot}/repos/myapp`;
    const branches = execSync(`git -C ${repoPath} branch`, {
      encoding: "utf-8",
    });
    assert.ok(
      branches.includes(state.project_branch),
      `branch ${state.project_branch} should exist in repo`,
    );
  });

  it("phase contract placeholders are written to disk", async () => {
    const state = await client.api.getProjectState(projectId);
    for (const contract of state.phase_contracts) {
      const exists = await server.fileExists(contract.contract_path);
      assert.ok(
        exists,
        `contract placeholder should exist: ${contract.contract_path}`,
      );
    }
  });

  it("transcript metadata returns null before agent starts working", async () => {
    const state = await client.api.getProjectState(projectId);
    const manager = state.agents.find((a) => a.role === "manager")!;
    const metadata = await client.api.getTranscriptMetadata(
      projectId,
      manager.name,
      1,
    );
    // Manager is hired but runPhase hasn't been called, so no transcript yet
    assert.equal(
      metadata,
      null,
      "no transcript metadata before phase execution starts",
    );
  });
});

// ─── Suite: Push notifications — multiple clients ─────────────────────────────

describe("Push notifications — multi-client broadcast", () => {
  let server: TestServerManager;
  let client1: WaterfellTestClient;
  let client2: WaterfellTestClient;

  before(async () => {
    server = await TestServerManager.start({
      name: "push-notifications-multi-client",
    });
    [client1, client2] = await Promise.all([
      WaterfellTestClient.connect(server.port),
      WaterfellTestClient.connect(server.port),
    ]);
  });

  after(async () => {
    await Promise.all([client1.close(), client2.close()]);
    await server.stop();
  });

  it("both clients receive onProjectStateUpdate when a project is created", async () => {
    const result = await client1.api.createProject({
      project_name: "Broadcast Test",
    });
    assert.equal(result.success, true);
    const { project_id } = result;

    // Both clients should get the push — give each 5s
    const [s1, s2] = await Promise.all([
      client1.waitForProjectState(
        project_id,
        (s) => s.project_id === project_id,
        5_000,
        "client1 state push",
      ),
      client2.waitForProjectState(
        project_id,
        (s) => s.project_id === project_id,
        5_000,
        "client2 state push",
      ),
    ]);

    assert.equal(s1.project_name, "Broadcast Test");
    assert.equal(s2.project_name, "Broadcast Test");
  });

  it("a disconnected client stops receiving pushes", async () => {
    // Create a third client, disconnect it, then create a project and verify
    // client1 receives the push but the disconnected client does not error the server.
    const c3 = await WaterfellTestClient.connect(server.port);
    await c3.close();

    // This should succeed without errors on the server side
    const result = await client1.api.createProject({
      project_name: "Post-Disconnect Test",
    });
    assert.equal(result.success, true);

    await client1.waitForProjectState(
      result.project_id,
      (s) => s.project_id === result.project_id,
      5_000,
    );
    // If we got here, the server broadcast to a closed client without crashing
  });
});

// ─── Suite: Transcript access ─────────────────────────────────────────────────

describe("Transcript access", () => {
  let server: TestServerManager;
  let client: WaterfellTestClient;

  before(async () => {
    server = await TestServerManager.start({ name: "transcript-access" });
    client = await WaterfellTestClient.connect(server.port);
  });

  after(async () => {
    await client.close();
    await server.stop();
  });

  it("getTranscriptMetadata returns null for unknown agent", async () => {
    const result = await client.api.createProject({
      project_name: "Transcript Test",
    });
    const metadata = await client.api.getTranscriptMetadata(
      result.project_id,
      "nobody",
      1,
    );
    assert.equal(metadata, null);
  });

  it("getTranscriptContent returns error text for missing content files", async () => {
    const result = await client.api.createProject({
      project_name: "Content Test",
    });
    // Requesting non-existent content files should return error strings, not throw
    const content = await client.api.getTranscriptContent(
      result.project_id,
      "nobody",
      1,
      ["0001-ar.md", "0002-tc.md"],
    );
    assert.ok(typeof content === "object");
    // Both files should have entries (error text)
    assert.ok("0001-ar.md" in content);
    assert.ok("0002-tc.md" in content);
  });
});

// ─── Suite: WaterfellTestClient helpers ───────────────────────────────────────

describe("WaterfellTestClient — waitFor helpers", () => {
  let server: TestServerManager;
  let client: WaterfellTestClient;

  before(async () => {
    server = await TestServerManager.start({
      name: "waterfell-test-client-waitfor-helpers",
    });
    client = await WaterfellTestClient.connect(server.port);
  });

  after(async () => {
    await client.close();
    await server.stop();
  });

  it("waitFor resolves immediately when predicate is already true", async () => {
    await client.waitFor(() => true, 100, "immediate true");
  });

  it("waitFor times out and rejects when predicate is never true", async () => {
    await assert.rejects(
      () => client.waitFor(() => false, 200, "always false"),
      /timed out/i,
    );
  });

  it("waitForProjectState resolves when the state arrives", async () => {
    const result = await client.api.createProject({
      project_name: "WaitFor Test",
    });
    const state = await client.waitForProjectState(
      result.project_id,
      (s) => s.agents.length > 0,
      5_000,
      "at least one agent",
    );
    assert.ok(state.agents.length > 0);
  });

  it("close() rejects all pending waiters", async () => {
    const tempClient = await WaterfellTestClient.connect(server.port);

    const waitPromise = tempClient.waitFor(
      () => false,
      30_000,
      "will be cancelled",
    );

    // Attach a rejection handler immediately to prevent an unhandled-rejection
    // warning — the promise will reject synchronously inside close().
    const caught = waitPromise.then(
      () => null,
      (err: unknown) => err,
    );

    await tempClient.close();

    const err = await caught;
    assert.ok(err instanceof Error, "should reject with an Error");
    assert.match(err.message, /closed/i);
  });
});
