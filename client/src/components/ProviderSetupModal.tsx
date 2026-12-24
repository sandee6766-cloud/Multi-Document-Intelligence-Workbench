import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../services/api";
import type { AiConfig, AiDefaults, AiProviderKind } from "../types";

type Props = {
  current: AiConfig | null;
  defaults: AiDefaults | null;
  onDone: (cfg: AiConfig, warning?: string) => void;
  onCancel?: () => void;
};

const LOCAL_PRESETS = [
  { label: "Ollama", baseUrl: "http://localhost:11434/v1", model: "llama3.1" },
  { label: "LM Studio", baseUrl: "http://localhost:1234/v1", model: "" },
];

const OPTIONS: { kind: AiProviderKind; title: string; text: string }[] = [
  { kind: "openai", title: "OpenAI", text: "Cloud LLM. Needs an OpenAI API key with billing credits." },
  { kind: "gemini", title: "Google Gemini", text: "Cloud LLM. Free-tier key from Google AI Studio works." },
  { kind: "local", title: "Local LLM", text: "Ollama, LM Studio or any OpenAI-compatible server on your machine." },
  { kind: "mock", title: "Mock (no AI)", text: "Deterministic demo mode. No key needed; does not understand the instruction." },
];

/** Start-up dialog: choose the AI backend and enter credentials. Keys are sent to the local API only. */
export function ProviderSetupModal({ current, defaults, onDone, onCancel }: Props) {
  const [provider, setProvider] = useState<AiProviderKind>(current?.provider === "mock" || !current ? "openai" : current.provider);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstInput = useRef<HTMLInputElement>(null);

  // Prefill model/baseUrl for the chosen provider from the server's current config or defaults.
  useEffect(() => {
    setError(null);
    setApiKey("");
    if (provider === "mock") return;
    const sameAsCurrent = current?.provider === provider;
    setModel(sameAsCurrent ? current!.model : (defaults?.[provider].model ?? ""));
    setBaseUrl(sameAsCurrent ? current!.baseUrl : (defaults?.[provider].baseUrl ?? ""));
    setTimeout(() => firstInput.current?.focus(), 0);
  }, [provider, current, defaults]);

  const keyAlreadySet = current?.provider === provider && current.hasApiKey;
  const cloud = provider === "openai" || provider === "gemini";
  const cloudInfo =
    provider === "gemini"
      ? { keyLabel: "Gemini API key", keyPlaceholder: "AIza...", keyHelp: "https://aistudio.google.com/apikey" }
      : { keyLabel: "OpenAI API key", keyPlaceholder: "sk-...", keyHelp: "https://platform.openai.com/api-keys" };
  const canSubmit =
    !saving &&
    (provider === "mock" ||
      (cloud && (apiKey.trim() || keyAlreadySet) && model.trim()) ||
      (provider === "local" && baseUrl.trim() && model.trim()));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    setError(null);
    try {
      const payload =
        provider === "mock"
          ? { provider }
          : {
              provider,
              model: model.trim(),
              baseUrl: baseUrl.trim() || undefined,
              apiKey: apiKey.trim() || undefined,
            };
      const res = await api.setAiConfig(payload);
      setApiKey("");
      onDone(res.config, res.warning);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="ai-setup-title" onSubmit={submit}>
        <h2 id="ai-setup-title">Choose an AI provider</h2>
        <p className="muted">Pick how documents should be analysed. You can change this later from the header.</p>

        <div className="provider-options" role="radiogroup" aria-label="AI provider">
          {OPTIONS.map((o) => (
            <label key={o.kind} className={`provider-option ${provider === o.kind ? "selected" : ""}`}>
              <input type="radio" name="provider" value={o.kind} checked={provider === o.kind} onChange={() => setProvider(o.kind)} />
              <span className="provider-title">{o.title}</span>
              <span className="provider-text">{o.text}</span>
            </label>
          ))}
        </div>

        {cloud && (
          <div className="fields">
            <label>
              {cloudInfo.keyLabel} {keyAlreadySet && <span className="muted">(already set on server — leave blank to keep)</span>}
              <input
                ref={firstInput}
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder={keyAlreadySet ? "••••••••••••" : cloudInfo.keyPlaceholder}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <a className="small" href={cloudInfo.keyHelp} target="_blank" rel="noreferrer">
                Get a key ↗
              </a>
            </label>
            <label>
              Model
              <input value={model} onChange={(e) => setModel(e.target.value)} placeholder={defaults?.[provider as "openai" | "gemini"].model} />
            </label>
            <button type="button" className="link" onClick={() => setShowAdvanced((v) => !v)}>
              {showAdvanced ? "Hide" : "Show"} advanced
            </button>
            {showAdvanced && (
              <label>
                API base URL
                <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={defaults?.[provider as "openai" | "gemini"].baseUrl} />
              </label>
            )}
          </div>
        )}

        {provider === "local" && (
          <div className="fields">
            <div className="presets">
              Presets:
              {LOCAL_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="chip"
                  onClick={() => {
                    setBaseUrl(p.baseUrl);
                    if (p.model) setModel(p.model);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <label>
              Server base URL (OpenAI-compatible)
              <input ref={firstInput} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="http://localhost:11434/v1" />
            </label>
            <label>
              Model name
              <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="llama3.1" />
            </label>
            <label>
              API key <span className="muted">(optional — most local servers don't need one)</span>
              <input type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
            </label>
          </div>
        )}

        {provider === "mock" && (
          <p className="notice">
            Mock mode parses <code>Label: value</code> lines and CSV rows and compares them mechanically. Results are clearly
            labelled <strong>[MOCK]</strong> and are not produced by a language model.
          </p>
        )}

        {provider !== "mock" && (
          <p className="security-note">
            🔒 The key is sent once to your local workbench server, kept in its memory only (not written to disk or the
            database) and never sent back to the browser. It is lost when the server restarts.
          </p>
        )}

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <div className="modal-actions">
          {onCancel && (
            <button type="button" className="secondary" onClick={onCancel} disabled={saving}>
              {current ? `Keep current (${current.provider})` : "Cancel"}
            </button>
          )}
          <button type="submit" disabled={!canSubmit}>
            {saving ? (provider === "mock" ? "Saving…" : "Testing connection…") : provider === "mock" ? "Use mock mode" : "Connect & continue"}
          </button>
        </div>
      </form>
    </div>
  );
}
