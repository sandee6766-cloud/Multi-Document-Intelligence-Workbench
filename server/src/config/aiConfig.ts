import { env } from "./env.js";

export type AiProviderKind = "mock" | "openai" | "gemini" | "local";

/** Hosted providers that cannot be used without an API key. */
export const requiresApiKey = (kind: AiProviderKind) => kind === "openai" || kind === "gemini";

export type AiConfig = {
  provider: AiProviderKind;
  apiKey: string;
  model: string;
  baseUrl: string;
  source: "env" | "runtime";
};

export const DEFAULTS = {
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  // Gemini's OpenAI-compatible endpoint: https://ai.google.dev/gemini-api/docs/openai
  gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-3.6-flash" },
  local: { baseUrl: "http://localhost:11434/v1", model: "llama3.1" },
} as const;

function fromEnv(): AiConfig {
  const provider = env.AI_PROVIDER;
  const defaults = provider === "mock" ? { baseUrl: "", model: "" } : DEFAULTS[provider];
  return {
    provider,
    apiKey: env.AI_API_KEY ?? "",
    model: env.AI_MODEL || defaults.model,
    baseUrl: env.AI_BASE_URL || defaults.baseUrl,
    source: "env",
  };
}

/**
 * Active AI configuration. Starts from environment variables and can be replaced at
 * runtime via the start-up dialog (PUT /api/config/ai). Held in server memory only —
 * the API key is never persisted to disk/DB and never returned to the client.
 */
let current: AiConfig = fromEnv();

export function getAiConfig(): AiConfig {
  return current;
}

export function setAiConfig(next: Omit<AiConfig, "source">): AiConfig {
  current = { ...next, source: "runtime" };
  return current;
}

export function resetAiConfigFromEnv(): void {
  current = fromEnv();
}

/** Safe, secret-free view for the client. */
export function publicAiConfig(cfg: AiConfig = current) {
  return {
    provider: cfg.provider,
    model: cfg.model,
    baseUrl: cfg.provider === "mock" ? "" : cfg.baseUrl,
    hasApiKey: cfg.apiKey.length > 0,
    source: cfg.source,
    ready: cfg.provider === "mock" || (requiresApiKey(cfg.provider) ? cfg.apiKey.length > 0 : cfg.baseUrl.length > 0),
  };
}
