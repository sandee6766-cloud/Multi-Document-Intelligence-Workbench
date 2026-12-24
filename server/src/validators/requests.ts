import { z } from "zod";
import { env } from "../config/env.js";

export const CreateAnalysisSchema = z.object({
  documentIds: z
    .array(z.string().uuid("Invalid document id."))
    .min(1, "Select at least one document.")
    .max(env.MAX_FILES_PER_REQUEST, `At most ${env.MAX_FILES_PER_REQUEST} documents per analysis.`),
  instruction: z
    .string()
    .trim()
    .min(5, "Enter an analysis instruction (at least 5 characters).")
    .max(4000, "Instruction is too long (max 4000 characters)."),
});

const httpUrl = z
  .string()
  .trim()
  .url("Base URL must be a valid URL.")
  .refine((u) => /^https?:\/\//i.test(u), "Base URL must start with http:// or https://");

export const AiConfigSchema = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("mock") }),
  z.object({
    provider: z.literal("openai"),
    // Optional: empty means "keep the key the server already has".
    apiKey: z.string().trim().max(500).optional(),
    model: z.string().trim().min(1).max(100).optional(),
    baseUrl: httpUrl.optional(),
  }),
  z.object({
    provider: z.literal("gemini"),
    apiKey: z.string().trim().max(500).optional(),
    model: z.string().trim().min(1).max(100).optional(),
    baseUrl: httpUrl.optional(),
  }),
  z.object({
    provider: z.literal("local"),
    apiKey: z.string().trim().max(500).optional(),
    model: z.string().trim().min(1, "Model name is required.").max(100),
    baseUrl: httpUrl,
  }),
]);

export const IdParamSchema = z.object({ id: z.string().uuid("Invalid id.") });
