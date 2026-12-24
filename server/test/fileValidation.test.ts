import { describe, expect, it } from "vitest";
import { sanitizeFilename, validateFile } from "../src/services/document/fileValidation.js";

const MB = 1024 * 1024;

describe("validateFile", () => {
  it("accepts a valid text file", () => {
    expect(validateFile("notes.txt", Buffer.from("hello"), MB)).toMatchObject({ ok: true, format: "txt" });
  });

  it("rejects unsupported extensions", () => {
    const res = validateFile("malware.exe", Buffer.from("MZ..."), MB);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Unsupported file type/);
  });

  it("rejects empty files", () => {
    expect(validateFile("empty.txt", Buffer.alloc(0), MB)).toMatchObject({ ok: false, error: "File is empty." });
  });

  it("rejects files over the size limit", () => {
    expect(validateFile("big.txt", Buffer.alloc(MB + 1, 97), MB)).toMatchObject({ ok: false });
  });

  it("rejects a non-PDF renamed to .pdf (signature check)", () => {
    expect(validateFile("fake.pdf", Buffer.from("just some text"), MB)).toMatchObject({ ok: false });
  });

  it("rejects binary content renamed to .txt", () => {
    expect(validateFile("x.txt", Buffer.from([0x4d, 0x5a, 0x90, 0x00]), MB)).toMatchObject({ ok: false });
  });

  it("strips path traversal from filenames", () => {
    expect(sanitizeFilename("../../etc/passwd.txt")).toBe("passwd.txt");
    expect(sanitizeFilename("..\\..\\win\\a.csv")).toBe("a.csv");
  });
});
