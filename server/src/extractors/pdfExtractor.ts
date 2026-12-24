import { extractText, getDocumentProxy } from "unpdf";
import { ExtractionError, pageMarker, type DocumentExtractor, type ExtractionResult, type UploadedFile } from "./types.js";

export class PdfExtractor implements DocumentExtractor {
  supports(file: UploadedFile) {
    return file.format === "pdf";
  }

  async extract(file: UploadedFile): Promise<ExtractionResult> {
    let pages: string[];
    let totalPages: number;
    try {
      const pdf = await getDocumentProxy(new Uint8Array(file.buffer));
      const out = await extractText(pdf, { mergePages: false });
      pages = out.text;
      totalPages = out.totalPages;
    } catch (err) {
      const name = (err as { name?: string })?.name ?? "";
      if (name === "PasswordException") {
        throw new ExtractionError("PDF is encrypted or password-protected and cannot be read.");
      }
      throw new ExtractionError("PDF is corrupt or unreadable.");
    }

    const warnings: string[] = [];
    const parts: string[] = [];
    pages.forEach((pageText, i) => {
      const clean = pageText.replace(/[ \t]+\n/g, "\n").trim();
      if (!clean) warnings.push(`Page ${i + 1} has no extractable text (may be scanned).`);
      parts.push(`${pageMarker(i + 1)}\n${clean}`);
    });

    const hasText = pages.some((p) => p.trim().length > 0);
    if (!hasText) {
      throw new ExtractionError(
        "PDF contains no extractable text. It is probably scanned; OCR is not supported in this MVP.",
        "needs_ocr",
      );
    }
    return { text: parts.join("\n\n"), pageCount: totalPages, warnings };
  }
}
