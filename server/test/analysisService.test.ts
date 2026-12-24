import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Db } from "../src/db/index.js";
import { AnalysisRepository, DocumentRepository } from "../src/db/repositories.js";
import { MockProvider } from "../src/providers/mockProvider.js";
import type { AnalysisProvider } from "../src/providers/types.js";
import { AnalysisService } from "../src/services/analysis/analysisService.js";
import { AnalysisResultSchema, CrossDocumentOutputSchema } from "../src/services/analysis/schema.js";
import { DocumentService } from "../src/services/document/documentService.js";

const samples = path.resolve(import.meta.dirname, "../../sample-documents");
const OPTIONS = { chunkChars: 12_000, maxChunksPerDocument: 8 };

let db: Db;
let docIds: string[];

beforeEach(async () => {
  db = openDatabase(":memory:");
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), "mdw-test-"));
  const docs = await new DocumentService(new DocumentRepository(db), uploadDir, 1024 * 1024).ingest(
    ["application.txt", "financials.csv", "licence.txt"].map((f) => ({
      originalname: f,
      buffer: fs.readFileSync(path.join(samples, f)),
    })),
  );
  docIds = docs.map((d) => d.id);
});

const service = (provider: AnalysisProvider) =>
  new AnalysisService(new DocumentRepository(db), new AnalysisRepository(db), () => provider, OPTIONS);

describe("AnalysisService with the mock provider", () => {
  it("produces a schema-valid result whose sources reference only the analysed documents", async () => {
    const result = await service(new MockProvider()).run("Compare company details", docIds);

    expect(AnalysisResultSchema.safeParse(result).success).toBe(true);
    expect(result.provider.isMock).toBe(true);
    expect(result.documentSummaries.map((d) => d.documentId)).toEqual(docIds);

    const cited = result.findings.flatMap((f) => f.sources.map((s) => s.documentId));
    expect(cited.length).toBeGreaterThan(0);
    for (const id of cited) expect(docIds).toContain(id);

    // Excerpts are verified against the stored text.
    expect(result.findings.flatMap((f) => f.sources).every((s) => s.excerptVerified)).toBe(true);
  });

  it("detects the planted discrepancies and cites both documents", async () => {
    const result = await service(new MockProvider()).run("Compare", docIds);
    const licence = result.findings.find((f) => f.category === "discrepancy" && /licence number/i.test(f.title));
    expect(licence).toBeDefined();
    expect(new Set(licence!.sources.map((s) => s.filename))).toEqual(new Set(["application.txt", "licence.txt"]));
    expect(licence!.sources.map((s) => s.excerpt)).toEqual(
      expect.arrayContaining(["Licence number: LIC-2048", "Licence number: LIC-2049"]),
    );

    const revenue = result.findings.find((f) => f.category === "discrepancy" && /revenue/i.test(f.title));
    expect(revenue?.sources.map((s) => s.filename).sort()).toEqual(["application.txt", "financials.csv"]);
  });

  it("persists the analysis and its document links", async () => {
    const svc = service(new MockProvider());
    const result = await svc.run("Compare", docIds);
    const stored = svc.get(result.analysisId);
    expect(stored.status).toBe("completed");
    expect(stored.documentIds.sort()).toEqual([...docIds].sort());
  });
});

describe("structured output validation", () => {
  it("rejects malformed cross-document output", () => {
    expect(CrossDocumentOutputSchema.safeParse({ summary: "x", findings: [{ category: "gossip", title: "t" }] }).success).toBe(false);
    expect(CrossDocumentOutputSchema.safeParse("not an object").success).toBe(false);
  });

  it("fails the analysis safely when the provider returns malformed output", async () => {
    const broken: AnalysisProvider = {
      kind: "openai",
      model: "broken",
      isMock: false,
      extractDocumentFacts: async () => ({ summary: "ok", keyFacts: [] }),
      compareDocuments: async () => ({ summary: 42, findings: "<script>alert(1)</script>" }),
    };
    const svc = service(broken);
    await expect(svc.run("Compare", docIds)).rejects.toMatchObject({ status: 502, code: "AI_INVALID_RESPONSE" });
    const row = db.prepare("SELECT status FROM analyses").get() as { status: string };
    expect(row.status).toBe("failed");
  });

  it("drops citations to unknown documents and resolves real ones by id, never trusting model filenames", async () => {
    const provider: AnalysisProvider = {
      kind: "openai",
      model: "fake",
      isMock: false,
      extractDocumentFacts: async () => ({ summary: "s", keyFacts: [] }),
      compareDocuments: async () => ({
        summary: "done",
        findings: [
          {
            category: "fact",
            title: "t",
            description: "d",
            sources: [
              { documentId: docIds[0], excerpt: "Company: Northstar Components Pvt. Ltd." },
              { documentId: "made-up-id", excerpt: "x" },
            ],
          },
        ],
        comparisonTable: [],
        limitations: [],
      }),
    };
    const result = await service(provider).run("Compare", docIds);
    expect(result.findings[0].sources).toEqual([
      expect.objectContaining({ documentId: docIds[0], filename: "application.txt", excerptVerified: true }),
    ]);
    expect(result.limitations.join(" ")).toMatch(/unknown documents/);
  });
});
