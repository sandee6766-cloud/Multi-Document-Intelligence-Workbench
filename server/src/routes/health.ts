import { Router } from "express";
import { publicAiConfig } from "../config/aiConfig.js";
import type { Db } from "../db/index.js";

export function healthRouter(db: Db) {
  const r = Router();
  r.get("/", (_req, res) => {
    let database = "ok";
    try {
      db.prepare("SELECT 1").get();
    } catch {
      database = "error";
    }
    const ai = publicAiConfig();
    res.status(database === "ok" ? 200 : 503).json({ status: database === "ok" ? "ok" : "degraded", database, aiProvider: ai.provider });
  });
  return r;
}
