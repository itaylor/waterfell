// TestServerManager: spins up a WaterfellServer in a temp workspace for automated tests.
// Creates a minimal valid workspace in a temp directory, starts the server on a
// random free port, and tears everything down cleanly on stop().

import * as fs from "fs/promises";
import * as fss from "fs";
import * as path from "path";
import * as os from "os";
import * as net from "net";
import { WaterfellServer } from "../../src/server.js";

// ─── Console redirection ──────────────────────────────────────────────────────

/**
 * Redirect all console output to a file for the duration of fn(), then restore.
 * Returns a cleanup function that flushes and closes the stream.
 */
function openLogStream(logFile: string): {
  write: (s: string) => void;
  close: () => Promise<void>;
} {
  fss.mkdirSync(path.dirname(logFile), { recursive: true });
  const stream = fss.createWriteStream(logFile, { flags: "a" });
  const write = (s: string) => stream.write(s + "\n");
  const close = () =>
    new Promise<void>((resolve, reject) => {
      stream.end((err: Error | null | undefined) =>
        err ? reject(err) : resolve(),
      );
    });
  return { write, close };
}

type ConsoleMethods = "log" | "error" | "warn" | "info" | "debug";
const CONSOLE_METHODS: ConsoleMethods[] = [
  "log",
  "error",
  "warn",
  "info",
  "debug",
];

/** Patch console to write to `write` instead of stdout/stderr. Returns restore fn. */
function patchConsole(write: (s: string) => void): () => void {
  const originals: Record<ConsoleMethods, (...args: unknown[]) => void> =
    {} as any;
  for (const method of CONSOLE_METHODS) {
    originals[method] = console[method].bind(console);
    console[method] = (...args: unknown[]) => {
      write(
        args
          .map((a) => (typeof a === "string" ? a : JSON.stringify(a, null, 2)))
          .join(" "),
      );
    };
  }
  return () => {
    for (const method of CONSOLE_METHODS) {
      console[method] = originals[method];
    }
  };
}

/** Sanitise a string for use as a filename component. */
function sanitiseName(name: string): string {
  return name
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Find a free TCP port by binding to :0 and reading the assigned port. */
function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : null;
      server.close((err) => {
        if (err || port === null)
          reject(err ?? new Error("Failed to get free port"));
        else resolve(port);
      });
    });
    server.on("error", reject);
  });
}

// ─── Minimal workspace fixture content ───────────────────────────────────────

const WORKSPACE_TOML = `\
version = 1
workspace_name = "Test Workspace"
repos_root = "repos"
default_project_branch_prefix = "P-"
default_base_branch = "main"
`;

const ROLES_TOML = `\
version = 1
unique_names_across_roles = true

[[role]]
id = "manager"
display_name = "Manager"
names = ["Morgan", "Maya", "Miles"]

[[role]]
id = "engineer"
display_name = "Engineer"
names = ["Ellis", "Eden", "Evan"]
`;

const PHASES_TOML = `\
version = 1

[[phase]]
id = "requirements"
order = 1
display_name = "Requirements"

[[phase]]
id = "design"
order = 2
display_name = "Design"

[[phase]]
id = "implementation"
order = 3
display_name = "Implementation"

[[phase]]
id = "acceptance"
order = 4
display_name = "Acceptance"
`;

const TOOL_POLICIES_TOML = `\
version = 1
default_allow = ["list_dir", "read_file", "search_text"]

[[policy]]
role = "manager"
phase = "*"
allow = ["assign_task", "ask", "hire_team_member", "mark_task_complete", "end_the_day", "complete_phase"]

[[policy]]
role = "*"
phase = "*"
allow = ["ask", "mark_task_complete", "end_the_day"]
`;

const BIG_BOSS_IMPERATIVES = `\
# Big Boss Imperatives

Global rules for all test agents.

## MUST Rules
- MUST write clear, maintainable code.

## MUST NOT Rules
- MUST NOT push to remotes.
`;

const MANAGER_CHARTER = `\
# Manager Role Charter

You run the Waterfell process for test projects.

## Responsibilities
- Own phase governance and dispatch.
- Escalate to Big Boss when blocked.
`;

