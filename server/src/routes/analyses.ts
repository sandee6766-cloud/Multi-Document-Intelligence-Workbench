import { Router } from "express";
import type { AnalysisService } from "../services/analysis/analysisService.js";
import { CreateAnalysisSchema, IdParamSchema } from "../validators/requests.js";

export function analysesRouter(service: AnalysisService) {
  const r = Router();

  r.post("/", async (req, res) => {
    const { instruction, documentIds } = CreateAnalysisSchema.parse(req.body ?? {});
    const result = await service.run(instruction, documentIds);
    res.status(201).json({ analysis: result });
  });

  r.get("/:id", (req, res) => {
    const { id } = IdParamSchema.parse(req.params);
    const rec = service.get(id);
    res.json({
      analysis: rec.structuredResult,
      status: rec.status,
      error: rec.error,
      documentIds: rec.documentIds,
      createdAt: rec.createdAt,
    });
  });

  return r;
}
