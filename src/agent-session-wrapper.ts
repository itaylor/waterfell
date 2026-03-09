// Agent session wrapper - integrates @itaylor/agentic-loop with Waterfell

import {
  runAgentSession,
  type ModelConfig,
  type ToolCallInfo,
  type ToolResultInfo,
  type ErrorInfo,
  type SessionCompleteInfo,
  type Message,
} from "@itaylor/agentic-loop";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOllama } from "ai-sdk-ollama";
import { createMCPClient, MCPClient } from "@ai-sdk/mcp";
import { Experimental_StdioMCPTransport } from "@ai-sdk/mcp/mcp-stdio";
import { TranscriptManager, TranscriptMetadata } from "./transcript-manager.js";
import { config as loadEnv } from "dotenv";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export interface WaterfellSessionConfig {
  agentName: string;
  agentContext: string;
  initialMessage?: string;
  coordinationTools: Record<string, any>;
  allowedTools?: string[];
  projectId: string;
  agentDay: number;
  maxTurns?: number;
  onTranscriptUpdate?: (metadata: TranscriptMetadata) => void;
}

export interface WaterfellSessionResult {
  finalOutput: string;
  totalTurns: number;
  taskResult?: any;
}

/**
 * Run a Waterfell agent session using the agentic-loop library
 */