// ─── TestServerManager ────────────────────────────────────────────────────────

export interface TestWorkspaceOptions {
  /**
   * Repos to pre-register in workspace.toml AND pre-create as real git repos.
   * Each repo is created as a bare git repo with an initial commit under
   * repos/<name> before the server starts, so project creation can branch off it.
   */
  repos?: Array<{
    id: string;
    displayName: string;
    /** Directory name under repos/ — defaults to id if omitted. */
    name?: string;
    defaultBranch?: string;
  }>;

  /**
   * Human-readable name for this server instance (e.g. the describe-block name).
   * Used to derive the log file name under test-output/.
   * If omitted, server output goes to the console as normal.
   */
  name?: string;

  /**
   * Directory to write server log files into.
   * Defaults to "test-output" relative to the project root.
   */
  logDir?: string;
}

export class TestServerManager {
  /** Port the server is listening on. Available after start(). */
  port!: number;

  /** Absolute path to the temporary workspace root. */
  workspaceRoot!: string;

  /** Path of the log file for this instance, if logging is active. */
  logFile?: string;

  private server!: WaterfellServer;
  private cleanupCallbacks: Array<() => Promise<void>> = [];
  private restoreConsole?: () => void;

  // ─── Factory ─────────────────────────────────────────────────────────────

  /**
   * Create a temp workspace, write config files, start the server.
   * Returns a ready-to-use instance.
   */
  static async start(
    options: TestWorkspaceOptions = {},
  ): Promise<TestServerManager> {
    const mgr = new TestServerManager();
    await mgr._start(options);
    return mgr;
  }

