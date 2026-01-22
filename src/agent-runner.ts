// Agent runner - executes agent sessions using Vercel AI SDK with Ollama

import { ollama, generateText } from "ai-sdk-ollama";
import { createMCPClient } from "@ai-sdk/mcp";
import { Experimental_StdioMCPTransport } from "@ai-sdk/mcp/mcp-stdio";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import { filterTools } from "./tool-filter.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export interface AgentRunnerConfig {
  baseURL?: string;
  model?: string;
}

export interface AgentSession {
  agentName: string;
  agentContext: string;
  initialMessage?: string;
  coordinationTools?: Record<string, any>;
  allowedTools?: string[];
}

export class AgentRunner {
  private config: AgentRunnerConfig;
  private mcpClient: any = null;

  constructor(config?: AgentRunnerConfig) {
    this.config = {
      baseURL:
        config?.baseURL ||
        process.env.OLLAMA_BASE_URL ||
        "http://127.0.0.1:11434",
      model: config?.model || process.env.OLLAMA_MODEL || "gpt-oss:20b-128k",
    };

    // Set Ollama base URL as environment variable for ai-sdk-ollama
    process.env.OLLAMA_BASE_URL = this.config.baseURL;

    console.log(`Agent runner configured:`);
    console.log(`  Model: ${this.config.model}`);
    console.log(`  Base URL: ${this.config.baseURL}`);
  }

  async initialize(): Promise<void> {
    // Set up agent-mcp client for file operations
    const agentMcpPath = path.resolve(
      __dirname,
      "../../agent-mcp/mcp-server/dist/index.js",
    );

    this.mcpClient = await createMCPClient({
      transport: new Experimental_StdioMCPTransport({
        command: "node",
        args: [agentMcpPath],
      }),
    });

    console.log(`Connected to agent-mcp server`);
  }

  async cleanup(): Promise<void> {
    if (this.mcpClient) {
      await this.mcpClient.close();
      console.log(`Disconnected from agent-mcp server`);
    }
  }

  async runAgent(session: AgentSession): Promise<string> {
    console.log(`\nStarting agent session: ${session.agentName}`);

    const initialMessage =
      session.initialMessage || "Begin working on your assigned task.";

    try {
      // Get file operation tools from MCP client
      const mcpTools = this.mcpClient ? await this.mcpClient.tools() : {};

      // Filter MCP tools if allowed tools list provided
      const filteredMcpTools = session.allowedTools
        ? filterTools(mcpTools, session.allowedTools)
        : mcpTools;

      // Merge with coordination tools (already filtered by server)
      const allTools = {
        ...filteredMcpTools,
        ...(session.coordinationTools || {}),
      };

      const result = await generateText({
        model: ollama(this.config.model!),
        system: session.agentContext,
        prompt: initialMessage,
        tools: allTools,
      });

      console.log(`Agent session completed: ${session.agentName}`);
      return result.text || "(no output)";
    } catch (error: any) {
      console.error(`Agent session error: ${error.message}`);
      throw error;
    }
  }

  // Run agent interactively with multiple turns
  async runAgentInteractive(
    session: AgentSession,
    messages: string[],
  ): Promise<string[]> {
    console.log(`\nStarting interactive agent session: ${session.agentName}`);

    const responses: string[] = [];
    const conversationHistory: Array<{
      role: "user" | "assistant";
      content: string;
    }> = [];

    // Get file operation tools from MCP client
    const mcpTools = this.mcpClient ? await this.mcpClient.tools() : {};

    // Filter MCP tools if allowed tools list provided
    const filteredMcpTools = session.allowedTools
      ? filterTools(mcpTools, session.allowedTools)
      : mcpTools;

    // Merge with coordination tools (already filtered by server)
    const allTools = {
      ...filteredMcpTools,
      ...(session.coordinationTools || {}),
    };

    for (const message of messages) {
      console.log(`\nUser: ${message}`);

      conversationHistory.push({
        role: "user",
        content: message,
      });

      try {
        const result = await generateText({
          model: ollama(this.config.model!),
          system: session.agentContext,
          messages: conversationHistory,
          tools: allTools,
        });

        console.log(`Result:`, JSON.stringify(result, null, 2));
        console.log(`Agent: ${result.text}`);

        conversationHistory.push({
          role: "assistant",
          content: result.text,
        });

        responses.push(result.text);
      } catch (error: any) {
        console.error(`Error: ${error.message}`);
        responses.push(`Error: ${error.message}`);
      }
    }

    return responses;
  }
}
