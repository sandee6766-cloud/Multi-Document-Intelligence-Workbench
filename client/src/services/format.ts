import type { AnalysisResult, SourceReference } from "../types";

export const CATEGORY_LABEL: Record<string, string> = {
  discrepancy: "Discrepancies",
  missing_information: "Missing information",
  fact: "Confirmed facts",
  risk: "Risks (AI-generated)",
  interpretation: "Interpretations (AI-generated)",
};

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const cite = (s: SourceReference) =>
  `${s.filename}${s.page ? ` p.${s.page}` : ""}${s.excerpt ? ` — "${s.excerpt}"` : ""}${s.excerptVerified === false ? " (unverified)" : ""}`;

/** Readable plain-text rendering used by the "Copy results" action. */
export function analysisToText(a: AnalysisResult): string {
  const out: string[] = [];
  out.push("MULTI-DOCUMENT ANALYSIS");
  out.push(`Provider: ${a.provider.isMock ? "MOCK (no LLM)" : `${a.provider.kind} / ${a.provider.model}`}`);
  out.push(`Created: ${a.createdAt}`);
  out.push(`Instruction: ${a.instruction}`, "");
  out.push("SUMMARY", a.summary, "");

  for (const cat of Object.keys(CATEGORY_LABEL)) {
    const items = a.findings.filter((f) => f.category === cat);
    if (!items.length) continue;
    out.push(CATEGORY_LABEL[cat].toUpperCase());
    for (const f of items) {
      out.push(`- ${f.severity ? `[${f.severity.toUpperCase()}] ` : ""}${f.title}: ${f.description}`);
      f.sources.forEach((s) => out.push(`    Source: ${cite(s)}`));
    }
    out.push("");
  }

  if (a.comparisonTable.length) {
    out.push("COMPARISON");
    for (const row of a.comparisonTable) {
      out.push(`- ${row.field}${row.conclusion ? ` (${row.conclusion})` : ""}`);
      row.values.forEach((v) => out.push(`    ${v.filename}: ${v.value}`));
    }
    out.push("");
  }

  out.push("PER-DOCUMENT SUMMARIES");
  for (const d of a.documentSummaries) {
    out.push(`- ${d.filename}: ${d.summary}`);
    d.keyFacts.forEach((k) => out.push(`    ${k.field}: ${k.value}`));
  }
  if (a.limitations.length) {
    out.push("", "LIMITATIONS");
    a.limitations.forEach((l) => out.push(`- ${l}`));
  }
  return out.join("\n");
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  ta.remove();
  if (!ok) throw new Error("Copy failed");
}
