import type { AiProviderKind } from "../config/aiConfig.js";

export type DocumentChunkInput = {
  instruction: string;
  document: { id: string; filename: string; text: string; chunkIndex: number; chunkCount: number };
};

export type DocumentFactsForComparison = {
  documentId: string;
  filename: string;
  summary: string;
  keyFacts: Array<{ field: string; value: string; page?: number; excerpt?: string }>;
};

export type CrossDocumentInput = { instruction: string; documents: DocumentFactsForComparison[] };

/**
 * Two-stage provider contract. Both stages return `unknown`: every output is validated by the
 * analysis service with Zod before it is stored or displayed.
 */
export interface AnalysisProvider {
  readonly kind: AiProviderKind;
  readonly model: string;
  readonly isMock: boolean;
  /** Stage 1: facts from ONE document (or one chunk of it). */
  extractDocumentFacts(input: DocumentChunkInput): Promise<unknown>;
  /** Stage 2: compare the per-document facts. */
  compareDocuments(input: CrossDocumentInput): Promise<unknown>;
}

export class AiProviderError extends Error {
  constructor(
    public readonly kind: "config" | "timeout" | "upstream" | "invalid_response" | "quota" | "rate_limited",
    message: string,
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}
