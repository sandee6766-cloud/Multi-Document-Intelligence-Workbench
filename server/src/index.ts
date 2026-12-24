import { createApp } from "./app.js";
import { publicAiConfig } from "./config/aiConfig.js";
import { env } from "./config/env.js";
import { openDatabase } from "./db/index.js";

const db = openDatabase();
const { app, documentService } = createApp({ db });

documentService
  .cleanupUploads(env.UPLOAD_RETENTION_HOURS)
  .then((n) => n && console.log(`[cleanup] removed ${n} expired upload(s)`))
  .catch(() => console.error("[cleanup] failed"));

app.listen(env.PORT, () => {
  const ai = publicAiConfig();
  console.log(`API listening on http://localhost:${env.PORT}  (AI provider: ${ai.provider}${ai.model ? ` / ${ai.model}` : ""})`);
});
