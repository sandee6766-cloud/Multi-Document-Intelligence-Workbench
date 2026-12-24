# Multi-Document Intelligence Workbench

Upload several related documents (PDF, TXT, CSV), describe the analysis you want, and get a **structured, source-traceable** result: a consolidated summary, per-document facts, a cross-document comparison table, discrepancies, missing information and AI-labelled interpretations. Every finding cites its source document, page (for PDFs) and a verbatim excerpt.

When the app starts, a **dialog asks which AI backend to use**:

| Option | What you enter | Notes |
| --- | --- | --- |
| **OpenAI** | API key and model (default `gpt-4o-mini`) | Before accepting, the key is checked by listing models plus one tiny test request (a few tokens), so an account with no credits is reported straight away. |
| **Google Gemini** | API key from [Google AI Studio](https://aistudio.google.com/apikey) and model (default `gemini-3.6-flash`) | Uses Gemini's [OpenAI-compatible endpoint](https://ai.google.dev/gemini-api/docs/openai). Free-tier keys work but allow only a few requests per minute; the app retries rate limits automatically. |
| **Local LLM** | Base URL and model (Ollama and LM Studio presets) | Any OpenAI-compatible server: Ollama, LM Studio, llama.cpp, vLLM. The model is checked against the server's model list. |
| **Mock (no AI)** | nothing | Deterministic heuristic comparison, clearly labelled `[MOCK]`. Runs with no key. |

You can reopen the dialog at any time from the provider pill in the header.

---

## Quick start

Requirements: **Node.js 20+** (tested on Node 24) and npm 10+.

```bash
npm install                     # installs root, server and client workspaces
cp .env.example server/.env     # optional: defaults work without it
npm run dev                     # API on :4000, UI on http://localhost:5173
```

Open http://localhost:5173 and choose an AI provider in the dialog. Upload the files in [`sample-documents/`](sample-documents/), click **Use sample prompt**, then **Analyse documents**.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the API (tsx watch) and the client (Vite) together |
| `npm run dev -w server` / `npm run dev -w client` | Run one side only |
| `npm test` | Server test suite (Vitest + Supertest) |
| `npm run typecheck` | Type-check server and client |
| `npm run build` then `npm start` | Production build of both; start the API from `server/dist` |
| `npm run db:migrate` | Create or migrate the SQLite database (also runs automatically on start) |
| `npm run cleanup:uploads [hours]` | Delete stored upload files older than N hours |

> **Port already in use?** Set `PORT=4100` (or any free port) in `server/.env`. The Vite dev proxy reads the same file, so the UI follows automatically.

### Using a local LLM (Ollama example)

```bash
ollama pull llama3.1
ollama serve              # serves an OpenAI-compatible API at http://localhost:11434/v1
```

In the startup dialog choose **Local LLM**, then **Ollama** preset, then **Connect & continue**. For LM Studio, start its local server and use the **LM Studio** preset (`http://localhost:1234/v1`) with the model name it shows. Small local models (7–8B) work, but they produce weaker JSON and comparisons than hosted models. The server re-prompts once when a response is invalid.

---

## Architecture

```text
client/ (React + Vite + TS)                server/ (Express 5 + TS)
 ├─ ProviderSetupModal  ── PUT /api/config/ai ──► routes/aiConfig ─► testConnection ─► in-memory AI config
 ├─ UploadPanel/DocumentList ─ POST /api/documents ─► DocumentService
 │                                                     ├─ fileValidation (allowlist, size, magic bytes)
 │                                                     ├─ ExtractorRegistry → Pdf (unpdf) / Txt / Csv (csv-parse)
 │                                                     └─ DocumentRepository (SQLite)
 └─ InstructionPanel/ResultsView ─ POST /api/analyses ─► AnalysisService
                                                       ├─ Stage 1: per-document (chunked) fact extraction
                                                       ├─ Stage 2: cross-document comparison over facts
                                                       ├─ Zod validation of every provider output
                                                       ├─ source resolution + excerpt verification
                                                       └─ AnalysisProvider: OpenAiCompatibleProvider | MockProvider
```

**Key modules**

- `server/src/extractors/`: one `DocumentExtractor` per format, all returning `{ text, pageCount?, warnings, metadata }`. PDF text is stored with `[[Page N]]` markers so citations can be mapped to pages.
- `server/src/services/document/`: server-side validation and per-file ingestion. Each file is processed in isolation, so a bad file never fails the others.
- `server/src/services/analysis/`
  - `analysisService.ts`: orchestrates the two stages.
  - `schema.ts`: Zod schemas for raw provider output and for the final `AnalysisResult`.
  - `chunking.ts`: page-aware chunking and excerpt location.
- `server/src/providers/`: the `AnalysisProvider` interface, a real OpenAI-compatible provider (JSON mode, timeout, one corrective retry) and a deterministic mock.
- `server/src/config/aiConfig.ts`: the active AI configuration. It is seeded from env vars and replaced at runtime by the startup dialog.
- `server/src/db/`: SQLite (better-sqlite3), SQL migrations in `db/migrations/`, and repositories using parameterised statements.

**Why two stages?** Stage 1 sends each document (or chunk) to the model **alone**, inside `<document id=… filename=…>` delimiters, and extracts facts with page numbers and verbatim excerpts. Stage 2 compares the per-document facts, each tagged with its `documentId`. The model never sees an anonymous concatenation, large documents stay within context limits, and every fact keeps its origin.

**Traceability safeguards applied after the model responds**

- `documentId`s are resolved against the database. Filenames come from the DB and never from the model. Citations to unknown documents are dropped, and that is recorded in `limitations`.
- Each excerpt is searched for in the stored text (case- and whitespace-insensitive). Matches get `excerptVerified: true` and their page is derived from the text itself. Non-matches are flagged as **unverified** in the UI.
- `fact`, `discrepancy` and `missing_information` findings count as grounded. `risk` and `interpretation` findings are marked `aiGenerated: true` and badged **AI-generated** in the UI.

### API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Health check (DB connectivity, active provider kind) |
| `GET` | `/api/config/ai` | Current AI provider (never includes the key; only `hasApiKey`) |
| `PUT` | `/api/config/ai` | Set provider `{ provider: "openai"\|"local"\|"mock", apiKey?, model?, baseUrl? }`; tests the connection first |
| `POST` | `/api/documents` | Multipart upload (`files` field, up to 10), validated and extracted per file |
| `GET` | `/api/documents` / `/api/documents/:id` | Document metadata and extraction status |
| `DELETE` | `/api/documents/:id` | Delete a document record and its stored file (UI: ✕ per row, or "Remove selected") |
| `POST` | `/api/analyses` | `{ documentIds, instruction }` returns a validated `AnalysisResult` |
| `GET` | `/api/analyses/:id` | Retrieve a stored analysis |

Errors use `{ error: { code, message, details? } }` with meaningful statuses:

- `400`: validation error
- `404`: not found
- `413`: file too large
- `422`: document has no text
- `402`: AI account has no quota left (OpenAI `insufficient_quota`)
- `429`: AI provider still rate-limiting after retries
- `502`: provider error or invalid AI response
- `503`: AI not configured
- `504`: AI timeout

Stack traces, file paths and raw provider errors are never returned.

### Database (SQLite)

`documents` (with extracted text, status `pending|completed|failed|needs_ocr`, safe error, warnings, page count, generated `storage_key`), `analyses` (instruction, summary, validated `structured_result` JSON, provider, status, error) and `analysis_documents` (composite PK). Schema: [`server/src/db/migrations/001_init.sql`](server/src/db/migrations/001_init.sql).

---

## Technology choices

- **Express 5 + TypeScript (ESM)**: small and well understood. Express 5 forwards async errors to the error middleware automatically.
- **SQLite via better-sqlite3**: zero setup, synchronous and fast, with plain SQL migrations. I chose it over Prisma or Drizzle to keep the setup to one command. The repositories are thin enough to swap for Postgres.
- **unpdf** (pdf.js, serverless build): per-page text, no native dependencies, and it detects encrypted PDFs.
- **csv-parse**: robust CSV handling. Two-column sheets are rendered as `Key: Value` lines; wider sheets as `Row N: Col = value | …`.
- **Zod**: env, request and AI-output validation.
- **Plain `fetch` against the OpenAI Chat Completions API** instead of an SDK. The same code then serves OpenAI and every OpenAI-compatible local server, using `response_format: json_object`.
- **Vitest + Supertest** for tests; **Vite + React 19** for the UI. Plain CSS (light and dark) with no UI library.

## Supported formats and extraction limits

| Format | How | Limitations |
| --- | --- | --- |
| PDF | `unpdf`, per page | **No OCR**: scanned PDFs are marked `needs_ocr`. Encrypted PDFs are rejected. Layout and tables are flattened to text. |
| TXT | strict UTF-8 decode | Non-UTF-8 or binary content is rejected. |
| CSV | `csv-parse` | UTF-8 only; large sheets are chunked like any other text. |

Validation is server-side: extension allowlist, a 10 MB per-file limit, 10 files per request, and empty-file rejection. Signatures are checked too: PDFs must contain `%PDF-`, and text files must not contain NUL bytes or known binary magic numbers. The client MIME type is ignored.

## Sample documents

`sample-documents/` contains synthetic due-diligence files for the fictional "Northstar Components":

- `application.txt`: revenue INR 5,000,000, licence LIC-2048, "12 Lake View Road"
- `financials.csv`: revenue INR 4,700,000 (**discrepancy**)
- `licence.txt`: "Northstar Component Private Limited", LIC-2049, "12 Lakeview Road" (**discrepancies**)
- `board-resolution.pdf`: two pages, to demonstrate page citations
- `prompt-injection-test.txt`: contains an embedded "ignore all previous instructions" line, for testing injection resistance with a real LLM
- `invalid-binary.txt`: an executable header disguised as `.txt`, which must be rejected

Sample prompt:

> Compare the company name, address, annual revenue, and licence number across all documents. List each discrepancy and cite the supporting document and excerpt. Identify any missing information.

## Tests

`npm test` runs 29 tests:

- **Extractors**: TXT and CSV fixtures; PDF per-page markers; an empty PDF goes to `needs_ocr`; corrupt PDFs and invalid UTF-8 are rejected.
- **File validation**: unsupported extension, empty file, oversize file, fake PDF, binary disguised as `.txt`, path traversal in filenames.
- **Analysis service**: a mock end-to-end run is schema-valid; every cited `documentId` belongs to the analysed set; the planted licence and revenue discrepancies are found with the correct sources; malformed provider output fails with `502 AI_INVALID_RESPONSE` and the analysis is stored as `failed`; citations to unknown documents are dropped.
- **LLM provider** (faked `fetch`): invalid JSON triggers exactly one corrective retry; documents are delimited with their id and an embedded `</document>` is neutralised; timeouts map to `timeout`.
- **API**: a mixed upload isolates failures and never leaks storage paths; the analysis is persisted and retrievable; error statuses are correct; an OpenAI key is stored server-side and never echoed; a rejected key leaves the provider unchanged; a missing local model is reported.

## Assumptions

- This is a single-user, local tool with no authentication (see Security).
- Analyses run synchronously within the HTTP request. That suits a handful of small documents; real LLM runs may take 10–60 s.
- One document may be analysed on its own. The result then notes that no cross-document comparison was possible.
- The API key entered in the dialog only needs to live for the server process. Restarting the server reverts to the `.env` configuration.

## Completed functionality

All mandatory items in the spec's acceptance list are implemented:

- multi-file upload with per-file status
- PDF, TXT and CSV support
- separate extraction per document
- graceful handling of invalid files
- custom instructions
- per-document and cross-document reasoning
- Zod-validated structured output
- source references with page numbers and verified excerpts
- facts distinguished from interpretations
- copy to clipboard
- working mock and real-provider modes
- sample documents, `.env.example` and tests

On top of the spec:

- the startup provider dialog (OpenAI / Local LLM / Mock) with live connection and model checks
- excerpt verification
- page-aware chunking for large documents
- an upload-cleanup command

**Verification performed:**

- typecheck and production build of both workspaces
- the full test suite
- the API happy path through the Vite proxy, using all sample files (the binary file is rejected and PDF citations carry page numbers)
- the UI flow in Chrome: the startup dialog; the Local LLM error when no server is running; Mock mode; analysis; Copy results

**Not verified:** a live run against a real OpenAI key or a running Ollama server. Neither was available in the build environment. That code path is covered by unit tests with a faked HTTP layer only.

### OpenAI "quota exceeded" / "rate limit" errors

- **`insufficient_quota`**: the OpenAI account has no credits. API usage is billed separately from ChatGPT Plus. Add credits at platform.openai.com → Settings → Billing, then wait a minute or two. The app detects this in the startup popup and never retries it.
- **`rate_limit_exceeded`**: too many requests in a short time (common on new, low-tier accounts). The app retries up to 3 times, honouring `Retry-After` (capped at 20 s) or backing off 2 s, 4 s, 8 s.

## Known limitations

- No OCR, so scanned PDFs and images are unsupported. No DOCX or XLSX.
- Documents over `AI_CHUNK_CHARS × AI_MAX_CHUNKS_PER_DOCUMENT` characters are only partially analysed. This is always reported in `limitations`, never silent.
- Each chunk is a separate LLM call, so large or numerous documents are slow and cost more. There is no streaming or progress per stage.
- Mock mode does not interpret the instruction. It compares `Label: value` fields using a small alias list.
- Prompt-injection defences (delimiting, explicit rules, escaping our delimiters, treating facts as data) reduce risk but cannot eliminate it with any LLM.
- Deleting a document removes its record and stored file. Earlier analyses keep their stored snapshot of the results, which may still mention its filename.

## Security considerations

**Implemented**

- Extension allowlist, size and count limits, signature checks, and server-side validation.
- Generated storage names (`<uuid>.<ext>`). Uploaded filenames are sanitised and used for display only. Uploads live outside any static root and are never served or executed.
- No filesystem paths or storage keys in API responses.
- Parameterised SQL only.
- CORS restricted to `CLIENT_ORIGIN`. JSON body limit 100 KB.
- **AI keys:**
  - Keys come from `.env` or the startup dialog.
  - A dialog-entered key is sent once to the local API and held **in server memory only**. It is not written to disk or the DB, not logged, and never returned (`hasApiKey` only).
  - The browser never calls the LLM directly.
- Logs contain error names and messages only, never document contents or keys.
- Untrusted-content handling:
  - documents are delimited and their delimiters escaped
  - the system prompt marks content as data
  - all model output is Zod-validated
  - the UI renders it as React text, never as HTML
- Upload retention: files older than `UPLOAD_RETENTION_HOURS` are deleted on startup or on demand.

**Not implemented** (do not assume these): authentication or access control, encryption at rest, malware scanning, rate limiting. Because there is no auth, anyone who can reach the API could change the AI configuration. Run it on localhost only. `PUT /api/config/ai` accepts any http(s) base URL, which is acceptable locally but would be an SSRF vector if exposed.

## Productionisation

- **Identity and tenancy:** OIDC authentication and RBAC; per-user and per-tenant ownership on every row and object; config changes restricted to admins.
- **Secrets:** provider keys in a secrets manager (or per-tenant encrypted keys) rather than process memory; an allowlist of provider base URLs.
- **Storage:** object storage (S3 or GCS) with SSE-KMS, lifecycle and retention policies, signed URLs; Postgres instead of SQLite, with migrations via Prisma, Drizzle or Flyway.
- **File safety:** malware scanning (for example ClamAV), content disarm and reconstruction for PDFs, stricter PDF parsing in a sandboxed worker.
- **Async processing:**
  - a queue (BullMQ or SQS) for extraction and analysis, with job status polling or SSE
  - idempotency keys
  - retries with backoff and dead-letter queues
- **Extraction:** OCR (Tesseract or Textract) for scans and images; DOCX and XLSX support; table-aware extraction.
- **Scale:** chunking with embeddings and retrieval, plus document-level indexes, for large corpora; map-reduce summarisation per document.
- **LLM operations:**
  - provider abstraction with fallbacks
  - per-tenant rate limits, token budgets and cost tracking
  - structured outputs (JSON schema or tool calling) where supported
  - an evaluation dataset of documents with known discrepancies, run in CI
- **Observability and audit:**
  - OpenTelemetry tracing, metrics and alerting on provider errors and latency
  - an audit trail of who analysed what, with which model and prompt version
  - stored source-level citations
- **Compliance:** retention and deletion (including right-to-erasure), data-residency choices for the LLM provider, PII redaction before sending to third parties.

## AI development tools used

Built with **Claude Code** (Anthropic, Claude Opus), working from the provided project specification. It scaffolded the project, wrote the code and tests, and ran the verification steps above (tests, builds, API calls, and a browser walkthrough of the UI).

## Decisions made by the candidate

The decision to **offer a choice between a local LLM and OpenAI through a startup dialog that asks for keys** came from the candidate. _Candidate: list here any other architectural or implementation decisions you made or changed personally, so reviewers can tell them apart from the AI-generated defaults._
# Multi-Document-Intelligence-Workbench
