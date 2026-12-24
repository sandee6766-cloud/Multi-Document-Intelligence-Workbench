import { PAGE_MARKER_RE } from "../extractors/types.js";
import type { AnalysisProvider, CrossDocumentInput, DocumentChunkInput } from "./types.js";

/**
 * Deterministic, NON-AI provider. It does not understand the instruction; it parses
 * "Key: Value" lines and CSV rows, then compares same-named fields across documents.
 * All output is explicitly labelled [MOCK].
 */
export class MockProvider implements AnalysisProvider {
  readonly kind = "mock" as const;
  readonly model = "deterministic-heuristic-v1";
  readonly isMock = true;

  async extractDocumentFacts({ document }: DocumentChunkInput) {
    const keyFacts: { field: string; value: string; page: number | null; excerpt: string }[] = [];
    let page: number | null = null;
    for (const rawLine of document.text.split("\n")) {
      const line = rawLine.trim();
      const marker = line.match(PAGE_MARKER_RE);
      if (marker) {
        page = Number(marker[1]);
        continue;
      }
      if (!line || line.startsWith("Columns:")) continue;

      const row = line.match(/^Row (\d+): (.+)$/);
      if (row) {
        for (const cell of row[2].split(" | ")) {
          const [col, ...rest] = cell.split(" = ");
          const value = rest.join(" = ").trim();
          if (col && value) keyFacts.push({ field: `${col.trim()} (row ${row[1]})`, value, page, excerpt: line.slice(0, 200) });
        }
        continue;
      }
      const kv = line.match(/^([A-Za-z][A-Za-z0-9 ./()&'-]{0,60}?)\s*:\s*(.+)$/);
      if (kv) keyFacts.push({ field: kv[1].trim(), value: kv[2].trim(), page, excerpt: line.slice(0, 200) });
    }
    return {
      summary: `[MOCK] Heuristic parser found ${keyFacts.length} labelled field(s) in "${document.filename}". No language model was used.`,
      keyFacts,
    };
  }

  async compareDocuments({ documents }: CrossDocumentInput) {
    type Entry = { documentId: string; value: string; page?: number; excerpt?: string };
    const byField = new Map<string, { label: string; entries: Entry[] }>();
    for (const doc of documents) {
      const seen = new Set<string>();
      for (const fact of doc.keyFacts) {
        const key = canonicalField(fact.field);
        if (seen.has(key)) continue; // first occurrence per document wins
        seen.add(key);
        const group = byField.get(key) ?? { label: displayField(key, fact.field), entries: [] };
        group.entries.push({ documentId: doc.documentId, value: fact.value, page: fact.page, excerpt: fact.excerpt });
        byField.set(key, group);
      }
    }

    const findings: unknown[] = [];
    const comparisonTable: unknown[] = [];
    let compared = 0;
    let mismatched = 0;
    const src = (e: Entry) => ({ documentId: e.documentId, page: e.page ?? null, excerpt: e.excerpt ?? null });

    for (const [key, { label, entries }] of byField) {
      if (entries.length < 2 && documents.length > 1) continue; // nothing to compare against
      compared++;
      const distinct = new Set(entries.map((e) => normaliseValue(e.value)));
      const missingFrom = documents.filter((d) => !entries.some((e) => e.documentId === d.documentId));

      comparisonTable.push({
        field: label,
        values: documents.map((d) => {
          const e = entries.find((x) => x.documentId === d.documentId);
          return e ? { documentId: d.documentId, value: e.value, page: e.page ?? null, excerpt: e.excerpt ?? null } : { documentId: d.documentId, value: "NOT FOUND" };
        }),
        conclusion: distinct.size > 1 ? "[MOCK] Values differ." : entries.length > 1 ? "[MOCK] Values match." : null,
      });

      if (distinct.size > 1) {
        mismatched++;
        findings.push({
          category: "discrepancy",
          title: `${label} differs between documents`,
          description: `[MOCK] Found ${distinct.size} different values for "${label}": ${entries.map((e) => `"${e.value}"`).join(" vs ")}.`,
          severity: HIGH_RISK_FIELDS.has(key) ? "high" : "medium",
          confidence: 1,
          sources: entries.map(src),
        });
      } else {
        findings.push({
          category: "fact",
          title: `${label} is consistent`,
          description: `[MOCK] All documents that state "${label}" give the same value: "${entries[0].value}".`,
          severity: null,
          confidence: 1,
          sources: entries.map(src),
        });
      }
      for (const d of missingFrom) {
        findings.push({
          category: "missing_information",
          title: `${label} not found in ${d.filename}`,
          description: `[MOCK] "${label}" appears in ${entries.length} other document(s) but no labelled value was found in ${d.filename}.`,
          severity: "low",
          confidence: 1,
          sources: entries.map(src),
        });
      }
    }

    if (compared > 0) {
      findings.push({
        category: "interpretation",
        title: "Heuristic consistency score",
        description: `[MOCK] ${mismatched} of ${compared} compared field(s) disagree. This is a mechanical count, not a reasoned judgement.`,
        severity: mismatched > 0 ? "medium" : "low",
        confidence: null,
        sources: [],
      });
    }

    return {
      summary:
        `[MOCK] Deterministic comparison of ${documents.length} document(s): ${compared} shared field(s) compared, ` +
        `${mismatched} discrepanc${mismatched === 1 ? "y" : "ies"} found. Configure OpenAI or a local LLM for instruction-aware analysis.`,
      findings,
      comparisonTable,
      limitations: [
        "Generated by the deterministic MOCK provider — no language model was used and the instruction text was not interpreted.",
        "Only 'Label: value' lines and CSV rows are detected; facts in free-form prose are ignored.",
        "Field matching uses a small alias list (e.g. 'Licence number' = 'License No'); differently named fields are not linked.",
      ],
    };
  }
}

const FIELD_ALIASES: Record<string, string[]> = {
  company_name: ["company", "company name", "name of company", "entity name", "legal name", "business name"],
  address: ["address", "registered address", "business address", "registered office", "office address"],
  annual_revenue: ["annual revenue", "revenue", "total revenue", "turnover", "annual turnover"],
  licence_number: ["licence number", "license number", "licence no", "license no", "licence id", "license id", "licence", "license"],
  financial_year: ["financial year", "fiscal year", "fy"],
  expiry_date: ["expiry date", "expiry", "expiration date", "valid until"],
};
const HIGH_RISK_FIELDS = new Set(["annual_revenue", "licence_number", "company_name"]);
const DISPLAY: Record<string, string> = {
  company_name: "Company name",
  address: "Address",
  annual_revenue: "Annual revenue",
  licence_number: "Licence number",
  financial_year: "Financial year",
  expiry_date: "Expiry date",
};

function canonicalField(field: string): string {
  const f = field.toLowerCase().replace(/[.:_]/g, " ").replace(/\s+/g, " ").trim();
  for (const [key, aliases] of Object.entries(FIELD_ALIASES)) if (aliases.includes(f)) return key;
  return f;
}

function displayField(key: string, original: string) {
  return DISPLAY[key] ?? original;
}

function normaliseValue(v: string) {
  return v.toLowerCase().replace(/,/g, "").replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim();
}
