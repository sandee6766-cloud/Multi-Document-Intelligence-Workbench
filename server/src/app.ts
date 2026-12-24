import cors from "cors";
import express from "express";
import { env, MAX_FILE_SIZE_BYTES } from "./config/env.js";
import type { Db } from "./db/index.js";
import { AnalysisRepository, DocumentRepository } from "./db/repositories.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { createProvider } from "./providers/factory.js";
import type { AnalysisProvider } from "./providers/types.js";
import { aiConfigRouter } from "./routes/aiConfig.js";
import { analysesRouter } from "./routes/analyses.js";
import { documentsRouter } from "./routes/documents.js";
import { healthRouter } from "./routes/health.js";
import { AnalysisService } from "./services/analysis/analysisService.js";
import { DocumentService } from "./services/document/documentService.js";

export type AppDeps = {
  db: Db;
  uploadDir?: string;
  providerFactory?: () => AnalysisProvider;
  fetchImpl?: typeof fetch;
};

export function createApp({ db, uploadDir = env.UPLOAD_DIR, providerFactory = () => createProvider(), fetchImpl }: AppDeps) {
  const documentService = new DocumentService(new DocumentRepository(db), uploadDir, MAX_FILE_SIZE_BYTES);
  const analysisService = new AnalysisService(new DocumentRepository(db), new AnalysisRepository(db), providerFactory, {
    chunkChars: env.AI_CHUNK_CHARS,
    maxChunksPerDocument: env.AI_MAX_CHUNKS_PER_DOCUMENT,
  });

  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: env.CLIENT_ORIGIN.split(",").map((o) => o.trim()) }));
  app.use(express.json({ limit: "100kb" }));

  app.use("/api/health", healthRouter(db));
  app.use("/api/config/ai", aiConfigRouter(fetchImpl));
  app.use("/api/documents", documentsRouter(documentService));
  app.use("/api/analyses", analysesRouter(analysisService));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return { app, documentService, analysisService };
}