  private async _start(options: TestWorkspaceOptions): Promise<void> {
    // 0. Set up console redirection if a name was provided
    if (options.name) {
      const logDir = options.logDir ?? path.join(process.cwd(), "test-output");
      this.logFile = path.join(logDir, `${sanitiseName(options.name)}.log`);
      const { write, close } = openLogStream(this.logFile);
      this.restoreConsole = patchConsole(write);
      this.cleanupCallbacks.push(async () => {
        if (this.restoreConsole) {
          this.restoreConsole();
          this.restoreConsole = undefined;
        }
        await close();
      });
    }

    // 1. Create temp workspace directory
    this.workspaceRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "waterfell-test-"),
    );
    this.cleanupCallbacks.push(async () => {
      await fs.rm(this.workspaceRoot, { recursive: true, force: true });
    });

    // 2. Write workspace structure and config files
    await this.writeWorkspace(options);

    // 3. Create git repos specified in options (must exist before server loads config)
    for (const repo of options.repos ?? []) {
      await this.createGitRepo(repo.name ?? repo.id);
    }

    // 4. Find a free port and start the server
    this.port = await getFreePort();

    this.server = new WaterfellServer({
      port: this.port,
      waterfellRoot: this.workspaceRoot,
    });

    await this.server.start();

    // Stop server before deleting its files (reversed in stop())
    this.cleanupCallbacks.push(async () => {
      await this.server.stop();
    });
  }

  // ─── Lifecycle ─────────────────────────────────────────────────────────────

  /**
   * Stop the server and delete the temp workspace.
   * Safe to call multiple times.
   */
  async stop(): Promise<void> {
    for (const cb of [...this.cleanupCallbacks].reverse()) {
      try {
        await cb();
      } catch (err) {
        console.error("TestServerManager cleanup error:", err);
      }
    }
    this.cleanupCallbacks = [];
  }

  // ─── Workspace helpers ──────────────────────────────────────────────────────

  /**
   * Create a minimal git repo with an initial commit inside repos/<name>.
   * This is what most tests need: `project-creator.ts` runs `git rev-parse HEAD`
   * and `git checkout -b <branch>`, both of which require a real commit to exist.
   * Returns the local path relative to the workspace root (e.g. "repos/myrepo").
   */
  async createGitRepo(name: string): Promise<string> {
    const { execSync } = await import("child_process");
    const repoPath = path.join(this.workspaceRoot, "repos", name);
    await fs.mkdir(repoPath, { recursive: true });

    const run = (cmd: string) =>
      execSync(cmd, { encoding: "utf-8", stdio: "pipe" });

    run(`git init ${repoPath}`);
    run(`git -C ${repoPath} config user.email "test@waterfell.test"`);
    run(`git -C ${repoPath} config user.name "Waterfell Test"`);
    // Initial commit so HEAD resolves and branches can be created off it
    await fs.writeFile(path.join(repoPath, "README.md"), `# ${name}\n`);
    run(`git -C ${repoPath} add README.md`);
    run(`git -C ${repoPath} commit -m "Initial commit"`);

    return `repos/${name}`;
  }

  /**
   * Add a repo entry to workspace.toml after the server is already running.
   * The repo directory must already exist (use createGitRepo first).
   */
  async addRepoToConfig(
    id: string,
    displayName: string,
    localPath: string,
    defaultBranch = "main",
  ): Promise<void> {
    const configPath = path.join(
      this.workspaceRoot,
      "config",
      "workspace.toml",
    );
    const existing = await fs.readFile(configPath, "utf-8");
    const absPath = path.join(this.workspaceRoot, localPath);
    const entry = `
[[repo]]
id = "${id}"
display_name = "${displayName}"
url = "file://${absPath}"
default_branch = "${defaultBranch}"
local_path = "${localPath}"
tags = []
`;
    await fs.writeFile(configPath, existing + entry, "utf-8");
  }

  /**
   * Write an arbitrary file into the workspace (relative path from root).
   * Useful for seeding imperatives, role charters, etc. for specific tests.
   */
  async writeFile(relativePath: string, content: string): Promise<void> {
    const fullPath = path.join(this.workspaceRoot, relativePath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, "utf-8");
  }

  /**
   * Read a file from the workspace. Useful for asserting on generated artifacts.
   */
  async readFile(relativePath: string): Promise<string> {
    return fs.readFile(path.join(this.workspaceRoot, relativePath), "utf-8");
  }

  /**
   * Check whether a file exists in the workspace.
   */
  async fileExists(relativePath: string): Promise<boolean> {
    try {
      await fs.access(path.join(this.workspaceRoot, relativePath));
      return true;
    } catch {
      return false;
    }
  }

  // ─── Private ───────────────────────────────────────────────────────────────

  private async writeWorkspace(options: TestWorkspaceOptions): Promise<void> {
    const root = this.workspaceRoot;

    await Promise.all([
      fs.mkdir(path.join(root, "config"), { recursive: true }),
      fs.mkdir(path.join(root, "imperatives"), { recursive: true }),
      fs.mkdir(path.join(root, "projects"), { recursive: true }),
      fs.mkdir(path.join(root, "repos"), { recursive: true }),
      fs.mkdir(path.join(root, "roles", "manager"), { recursive: true }),
    ]);

    // Build workspace.toml, appending any pre-configured repos
    let workspaceToml = WORKSPACE_TOML;
    if (options.repos) {
      for (const repo of options.repos) {
        const repoName = repo.name ?? repo.id;
        const localPath = `repos/${repoName}`;
        const absPath = path.join(root, localPath);
        workspaceToml += `
[[repo]]
id = "${repo.id}"
display_name = "${repo.displayName}"
url = "file://${absPath}"
default_branch = "${repo.defaultBranch ?? "main"}"
local_path = "${localPath}"
tags = []
`;
      }
    }

    await Promise.all([
      fs.writeFile(path.join(root, "config", "workspace.toml"), workspaceToml),
      fs.writeFile(path.join(root, "config", "roles.toml"), ROLES_TOML),
      fs.writeFile(path.join(root, "config", "phases.toml"), PHASES_TOML),
      fs.writeFile(
        path.join(root, "config", "tool_policies.toml"),
        TOOL_POLICIES_TOML,
      ),
      fs.writeFile(
        path.join(root, "imperatives", "big_boss.md"),
        BIG_BOSS_IMPERATIVES,
      ),
      fs.writeFile(
        path.join(root, "roles", "manager", "charter.md"),
        MANAGER_CHARTER,
      ),
    ]);
  }
}
