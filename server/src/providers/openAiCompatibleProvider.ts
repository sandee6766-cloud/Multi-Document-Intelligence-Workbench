import type { z } from "zod";
import { requiresApiKey, type AiConfig, type AiProviderKind } from "../config/aiConfig.js";
import { CrossDocumentOutputSchema, DocumentFactsOutputSchema } from "../services/analysis/schema.js";
import { crossDocumentMessages, documentFactsMessages } from "./prompts.js";
import { AiProviderError, type AnalysisProvider, type CrossDocumentInput, type DocumentChunkInput } from "./types.js";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/**
 * Real LLM provider for any OpenAI-compatible Chat Completions endpoint:
 * OpenAI itself, or a local server (Ollama, LM Studio, llama.cpp server, vLLM).
 */
export class OpenAiCompatibleProvider implements AnalysisProvider {
  readonly isMock = false;
  readonly kind: AiProviderKind;
  readonly model: string;

  constructor(
    private readonly cfg: AiConfig,
    private readonly timeoutMs: number,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {
    if (cfg.provider === "mock") throw new AiProviderError("config", "Mock config passed to LLM provider.");
    if (requiresApiKey(cfg.provider) && !cfg.apiKey) throw new AiProviderError("config", "The API key is not configured.");
    if (!cfg.baseUrl) throw new AiProviderError("config", "AI base URL is not configured.");
    if (!cfg.model) throw new AiProviderError("config", "AI model is not configured.");
    this.kind = cfg.provider;
    this.model = cfg.model;
  }

  extractDocumentFacts(input: DocumentChunkInput) {
    const { system, user } = documentFactsMessages(input);
    return this.completeJson(system, user, DocumentFactsOutputSchema);
  }

  compareDocuments(input: CrossDocumentInput) {
    const { system, user } = crossDocumentMessages(input);
    return this.completeJson(system, user, CrossDocumentOutputSchema);
  }

  /** Requests JSON output; on parse/schema failure retries ONCE with a correction message. */
  private async completeJson(system: string, user: string, schema: z.ZodType): Promise<unknown> {
    const messages: ChatMessage[] = [
      { role: "system", content: system },
      { role: "user", content: user },
    ];
    for (let attempt = 0; attempt < 2; attempt++) {
      const raw = await this.chat(messages);
      const parsed = parseJsonLoose(raw);
      const check = parsed === undefined ? null : schema.safeParse(parsed);
      if (check?.success) return parsed;
      if (attempt === 0) {
        const problem =
          parsed === undefined
            ? "it was not valid JSON"
            : `it did not match the schema: ${check!.error.issues
                .slice(0, 8)
                .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
                .join("; ")}`;
        messages.push({ role: "assistant", content: raw.slice(0, 4000) });
        messages.push({
          role: "user",
          content: `Your previous response was rejected because ${problem}. Respond again with ONLY the corrected JSON object in the required shape.`,
        });
      } else {
        // Return whatever we got; the analysis service's schema validation produces the error.
        return parsed;
      }
    }
    return undefined;
  }

  private async chat(messages: ChatMessage[]): Promise<string> {
    // Short rate limits (429 rate_limit_exceeded) are retried with backoff; exhausted quota is not.
    let res: Response | undefined;
    for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt++) {
      res = await this.post(messages);
      if (res.status !== 429) break;
      const err = await readProviderError(res);
      if (isQuotaError(err)) throw new AiProviderError("quota", quotaMessage(this.kind));
      if (attempt === MAX_RATE_LIMIT_RETRIES) {
        throw new AiProviderError("rate_limited", rateLimitMessage(this.kind));
      }
      await this.sleep(retryDelayMs(res, attempt));
    }

    if (!res!.ok) {
      const status = res!.status;
      if (isKeyError(status, await readProviderError(res!))) throw new AiProviderError("config", KEY_REJECTED);
      throw new AiProviderError("upstream", httpErrorMessage(this.kind, status));
    }
    const body = (await res!.json().catch(() => null)) as { choices?: { message?: { content?: string } }[] } | null;
    const content = body?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new AiProviderError("invalid_response", "The AI provider returned an empty or unexpected response.");
    }
    return content;
  }

  private async post(messages: ChatMessage[]): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(`${this.cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.cfg.apiKey ? { Authorization: `Bearer ${this.cfg.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          temperature: 0,
          response_format: { type: "json_object" },
        }),
        signal: controller.signal,
      });
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        throw new AiProviderError("timeout", `The AI provider did not respond within ${Math.round(this.timeoutMs / 1000)}s.`);
      }
      throw new AiProviderError("upstream", providerUnreachableMessage(this.kind));
    } finally {
      clearTimeout(timer);
    }
  }
}

const MAX_RATE_LIMIT_RETRIES = 3;

type ProviderErrorBody = { code?: string | number; type?: string; status?: string; message?: string };

/** OpenAI returns `{ error }`; Gemini's compatibility layer sometimes wraps it in an array. */
async function readProviderError(res: Response): Promise<ProviderErrorBody> {
  const raw = (await res.json().catch(() => null)) as unknown;
  const body = (Array.isArray(raw) ? raw[0] : raw) as { error?: ProviderErrorBody } | null;
  return body?.error ?? {};
}

const KEY_REJECTED = "The AI provider rejected the API key.";

