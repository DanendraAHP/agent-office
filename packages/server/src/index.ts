// Entry point of the office server process (bundled to <plugin>/dist/server.mjs).
import fs from "node:fs";
import { OFFICE_PORT } from "@agent-office/shared";
import { paths } from "./paths.ts";
import { createOfficeServer } from "./server.ts";
import { officeEnv } from "@agent-office/shared/home";

const argPort = process.argv.indexOf("--port");
const port = Number(officeEnv("PORT") ?? (argPort > 0 ? process.argv[argPort + 1] : OFFICE_PORT));

const office = createOfficeServer({ port, onShutdown: () => void shutdown() });

office
  .listen()
  .then(() => {
    fs.writeFileSync(paths.pid, String(process.pid));
    console.log(`[office] ${new Date().toISOString()} listening on http://127.0.0.1:${port} (pid ${process.pid})`);
  })
  .catch((e: NodeJS.ErrnoException) => {
    if (e.code === "EADDRINUSE") console.error(`[office] port ${port} is already in use; is the office already running? Try: agent-office status`);
    else console.error(`[office] could not start: ${e.message}`);
    process.exit(2);
  });

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  console.log(`[office] ${new Date().toISOString()} shutting down`);
  await office.close();
  try {
    if (fs.readFileSync(paths.pid, "utf8").trim() === String(process.pid)) fs.unlinkSync(paths.pid);
  } catch {
    /* already gone */
  }
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
