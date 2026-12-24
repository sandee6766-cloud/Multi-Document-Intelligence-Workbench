import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { DocumentRecord, DocumentRepository } from "../../db/repositories.js";
import { ExtractorRegistry } from "../../extractors/registry.js";
import { ExtractionError } from "../../extractors/types.js";
import { sanitizeFilename, validateFile } from "./fileValidation.js";

export type IncomingFile = { originalname: string; buffer: Buffer };

/** Client-safe view: no storage key, no filesystem path, no full text. */
export function toPublicDocument(d: DocumentRecord) {
  return {
    id: d.id,
    filename: d.originalFilename,
    mimeType: d.mimeType,
    fileSize: d.fileSize,
    status: d.extractionStatus,
    error: d.extractionError,
    warnings: d.warnings,
    pageCount: d.pageCount,
    textLength: d.extractedText?.length ?? 0,
    textPreview: d.extractedText ? d.extractedText.slice(0, 300) : null,
    createdAt: d.createdAt,
  };
}
export type PublicDocument = ReturnType<typeof toPublicDocument>;

export class DocumentService {
  constructor(
    private readonly repo: DocumentRepository,
    private readonly uploadDir: string,
    private readonly maxBytes: number,
    private readonly extractors = new ExtractorRegistry(),
  ) {}

  /** Each file is validated and extracted independently; one failure never affects the others. */
  async ingest(files: IncomingFile[]): Promise<DocumentRecord[]> {
    await fs.mkdir(this.uploadDir, { recursive: true });
    const results: DocumentRecord[] = [];
    for (const file of files) {
      results.push(await this.ingestOne(file));
    }
    return results;
  }

  private async ingestOne(file: IncomingFile): Promise<DocumentRecord> {
    const filename = sanitizeFilename(file.originalname);
    const base: DocumentRecord = {
      id: randomUUID(),
      originalFilename: filename,
      mimeType: "application/octet-stream",
      fileSize: file.buffer.length,
      storageKey: null,
      extractedText: null,
      extractionStatus: "pending",
      extractionError: null,
      warnings: [],
      pageCount: null,
      createdAt: new Date().toISOString(),
    };

    const validation = validateFile(filename, file.buffer, this.maxBytes);
    if (!validation.ok) {
      const rec = { ...base, extractionStatus: "failed" as const, extractionError: validation.error };
      this.repo.insert(rec);
      return rec;
    }

    const rec: DocumentRecord = { ...base, mimeType: validation.mimeType };
    try {
      // Generated storage name — the uploaded filename never touches the filesystem.
      const storageKey = `${rec.id}.${validation.extension}`;
      await fs.writeFile(path.join(this.uploadDir, storageKey), file.buffer, { flag: "wx" });
      rec.storageKey = storageKey;

      const uploaded = { originalFilename: filename, extension: validation.extension, format: validation.format, buffer: file.buffer };
      const extractor = this.extractors.find(uploaded);
      if (!extractor) throw new ExtractionError("No extractor available for this file type.");
      const result = await extractor.extract(uploaded);

      rec.warnings = result.warnings;
      rec.pageCount = result.pageCount ?? null;
      if (!result.text.trim()) {
        rec.extractionStatus = "failed";
        rec.extractionError = "No readable text was found in this file.";
      } else {
        rec.extractedText = result.text;
        rec.extractionStatus = "completed";
      }
    } catch (err) {
      if (err instanceof ExtractionError) {
        rec.extractionStatus = err.status;
        rec.extractionError = err.message;
      } else {
        console.error("[extract] unexpected failure", (err as Error)?.name);
        rec.extractionStatus = "failed";
        rec.extractionError = "The file could not be processed.";
      }
    }
    this.repo.insert(rec);
    return rec;
  }

  list() {
    return this.repo.list();
  }

  get(id: string) {
    return this.repo.findById(id);
  }

  /** Removes the document record and its stored file. Returns false when the id does not exist. */
  async delete(id: string): Promise<boolean> {
    const removed = this.repo.delete(id);
    if (!removed) return false;
    if (removed.storageKey) await fs.rm(path.join(this.uploadDir, path.basename(removed.storageKey)), { force: true });
    return true;
  }

  /** Deletes stored upload files older than the retention window (extracted text stays in the DB). */
  async cleanupUploads(retentionHours: number): Promise<number> {
    const cutoff = new Date(Date.now() - retentionHours * 3600_000).toISOString();
    let removed = 0;
    for (const { id, storageKey } of this.repo.storageKeysOlderThan(cutoff)) {
      await fs.rm(path.join(this.uploadDir, path.basename(storageKey)), { force: true });
      this.repo.clearStorageKey(id);
      removed++;
    }
    return removed;
  }
}
