// Tool filter - enforces tool policies based on role and phase

import { ToolPolicyConfig } from "./types.js";

export interface ToolFilterConfig {
  role: string;
  phase: string;
  toolPolicy: ToolPolicyConfig;
}

/**
 * Determines which tools are allowed for a given role/phase combination
 *
 * Resolution rules (from spec A.1.4):
 * 1. Exact (role, phase) match
 * 2. (role, *) fallback
 * 3. default_allow
 *
 * Precedence:
 * - deny trumps allow
 * - Explicit policy overrides default_allow
 */
export function getAllowedTools(config: ToolFilterConfig): string[] {
  const { role, phase, toolPolicy } = config;

  // Find exact match: (role, phase)
  const exactMatch = toolPolicy.policies.find(
    (p) => p.role === role && p.phase === phase,
  );

  // Find role wildcard: (role, *)
  const roleWildcard = toolPolicy.policies.find(
    (p) => p.role === role && p.phase === "*",
  );

  // Determine which policy to use
  const policy = exactMatch || roleWildcard;

  let allowedTools: Set<string>;

  if (policy) {
    // Use explicit policy
    allowedTools = new Set([
      ...toolPolicy.default_allow,
      ...policy.allow,
    ]);

    // Apply denials
    if (policy.deny) {
      policy.deny.forEach((tool) => allowedTools.delete(tool));
    }
  } else {
    // Use default_allow
    allowedTools = new Set(toolPolicy.default_allow);
  }

  return Array.from(allowedTools);
}

/**
 * Filters a tools object to only include allowed tools
 *
 * @param tools - Object mapping tool names to tool definitions
 * @param allowedToolNames - Array of allowed tool names
 * @returns Filtered tools object
 */
export function filterTools<T extends Record<string, any>>(
  tools: T,
  allowedToolNames: string[],
): Partial<T> {
  const allowedSet = new Set(allowedToolNames);
  const filtered: Partial<T> = {};

  for (const [toolName, toolDef] of Object.entries(tools)) {
    if (allowedSet.has(toolName)) {
      (filtered as any)[toolName] = toolDef;
    }
  }

  return filtered;
}

/**
 * Convenience function to get allowed tools and filter in one call
 */
export function filterToolsByPolicy<T extends Record<string, any>>(
  tools: T,
  config: ToolFilterConfig,
): Partial<T> {
  const allowedToolNames = getAllowedTools(config);
  return filterTools(tools, allowedToolNames);
}
