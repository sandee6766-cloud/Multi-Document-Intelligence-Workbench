// Mirrors the server's public response shapes (server/src/services/analysis/schema.ts).

export type ExtractionStatus = "pending" | "completed" | "failed" | "needs_ocr";

export type DocumentInfo = {
  id: string;
  filename: string;
  mimeType: string;
  fileSize: number;
  status: ExtractionStatus;
  error: string | null;
  warnings: string[];
  pageCount: number | null;
  textLength: number;
  textPreview: string | null;
  createdAt: string;
};

export type SourceReference = {
  documentId: string;
  filename: string;
  page?: number;
  excerpt?: string;
  excerptVerified?: boolean;
};

export type FindingCategory = "fact" | "discrepancy" | "missing_information" | "risk" | "interpretation";

export type Finding = {
  id: string;
  category: FindingCategory;
  title: string;
  description: string;
  severity?: "low" | "medium" | "high";
  sources: SourceReference[];
  confidence?: number;
  aiGenerated: boolean;
};

export type AnalysisResult = {
  analysisId: string;
  instruction: string;
  summary: string;
  documentSummaries: Array<{
    documentId: string;
    filename: string;
    summary: string;
    keyFacts: Array<{ field: string; value: string; sources: SourceReference[] }>;
  }>;
  findings: Finding[];
  comparisonTable: Array<{
    field: string;
    values: Array<{ documentId: string; filename: string; value: string; sources: SourceReference[] }>;
    conclusion?: string;
  }>;
  limitations: string[];
  provider: { kind: AiProviderKind; model: string; isMock: boolean };
  createdAt: string;
};

export type AiProviderKind = "mock" | "openai" | "gemini" | "local";

export type AiConfig = {
  provider: AiProviderKind;
  model: string;
  baseUrl: string;
  hasApiKey: boolean;
  source: "env" | "runtime";
  ready: boolean;
};

export type AiDefaults = Record<"openai" | "gemini" | "local", { baseUrl: string; model: string }>;
