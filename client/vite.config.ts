import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  // Proxy /api to the API port configured in server/.env (default 4000), so only one place sets it.
  const serverEnv = loadEnv(mode, "../server", "");
  const apiPort = process.env.PORT ?? serverEnv.PORT ?? "4000";
  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: { "/api": { target: `http://localhost:${apiPort}`, changeOrigin: true } },
    },
  };
});
