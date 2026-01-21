// Configuration loader for workspace, roles, phases, and tool policies

import * as fs from "fs/promises";
import * as path from "path";
import TOML from "toml";
import {
  WorkspaceConfig,
  RolesConfig,
  PhasesConfig,
  ToolPolicyConfig,
} from "./types.js";

export class ConfigLoader {
  private configRoot: string;

  constructor(waterfellRoot: string) {
    this.configRoot = path.join(waterfellRoot, "config");
  }

  async loadWorkspaceConfig(): Promise<WorkspaceConfig> {
    const configPath = path.join(this.configRoot, "workspace.toml");
    const content = await fs.readFile(configPath, "utf-8");
    const parsed = TOML.parse(content) as any;
    // TOML uses [[repo]] but we want repos array
    return {
      ...parsed,
      repos: parsed.repo || [],
    } as WorkspaceConfig;
  }

  async loadRolesConfig(): Promise<RolesConfig> {
    const configPath = path.join(this.configRoot, "roles.toml");
    const content = await fs.readFile(configPath, "utf-8");
    const parsed = TOML.parse(content) as any;
    // TOML uses [[role]] but we want roles array
    return {
      ...parsed,
      roles: parsed.role || [],
    } as RolesConfig;
  }

  async loadPhasesConfig(): Promise<PhasesConfig> {
    const configPath = path.join(this.configRoot, "phases.toml");
    const content = await fs.readFile(configPath, "utf-8");
    const parsed = TOML.parse(content) as any;
    // TOML uses [[phase]] but we want phases array
    return {
      ...parsed,
      phases: parsed.phase || [],
    } as PhasesConfig;
  }

  async loadToolPolicyConfig(): Promise<ToolPolicyConfig> {
    const configPath = path.join(this.configRoot, "tool_policies.toml");
    const content = await fs.readFile(configPath, "utf-8");
    const parsed = TOML.parse(content) as any;
    // TOML uses [[policy]] but we want policies array
    return {
      ...parsed,
      policies: parsed.policy || [],
    } as ToolPolicyConfig;
  }

  async loadAllConfigs() {
    const [workspace, roles, phases, toolPolicy] = await Promise.all([
      this.loadWorkspaceConfig(),
      this.loadRolesConfig(),
      this.loadPhasesConfig(),
      this.loadToolPolicyConfig(),
    ]);

    return { workspace, roles, phases, toolPolicy };
  }
}
