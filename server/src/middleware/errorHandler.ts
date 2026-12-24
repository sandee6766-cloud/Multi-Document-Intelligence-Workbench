import type { ErrorRequestHandler, RequestHandler } from "express";
import multer from "multer";
import { ZodError } from "zod";
import { env } from "../config/env.js";
import { AppError } from "./errors.js";

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found." } });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed.",
        details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
    });
    return;
  }
  if (err instanceof multer.MulterError) {
    const map: Record<string, [number, string]> = {
      LIMIT_FILE_SIZE: [413, `A file exceeds the ${env.MAX_FILE_SIZE_MB} MB limit.`],
      LIMIT_FILE_COUNT: [400, `Too many files. Maximum is ${env.MAX_FILES_PER_REQUEST} per upload.`],
      LIMIT_UNEXPECTED_FILE: [400, "Unexpected upload field. Use the 'files' field."],
    };
    const [status, message] = map[err.code] ?? [400, "Upload failed."];
    res.status(status).json({ error: { code: err.code, message } });
    return;
  }
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "INVALID_JSON", message: "Request body is not valid JSON." } });
    return;
  }
  // Log only the error name/message — never request bodies or document content.
  console.error("[error]", err?.name ?? "Error", err?.message ?? "");
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "An unexpected server error occurred." } });
};
