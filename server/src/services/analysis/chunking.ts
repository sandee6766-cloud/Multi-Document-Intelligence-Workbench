import { PAGE_MARKER_RE, pageMarker } from "../../extractors/types.js";

/**
 * Splits text into chunks of at most `maxChars`, preferring line boundaries. When a chunk starts
 * mid-page, the current [[Page N]] marker is repeated so page citations stay correct.
 */
export function chunkText(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const chunks: string[] = [];
  let current = "";
  let currentPage: number | null = null;

  const flush = () => {
    if (current.trim()) chunks.push(current);
    current = currentPage !== null ? `${pageMarker(currentPage)}\n` : "";
  };

  for (const line of text.split("\n")) {
    const m = line.trim().match(PAGE_MARKER_RE);
    if (m) currentPage = Number(m[1]);
    // Hard-split pathological single lines that exceed the limit.
    const pieces = line.length > maxChars ? line.match(new RegExp(`.{1,${maxChars - 50}}`, "g")) ?? [line] : [line];
    for (const piece of pieces) {
      if (current.length + piece.length + 1 > maxChars) flush();
      current += piece + "\n";
    }
  }
  if (current.trim() && current.trim() !== (currentPage !== null ? pageMarker(currentPage) : "")) chunks.push(current);
  return chunks;
}

/** Finds the page on which `excerpt` occurs (whitespace/case-insensitive). */
export function locateExcerpt(text: string, excerpt: string): { found: boolean; page?: number } {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const needle = norm(excerpt).replace(/^["'“”]+|["'“”.…]+$/g, "");
  if (needle.length < 3) return { found: false };
  let page: number | undefined;
  for (const block of text.split(/(?=\[\[Page \d+\]\])/)) {
    const m = block.match(/^\[\[Page (\d+)\]\]/);
    if (norm(block).includes(needle)) return { found: true, page: m ? Number(m[1]) : page };
  }
  return { found: false };
}
