// Agent runner - executes agent sessions using Vercel AI SDK with Ollama

import { ollama, generateText } from "ai-sdk-ollama";
import { createMCPClient } from "@ai-sdk/mcp";
import { Experimental_StdioMCPTransport } from "@ai-sdk/mcp/mcp-stdio";
import * as path from "path";
import * as fs from "fs/promises";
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
  projectId: string;
  agentDay: number;
  dayLogPath: string;
  maxTurns?: number;
}

export class AgentRunner {
  private config: AgentRunnerConfig;
  private mcpClient: any = null;
  private isCleaningUp: boolean = false;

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

    // Initialize conversation log
    const conversationLog: string[] = [];
    conversationLog.push(
      `# Agent Day Log: ${session.agentName} - Day ${session.agentDay}\n`,
    );
    conversationLog.push(`Project: ${session.projectId}\n`);
    conversationLog.push(`Started: ${new Date().toISOString()}\n\n`);
    conversationLog.push(`## Initial Context\n\n${session.agentContext}\n\n`);
    conversationLog.push(`## Conversation\n\n`);

    // TODO: should this should be controlled as config at the workspace level?
    // Or maybe at the repo level?
    process.env.AGENT_MCP_DOCKER_IMAGE = "node:24";

    try {
      // Get file operation tools from MCP client
      const mcpTools = this.mcpClient ? await this.mcpClient.tools() : {};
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
      conversationLog.push(`### Turn 1 - User\n\n${initialMessage}\n\n`);

      while (shouldContinue && turnCount < maxTurns) {
        turnCount++;
        console.log(`  Turn ${turnCount}...`);

        let result;
        try {
          result = await generateText({
            model: ollama(this.config.model!),
            system: session.agentContext,
            messages: messages,
            tools: allTools,
          });
        } catch (error: any) {
          // Tool call parsing error - add error to conversation and retry
          console.error(`  Tool call error: ${error.message}`);
          conversationLog.push(
            `### Turn ${turnCount} - Error\n\n**Tool call failed:** ${error.message}\n\n`,
          );

          // Add error as user message so LLM can retry
          messages.push({
            role: "user",
            content: `ERROR: Your previous tool call failed with: ${error.message}\n\nPlease try again. Make sure to provide ONLY valid JSON for tool arguments, with no extra text before or after the JSON.`,
          });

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
        conversationLog.push(`### Turn ${turnCount} - Assistant\n\n`);

        if (result.text) {
          conversationLog.push(`**Text:** ${result.text}\n\n`);
          finalOutput = result.text;
        }

        // Log tool calls
        if (result.toolCalls && result.toolCalls.length > 0) {
          conversationLog.push(`**Tool Calls:**\n\n`);

          for (const toolCall of result.toolCalls) {
            const tc = toolCall as any;

            // Check if tool call is invalid
            if (tc.invalid === true) {
              conversationLog.push(`- \`${tc.toolName}\` **[INVALID]**\n`);
              conversationLog.push(
                `  Error: ${tc.error?.message || "Unknown error"}\n`,
              );
              console.log(`  Warning: Invalid tool call for ${tc.toolName}`);
              continue;
            }

            conversationLog.push(`- \`${tc.toolName}\``);
            // AI SDK uses 'input' for arguments
            const args = tc.input;
            conversationLog.push(`\n  Args: \`${JSON.stringify(args)}\`\n`);

            if (tc.toolName === "end_the_day") {
              shouldContinue = false;
              conversationLog.push(`  → Ending day\n`);
            }
          }
          conversationLog.push(`\n`);

          // Log tool results
          if (result.toolResults && result.toolResults.length > 0) {
            conversationLog.push(`**Tool Results:**\n\n`);
            for (const toolResult of result.toolResults) {
              const tr = toolResult as any;
              conversationLog.push(`- \`${tr.toolName}\`:\n`);
              // AI SDK uses 'output' for results
              const resultData = tr.output;
              conversationLog.push(
                `  \`\`\`\n${JSON.stringify(resultData, null, 2)}\n  \`\`\`\n\n`,
              );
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
          conversationLog.push(`*No tool calls - conversation complete*\n\n`);
        }

        // Write log after each turn so it's visible in real-time
        await this.writeDayLog(session.dayLogPath, conversationLog.join(""));

        // Safety check
        if (turnCount >= maxTurns) {
          conversationLog.push(
            `\n**Max turns (${maxTurns}) reached - ending session**\n\n`,
          );
          finalOutput += "\n\n(Session ended - max turns reached)";
        }
      }

      conversationLog.push(`\n## Summary\n\n`);
      conversationLog.push(`Total turns: ${turnCount}\n`);
      conversationLog.push(`Completed: ${new Date().toISOString()}\n\n`);
      conversationLog.push(`Final output:\n${finalOutput}\n`);

      // Write day log
      await this.writeDayLog(session.dayLogPath, conversationLog.join(""));

      console.log(
        `Agent session completed: ${session.agentName} (${turnCount} turns)`,
      );
      return finalOutput || "(no output)";
    } catch (error: any) {
      console.error(`Agent session error: ${error.message}`);
      conversationLog.push(`\n## Error\n\n${error.message}\n${error.stack}\n`);
      await this.writeDayLog(session.dayLogPath, conversationLog.join(""));
      throw error;
    }
  }

  private async writeDayLog(logPath: string, content: string): Promise<void> {
    try {
      await fs.mkdir(path.dirname(logPath), { recursive: true });
      await fs.writeFile(logPath, content, "utf-8");
      console.log(`  Day log written to: ${logPath}`);
    } catch (error: any) {
      console.error(`  Failed to write day log: ${error.message}`);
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
