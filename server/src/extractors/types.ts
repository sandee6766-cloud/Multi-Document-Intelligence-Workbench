export type SupportedFormat = "pdf" | "txt" | "csv";

export type UploadedFile = {
  originalFilename: string;
  extension: string; // lower-case, without dot
  format: SupportedFormat;
  buffer: Buffer;
};

export type ExtractionResult = {
  text: string;
  pageCount?: number;
  warnings: string[];
  metadata?: Record<string, unknown>;
};

export interface DocumentExtractor {
  supports(file: UploadedFile): boolean;
  extract(file: UploadedFile): Promise<ExtractionResult>;
}

/** Raised for files we can recognise but cannot read (encrypted, corrupt, not UTF-8...). */
export class ExtractionError extends Error {
  constructor(
    message: string,
    public readonly status: "failed" | "needs_ocr" = "failed",
  ) {
    super(message);
    this.name = "ExtractionError";
  }
}

/** Page markers embedded in extracted text so the AI (and mock) can cite page numbers. */
export const pageMarker = (page: number) => `[[Page ${page}]]`;
export const PAGE_MARKER_RE = /^\[\[Page (\d+)\]\]$/;
