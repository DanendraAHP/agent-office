// Writes compiled agents into Claude Code (user or project scope), or exports them as a shareable plugin.
import fs from "node:fs";
import path from "node:path";
import { compileAgent, GENERATED_MARKER, LEGACY_GENERATED_MARKER, serializeTemplate, type AgentTemplate, type ResolvedAgent } from "@agent-office/shared";
import { claudeDir } from "./paths.ts";
import { writeFileAtomic } from "./store.ts";

export interface SyncResult {
  dir: string;
  written: string[];
  unchanged: string[];
  /** Files that exist but were not written by Agent Office; never overwritten. */
  skipped: string[];
  /** Generated files whose template no longer exists or is now abstract. */
  removed: string[];
}

export function agentsDirFor(target: "user" | "project", projectDir?: string): string {
  if (target === "user") return path.join(claudeDir, "agents");
  if (!projectDir) throw new Error("projectDir is required for project sync");
  const abs = path.resolve(projectDir);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error(`project folder not found: ${abs}`);
  return path.join(abs, ".claude", "agents");
}

const isGenerated = (file: string) => {
  try {
    const text = fs.readFileSync(file, "utf8");
    return text.includes(GENERATED_MARKER) || text.includes(LEGACY_GENERATED_MARKER);
  } catch {
    return false;
  }
};

/** Write one .md per non-abstract agent. Only files carrying the generated marker are ever replaced or removed. */
export function syncAgents(agents: ResolvedAgent[], dir: string, opts: { prune?: boolean } = {}): SyncResult {
  fs.mkdirSync(dir, { recursive: true });
  const result: SyncResult = { dir, written: [], unchanged: [], skipped: [], removed: [] };
  const wanted = new Set<string>();
  for (const a of agents) {
    if (a.abstract) continue;
    const file = path.join(dir, `${a.id}.md`);
    wanted.add(path.basename(file));
    const md = compileAgent(a);
    if (fs.existsSync(file)) {
      if (!isGenerated(file)) {
        result.skipped.push(file);
        continue;
      }
      if (fs.readFileSync(file, "utf8") === md) {
        result.unchanged.push(file);
        continue;
      }
    }
    writeFileAtomic(file, md);
    result.written.push(file);
  }
  if (opts.prune) {
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      if (name.endsWith(".md") && !wanted.has(name) && isGenerated(file)) {
        fs.unlinkSync(file);
        result.removed.push(file);
      }
    }
  }
  return result;
}

/** Create a small, shareable plugin + marketplace with these agents (and their source templates). */
export function exportRosterPlugin(opts: {
  outDir: string;
  name: string;
  agents: ResolvedAgent[];
  templates: AgentTemplate[];
  author?: string;
}): { root: string; files: string[] } {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(opts.name)) throw new Error("plugin name must be lowercase letters, digits and dashes");
  const root = path.resolve(opts.outDir, opts.name);
  if (fs.existsSync(root) && fs.readdirSync(root).length > 0) throw new Error(`${root} already exists and is not empty`);
  const pluginDir = path.join(root, "plugins", opts.name);
  const files: string[] = [];
  const write = (file: string, content: string) => {
    writeFileAtomic(file, content);
    files.push(file);
  };
  const exported = opts.agents.filter((a) => !a.abstract);
  const description = `Agent roster exported from Agent Office: ${exported.map((a) => a.displayName).join(", ")}.`;
  write(
    path.join(root, ".claude-plugin", "marketplace.json"),
    JSON.stringify(
      {
        name: opts.name,
        owner: { name: opts.author ?? "Agent Office user" },
        plugins: [{ name: opts.name, source: `./plugins/${opts.name}`, description }],
      },
      null,
      2,
    ) + "\n",
  );
  write(path.join(pluginDir, ".claude-plugin", "plugin.json"), JSON.stringify({ name: opts.name, version: "0.1.0", description }, null, 2) + "\n");
  for (const a of exported) write(path.join(pluginDir, "agents", `${a.id}.md`), compileAgent(a, { forPlugin: true }));
  // Source templates (including abstract parents), so the roster can be imported back into Agent Office.
  for (const t of opts.templates) write(path.join(pluginDir, "roster", `${t.id}.yaml`), serializeTemplate(t));
  write(
    path.join(root, "README.md"),
    [
      `# ${opts.name}`,
      "",
      description,
      "",
      "## Install",
      "",
      "Push this folder to a GitHub repository, then in Claude Code run:",
      "",
      "```",
      `/plugin marketplace add <owner>/<repo>`,
      `/plugin install ${opts.name}@${opts.name}`,
      "```",
      "",
      `The agents then appear as \`${opts.name}:<agent>\`. The \`roster/\` folder holds the source templates; copy them into \`~/.agent-office/roster/\` to edit them in Agent Office.`,
      "",
    ].join("\n"),
  );
  return { root, files };
}
