// Runs a script tool (Node only; imported by the server and the MCP server, never by the web UI).
import { spawn } from "node:child_process";
import { buildArgv, type ScriptTool } from "./scriptTools.ts";

export interface ScriptRun {
  argv: string[];
  exitCode: number | null;
  durationMs: number;
  /** stdout and stderr, interleaved, cut at the limit. */
  output: string;
  truncated: boolean;
  timedOut: boolean;
  /** Set when the command could not run at all. */
  error?: string;
}

const MAX_OUTPUT = 64 * 1024;

/** Quote one argument for cmd.exe. Arguments never contain cmd's special characters (see buildArgv). */
const cmdQuote = (a: string) => (/[\s,;=]/.test(a) || a === "" ? `"${a}"` : a);

export function runScriptTool(t: ScriptTool, values: Record<string, unknown>, cwd: string, opts: { timeoutMs: number; env?: NodeJS.ProcessEnv }): Promise<ScriptRun> {
  const built = buildArgv(t.command, values);
  if ("error" in built) return Promise.resolve({ argv: [], exitCode: null, durationMs: 0, output: "", truncated: false, timedOut: false, error: built.error });
  const argv = built.argv;
  const started = Date.now();

  const attempt = (command: string, args: string[], allowFallback: boolean): Promise<ScriptRun> =>
    new Promise((resolve) => {
      let output = "";
      let truncated = false;
      let timedOut = false;
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(command, args, { cwd, shell: false, windowsHide: true, env: opts.env ?? process.env, windowsVerbatimArguments: command === "cmd.exe" });
      } catch (e) {
        return resolve(fallbackOr(e as NodeJS.ErrnoException));
      }
      const add = (chunk: Buffer) => {
        if (truncated) return;
        output += chunk.toString("utf8");
        if (output.length > MAX_OUTPUT) {
          output = output.slice(0, MAX_OUTPUT);
          truncated = true;
        }
      };
      child.stdout?.on("data", add);
      child.stderr?.on("data", add);
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, opts.timeoutMs);
      child.on("error", (e: NodeJS.ErrnoException) => {
        clearTimeout(timer);
        resolve(fallbackOr(e));
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve({ argv, exitCode: code, durationMs: Date.now() - started, output, truncated, timedOut });
      });

      function fallbackOr(e: NodeJS.ErrnoException): ScriptRun | Promise<ScriptRun> {
        // On Windows, .cmd shims (npm, npx, claude) and .bat files only start through cmd.exe.
        if (allowFallback && process.platform === "win32" && (e.code === "ENOENT" || e.code === "EINVAL")) {
          return attempt("cmd.exe", ["/d", "/s", "/c", `"${argv.map(cmdQuote).join(" ")}"`], false);
        }
        const hint = process.platform === "win32" && /\.sh$/i.test(argv[0]) ? " Shell scripts need bash on Windows: start the command with `bash`." : "";
        return { argv, exitCode: null, durationMs: Date.now() - started, output, truncated, timedOut, error: `Couldn't start ${argv[0]}: ${e.code ?? e.message}.${hint}` };
      }
    });

  return attempt(argv[0], argv.slice(1), true);
}

/** How a run reads in a tool result or the test-run panel. */
export function formatRun(r: ScriptRun): string {
  if (r.error) return r.error;
  const status = r.timedOut ? "stopped: took too long" : `exit ${r.exitCode}`;
  return `${r.output.trimEnd()}${r.truncated ? "\n… output cut short" : ""}\n${status} · ${(r.durationMs / 1000).toFixed(2)} s`.trimStart();
}
