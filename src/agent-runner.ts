// Agent runner - executes agent sessions using Vercel AI SDK with multiple providers

import { openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import { ollama } from "ai-sdk-ollama";
import { generateText } from "ai";
import { config as loadEnv } from "dotenv";
import { createMCPClient, MCPClient } from "@ai-sdk/mcp";
import { Experimental_StdioMCPTransport } from "@ai-sdk/mcp/mcp-stdio";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import { filterTools } from "./tool-filter.js";
import { TranscriptManager, TranscriptMetadata } from "./transcript-manager.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export interface AgentRunnerConfig {
  provider?: "ollama" | "openai" | "anthropic";
  apiKey?: string;
  model?: string;
  baseURL?: string; // For Ollama
}

export interface AgentSession {
  agentName: string;
  agentContext: string;
  initialMessage?: string;
  coordinationTools?: Record<string, any>;
  allowedTools?: string[];
  projectId: string;
  agentDay: number;
  maxTurns?: number;
  onTranscriptUpdate?: (metadata: TranscriptMetadata) => void;
}

export class AgentRunner {
  private config: AgentRunnerConfig;
  private mcpClient: MCPClient | null = null;
  private tavilyMcpClient: MCPClient | null = null;
  private isCleaningUp: boolean = false;

  constructor(config?: AgentRunnerConfig) {
    // Load environment variables from .env file
    loadEnv();

    const provider = (config?.provider ||
      process.env.AI_PROVIDER ||
      "ollama") as "ollama" | "openai" | "anthropic";

    this.config = {
      provider,
      apiKey: config?.apiKey || process.env.AI_API_KEY,
      model: config?.model || process.env.AI_MODEL,
      baseURL: config?.baseURL || process.env.OLLAMA_BASE_URL,
    };

    // Set default models based on provider if not specified
    if (!this.config.model) {
      switch (provider) {
        case "openai":
          this.config.model = "gpt-4o";
          break;
        case "anthropic":
          this.config.model = "claude-3-5-sonnet-20241022";
          break;
        case "ollama":
          this.config.model = "gpt-oss:20b-128k";
          break;
      }
    }

    // Set default base URL for Ollama
    if (provider === "ollama" && !this.config.baseURL) {
      this.config.baseURL = "http://127.0.0.1:11434";
    }

    // Validate configuration based on provider
    if (provider === "openai" && !this.config.apiKey) {
      throw new Error(
        "AI_API_KEY is required for OpenAI provider. Please set it in your .env file.",
      );
    }
    if (provider === "anthropic" && !this.config.apiKey) {
      throw new Error(
        "AI_API_KEY is required for Anthropic provider. Please set it in your .env file.",
      );
    }

    // Set environment variables for SDKs
    if (provider === "openai" && this.config.apiKey) {
      process.env.OPENAI_API_KEY = this.config.apiKey;
    }
    if (provider === "anthropic" && this.config.apiKey) {
      process.env.ANTHROPIC_API_KEY = this.config.apiKey;
    }
    if (provider === "ollama" && this.config.baseURL) {
      process.env.OLLAMA_BASE_URL = this.config.baseURL;
    }

    // TODO: should this should be controlled as config at the workspace level?
    // Or maybe at the repo level?
    process.env.AGENT_MCP_DOCKER_IMAGE = "node:24";

    console.log(`Agent runner configured:`);
    console.log(`  Provider: ${this.config.provider}`);
    console.log(`  Model: ${this.config.model}`);
    if (this.config.apiKey) {
      console.log(`  API Key: ${this.config.apiKey.substring(0, 8)}...`);
    }
    if (this.config.baseURL) {
      console.log(`  Base URL: ${this.config.baseURL}`);
    }
  }

