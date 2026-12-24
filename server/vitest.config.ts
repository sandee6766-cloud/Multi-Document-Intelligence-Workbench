import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    env: { NODE_ENV: "test", DATABASE_PATH: ":memory:", AI_PROVIDER: "mock", MAX_FILE_SIZE_MB: "1" },
  },
});
