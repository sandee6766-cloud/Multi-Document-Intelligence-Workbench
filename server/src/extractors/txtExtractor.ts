import { decodeUtf8Strict } from "./textDecoding.js";
import type { DocumentExtractor, ExtractionResult, UploadedFile } from "./types.js";

export class TxtExtractor implements DocumentExtractor {
  supports(file: UploadedFile) {
    return file.format === "txt";
  }

  async extract(file: UploadedFile): Promise<ExtractionResult> {
    const text = decodeUtf8Strict(file.buffer, "TXT file").trim();
    return { text, warnings: [], metadata: { lines: text ? text.split("\n").length : 0 } };
  }
}
