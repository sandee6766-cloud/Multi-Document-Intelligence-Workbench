import { Router } from "express";
import { DEFAULTS, getAiConfig, publicAiConfig, setAiConfig, type AiConfig } from "../config/aiConfig.js";
import { AppError } from "../middleware/errors.js";
import { testConnection } from "../providers/openAiCompatibleProvider.js";
import { AiConfigSchema } from "../validators/requests.js";

/**
 * Lets the start-up dialog choose the AI backend. The API key travels browser → server once,
 * is kept in server memory only, and is never echoed back (responses expose `hasApiKey` only).
 */
export function aiConfigRouter(fetchImpl: typeof fetch = fetch) {
  const r = Router();

  r.get("/", (_req, res) => {
    res.json({ config: publicAiConfig(), defaults: DEFAULTS });
  });

  r.put("/", async (req, res) => {
    const body = AiConfigSchema.parse(req.body ?? {});
    const current = getAiConfig();
    let next: Omit<AiConfig, "source">;

    if (body.provider === "mock") {
      next = { provider: "mock", apiKey: "", model: "", baseUrl: "" };
    } else if (body.provider === "openai" || body.provider === "gemini") {
      const kind = body.provider;
      const apiKey = body.apiKey || (current.provider === kind ? current.apiKey : "");
      if (!apiKey) throw new AppError(400, "AI_KEY_REQUIRED", `${kind === "openai" ? "An OpenAI" : "A Gemini"} API key is required.`);
      next = { provider: kind, apiKey, model: body.model || DEFAULTS[kind].model, baseUrl: body.baseUrl || DEFAULTS[kind].baseUrl };
    } else {
      const apiKey = body.apiKey || (current.provider === "local" ? current.apiKey : "");
      next = { provider: "local", apiKey, model: body.model, baseUrl: body.baseUrl };
    }

    let warning: string | undefined;
    if (next.provider !== "mock") {
      const check = await testConnection({ ...next, source: "runtime" }, fetchImpl);
      if (!check.ok) throw new AppError(400, "AI_CONNECTION_FAILED", check.message);
      if (check.modelFound === false) {
        const sample = check.availableModels.slice(0, 10).join(", ");
        if (next.provider === "local") {
          throw new AppError(400, "AI_MODEL_NOT_FOUND", `Model "${next.model}" is not available on the local server. Available: ${sample || "none"}.`);
        }
        warning = `Model "${next.model}" was not listed by the provider; analysis may fail.`;
      }
    }

    setAiConfig(next);
    res.json({ config: publicAiConfig(), warning });
  });

  return r;
}
