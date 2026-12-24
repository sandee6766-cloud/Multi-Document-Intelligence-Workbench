import type { Db } from "./index.js";

export type ExtractionStatus = "pending" | "completed" | "failed" | "needs_ocr";

export type DocumentRecord = {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  storageKey: string | null;
  extractedText: string | null;
  extractionStatus: ExtractionStatus;
  extractionError: string | null;
  warnings: string[];
  pageCount: number | null;
  createdAt: string;
};

type DocumentRow = {
  id: string;
  original_filename: string;
  mime_type: string;
  file_size: number;
  storage_key: string | null;
  extracted_text: string | null;
  extraction_status: ExtractionStatus;
  extraction_error: string | null;
  warnings: string;
  page_count: number | null;
  created_at: string;
};

const toDocument = (r: DocumentRow): DocumentRecord => ({
  id: r.id,
  originalFilename: r.original_filename,
  mimeType: r.mime_type,
  fileSize: r.file_size,
  storageKey: r.storage_key,
  extractedText: r.extracted_text,
  extractionStatus: r.extraction_status,
  extractionError: r.extraction_error,
  warnings: JSON.parse(r.warnings) as string[],
  pageCount: r.page_count,
  createdAt: r.created_at,
});

export class DocumentRepository {
  constructor(private readonly db: Db) {}

  insert(doc: DocumentRecord): void {
    this.db
      .prepare(
        `INSERT INTO documents (id, original_filename, mime_type, file_size, storage_key, extracted_text,
           extraction_status, extraction_error, warnings, page_count, created_at)
         VALUES (@id, @originalFilename, @mimeType, @fileSize, @storageKey, @extractedText,
           @extractionStatus, @extractionError, @warnings, @pageCount, @createdAt)`,
      )
      .run({ ...doc, warnings: JSON.stringify(doc.warnings) });
  }

  findById(id: string): DocumentRecord | undefined {
    const row = this.db.prepare("SELECT * FROM documents WHERE id = ?").get(id) as DocumentRow | undefined;
    return row && toDocument(row);
  }

  findByIds(ids: string[]): DocumentRecord[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(",");
    const rows = this.db.prepare(`SELECT * FROM documents WHERE id IN (${placeholders})`).all(...ids) as DocumentRow[];
    return rows.map(toDocument);
  }

  list(limit = 200): DocumentRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM documents ORDER BY created_at DESC, rowid DESC LIMIT ?")
      .all(limit) as DocumentRow[];
    return rows.map(toDocument);
  }

  storageKeysOlderThan(iso: string): { id: string; storageKey: string }[] {
    return this.db
      .prepare("SELECT id, storage_key AS storageKey FROM documents WHERE storage_key IS NOT NULL AND created_at < ?")
      .all(iso) as { id: string; storageKey: string }[];
  }

  /** Deletes the row (analysis links cascade) and returns its storage key, or undefined if absent. */
  delete(id: string): { storageKey: string | null } | undefined {
    const row = this.db.prepare("SELECT storage_key AS storageKey FROM documents WHERE id = ?").get(id) as
      | { storageKey: string | null }
      | undefined;
    if (!row) return undefined;
    this.db.prepare("DELETE FROM documents WHERE id = ?").run(id);
    return row;
  }

  clearStorageKey(id: string): void {
    this.db.prepare("UPDATE documents SET storage_key = NULL WHERE id = ?").run(id);
  }
}

export type AnalysisRecord = {
  id: string;
  instruction: string;
  summary: string | null;
  structuredResult: unknown | null;
  provider: string;
  status: "pending" | "completed" | "failed";
  error: string | null;
  createdAt: string;
  documentIds: string[];
};

export class AnalysisRepository {
  constructor(private readonly db: Db) {}

  createPending(a: { id: string; instruction: string; provider: string; createdAt: string; documentIds: string[] }) {
    this.db.transaction(() => {
      this.db
        .prepare(
          "INSERT INTO analyses (id, instruction, provider, status, created_at) VALUES (?, ?, ?, 'pending', ?)",
        )
        .run(a.id, a.instruction, a.provider, a.createdAt);
      const link = this.db.prepare("INSERT INTO analysis_documents (analysis_id, document_id) VALUES (?, ?)");
      for (const docId of a.documentIds) link.run(a.id, docId);
    })();
  }

  complete(id: string, summary: string, result: unknown): void {
    this.db
      .prepare("UPDATE analyses SET status = 'completed', summary = ?, structured_result = ? WHERE id = ?")
      .run(summary, JSON.stringify(result), id);
  }

  fail(id: string, safeError: string): void {
    this.db.prepare("UPDATE analyses SET status = 'failed', error = ? WHERE id = ?").run(safeError, id);
  }

  findById(id: string): AnalysisRecord | undefined {
    const row = this.db.prepare("SELECT * FROM analyses WHERE id = ?").get(id) as
      | {
          id: string;
          instruction: string;
          summary: string | null;
          structured_result: string | null;
          provider: string;
          status: AnalysisRecord["status"];
          error: string | null;
          created_at: string;
        }
      | undefined;
    if (!row) return undefined;
    const docIds = (
      this.db.prepare("SELECT document_id FROM analysis_documents WHERE analysis_id = ?").all(id) as {
        document_id: string;
      }[]
    ).map((r) => r.document_id);
    return {
      id: row.id,
      instruction: row.instruction,
      summary: row.summary,
      structuredResult: row.structured_result ? JSON.parse(row.structured_result) : null,
      provider: row.provider,
      status: row.status,
      error: row.error,
      createdAt: row.created_at,
      documentIds: docIds,
    };
  }
}
