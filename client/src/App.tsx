import { useCallback, useEffect, useState } from "react";
import { ProviderSetupModal } from "./components/ProviderSetupModal";
import { ResultsView } from "./features/analysis/ResultsView";
import { InstructionPanel } from "./features/analysis/InstructionPanel";
import { DocumentList, type LocalRejection } from "./features/documents/DocumentList";
import { MAX_FILE_MB, MAX_FILES, UploadPanel } from "./features/documents/UploadPanel";
import { api } from "./services/api";
import type { AiConfig, AiDefaults, AnalysisResult, DocumentInfo } from "./types";

const PROVIDER_NAME = { openai: "OpenAI", gemini: "Gemini", local: "Local LLM", mock: "Mock (no AI)" } as const;

export default function App() {
  const [aiConfig, setAiConfig] = useState<AiConfig | null>(null);
  const [aiDefaults, setAiDefaults] = useState<AiDefaults | null>(null);
  const [showSetup, setShowSetup] = useState(true); // always asked at application start
  const [notice, setNotice] = useState<string | null>(null);

  const [documents, setDocuments] = useState<DocumentInfo[]>([]);
  const [docsLoading, setDocsLoading] = useState(true);
  const [rejections, setRejections] = useState<LocalRejection[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [uploading, setUploading] = useState(false);

  const [instruction, setInstruction] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getAiConfig()
      .then((r) => {
        setAiConfig(r.config);
        setAiDefaults(r.defaults);
      })
      .catch((e) => setError((e as Error).message));
    api
      .listDocuments()
      .then(setDocuments)
      .catch((e) => setError((e as Error).message))
      .finally(() => setDocsLoading(false));
  }, []);

  const onFiles = useCallback(async (files: File[]) => {
    setError(null);
    const local: LocalRejection[] = [];
    let accepted = files.filter((f) => {
      if (f.size > MAX_FILE_MB * 1024 * 1024) {
        local.push({ name: f.name, size: f.size, error: `Exceeds the ${MAX_FILE_MB} MB limit.` });
        return false;
      }
      return true;
    });
    if (accepted.length > MAX_FILES) {
      accepted.slice(MAX_FILES).forEach((f) => local.push({ name: f.name, size: f.size, error: `Only ${MAX_FILES} files per upload.` }));
      accepted = accepted.slice(0, MAX_FILES);
    }
    setRejections(local);
    if (!accepted.length) return;

    setUploading(true);
    try {
      const uploaded = await api.uploadDocuments(accepted);
      setDocuments((prev) => [...uploaded, ...prev.filter((p) => !uploaded.some((u) => u.id === p.id))]);
      setSelected((prev) => {
        const next = new Set(prev);
        uploaded.filter((d) => d.status === "completed").forEach((d) => next.add(d.id));
        return next;
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }, []);

  const deleteDocuments = useCallback(async (ids: string[]) => {
    setError(null);
    const results = await Promise.allSettled(ids.map((id) => api.deleteDocument(id)));
    const removed = ids.filter((_, i) => results[i].status === "fulfilled");
    setDocuments((prev) => prev.filter((d) => !removed.includes(d.id)));
    setSelected((prev) => new Set([...prev].filter((id) => !removed.includes(id))));
    const failed = results.length - removed.length;
    if (failed) setError(`${failed} document(s) could not be deleted. Please try again.`);
  }, []);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const disabledReason =
    !aiConfig?.ready
      ? "Configure an AI provider first."
      : selected.size === 0
        ? "Select at least one extracted document."
        : selected.size > MAX_FILES
          ? `Select at most ${MAX_FILES} documents.`
          : instruction.trim().length < 5
            ? "Enter an analysis instruction."
            : null;

  async function analyse() {
    if (running || disabledReason) return; // guard against duplicate submissions
    setRunning(true);
    setError(null);
    try {
      setResult(await api.analyse([...selected], instruction.trim()));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>Multi-Document Intelligence Workbench</h1>
          <p className="muted">Upload related documents, ask a question, and get structured findings traced back to their sources.</p>
        </div>
        <button className="provider-pill" onClick={() => setShowSetup(true)} title="Change AI provider">
          <span className={`dot ${aiConfig?.ready ? "ok" : "warn"}`} />
          {aiConfig ? `${PROVIDER_NAME[aiConfig.provider]}${aiConfig.model ? ` · ${aiConfig.model}` : ""}` : "AI: …"}
          <span className="muted small">change</span>
        </button>
      </header>

      {notice && (
        <div className="banner warn" role="status">
          {notice} <button className="link" onClick={() => setNotice(null)}>dismiss</button>
        </div>
      )}
      {error && (
        <div className="banner error" role="alert">
          {error} <button className="link" onClick={() => setError(null)}>dismiss</button>
        </div>
      )}

      <main className="layout">
        <div className="column">
          <UploadPanel uploading={uploading} onFiles={onFiles} />
          <DocumentList
            documents={documents}
            rejections={rejections}
            selected={selected}
            onToggle={toggle}
            onSelectAll={() => setSelected(new Set(documents.filter((d) => d.status === "completed").map((d) => d.id)))}
            onClear={() => setSelected(new Set())}
            onDelete={deleteDocuments}
            onDismissRejection={(i) => setRejections((prev) => prev.filter((_, j) => j !== i))}
            loading={docsLoading}
          />
          <InstructionPanel value={instruction} onChange={setInstruction} onSubmit={analyse} running={running} disabledReason={disabledReason} />
        </div>
        <div className="column">
          {running && (
            <section className="card placeholder">
              <span className="spinner" aria-hidden /> Analysing {selected.size} document(s)… real LLMs may take a minute.
            </section>
          )}
          {!running && result && <ResultsView result={result} />}
          {!running && !result && (
            <section className="card placeholder">
              <p className="muted">Results will appear here: summary, discrepancies, missing information, comparison table and source excerpts.</p>
            </section>
          )}
        </div>
      </main>

      {showSetup && (
        <ProviderSetupModal
          current={aiConfig}
          defaults={aiDefaults}
          onCancel={aiConfig?.ready ? () => setShowSetup(false) : undefined}
          onDone={(cfg, warning) => {
            setAiConfig(cfg);
            setNotice(warning ?? null);
            setShowSetup(false);
          }}
        />
      )}
    </div>
  );
}
