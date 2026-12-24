import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { getAiConfig, resetAiConfigFromEnv } from "../src/config/aiConfig.js";
import { openDatabase } from "../src/db/index.js";

const samples = path.resolve(import.meta.dirname, "../../sample-documents");
let app: ReturnType<typeof createApp>["app"];
let fakeFetch: typeof fetch;
let uploadDir: string;

beforeEach(() => {
  resetAiConfigFromEnv();
  fakeFetch = (async () => new Response(JSON.stringify({ data: [{ id: "llama3.1:latest" }] }), { status: 200 })) as typeof fetch;
  uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), "mdw-api-"));
  app = createApp({
    db: openDatabase(":memory:"),
    uploadDir,
    fetchImpl: (...args) => fakeFetch(...args),
  }).app;
});
afterEach(() => resetAiConfigFromEnv());

describe("API end-to-end (mock provider)", () => {
  it("uploads mixed files, isolates failures, and analyses the good ones", async () => {
    const upload = await request(app)
      .post("/api/documents")
      .attach("files", path.join(samples, "application.txt"))
      .attach("files", path.join(samples, "financials.csv"))
      .attach("files", path.join(samples, "board-resolution.pdf"))
      .attach("files", path.join(samples, "invalid-binary.txt"))
      .attach("files", Buffer.from("x"), "script.js");
    expect(upload.status).toBe(201);
    const docs = upload.body.documents as { id: string; filename: string; status: string; error: string | null }[];
    expect(docs.map((d) => d.status)).toEqual(["completed", "completed", "completed", "failed", "failed"]);
    expect(docs[4].error).toMatch(/Unsupported/);
    expect(JSON.stringify(upload.body)).not.toMatch(/uploads|storageKey|mdw-api-/);

    const ok = docs.filter((d) => d.status === "completed").map((d) => d.id);
    const res = await request(app).post("/api/analyses").send({ documentIds: ok, instruction: "Compare revenue and licence." });
    expect(res.status).toBe(201);
    const pdfSource = res.body.analysis.findings
      .flatMap((f: { sources: { filename: string; page?: number }[] }) => f.sources)
      .find((s: { filename: string }) => s.filename === "board-resolution.pdf");
    expect(pdfSource?.page).toBeGreaterThanOrEqual(1);

    const fetched = await request(app).get(`/api/analyses/${res.body.analysis.analysisId}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.analysis.summary).toBe(res.body.analysis.summary);
  });

  it("refuses to analyse failed documents and validates the instruction", async () => {
    const upload = await request(app).post("/api/documents").attach("files", Buffer.from(""), "empty.txt");
    const id = upload.body.documents[0].id;
    expect(upload.body.documents[0]).toMatchObject({ status: "failed", error: "File is empty." });

    expect((await request(app).post("/api/analyses").send({ documentIds: [id], instruction: "Compare things" })).status).toBe(422);
    expect((await request(app).post("/api/analyses").send({ documentIds: [id], instruction: "  " })).status).toBe(400);
    expect((await request(app).post("/api/analyses").send({ documentIds: [], instruction: "Compare things" })).status).toBe(400);
  });

  it("deletes a document and its stored file, and 404s afterwards", async () => {
    const upload = await request(app).post("/api/documents").attach("files", path.join(samples, "licence.txt"));
    const id = upload.body.documents[0].id;
    expect((await request(app).delete(`/api/documents/${id}`)).status).toBe(204);
    expect((await request(app).get(`/api/documents/${id}`)).status).toBe(404);
    expect((await request(app).delete(`/api/documents/${id}`)).status).toBe(404);
    expect(fs.readdirSync(uploadDir)).toEqual([]);
  });

  it("rejects oversized uploads with 413", async () => {
    const res = await request(app).post("/api/documents").attach("files", Buffer.alloc(2 * 1024 * 1024, 97), "big.txt");
    expect(res.status).toBe(413);
  });
});

describe("AI configuration endpoint", () => {
  it("stores an OpenAI key server-side and never returns it", async () => {
    const res = await request(app).put("/api/config/ai").send({ provider: "openai", apiKey: "sk-test-secret-123", model: "gpt-4o-mini" });
    expect(res.status).toBe(200);
    expect(res.body.config).toMatchObject({ provider: "openai", hasApiKey: true, ready: true });
    expect(JSON.stringify(res.body)).not.toContain("sk-test-secret-123");
    expect(getAiConfig().apiKey).toBe("sk-test-secret-123");

    const get = await request(app).get("/api/config/ai");
    expect(JSON.stringify(get.body)).not.toContain("sk-test-secret-123");
  });

  it("reports a rejected key without changing the active provider", async () => {
    fakeFetch = (async () => new Response("{}", { status: 401 })) as typeof fetch;
    const res = await request(app).put("/api/config/ai").send({ provider: "openai", apiKey: "sk-bad" });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/rejected the API key/);
    expect(getAiConfig().provider).toBe("mock");
  });

  it("rejects an OpenAI key whose account has no quota, even though listing models works", async () => {
    fakeFetch = (async (url: string | URL | Request) =>
      String(url).endsWith("/models")
        ? new Response(JSON.stringify({ data: [{ id: "gpt-4o-mini" }] }), { status: 200 })
        : new Response(JSON.stringify({ error: { code: "insufficient_quota" } }), { status: 429 })) as typeof fetch;
    const res = await request(app).put("/api/config/ai").send({ provider: "openai", apiKey: "sk-empty", model: "gpt-4o-mini" });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/no remaining quota/);
    expect(getAiConfig().provider).toBe("mock");
  });

  it("accepts a Gemini key (models listed as models/<id>) and keeps it server-side", async () => {
    const urls: string[] = [];
    fakeFetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return String(url).endsWith("/models")
        ? new Response(JSON.stringify({ data: [{ id: "models/gemini-3.6-flash" }] }), { status: 200 })
        : new Response(JSON.stringify({ choices: [{ message: { content: "pong" } }] }), { status: 200 });
    }) as typeof fetch;
    const res = await request(app).put("/api/config/ai").send({ provider: "gemini", apiKey: "AIza-test-key" });
    expect(res.status).toBe(200);
    expect(res.body.config).toMatchObject({ provider: "gemini", model: "gemini-3.6-flash", hasApiKey: true, ready: true });
    expect(res.body.warning).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain("AIza-test-key");
    expect(urls).toEqual([
      "https://generativelanguage.googleapis.com/v1beta/openai/models",
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    ]);
  });

  it("reports an invalid Gemini key (which Gemini signals with HTTP 400)", async () => {
    fakeFetch = (async () =>
      new Response(JSON.stringify([{ error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } }]), {
        status: 400,
      })) as typeof fetch;
    const res = await request(app).put("/api/config/ai").send({ provider: "gemini", apiKey: "bad" });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("The AI provider rejected the API key.");
  });

  it("accepts a reachable local LLM and rejects a missing model", async () => {
    const good = await request(app).put("/api/config/ai").send({ provider: "local", baseUrl: "http://localhost:11434/v1", model: "llama3.1" });
    expect(good.status).toBe(200);
    expect(good.body.config).toMatchObject({ provider: "local", model: "llama3.1" });

    const bad = await request(app).put("/api/config/ai").send({ provider: "local", baseUrl: "http://localhost:11434/v1", model: "nope" });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("AI_MODEL_NOT_FOUND");
  });
});
