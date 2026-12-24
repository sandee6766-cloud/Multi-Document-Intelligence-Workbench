CREATE TABLE IF NOT EXISTS documents (
  id                TEXT PRIMARY KEY,
  original_filename TEXT NOT NULL,
  mime_type         TEXT NOT NULL,
  file_size         INTEGER NOT NULL,
  storage_key       TEXT,
  extracted_text    TEXT,
  extraction_status TEXT NOT NULL CHECK (extraction_status IN ('pending','completed','failed','needs_ocr')),
  extraction_error  TEXT,
  warnings          TEXT NOT NULL DEFAULT '[]',
  page_count        INTEGER,
  created_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS analyses (
  id                TEXT PRIMARY KEY,
  instruction       TEXT NOT NULL,
  summary           TEXT,
  structured_result TEXT,
  provider          TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('pending','completed','failed')),
  error             TEXT,
  created_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS analysis_documents (
  analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  PRIMARY KEY (analysis_id, document_id)
);

CREATE INDEX IF NOT EXISTS idx_documents_created_at ON documents(created_at);
