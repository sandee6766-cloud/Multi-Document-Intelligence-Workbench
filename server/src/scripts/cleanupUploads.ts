import { env, MAX_FILE_SIZE_BYTES } from "../config/env.js";
import { openDatabase } from "../db/index.js";
import { DocumentRepository } from "../db/repositories.js";
import { DocumentService } from "../services/document/documentService.js";

const hours = Number(process.argv[2] ?? env.UPLOAD_RETENTION_HOURS);
const db = openDatabase();
const removed = await new DocumentService(new DocumentRepository(db), env.UPLOAD_DIR, MAX_FILE_SIZE_BYTES).cleanupUploads(hours);
console.log(`Removed ${removed} stored upload(s) older than ${hours}h.`);
db.close();
