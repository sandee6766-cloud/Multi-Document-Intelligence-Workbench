import { getAiConfig, type AiConfig } from "../config/aiConfig.js";
import { env } from "../config/env.js";
import { MockProvider } from "./mockProvider.js";
import { OpenAiCompatibleProvider } from "./openAiCompatibleProvider.js";
import type { AnalysisProvider } from "./types.js";

export function createProvider(cfg: AiConfig = getAiConfig()): AnalysisProvider {
  if (cfg.provider === "mock") return new MockProvider();
  return new OpenAiCompatibleProvider(cfg, env.AI_TIMEOUT_MS);
}