export async function runWaterfellAgentSession(
  config: WaterfellSessionConfig,
): Promise<WaterfellSessionResult> {
  // Load environment variables
  loadEnv();

  // Build model config from environment
  const provider = (process.env.AI_PROVIDER || "ollama") as
    | "ollama"
    | "openai"
    | "anthropic";
  const modelName = process.env.AI_MODEL || getDefaultModel(provider);
  const apiKey = process.env.AI_API_KEY;
  const baseURL = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";

  let modelConfig: ModelConfig;

  if (provider === "openai") {
    if (!apiKey) {
      throw new Error(
        "AI_API_KEY is required for OpenAI provider. Please set it in your .env file.",
      );
    }
    modelConfig = { languageModel: createOpenAI({ apiKey })(modelName) };
  } else if (provider === "anthropic") {
    if (!apiKey) {
      throw new Error(
        "AI_API_KEY is required for Anthropic provider. Please set it in your .env file.",
      );
    }
    modelConfig = { languageModel: createAnthropic({ apiKey })(modelName) };
  } else {
    modelConfig = {
      languageModel: createOllama({ baseURL: `${baseURL}/api` })(modelName),
    };
  }

  console.log(
    `Agent session configured: provider=${provider} model=${modelName}`,
  );

  // Initialize MCP clients
  let mcpClient: MCPClient | null = null;
  let tavilyMcpClient: MCPClient | null = null;

  try {
    // Set up agent-mcp client for file operations
    const agentMcpPath = path.resolve(
      __dirname,
      "../../agent-mcp/mcp-server/dist/index.js",
    );

    mcpClient = await createMCPClient({
      transport: new Experimental_StdioMCPTransport({
        command: "node",
        args: [agentMcpPath],
        env: {
          AGENT_MCP_DOCKER_IMAGE:
            process.env.AGENT_MCP_DOCKER_IMAGE || "node:24",
        },
      }),
    });
    console.log(`Connected to agent-mcp server`);

    // Set up Tavily MCP client for web search
    if (process.env.TAVILY_API_KEY) {
      tavilyMcpClient = await createMCPClient({
        transport: {
          type: "http",
          url: `https://mcp.tavily.com/mcp/?tavilyApiKey=${process.env.TAVILY_API_KEY}`,
        },
      });
      console.log(`Connected to Tavily MCP server`);
    }

    // Get MCP tools
    const localMcpTools = mcpClient ? await mcpClient.tools() : {};
    const tavilyMcpTools = tavilyMcpClient ? await tavilyMcpClient.tools() : {};
    const mcpTools = { ...localMcpTools };
    if (tavilyMcpTools["tavily_search"]) {
      // Rename tavily_search to search_web for provider flexibility
      mcpTools["search_web"] = tavilyMcpTools["tavily_search"];
    }
    console.log(`MCP tools available:`, Object.keys(mcpTools).join(", "));

    // Filter MCP tools by allowed list
    const filteredMcpTools = config.allowedTools
      ? filterTools(mcpTools, config.allowedTools)
      : mcpTools;

    // Merge with coordination tools
    const allTools = {
      ...filteredMcpTools,
      ...config.coordinationTools,
    };
    console.log(`All tools for agent:`, Object.keys(allTools).join(", "));

    // Initialize transcript manager
    const transcript = new TranscriptManager(
      config.projectId,
      config.agentName,
      config.agentDay,
      config.onTranscriptUpdate,
    );
    await transcript.initialize();

    // Add initial context to transcript
    await transcript.addEntry(
      "assistant_thinking",
      `# Agent Context\n\n${config.agentContext}`,
    );

    console.log(
      `\nStarting agent session: ${config.agentName} (Day ${config.agentDay})`,
    );

    // Run agent session using agentic-loop
    const result = await runAgentSession(modelConfig, {
      systemPrompt: config.agentContext,
      tools: allTools,
      initialMessage:
        config.initialMessage || "Begin working on your assigned task.",
      maxTurns: config.maxTurns || 50,
      callbacks: {
        onTurnStart: async (_sessionId: string, turn: number) => {
          console.log(`  Turn ${turn}...`);
        },

        onAssistantMessage: async (
          _sessionId: string,
          text: string,
          turn: number,
        ) => {
          await transcript.addEntry("assistant_text", text, { turn });
        },

        onToolCall: async (_sessionId: string, info: ToolCallInfo) => {
          console.log(`  Tool call: ${info.toolName}`);
          const toolCallContent = `# Tool Call: ${info.toolName}\n\n## Arguments\n\n\`\`\`json\n${JSON.stringify(info.args, null, 2)}\n\`\`\``;
          await transcript.addEntry("tool_call", toolCallContent, {
            turn: info.turn,
            tool_name: info.toolName,
          });
        },

        onToolResult: async (_sessionId: string, info: ToolResultInfo) => {
          const toolResultContent = `# Tool Result: ${info.toolName}\n\n\`\`\`json\n${JSON.stringify(info.result, null, 2)}\n\`\`\``;
          await transcript.addEntry("tool_result", toolResultContent, {
            turn: info.turn,
            tool_name: info.toolName,
          });
        },

        onError: async (_sessionId: string, info: ErrorInfo) => {
          console.error(`  Error in ${info.phase}:`, info.error);
          const errorContent = `**Error in ${info.phase}:** ${info.error.message}`;
          await transcript.addEntry("error", errorContent, {
            turn: info.turn,
          });
        },

        onBeforeSummarize: async (_sessionId: string, messages) => {
          console.log(
            `  Summarizing conversation (${messages.length} messages)...`,
          );
          const summaryNote = `# Conversation Summarization

The conversation has grown long and is being summarized to manage token limits.

- Original message count: ${messages.length}
- This event marks the point where the conversation history was condensed.
- The LLM will generate a summary to replace the detailed history.`;

          await transcript.addEntry("assistant_thinking", summaryNote);
          return messages; // Return all messages for summarization
        },

        onAfterSummarize: async (_sessionId: string, summarizedMessages) => {
          console.log(
            `  Summarization complete (${summarizedMessages.length} messages)`,
          );
          const completionNote = `# Summarization Complete

The conversation has been summarized and condensed.

- New message count: ${summarizedMessages.length}
- The summary replaces detailed history to stay within token limits.
- Conversation continues from this point.`;

          await transcript.addEntry("assistant_thinking", completionNote);
          return summarizedMessages; // Return summary as-is
        },

        onMessagesUpdate: async (_sessionId: string, _messages: Message[]) => {
          // Save messages for potential session resumption
          // Future enhancement: persist to disk for crash recovery
          // For now, this is a no-op but provides the hook for later
          // Example:
          // const messagesPath = path.join(transcript.getTranscriptDir(), "messages.json");
          // await fs.writeFile(messagesPath, JSON.stringify(messages, null, 2));
        },

        onComplete: async (_sessionId: string, info: SessionCompleteInfo) => {
          console.log(
            `Agent session completed: ${config.agentName} (${info.totalTurns} turns)`,
          );
          console.log(`  Transcript dir: ${transcript.getTranscriptDir()}`);
          await transcript.complete();
        },
      },
    });

    return {
      finalOutput: result.finalOutput,
      totalTurns: result.totalTurns,
      taskResult: result.taskResult,
    };
  } finally {
    // Clean up MCP clients
    if (mcpClient) {
      try {
        await mcpClient.close();
        console.log(`Disconnected from agent-mcp server`);
      } catch (err) {
        // Ignore errors during cleanup
      }
    }
    if (tavilyMcpClient) {
      try {
        await tavilyMcpClient.close();
        console.log(`Disconnected from Tavily MCP server`);
      } catch (err) {
        // Ignore errors during cleanup
      }
    }
  }
}

/**
 * Filter tools by allowed list
 */
function filterTools(
  tools: Record<string, any>,
  allowedTools: string[],
): Record<string, any> {
  const filtered: Record<string, any> = {};
  for (const toolName of allowedTools) {
    if (tools[toolName]) {
      filtered[toolName] = tools[toolName];
    }
  }
  return filtered;
}

/**
 * Get default model for provider
 */
function getDefaultModel(provider: "ollama" | "openai" | "anthropic"): string {
  switch (provider) {
    case "openai":
      return "gpt-4o";
    case "anthropic":
      return "claude-sonnet-4-20250514";
    case "ollama":
      return "gpt-oss:20b-128k";
  }
}
