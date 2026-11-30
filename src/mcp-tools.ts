// MCP tools factory - creates and manages MCP clients for agent tools
//
// Extracted from agent-session-wrapper.ts to allow sharing MCP clients
// across all agents in a team during phase execution.

import { createMCPClient, MCPClient } from "@ai-sdk/mcp";
import { Experimental_StdioMCPTransport } from "@ai-sdk/mcp/mcp-stdio";
import { config as loadEnv } from "dotenv";
import type { Tool } from "ai";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export interface MCPToolSet {
  /** All available MCP tools (file ops + search) */
  tools: Record<string, Tool>;
  /** Close all MCP clients - call when done with the phase */
  close: () => Promise<void>;
}

export interface MCPToolsConfig {
  /** Path to agent-mcp server script. Defaults to adjacent agent-mcp package. */
  agentMcpPath?: string;
  /** Docker image for agent-mcp sandbox. Defaults to AGENT_MCP_DOCKER_IMAGE env or "node:24". */
  dockerImage?: string;
  /** Tavily API key for web search. Defaults to TAVILY_API_KEY env. */
  tavilyApiKey?: string;
}

/**
 * Create a shared set of MCP tools that can be used by all agents in a team.
 * Returns the tools and a close function to clean up MCP clients.
 *
 * Call close() when the phase is complete to release resources.
 */
export async function createMCPTools(
  config: MCPToolsConfig = {},
): Promise<MCPToolSet> {
  loadEnv();

  const agentMcpPath =
    config.agentMcpPath ||
    process.env.AGENT_MCP_PATH ||
    path.resolve(__dirname, "../../agent-mcp/mcp-server/dist/index.js");
  // agent-mcp is now a native (Rust) binary; only use `node` for .js entrypoints.
  const isJsEntrypoint = /\.(c|m)?js$/.test(agentMcpPath);
  const dockerImage =
    config.dockerImage || process.env.AGENT_MCP_DOCKER_IMAGE || "node:24";
  const tavilyApiKey = config.tavilyApiKey || process.env.TAVILY_API_KEY;

  const clients: MCPClient[] = [];

  let mcpClient: MCPClient | null = null;
  let tavilyMcpClient: MCPClient | null = null;

  try {
    // Set up agent-mcp client for file operations
    mcpClient = await createMCPClient({
      transport: new Experimental_StdioMCPTransport({
        command: isJsEntrypoint ? "node" : agentMcpPath,
        args: isJsEntrypoint ? [agentMcpPath] : [],
        env: {
          AGENT_MCP_DOCKER_IMAGE: dockerImage,
        },
      }),
    });
    clients.push(mcpClient);

    // Set up Tavily MCP client for web search (optional)
    if (tavilyApiKey) {
      tavilyMcpClient = await createMCPClient({
        transport: {
          type: "http" as const,
          url: `https://mcp.tavily.com/mcp/?tavilyApiKey=${tavilyApiKey}`,
        },
      });
      clients.push(tavilyMcpClient);
    }

    // Collect tools
    const localMcpTools: Record<string, Tool> = mcpClient
      ? ((await mcpClient.tools()) as Record<string, Tool>)
      : {};
    const tavilyMcpTools = tavilyMcpClient
      ? ((await tavilyMcpClient.tools()) as Record<string, Tool>)
      : {};

    const tools: Record<string, Tool> = { ...localMcpTools };

    // Rename tavily_search to search_web for provider flexibility
    if (tavilyMcpTools["tavily_search"]) {
      tools["search_web"] = tavilyMcpTools["tavily_search"];
    }

    return {
      tools,
      close: async () => {
        for (const client of clients) {
          try {
            await client.close();
          } catch {
            // Ignore errors during cleanup
          }
        }
      },
    };
  } catch (error) {
    // Clean up any clients that were created before the error
    for (const client of clients) {
      try {
        await client.close();
      } catch {
        // Ignore cleanup errors
      }
    }
    throw error;
  }
}

/**
 * Filter a tools record to only include tools in the allowed list.
 */
export function filterToolsByAllowList(
  tools: Record<string, Tool>,
  allowedTools: string[],
): Record<string, Tool> {
  const allowedSet = new Set(allowedTools);
  const filtered: Record<string, Tool> = {};
  for (const [name, tool] of Object.entries(tools)) {
    if (allowedSet.has(name)) {
      filtered[name] = tool;
    }
  }
  return filtered;
}
