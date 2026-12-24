import { useState } from "react";
import { analysisToText, CATEGORY_LABEL, copyText } from "../../services/format";
import type { AnalysisResult, Finding, SourceReference } from "../../types";

const PROVIDER_LABEL = { openai: "OpenAI", gemini: "Gemini", local: "Local LLM", mock: "Mock" } as const;

const CATEGORY_ORDER: Finding["category"][] = ["discrepancy", "missing_information", "risk", "interpretation", "fact"];

function Sources({ sources }: { sources: SourceReference[] }) {
  if (!sources.length) return <p className="muted small">No source reference.</p>;
  return (
    <ul className="sources">
      {sources.map((s, i) => (
        <li key={i}>
          <span className="source-file" title={s.filename}>📄 {s.filename}</span>
          {s.page && <span className="source-page">p. {s.page}</span>}
          {s.excerpt && <q className="excerpt">{s.excerpt}</q>}
          {s.excerptVerified === false && <span className="badge warn" title="Excerpt not found verbatim in the document">unverified</span>}
        </li>
      ))}
    </ul>
  );
}

export function ResultsView({ result }: { result: AnalysisResult }) {
  const [copyState, setCopyState] = useState<"idle" | "ok" | "fail">("idle");

  async function copy() {
    try {
      await copyText(analysisToText(result));
      setCopyState("ok");
    } catch {
      setCopyState("fail");
    }
    setTimeout(() => setCopyState("idle"), 2500);
  }

  const grouped = CATEGORY_ORDER.map((cat) => ({ cat, items: result.findings.filter((f) => f.category === cat) })).filter((g) => g.items.length);

  return (
    <section className="card results">
      <div className="card-head">
        <h2>Results</h2>
        <div className="row-actions">
          <span className={`badge ${result.provider.isMock ? "warn" : "ok"}`}>
            {result.provider.isMock ? "MOCK provider — not an LLM" : `${PROVIDER_LABEL[result.provider.kind]} · ${result.provider.model}`}
          </span>
          <button onClick={copy} aria-live="polite">
            {copyState === "ok" ? "Copied ✓" : copyState === "fail" ? "Copy failed" : "Copy results"}
          </button>
        </div>
      </div>

      <div className="summary">
        <h3>Summary</h3>
        <p>{result.summary}</p>
      </div>

      {grouped.map(({ cat, items }) => (
        <div key={cat} className={`finding-group cat-${cat}`}>
          <h3>
            {CATEGORY_LABEL[cat]} <span className="count">{items.length}</span>
          </h3>
          {items.map((f) => (
            <article key={f.id} className="finding">
              <header>
                {f.severity && <span className={`sev sev-${f.severity}`}>{f.severity}</span>}
                <strong>{f.title}</strong>
                {f.aiGenerated && <span className="badge ai">AI-generated</span>}
                {typeof f.confidence === "number" && <span className="muted small">confidence {Math.round(f.confidence * 100)}%</span>}
              </header>
              <p>{f.description}</p>
              <Sources sources={f.sources} />
            </article>
          ))}
        </div>
      ))}

      {result.comparisonTable.length > 0 && (
        <div className="table-wrap">
          <h3>Comparison</h3>
          <table>
            <thead>
              <tr>
                <th>Field</th>
                {result.documentSummaries.map((d) => (
                  <th key={d.documentId} title={d.filename}>{d.filename}</th>
                ))}
                <th>Conclusion</th>
              </tr>
            </thead>
            <tbody>
              {result.comparisonTable.map((row, i) => (
                <tr key={i}>
                  <td className="field">{row.field}</td>
                  {result.documentSummaries.map((d) => {
                    const v = row.values.find((x) => x.documentId === d.documentId);
                    const missing = !v || /^not found$/i.test(v.value);
                    const src = v?.sources[0];
                    return (
                      <td key={d.documentId} className={missing ? "missing" : ""} title={src?.excerpt}>
                        {missing ? "Not found" : v!.value}
                        {src?.page && <span className="muted small"> (p. {src.page})</span>}
                      </td>
                    );
                  })}
                  <td>{row.conclusion ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="doc-summaries">
        <h3>Per-document extraction</h3>
        {result.documentSummaries.map((d) => (
          <details key={d.documentId}>
            <summary>
              <span className="filename" title={d.filename}>{d.filename}</span> <span className="muted small">{d.keyFacts.length} facts</span>
            </summary>
            <p>{d.summary}</p>
            {d.keyFacts.length > 0 && (
              <dl className="facts">
                {d.keyFacts.map((k, i) => (
                  <div key={i}>
                    <dt>{k.field}</dt>
                    <dd>
                      {k.value}
                      {k.sources[0]?.page && <span className="muted small"> (p. {k.sources[0].page})</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </details>
        ))}
      </div>

      {result.limitations.length > 0 && (
        <div className="limitations">
          <h3>Limitations</h3>
          <ul>
            {result.limitations.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
