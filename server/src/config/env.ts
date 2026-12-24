import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),
  DATABASE_PATH: z.string().default("./data/workbench.db"),
  UPLOAD_DIR: z.string().default("./uploads"),
  MAX_FILE_SIZE_MB: z.coerce.number().positive().default(10),
  MAX_FILES_PER_REQUEST: z.coerce.number().int().positive().default(10),
  UPLOAD_RETENTION_HOURS: z.coerce.number().positive().default(24),
  AI_PROVIDER: z.enum(["mock", "openai", "gemini", "local"]).default("mock"),
  AI_API_KEY: z.string().optional().default(""),
  AI_MODEL: z.string().optional().default(""),
  AI_BASE_URL: z.string().optional().default(""),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  AI_CHUNK_CHARS: z.coerce.number().int().min(1000).default(12_000),
  AI_MAX_CHUNKS_PER_DOCUMENT: z.coerce.number().int().positive().default(8),
});

export type Env = z.infer<typeof EnvSchema>;

function loadEnv(): Env {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Only field names are printed — never values, which may be secrets.
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid environment configuration: ${fields}`);
  }
  return parsed.data;
}

export const env = loadEnv();
export const MAX_FILE_SIZE_BYTES = Math.floor(env.MAX_FILE_SIZE_MB * 1024 * 1024);
