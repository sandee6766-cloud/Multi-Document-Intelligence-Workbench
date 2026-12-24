import { randomUUID } from "node:crypto";
import type { AnalysisRepository, DocumentRecord, DocumentRepository } from "../../db/repositories.js";
import { AppError, notFound, unprocessable } from "../../middleware/errors.js";
import { AiProviderError, type AnalysisProvider, type DocumentFactsForComparison } from "../../providers/types.js";
import { chunkText, locateExcerpt } from "./chunking.js";
import {
  AnalysisResultSchema,
  CrossDocumentOutputSchema,
  DocumentFactsOutputSchema,
  type AnalysisResult,
  type Finding,
  type SourceReference,
} from "./schema.js";

export type AnalysisOptions = { chunkChars: number; maxChunksPerDocument: number };

export class InvalidAiResponseError extends AppError {
  constructor(stage: string) {
    super(502, "AI_INVALID_RESPONSE", `The AI provider returned a response with an invalid structure (${stage}). Please try again.`);
  }
}

export class AnalysisService {
  constructor(
    private readonly documents: DocumentRepository,
    private readonly analyses: AnalysisRepository,
    private readonly providerFactory: () => AnalysisProvider,
    private readonly options: AnalysisOptions,
  ) {}

  async run(instruction: string, documentIds: string[]): Promise<AnalysisResult> {
    const ids = [...new Set(documentIds)];
    const docs = this.loadDocuments(ids);

    let provider: AnalysisProvider;
    try {
      provider = this.providerFactory();
    } catch (err) {
      throw mapProviderError(err);
    }

    const analysisId = randomUUID();
    const createdAt = new Date().toISOString();
    this.analyses.createPending({ id: analysisId, instruction, provider: `${provider.kind}:${provider.model}`, createdAt, documentIds: ids });

    try {
      const result = await this.analyse(analysisId, instruction, docs, provider, createdAt);
      this.analyses.complete(analysisId, result.summary, result);
      return result;
    } catch (err) {
      const mapped = err instanceof AppError ? err : mapProviderError(err);
      this.analyses.fail(analysisId, mapped.message);
      throw mapped;
    }
  }

  get(id: string) {
    const rec = this.analyses.findById(id);
    if (!rec) throw notFound("Analysis not found.");
    return rec;
  }

  private loadDocuments(ids: string[]): DocumentRecord[] {
    const found = this.documents.findByIds(ids);
    const byId = new Map(found.map((d) => [d.id, d]));
    const missing = ids.filter((id) => !byId.has(id));
    if (missing.length) throw notFound(`Document(s) not found: ${missing.join(", ")}`);
    const unusable = ids.map((id) => byId.get(id)!).filter((d) => d.extractionStatus !== "completed" || !d.extractedText);
    if (unusable.length) {
      throw unprocessable(
        `These documents have no extracted text and cannot be analysed: ${unusable.map((d) => d.originalFilename).join(", ")}`,
      );
    }
    return ids.map((id) => byId.get(id)!); // preserve requested order
  }

