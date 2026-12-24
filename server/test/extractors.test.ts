import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CsvExtractor } from "../src/extractors/csvExtractor.js";
import { PdfExtractor } from "../src/extractors/pdfExtractor.js";
import { TxtExtractor } from "../src/extractors/txtExtractor.js";
import { ExtractionError, type UploadedFile } from "../src/extractors/types.js";
import { makePdf } from "./helpers/makePdf.js";

const samples = path.resolve(import.meta.dirname, "../../sample-documents");
const file = (name: string, format: UploadedFile["format"], buffer: Buffer): UploadedFile => ({
  originalFilename: name,
  extension: format,
  format,
  buffer,
});

describe("extractors", () => {
  it("extracts UTF-8 text from the sample application", async () => {
    const buf = fs.readFileSync(path.join(samples, "application.txt"));
    const res = await new TxtExtractor().extract(file("application.txt", "txt", buf));
    expect(res.text).toContain("Licence number: LIC-2048");
    expect(res.warnings).toEqual([]);
  });

  it("rejects TXT content that is not valid UTF-8", async () => {
    await expect(new TxtExtractor().extract(file("bad.txt", "txt", Buffer.from([0xc3, 0x28, 0x41])))).rejects.toThrow(
      ExtractionError,
    );
  });

  it("renders a two-column CSV as key/value lines", async () => {
    const buf = fs.readFileSync(path.join(samples, "financials.csv"));
    const res = await new CsvExtractor().extract(file("financials.csv", "csv", buf));
    expect(res.text).toContain("Annual revenue: INR 4,700,000");
    expect(res.metadata).toMatchObject({ layout: "key-value", rowCount: 6 });
  });

  it("renders multi-column CSV rows with their headers", async () => {
    const res = await new CsvExtractor().extract(file("t.csv", "csv", Buffer.from("name,city,amount\nA,Pune,10\nB,Indore,20\n")));
    expect(res.text).toContain("Row 2: name = B | city = Indore | amount = 20");
  });

  it("extracts PDF text per page with page markers", async () => {
    const pdf = makePdf([["Company: Acme Test Ltd"], ["Revenue: 123"]]);
    const res = await new PdfExtractor().extract(file("t.pdf", "pdf", pdf));
    expect(res.pageCount).toBe(2);
    expect(res.text).toMatch(/\[\[Page 1\]\]\s*Company: Acme Test Ltd/);
    expect(res.text).toMatch(/\[\[Page 2\]\]\s*Revenue: 123/);
  });

  it("flags a PDF with no extractable text as needing OCR", async () => {
    const pdf = makePdf([[]]);
    const err = await new PdfExtractor().extract(file("scan.pdf", "pdf", pdf)).catch((e) => e);
    expect(err).toBeInstanceOf(ExtractionError);
    expect(err.status).toBe("needs_ocr");
  });

  it("reports a corrupt PDF as unreadable rather than crashing", async () => {
    const err = await new PdfExtractor().extract(file("x.pdf", "pdf", Buffer.from("%PDF-1.4\ngarbage"))).catch((e) => e);
    expect(err).toBeInstanceOf(ExtractionError);
    expect(err.status).toBe("failed");
  });
});
