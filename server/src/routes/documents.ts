import { Router } from "express";
import multer from "multer";
import { env, MAX_FILE_SIZE_BYTES } from "../config/env.js";
import { badRequest, notFound } from "../middleware/errors.js";
import { toPublicDocument, type DocumentService } from "../services/document/documentService.js";
import { IdParamSchema } from "../validators/requests.js";

export function documentsRouter(service: DocumentService) {
  const r = Router();
  // Files are held in memory (bounded by size/count limits) and written under generated names by the service.
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_SIZE_BYTES, files: env.MAX_FILES_PER_REQUEST, fields: 5 },
  });

  r.post("/", upload.array("files", env.MAX_FILES_PER_REQUEST), async (req, res) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw badRequest("No files were uploaded. Use the 'files' form field.");
    // multer decodes filenames as latin1; restore UTF-8 names.
    const docs = await service.ingest(
      files.map((f) => ({ originalname: Buffer.from(f.originalname, "latin1").toString("utf8"), buffer: f.buffer })),
    );
    res.status(201).json({ documents: docs.map(toPublicDocument) });
  });

  r.get("/", (_req, res) => {
    res.json({ documents: service.list().map(toPublicDocument) });
  });

  r.get("/:id", (req, res) => {
    const { id } = IdParamSchema.parse(req.params);
    const doc = service.get(id);
    if (!doc) throw notFound("Document not found.");
    res.json({ document: toPublicDocument(doc) });
  });

  r.delete("/:id", async (req, res) => {
    const { id } = IdParamSchema.parse(req.params);
    if (!(await service.delete(id))) throw notFound("Document not found.");
    res.status(204).end();
  });

  return r;
}
