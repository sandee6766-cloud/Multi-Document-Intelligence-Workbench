import { parse } from "csv-parse/sync";
import { decodeUtf8Strict } from "./textDecoding.js";
import { ExtractionError, type DocumentExtractor, type ExtractionResult, type UploadedFile } from "./types.js";

/**
 * Converts CSV into readable line-oriented text that keeps the header association:
 *   Columns: Field | Value
 *   Row 1: Field = Company Name | Value = Northstar ...
 * Two-column key/value sheets are additionally rendered as "Key: Value" lines.
 */
export class CsvExtractor implements DocumentExtractor {
  supports(file: UploadedFile) {
    return file.format === "csv";
  }

  async extract(file: UploadedFile): Promise<ExtractionResult> {
    const raw = decodeUtf8Strict(file.buffer, "CSV file");
    let rows: string[][];
    try {
      rows = parse(raw, { skip_empty_lines: true, relax_column_count: true, trim: true });
    } catch {
      throw new ExtractionError("CSV file is malformed and could not be parsed.");
    }
    if (rows.length === 0) return { text: "", warnings: [] };

    const warnings: string[] = [];
    const [header, ...body] = rows;
    const widths = new Set(rows.map((r) => r.length));
    if (widths.size > 1) warnings.push("Rows have inconsistent column counts.");

    const lines: string[] = [`Columns: ${header.join(" | ")}`];
    const isKeyValue = header.length === 2;
    body.forEach((row, i) => {
      if (isKeyValue && row[0]) {
        lines.push(`${row[0]}: ${row[1] ?? ""}`);
      } else {
        const cells = row.map((cell, c) => `${header[c] ?? `Column ${c + 1}`} = ${cell}`);
        lines.push(`Row ${i + 1}: ${cells.join(" | ")}`);
      }
    });

    return {
      text: lines.join("\n"),
      warnings,
      metadata: { rowCount: body.length, columns: header, layout: isKeyValue ? "key-value" : "table" },
    };
  }
}
