// Model config utility - builds LLM configuration from environment variables

import type { ModelConfig } from "@itaylor/agentic-loop";
import { config as loadEnv } from "dotenv";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOllama } from "ai-sdk-ollama";

/**
 * Build a ModelConfig from environment variables.
 *
 * Environment variables:
 * - AI_PROVIDER: "ollama" | "openai" | "openai-compatible" | "anthropic" (default: "ollama")
 * - AI_MODEL: model name (default varies by provider)
 * - AI_API_KEY: API key for OpenAI/Anthropic (optional for openai-compatible)
 * - AI_BASE_URL: base URL for openai-compatible (e.g. http://127.0.0.1:8080/v1)
 * - AI_REASONING_EFFORT: openai-compatible only, sent as `reasoning_effort`
 *   (default "low" so local thinking models such as qwen stay fast; e.g. "none",
 *   "medium", "xhigh", or "default" to send nothing)
 * - OLLAMA_BASE_URL: Ollama server URL (default: "http://127.0.0.1:11434")
 */
export function getModelConfig(): ModelConfig {
  loadEnv();

  const provider = (process.env.AI_PROVIDER || "ollama") as
    | "ollama"
    | "openai"
    | "openai-compatible"
    | "anthropic";
  const modelName = process.env.AI_MODEL || getDefaultModel(provider);
  const apiKey = process.env.AI_API_KEY;
  const baseURL = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";

  switch (provider) {
    case "openai": {
      if (!apiKey) {
        throw new Error(
          "AI_API_KEY is required for OpenAI provider. Set it in your .env file.",
        );
      }
      return { languageModel: createOpenAI({ apiKey })(modelName) };
    }

    case "openai-compatible": {
      // Any OpenAI Chat Completions server (ninfer, vLLM, llama-server, ...).
      // Uses .chat() because the default openai(model) targets the Responses API.
      // Only reasoningEffort is set, so strict/parallel_tool_calls/logit_bias are not sent.
      const compatBaseURL = process.env.AI_BASE_URL;
      if (!compatBaseURL) {
        throw new Error(
          "AI_BASE_URL is required for openai-compatible provider (e.g. http://127.0.0.1:8080/v1).",
        );
      }
      const effort = process.env.AI_REASONING_EFFORT ?? "low";
      return {
        languageModel: createOpenAI({
          baseURL: compatBaseURL,
          apiKey: apiKey || "none",
        }).chat(modelName),
        ...(effort !== "default" && {
          languageModelSettings: {
            providerOptions: { openai: { reasoningEffort: effort } },
          },
        }),
      };
    }

    case "anthropic": {
      if (!apiKey) {
        throw new Error(
          "AI_API_KEY is required for Anthropic provider. Set it in your .env file.",
        );
      }
      return { languageModel: createAnthropic({ apiKey })(modelName) };
    }

    case "ollama": {
      return {
        // ai-sdk-ollama (via the `ollama` client) appends /api itself.
        languageModel: createOllama({ baseURL })(modelName),
      };
    }

    default: {
      throw new Error(
        `Unknown AI_PROVIDER: "${provider}". Use "ollama", "openai", "openai-compatible", or "anthropic".`,
      );
    }
  }
}

function getDefaultModel(
  provider: "ollama" | "openai" | "openai-compatible" | "anthropic",
): string {
  switch (provider) {
    case "openai-compatible":
      return "qwen3.8-27b";
    case "openai":
      return "gpt-4o";
    case "anthropic":
      return "claude-sonnet-4-20250514";
    case "ollama":
      return "gpt-oss:20b-128k";
  }
}