/** 401/403 everywhere; Gemini reports an invalid key as 400 INVALID_ARGUMENT "API key not valid". */
function isKeyError(status: number, err: ProviderErrorBody) {
  return status === 401 || status === 403 || (status === 400 && /api[ _]?key/i.test(err.message ?? ""));
}

function rateLimitMessage(kind: AiProviderKind) {
  return kind === "gemini"
    ? "Gemini is rate-limiting requests (RESOURCE_EXHAUSTED). Free-tier keys allow only a few requests per minute and per day: wait a minute, or check your limits in Google AI Studio."
    : "The AI provider is rate-limiting requests. Wait a minute and try again.";
}

/** OpenAI returns 429 both for "too fast" and for "no credits left"; only the latter is permanent. */
function isQuotaError(err: ProviderErrorBody) {
  return err.code === "insufficient_quota" || err.type === "insufficient_quota";
}

function quotaMessage(kind: AiProviderKind) {
  return kind === "openai"
    ? "Your OpenAI account has no remaining quota (insufficient_quota). Add credits under Billing at platform.openai.com, or switch to Gemini / Local LLM / Mock."
    : "The AI provider reports that the account quota is exhausted.";
}

/** Honour Retry-After (seconds) when present, capped at 20s; otherwise exponential backoff 2s, 4s, 8s. */
function retryDelayMs(res: Response, attempt: number) {
  const header = Number(res.headers.get("retry-after"));
  if (Number.isFinite(header) && header > 0) return Math.min(header * 1000, 20_000);
  return 2000 * 2 ** attempt;
}

/** Accepts raw JSON, or JSON wrapped in a ```json fence / surrounding prose (common with local models). */
export function parseJsonLoose(raw: string): unknown | undefined {
  const attempts = [raw, raw.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1], raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)];
  for (const candidate of attempts) {
    if (!candidate) continue;
    try {
      return JSON.parse(candidate);
    } catch {
      /* try next */
    }
  }
  return undefined;
}

function providerUnreachableMessage(kind: AiProviderKind) {
  return kind === "local"
    ? "Could not reach the local LLM server. Check that it is running and the base URL is correct."
    : "Could not reach the AI provider. Check your network connection.";
}

function httpErrorMessage(kind: AiProviderKind, status: number) {
  if (status === 401 || status === 403) return "The AI provider rejected the API key.";
  if (status === 404) return "The AI model or endpoint was not found. Check the model name and base URL.";
  if (status === 429) return "The AI provider rate limit or quota was exceeded. Try again later.";
  if (status === 400) return "The AI provider rejected the request (the documents may exceed the model's context window).";
  return `The ${kind === "local" ? "local LLM" : "AI provider"} returned an error (HTTP ${status}).`;
}

/**
 * Validates connectivity/credentials by listing models. Used when the user saves settings in the
 * start-up dialog so mistakes are reported immediately rather than at analysis time.
 */
export async function testConnection(
  cfg: AiConfig,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 10_000,
): Promise<{ ok: true; availableModels: string[]; modelFound: boolean | null } | { ok: false; message: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${cfg.baseUrl.replace(/\/+$/, "")}/models`, {
      headers: cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {},
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await readProviderError(res);
      return { ok: false, message: isKeyError(res.status, err) ? KEY_REJECTED : httpErrorMessage(cfg.provider, res.status) };
    }
    const body = (await res.json().catch(() => null)) as { data?: { id?: string }[] } | null;
    const models = (body?.data ?? []).map((m) => m.id).filter((m): m is string => typeof m === "string");
    if (models.length === 0) return { ok: true, availableModels: [], modelFound: null };
    // Ollama lists "llama3.1:latest" for "llama3.1"; Gemini lists "models/gemini-...".
    const names = models.map((m) => m.replace(/^models\//, ""));
    const found = names.some((m) => m === cfg.model || m === `${cfg.model}:latest`);
    if (requiresApiKey(cfg.provider) && found) {
      const probe = await probeCompletion(cfg, fetchImpl, controller.signal);
      if (probe) return { ok: false, message: probe };
    }
    return { ok: true, availableModels: models.slice(0, 50), modelFound: found };
  } catch (err) {
    if ((err as Error)?.name === "AbortError") return { ok: false, message: "Connection test timed out." };
    return { ok: false, message: providerUnreachableMessage(cfg.provider) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Listing models succeeds even when an OpenAI account has no credits, so send a minimal
 * completion (a few tokens) to surface insufficient_quota before the user starts an analysis.
 * Returns an error message, or null when the probe passed or failed for a non-blocking reason.
 */
async function probeCompletion(cfg: AiConfig, fetchImpl: typeof fetch, signal: AbortSignal): Promise<string | null> {
  const res = await fetchImpl(`${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      model: cfg.model,
      messages: [{ role: "user", content: "ping" }],
      ...(cfg.provider === "openai" ? { max_completion_tokens: 16 } : { max_tokens: 16 }),
    }),
    signal,
  });
  if (res.ok) return null;
  const err = await readProviderError(res);
  if (res.status === 429) return isQuotaError(err) ? quotaMessage(cfg.provider) : null;
  if (isKeyError(res.status, err)) return KEY_REJECTED;
  if (res.status === 404) return httpErrorMessage(cfg.provider, res.status);
  return null;
}
