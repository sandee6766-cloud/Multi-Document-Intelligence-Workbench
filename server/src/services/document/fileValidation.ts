import path from "node:path";
import type { SupportedFormat } from "../../extractors/types.js";

export const SUPPORTED: Record<string, { format: SupportedFormat; mimeType: string }> = {
  pdf: { format: "pdf", mimeType: "application/pdf" },
  txt: { format: "txt", mimeType: "text/plain" },
  csv: { format: "csv", mimeType: "text/csv" },
};

export type ValidationOutcome =
  | { ok: true; extension: string; format: SupportedFormat; mimeType: string }
  | { ok: false; error: string; extension: string };

/** Strip any directory parts and control characters; the result is for display only. */
export function sanitizeFilename(name: string): string {
  const base = path.basename(name.replace(/\\/g, "/"));
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (clean || "unnamed").slice(0, 255);
}

/**
 * Server-side validation. Never trusts the client MIME type: checks the extension allowlist,
 * size limits and the file signature (PDF magic bytes; text files must not look binary).
 */
export function validateFile(filename: string, buffer: Buffer, maxBytes: number): ValidationOutcome {
  const extension = path.extname(filename).slice(1).toLowerCase();
  const spec = SUPPORTED[extension];
  if (!spec) {
    return { ok: false, extension, error: `Unsupported file type ".${extension || "?"}". Allowed: PDF, TXT, CSV.` };
  }
  if (buffer.length === 0) return { ok: false, extension, error: "File is empty." };
  if (buffer.length > maxBytes) {
    return { ok: false, extension, error: `File exceeds the ${Math.round(maxBytes / 1024 / 1024)} MB limit.` };
  }
  if (spec.format === "pdf") {
    if (!buffer.subarray(0, 1024).toString("latin1").includes("%PDF-")) {
      return { ok: false, extension, error: "File has a .pdf extension but is not a valid PDF." };
    }
  } else if (looksBinary(buffer)) {
    return { ok: false, extension, error: `File has a .${extension} extension but contains binary data.` };
  }
  return { ok: true, extension, format: spec.format, mimeType: spec.mimeType };
}

const BINARY_SIGNATURES = [
  Buffer.from("%PDF-"),
  Buffer.from([0x50, 0x4b, 0x03, 0x04]), // zip / docx / xlsx
  Buffer.from([0x89, 0x50, 0x4e, 0x47]), // png
  Buffer.from([0xff, 0xd8, 0xff]), // jpeg
  Buffer.from("MZ"), // windows executable
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // ELF
];

function looksBinary(buffer: Buffer): boolean {
  if (BINARY_SIGNATURES.some((sig) => buffer.subarray(0, sig.length).equals(sig))) return true;
  return buffer.subarray(0, 8192).includes(0);
}
