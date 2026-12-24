import { ExtractionError } from "./types.js";

/** Strict UTF-8 decode; rejects binary content masquerading as text. */
export function decodeUtf8Strict(buffer: Buffer, label: string): string {
  if (buffer.includes(0)) {
    throw new ExtractionError(`${label} appears to be binary, not plain text.`);
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  } catch {
    throw new ExtractionError(`${label} is not valid UTF-8 text.`);
  }
}
