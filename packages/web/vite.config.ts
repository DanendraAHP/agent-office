import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const office = `http://127.0.0.1:${process.env.CLAUDE_OFFICE_PORT ?? 47821}`;

export default defineConfig({
  plugins: [react()],
  base: "/",
  build: {
    outDir: fileURLToPath(new URL("../../plugins/claude-office/dist/web", import.meta.url)),
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": office,
      "/ws": { target: office.replace("http", "ws"), ws: true },
    },
  },
});
