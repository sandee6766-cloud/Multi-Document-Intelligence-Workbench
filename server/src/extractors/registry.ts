import { CsvExtractor } from "./csvExtractor.js";
import { PdfExtractor } from "./pdfExtractor.js";
import { TxtExtractor } from "./txtExtractor.js";
import type { DocumentExtractor, UploadedFile } from "./types.js";

export class ExtractorRegistry {
  constructor(private readonly extractors: DocumentExtractor[] = [new PdfExtractor(), new TxtExtractor(), new CsvExtractor()]) {}

  find(file: UploadedFile): DocumentExtractor | undefined {
    return this.extractors.find((e) => e.supports(file));
  }
}
