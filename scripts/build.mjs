// Builds the installable plugin in plugins/claude-office:
//   agents/*.md and roster/*.yaml  ← compiled from roster/*.yaml (starter agents with inheritance resolved)
//   dist/server.mjs, dist/cli.mjs, dist/mcp.mjs  ← single-file bundles, no node_modules needed
//   dist/web/  ← the 3D office UI (Vite)
// Flags: --roster-only, --server-only, --watch (with --server-only: rebuild and restart the server on change)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const plugin = path.join(root, "plugins", "claude-office");
const args = new Set(process.argv.slice(2));
const log = (m) => console.log(`[build] ${m}`);

const nodeBundle = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  legalComments: "none",
  external: ["bufferutil", "utf-8-validate"],
  // Bundled CommonJS dependencies (ws) call require() for Node built-ins.
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  logLevel: "warning",
};

async function buildRoster() {
  // Bundle the shared compiler to a temp file so this script runs on any Node version.
  const tmp = path.join(os.tmpdir(), `claude-office-roster-${process.pid}.mjs`);
  await esbuild.build({ ...nodeBundle, entryPoints: [path.join(root, "packages/shared/src/index.ts")], outfile: tmp });
  const { parseTemplate, resolveRoster, compileAgent } = await import(pathToFileURL(tmp).href);
  fs.rmSync(tmp, { force: true });

  const srcDir = path.join(root, "roster");
  const files = fs.readdirSync(srcDir).filter((f) => f.endsWith(".yaml")).sort();
  const templates = files.map((f) => parseTemplate(fs.readFileSync(path.join(srcDir, f), "utf8"), f.replace(/\.yaml$/, "")));
  const { resolved, errors } = resolveRoster(templates);
  if (Object.keys(errors).length) {
    for (const [id, e] of Object.entries(errors)) console.error(`  ${id}: ${e.join("; ")}`);
    throw new Error("the starter roster has errors");
  }
  // Empty the generated folders (not delete them: Windows refuses while a shell sits inside one).
  for (const dir of ["agents", "roster"]) {
    const full = path.join(plugin, dir);
    fs.mkdirSync(full, { recursive: true });
    for (const f of fs.readdirSync(full)) fs.rmSync(path.join(full, f), { recursive: true, force: true });
  }
  let count = 0;
  for (const r of Object.values(resolved)) {
    if (r.abstract) continue;
    fs.writeFileSync(path.join(plugin, "agents", `${r.id}.md`), compileAgent(r, { forPlugin: true }));
    count++;
  }
  for (const f of files) fs.copyFileSync(path.join(srcDir, f), path.join(plugin, "roster", f));
  log(`roster: ${count} agents, ${files.length} templates`);
}

const serverEntries = [
  { in: "packages/server/src/index.ts", out: "dist/server.mjs" },
  { in: "packages/server/src/cli.ts", out: "dist/cli.mjs" },
  { in: "packages/mcp/src/index.ts", out: "dist/mcp.mjs" },
];

async function buildServer() {
  await Promise.all(
    serverEntries.map((e) => esbuild.build({ ...nodeBundle, entryPoints: [path.join(root, e.in)], outfile: path.join(plugin, e.out) })),
  );
  log(`server: ${serverEntries.map((e) => e.out).join(", ")}`);
}

function run(command) {
  return new Promise((resolve, reject) => {
    const p = spawn(command, { stdio: "inherit", shell: true, cwd: root });
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`))));
  });
}

async function buildWeb() {
  await run("npm run build -w @claude-office/web --silent");
  log("web: dist/web");
}

async function watchServer() {
  let child = null;
  const restart = () => {
    child?.kill();
    child = spawn(process.execPath, [path.join(plugin, "dist/server.mjs")], { stdio: "inherit" });
  };
  const ctx = await esbuild.context({
    ...nodeBundle,
    entryPoints: Object.fromEntries(serverEntries.map((e) => [path.basename(e.out, ".mjs"), path.join(root, e.in)])),
    outdir: path.join(plugin, "dist"),
    outExtension: { ".js": ".mjs" },
    plugins: [{ name: "restart", setup: (b) => b.onEnd((r) => (r.errors.length ? log("build failed") : (log("rebuilt, restarting server"), restart()))) }],
  });
  await ctx.watch();
  log("watching packages/server, packages/mcp and packages/shared (Ctrl+C to stop)");
}

try {
  if (args.has("--roster-only")) await buildRoster();
  else if (args.has("--server-only") && args.has("--watch")) await watchServer();
  else if (args.has("--server-only")) await buildServer();
  else {
    await buildRoster();
    await buildServer();
    await buildWeb();
    log("done: plugins/claude-office is ready");
  }
} catch (e) {
  console.error(`[build] ${e.message}`);
  process.exit(1);
}