  private getModelInstance() {
    const provider = this.config.provider || "ollama";
    const model = this.config.model!;

    switch (provider) {
      case "openai":
        return openai(model);
      case "anthropic":
        return anthropic(model);
      case "ollama":
        return ollama(model);
      default:
        throw new Error(`Unknown provider: ${provider}`);
    }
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
        env: {
          AGENT_MCP_DOCKER_IMAGE:
            process.env.AGENT_MCP_DOCKER_IMAGE || "node:24",
        },
      }),
    });

    this.tavilyMcpClient = await createMCPClient({
      transport: {
        type: "http",
        url: `https://mcp.tavily.com/mcp/?tavilyApiKey=${process.env.TAVILY_API_KEY}`,
      },
    });

    console.log(`Connected to agent-mcp server`);
  }

  async cleanup(): Promise<void> {
    if (this.isCleaningUp) {
      return;
    }
    this.isCleaningUp = true;

    if (this.mcpClient) {
      try {
        await this.mcpClient.close();
        console.log(`Disconnected from agent-mcp server`);
      } catch (err) {
        // Ignore errors during cleanup
      }
      this.mcpClient = null;
    }
  }

  async runAgent(session: AgentSession): Promise<string> {
    console.log(
      `\nStarting agent session: ${session.agentName} (Day ${session.agentDay})`,
    );

    const initialMessage =
      session.initialMessage || "Begin working on your assigned task.";
    const maxTurns = session.maxTurns || 50;

    // Initialize transcript manager
    const transcript = new TranscriptManager(
      session.projectId,
      session.agentName,
      session.agentDay,
      session.onTranscriptUpdate,
    );
    await transcript.initialize();

    // Add initial context to transcript
    await transcript.addEntry(
      "assistant_thinking",
      `# Agent Context\n\n${session.agentContext}`,
    );

    try {
      // Get file operation tools from MCP client
      const localMcpTools = this.mcpClient ? await this.mcpClient.tools() : {};
      const tavilyMcpTools = this.tavilyMcpClient
        ? await this.tavilyMcpClient.tools()
        : {};
      const mcpTools = { ...localMcpTools };
      if (tavilyMcpTools["tavily_search"]) {
        // We call tavily_search "search_web", because we may swap it for a different provider.
        mcpTools["search_web"] = tavilyMcpTools["tavily_search"];
      }
      console.log(`MCP tools available:`, Object.keys(mcpTools).join(", "));

      // Filter MCP tools if allowed tools list provided
      const filteredMcpTools = session.allowedTools
        ? filterTools(mcpTools, session.allowedTools)
        : mcpTools;

      // Merge with coordination tools (already filtered by server)
      const allTools = {
        ...filteredMcpTools,
        ...(session.coordinationTools || {}),
      };
      console.log(`All tools for agent:`, Object.keys(allTools).join(", "));

      // Debug: log structure of first tool
      const firstToolName = Object.keys(allTools)[0];
      if (firstToolName) {
        const firstTool = allTools[firstToolName];
        console.log(`Sample tool '${firstToolName}':`, {
          description: firstTool?.description,
          hasExecute: typeof firstTool?.execute === "function",
          hasParameters: !!firstTool?.parameters,
          hasInputSchema: !!firstTool?.inputSchema,
        });
      }

      // Initialize conversation history for multi-turn
      const messages: Array<{ role: "user" | "assistant"; content: string }> =
        [];
      let turnCount = 0;
      let finalOutput = "";
      let shouldContinue = true;

      // Add initial user message
      messages.push({ role: "user", content: initialMessage });
      await transcript.addEntry("user", initialMessage, { turn: 1 });

      while (shouldContinue && turnCount < maxTurns) {
        turnCount++;
        console.log(`  Turn ${turnCount}...`);

        let result;
        try {
          result = await generateText({
            model: this.getModelInstance(),
            system: session.agentContext,
            messages: messages,
            tools: allTools,
          });
        } catch (error: any) {
          // Tool call parsing error - add error to conversation and retry
          console.error(`  Tool call error: ${error.message}`);

          const errorContent = `**Tool call failed:** ${error.message}`;
          await transcript.addEntry("error", errorContent, { turn: turnCount });

          // Add error as user message so LLM can retry
          const retryMessage = `ERROR: Your previous tool call failed with: ${error.message}\n\nPlease try again. Make sure to provide ONLY valid JSON for tool arguments, with no extra text before or after the JSON.`;
          messages.push({
            role: "user",
            content: retryMessage,
          });
          await transcript.addEntry("user", retryMessage, { turn: turnCount });

          // Continue to next turn to let LLM retry
          continue;
        }

        // Debug: log the actual result structure
        if (result.toolCalls && result.toolCalls.length > 0) {
          const firstCall = result.toolCalls[0] as any;
          console.log(
            `  Tool call: ${firstCall.toolName}`,
            JSON.stringify(firstCall.input),
          );
        }
        if (result.toolResults && result.toolResults.length > 0) {
          const firstResult = result.toolResults[0] as any;
          console.log(
            `  Tool result: ${firstResult.toolName}`,
            firstResult.output
              ? JSON.stringify(firstResult.output).substring(0, 200)
              : "(no output)",
          );
        }

        // Log assistant response
        if (result.text) {
          await transcript.addEntry("assistant_text", result.text, {
            turn: turnCount,
          });
          finalOutput = result.text;
        }

        // Log tool calls
        if (result.toolCalls && result.toolCalls.length > 0) {
          for (const toolCall of result.toolCalls) {
            const tc = toolCall as any;

            // Check if tool call is invalid
            if (tc.invalid === true) {
              const errorContent = `**Invalid tool call:** \`${tc.toolName}\`\n\nError: ${tc.error?.message || "Unknown error"}`;
              await transcript.addEntry("error", errorContent, {
                turn: turnCount,
                tool_name: tc.toolName,
              });
              console.log(`  Warning: Invalid tool call for ${tc.toolName}`);
              continue;
            }

            // AI SDK uses 'input' for arguments
            const args = tc.input;
            const toolCallContent = `# Tool Call: ${tc.toolName}\n\n## Arguments\n\n\`\`\`json\n${JSON.stringify(args, null, 2)}\n\`\`\``;
            await transcript.addEntry("tool_call", toolCallContent, {
              turn: turnCount,
              tool_name: tc.toolName,
            });

            if (tc.toolName === "end_the_day") {
              shouldContinue = false;
            }
          }

          // Log tool results
          if (result.toolResults && result.toolResults.length > 0) {
            for (const toolResult of result.toolResults) {
              const tr = toolResult as any;
              // AI SDK uses 'output' for results
              const resultData = tr.output;
              const toolResultContent = `# Tool Result: ${tr.toolName}\n\n\`\`\`json\n${JSON.stringify(resultData, null, 2)}\n\`\`\``;
              await transcript.addEntry("tool_result", toolResultContent, {
                turn: turnCount,
                tool_name: tr.toolName,
              });
            }
          }

          // Add assistant message with tool calls to history
          messages.push({
            role: "assistant",
            content: result.text || "",
          });

          // Add tool results as user message
          if (result.toolResults && result.toolResults.length > 0) {
            const toolResultsText = result.toolResults
              .map((r) => {
                const tr = r as any;
                // AI SDK uses 'output' for results
                const resultData = tr.output;
                return `Tool ${tr.toolName} returned: ${JSON.stringify(resultData)}`;
              })
              .join("\n");
            messages.push({
              role: "user",
              content: toolResultsText,
            });
          }
        } else {
          // No tool calls - agent produced final response
          messages.push({
            role: "assistant",
            content: result.text || "",
          });
          shouldContinue = false;
        }

        // Safety check
        if (turnCount >= maxTurns) {
          const maxTurnsMsg = `**Max turns (${maxTurns}) reached - ending session**`;
          await transcript.addEntry("assistant_text", maxTurnsMsg);
          finalOutput += "\n\n(Session ended - max turns reached)";
        }
      }

      // Mark transcript as complete
      await transcript.complete();

      console.log(
        `Agent session completed: ${session.agentName} (${turnCount} turns)`,
      );
      console.log(`  Transcript dir: ${transcript.getTranscriptDir()}`);
      return finalOutput || "(no output)";
    } catch (error: any) {
      console.error(`Agent session error: ${error.message}`);
      // Try to log error to transcript if it exists
      try {
        await transcript.addError(error);
        await transcript.complete();
      } catch (transcriptError) {
        // Ignore transcript errors during error handling
      }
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
          model: this.getModelInstance(),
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