  private async analyse(
    analysisId: string,
    instruction: string,
    docs: DocumentRecord[],
    provider: AnalysisProvider,
    createdAt: string,
  ): Promise<AnalysisResult> {
    const limitations: string[] = [];
    const docById = new Map(docs.map((d) => [d.id, d]));
    if (docs.length === 1) limitations.push("Only one document was selected, so no cross-document comparison was possible.");

    /* ---- Stage 1: per-document extraction, each document (and chunk) processed in isolation ---- */
    const perDoc: DocumentFactsForComparison[] = [];
    for (const doc of docs) {
      const text = doc.extractedText!;
      const allChunks = chunkText(text, this.options.chunkChars);
      const chunks = allChunks.slice(0, this.options.maxChunksPerDocument);
      if (allChunks.length > chunks.length) {
        const pct = Math.round((chunks.join("").length / text.length) * 100);
        limitations.push(
          `"${doc.originalFilename}" is large: only the first ${chunks.length} of ${allChunks.length} sections (~${pct}% of the text) were analysed.`,
        );
      } else if (chunks.length > 1) {
        limitations.push(`"${doc.originalFilename}" was analysed in ${chunks.length} sections; facts were merged per document.`);
      }
      if (doc.warnings.length) limitations.push(...doc.warnings.map((w) => `"${doc.originalFilename}": ${w}`));

      const summaries: string[] = [];
      const facts: DocumentFactsForComparison["keyFacts"] = [];
      for (let i = 0; i < chunks.length; i++) {
        const raw = await provider.extractDocumentFacts({
          instruction,
          document: { id: doc.id, filename: doc.originalFilename, text: chunks[i], chunkIndex: i, chunkCount: chunks.length },
        });
        const parsed = DocumentFactsOutputSchema.safeParse(raw);
        if (!parsed.success) throw new InvalidAiResponseError(`document facts for ${doc.originalFilename}`);
        if (parsed.data.summary.trim()) summaries.push(parsed.data.summary.trim());
        for (const f of parsed.data.keyFacts) {
          if (!facts.some((x) => x.field === f.field && x.value === f.value)) facts.push(f);
        }
      }
      perDoc.push({
        documentId: doc.id,
        filename: doc.originalFilename,
        summary: summaries.length > 1 ? summaries.map((s, i) => `(Part ${i + 1}) ${s}`).join(" ") : (summaries[0] ?? ""),
        keyFacts: facts,
      });
    }

    /* ---- Stage 2: cross-document comparison over the per-document facts ---- */
    const rawCross = await provider.compareDocuments({ instruction, documents: perDoc });
    const crossParsed = CrossDocumentOutputSchema.safeParse(rawCross);
    if (!crossParsed.success) throw new InvalidAiResponseError("cross-document comparison");
    const cross = crossParsed.data;

    /* ---- Source resolution: never trust model-supplied filenames/ids ---- */
    let droppedSources = 0;
    let unverified = 0;
    const resolveId = (idOrName: string): DocumentRecord | undefined =>
      docById.get(idOrName) ?? docs.find((d) => d.originalFilename === idOrName);
    const toSource = (s: { documentId: string; page?: number; excerpt?: string }): SourceReference | null => {
      const doc = resolveId(s.documentId);
      if (!doc) {
        droppedSources++;
        return null;
      }
      const ref: SourceReference = { documentId: doc.id, filename: doc.originalFilename };
      if (s.excerpt) {
        ref.excerpt = s.excerpt.slice(0, 500);
        const loc = locateExcerpt(doc.extractedText!, s.excerpt);
        ref.excerptVerified = loc.found;
        if (!loc.found) unverified++;
        const page = loc.page ?? s.page;
        if (page && doc.pageCount) ref.page = page;
      } else if (s.page && doc.pageCount) {
        ref.page = s.page;
      }
      return ref;
    };
    const sources = (list: { documentId: string; page?: number; excerpt?: string }[]) =>
      list.map(toSource).filter((s): s is SourceReference => s !== null);

    const findings: Finding[] = cross.findings.map((f, i) => ({
      id: `finding-${i + 1}`,
      category: f.category,
      title: f.title,
      description: f.description,
      severity: f.severity,
      confidence: f.confidence,
      sources: sources(f.sources),
      aiGenerated: f.category === "risk" || f.category === "interpretation",
    }));

    const comparisonTable = cross.comparisonTable.map((row) => ({
      field: row.field,
      conclusion: row.conclusion,
      values: row.values
        .map((v) => {
          const doc = resolveId(v.documentId);
          if (!doc) {
            droppedSources++;
            return null;
          }
          const notFound = /^not found$/i.test(v.value.trim());
          return {
            documentId: doc.id,
            filename: doc.originalFilename,
            value: v.value,
            sources: notFound ? [] : sources([{ documentId: doc.id, page: v.page, excerpt: v.excerpt }]),
          };
        })
        .filter((v): v is NonNullable<typeof v> => v !== null),
    }));

    const documentSummaries = perDoc.map((d) => ({
      documentId: d.documentId,
      filename: d.filename,
      summary: d.summary,
      keyFacts: d.keyFacts.map((f) => ({
        field: f.field,
        value: f.value,
        sources: sources([{ documentId: d.documentId, page: f.page, excerpt: f.excerpt }]),
      })),
    }));

    if (droppedSources) limitations.push(`${droppedSources} citation(s) referred to unknown documents and were removed.`);
    if (unverified) limitations.push(`${unverified} cited excerpt(s) could not be matched verbatim in the source text; treat them with caution.`);
    const unsourced = findings.filter((f) => f.sources.length === 0 && !f.aiGenerated).length;
    if (unsourced) limitations.push(`${unsourced} non-interpretive finding(s) have no supporting source reference.`);

    const result = {
      analysisId,
      instruction,
      summary: cross.summary,
      documentSummaries,
      findings,
      comparisonTable,
      limitations: [...cross.limitations, ...limitations],
      provider: { kind: provider.kind, model: provider.model, isMock: provider.isMock },
      createdAt,
    };
    // Final strict validation before anything is stored or returned.
    const final = AnalysisResultSchema.safeParse(result);
    if (!final.success) throw new InvalidAiResponseError("final result");
    return final.data;
  }
}

function mapProviderError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof AiProviderError) {
    switch (err.kind) {
      case "config":
        return new AppError(503, "AI_NOT_CONFIGURED", `AI configuration problem: ${err.message}`);
      case "timeout":
        return new AppError(504, "AI_TIMEOUT", err.message);
      case "invalid_response":
        return new AppError(502, "AI_INVALID_RESPONSE", err.message);
      case "quota":
        return new AppError(402, "AI_QUOTA_EXCEEDED", err.message);
      case "rate_limited":
        return new AppError(429, "AI_RATE_LIMITED", err.message);
      default:
        return new AppError(502, "AI_PROVIDER_ERROR", err.message);
    }
  }
  console.error("[analysis] unexpected failure", (err as Error)?.name, (err as Error)?.message);
  return new AppError(500, "ANALYSIS_FAILED", "The analysis failed due to an unexpected server error.");
}
