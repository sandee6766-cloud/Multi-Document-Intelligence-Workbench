import { z } from "zod";

/* ---------- Final, stored & returned result (strict) ---------- */

export const SourceReferenceSchema = z.object({
  documentId: z.string().min(1),
  filename: z.string().min(1),
  page: z.number().int().positive().optional(),
  excerpt: z.string().max(500).optional(),
  /** true when the excerpt was found verbatim (whitespace/case-insensitive) in the document text. */
  excerptVerified: z.boolean().optional(),
});

export const FindingCategorySchema = z.enum(["fact", "discrepancy", "missing_information", "risk", "interpretation"]);

export const FindingSchema = z.object({
  id: z.string(),
  category: FindingCategorySchema,
  title: z.string().min(1),
  description: z.string().min(1),
  severity: z.enum(["low", "medium", "high"]).optional(),
  sources: z.array(SourceReferenceSchema),
  confidence: z.number().min(0).max(1).optional(),
  /** Facts/discrepancies/missing info are grounded in extracted values; risks/interpretations are AI conclusions. */
  aiGenerated: z.boolean(),
});

export const AnalysisResultSchema = z.object({
  analysisId: z.string(),
  instruction: z.string(),
  summary: z.string(),
  documentSummaries: z.array(
    z.object({
      documentId: z.string(),
      filename: z.string(),
      summary: z.string(),
      keyFacts: z.array(z.object({ field: z.string(), value: z.string(), sources: z.array(SourceReferenceSchema) })),
    }),
  ),
  findings: z.array(FindingSchema),
  comparisonTable: z.array(
    z.object({
      field: z.string(),
      values: z.array(
        z.object({ documentId: z.string(), filename: z.string(), value: z.string(), sources: z.array(SourceReferenceSchema) }),
      ),
      conclusion: z.string().optional(),
    }),
  ),
  limitations: z.array(z.string()),
  provider: z.object({ kind: z.enum(["mock", "openai", "gemini", "local"]), model: z.string(), isMock: z.boolean() }),
  createdAt: z.string(),
});

export type SourceReference = z.infer<typeof SourceReferenceSchema>;
export type Finding = z.infer<typeof FindingSchema>;
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;

/* ---------- Raw provider output (lenient on nulls/numbers, strict on structure) ---------- */

const optStr = z
  .string()
  .nullish()
  .transform((v) => (v == null || v.trim() === "" ? undefined : v));
const optPage = z.coerce
  .number()
  .int()
  .positive()
  .nullish()
  .catch(undefined)
  .transform((v) => v ?? undefined);
const valueStr = z.union([z.string(), z.number(), z.boolean()]).transform(String);

export const RawSourceSchema = z.object({ documentId: z.string().min(1), page: optPage, excerpt: optStr });

export const DocumentFactsOutputSchema = z.object({
  summary: z.string(),
  keyFacts: z.array(z.object({ field: z.string().min(1), value: valueStr, page: optPage, excerpt: optStr })),
});
export type DocumentFactsOutput = z.infer<typeof DocumentFactsOutputSchema>;

export const CrossDocumentOutputSchema = z.object({
  summary: z.string().min(1),
  findings: z.array(
    z.object({
      category: FindingCategorySchema,
      title: z.string().min(1),
      description: z.string().min(1),
      severity: z.enum(["low", "medium", "high"]).nullish().transform((v) => v ?? undefined),
      confidence: z.number().min(0).max(1).nullish().transform((v) => v ?? undefined),
      sources: z.array(RawSourceSchema).default([]),
    }),
  ),
  comparisonTable: z
    .array(
      z.object({
        field: z.string().min(1),
        values: z.array(z.object({ documentId: z.string().min(1), value: valueStr, page: optPage, excerpt: optStr })),
        conclusion: optStr,
      }),
    )
    .default([]),
  limitations: z.array(z.string()).default([]),
});
export type CrossDocumentOutput = z.infer<typeof CrossDocumentOutputSchema>;

/** JSON shape descriptions embedded in prompts. */
export const DOCUMENT_FACTS_JSON_SHAPE = `{
  "summary": string,                       // 1-3 sentences describing this document only
  "keyFacts": [ { "field": string, "value": string, "page": number|null, "excerpt": string } ]
}`;

export const CROSS_DOCUMENT_JSON_SHAPE = `{
  "summary": string,
  "findings": [ {
    "category": "fact"|"discrepancy"|"missing_information"|"risk"|"interpretation",
    "title": string, "description": string,
    "severity": "low"|"medium"|"high"|null, "confidence": number (0-1)|null,
    "sources": [ { "documentId": string, "page": number|null, "excerpt": string|null } ]
  } ],
  "comparisonTable": [ {
    "field": string,
    "values": [ { "documentId": string, "value": string, "page": number|null, "excerpt": string|null } ],
    "conclusion": string|null
  } ],
  "limitations": [ string ]
}`;
