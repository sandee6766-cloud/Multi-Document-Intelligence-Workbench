import { useEffect, useState } from "react";
import { formatBytes } from "../../services/format";
import type { DocumentInfo } from "../../types";

export type LocalRejection = { name: string; size: number; error: string };

type Props = {
  documents: DocumentInfo[];
  rejections: LocalRejection[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  onSelectAll: () => void;
  onClear: () => void;
  onDelete: (ids: string[]) => Promise<void>;
  onDismissRejection: (index: number) => void;
  loading: boolean;
};

const STATUS_LABEL: Record<DocumentInfo["status"], string> = {
  completed: "Extracted",
  failed: "Failed",
  needs_ocr: "Needs OCR",
  pending: "Processing",
};

export function DocumentList({
  documents,
  rejections,
  selected,
  onToggle,
  onSelectAll,
  onClear,
  onDelete,
  onDismissRejection,
  loading,
}: Props) {
  const usable = documents.filter((d) => d.status === "completed").length;
  // Two-step delete: first click arms "confirm" (bulk or one row id), second click deletes.
  const [confirming, setConfirming] = useState<"bulk" | string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(null), 4000);
    return () => clearTimeout(t);
  }, [confirming]);

  async function remove(target: "bulk" | string) {
    if (confirming !== target) {
      setConfirming(target);
      return;
    }
    setDeleting(true);
    try {
      await onDelete(target === "bulk" ? [...selected] : [target]);
    } finally {
      setDeleting(false);
      setConfirming(null);
    }
  }
  return (
    <section className="card">
      <div className="card-head">
        <h2>2. Select documents</h2>
        <div className="row-actions">
          <span className="muted">
            {selected.size} selected / {usable} ready
          </span>
          <button className="link" onClick={onSelectAll} disabled={!usable}>
            Select all
          </button>
          <button className="link" onClick={onClear} disabled={!selected.size}>
            Clear
          </button>
          <button className="link danger" onClick={() => remove("bulk")} disabled={!selected.size || deleting}>
            {confirming === "bulk" ? `Confirm delete ${selected.size}?` : "Remove selected"}
          </button>
        </div>
      </div>

      {loading && <p className="muted">Loading documents…</p>}
      {!loading && documents.length === 0 && rejections.length === 0 && (
        <p className="empty">No documents yet. Try the files in <code>sample-documents/</code>.</p>
      )}

      <ul className="doc-list">
        {rejections.map((r, i) => (
          <li key={`rej-${i}`} className="doc failed">
            <input type="checkbox" disabled aria-label="Not selectable" />
            <div className="doc-main">
              <span className="filename" title={r.name}>{r.name}</span>
              <span className="muted">{formatBytes(r.size)} · not uploaded</span>
              <span className="doc-error">{r.error}</span>
            </div>
            <div className="doc-side">
              <span className="status status-failed">Rejected</span>
              <button className="icon-btn" onClick={() => onDismissRejection(i)} aria-label={`Dismiss ${r.name}`} title="Dismiss">
                ✕
              </button>
            </div>
          </li>
        ))}
        {documents.map((d) => {
          const ok = d.status === "completed";
          return (
            <li key={d.id} className={`doc ${ok ? "" : "failed"}`}>
              <input
                type="checkbox"
                checked={selected.has(d.id)}
                disabled={!ok}
                onChange={() => onToggle(d.id)}
                aria-label={`Select ${d.filename}`}
              />
              <div className="doc-main">
                <span className="filename" title={d.filename}>{d.filename}</span>
                <span className="muted">
                  {d.filename.split(".").pop()?.toUpperCase()} · {formatBytes(d.fileSize)}
                  {d.pageCount ? ` · ${d.pageCount} page${d.pageCount > 1 ? "s" : ""}` : ""}
                  {ok ? ` · ${d.textLength.toLocaleString()} chars` : ""}
                </span>
                {d.error && <span className="doc-error">{d.error}</span>}
                {d.warnings.map((w, i) => (
                  <span key={i} className="doc-warning">{w}</span>
                ))}
              </div>
              <div className="doc-side">
                <span className={`status status-${d.status}`}>{STATUS_LABEL[d.status]}</span>
                <button
                  className={`icon-btn ${confirming === d.id ? "confirm" : ""}`}
                  onClick={() => remove(d.id)}
                  disabled={deleting}
                  aria-label={confirming === d.id ? `Confirm delete ${d.filename}` : `Delete ${d.filename}`}
                  title={confirming === d.id ? "Click again to delete" : "Delete document"}
                >
                  {confirming === d.id ? "Delete?" : "✕"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
