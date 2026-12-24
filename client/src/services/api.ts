import type { AiConfig, AiDefaults, AiProviderKind, AnalysisResult, DocumentInfo } from "../types";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError("Cannot reach the server. Is the API running on port 4000?", 0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = body?.error;
    let message: string = err?.message ?? `Request failed (HTTP ${res.status}).`;
    if (Array.isArray(err?.details) && err.code === "VALIDATION_ERROR") {
      message = err.details.map((d: { message: string }) => d.message).join(" ");
    }
    throw new ApiError(message, res.status, err?.details);
  }
  return body as T;
}

const json = (method: string, data: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});

export const api = {
  listDocuments: () => request<{ documents: DocumentInfo[] }>("/api/documents").then((r) => r.documents),

  uploadDocuments: (files: File[]) => {
    const form = new FormData();
    files.forEach((f) => form.append("files", f, f.name));
    return request<{ documents: DocumentInfo[] }>("/api/documents", { method: "POST", body: form }).then((r) => r.documents);
  },

  deleteDocument: (id: string) => request<null>(`/api/documents/${encodeURIComponent(id)}`, { method: "DELETE" }),

  analyse: (documentIds: string[], instruction: string) =>
    request<{ analysis: AnalysisResult }>("/api/analyses", json("POST", { documentIds, instruction })).then((r) => r.analysis),

  getAiConfig: () => request<{ config: AiConfig; defaults: AiDefaults }>("/api/config/ai"),

  setAiConfig: (cfg: { provider: AiProviderKind; apiKey?: string; model?: string; baseUrl?: string }) =>
    request<{ config: AiConfig; warning?: string }>("/api/config/ai", json("PUT", cfg)),
};
