// Model config utility - builds LLM configuration from environment variables

import type { ModelConfig } from "@waterfell/agentic-loop";
import { config as loadEnv } from "dotenv";

/**
 * Build a ModelConfig from environment variables.
 *
 * Environment variables:
 * - AI_PROVIDER: "ollama" | "openai" | "anthropic" (default: "ollama")
 * - AI_MODEL: model name (default varies by provider)
 * - AI_API_KEY: API key for OpenAI/Anthropic
 * - OLLAMA_BASE_URL: Ollama server URL (default: "http://127.0.0.1:11434")
 */
export function getModelConfig(): ModelConfig {
  loadEnv();

  const provider = (process.env.AI_PROVIDER || "ollama") as
    | "ollama"
    | "openai"
    | "anthropic";

  const modelConfig: ModelConfig = {
    provider,
    model: process.env.AI_MODEL || getDefaultModel(provider),
    apiKey: process.env.AI_API_KEY,
    baseURL: process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434",
  };

  if (provider === "openai" && !modelConfig.apiKey) {
    throw new Error(
      "AI_API_KEY is required for OpenAI provider. Set it in your .env file.",
    );
  }
  if (provider === "anthropic" && !modelConfig.apiKey) {
    throw new Error(
      "AI_API_KEY is required for Anthropic provider. Set it in your .env file.",
    );
  }

  return modelConfig;
}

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
