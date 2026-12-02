// The Directory's catalog on disk: Claude Code skills (user, project, plugins), the office's script
// tools, and the permission level Claude Code gives each built-in tool.
import fs from "node:fs";
import path from "node:path";
import { parseSkill, renderSkill, SCRIPT_NAME_RE, SKILL_NAME_RE, validateScriptTool, validateSkill, type ScriptTool, type SkillDoc, type SkillInfo } from "@claude-office/shared";
import { listPlugins, type PluginEntry } from "./launcher.ts";
import { claudeDir, paths, pluginRoot } from "./paths.ts";
import { writeFileAtomic } from "./store.ts";

export class CatalogError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// ------------------------------------------------------------------ skills

export type WritableScope = "user" | "project";

/** The project folder sent by the UI, if it is an existing absolute folder (a floor whose folder is gone has none). */
export function projectDir(project: unknown): string | undefined {
  if (typeof project !== "string" || !project.trim() || !path.isAbsolute(project)) return undefined;
  const p = path.resolve(project);
  return fs.existsSync(p) && fs.statSync(p).isDirectory() ? p : undefined;
}

function skillsRoot(scope: WritableScope, project?: string): string {
  if (scope === "user") return path.join(claudeDir, "skills");
  if (!project) throw new CatalogError(400, "open a floor first: project skills live in that floor's project folder");
  return path.join(project, ".claude", "skills");
}

function skillFolder(scope: WritableScope, name: string, project?: string): string {
  if (!SKILL_NAME_RE.test(name)) throw new CatalogError(400, `"${name}" is not a valid skill name`);
  return path.join(skillsRoot(scope, project), name);
}

const SKIP = new Set(["node_modules", ".git", "__pycache__"]);

function listFiles(dir: string, prefix = "", depth = 0, out: string[] = []): string[] {
  if (depth > 3 || out.length >= 60) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (SKIP.has(e.name) || e.name.startsWith(".")) continue;
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) listFiles(path.join(dir, e.name), rel, depth + 1, out);
    else if (rel !== "SKILL.md") out.push(rel);
    if (out.length >= 60) break;
  }
  return out;
}

function readSkill(dir: string, scope: SkillInfo["scope"], plugin?: string): SkillInfo | null {
  const file = path.join(dir, "SKILL.md");
  if (!fs.existsSync(file)) return null;
  try {
    const doc = parseSkill(fs.readFileSync(file, "utf8"), path.basename(dir));
    return { ...doc, name: path.basename(dir), scope, plugin, path: file, files: listFiles(dir) };
  } catch {
    return null;
  }
}

function scan(root: string, scope: SkillInfo["scope"], plugin?: string): SkillInfo[] {
  if (!fs.existsSync(root)) return [];
  const out: SkillInfo[] = [];
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const s = readSkill(path.join(root, e.name), scope, plugin);
    if (s) out.push(s);
  }
  return out;
}

/** Every skill Claude Code would see: yours, the project's, and those of installed plugins (read-only). */
export async function listSkills(project?: string, plugins: () => Promise<PluginEntry[]> = listPlugins): Promise<SkillInfo[]> {
  const out = [...scan(skillsRoot("user"), "user")];
  if (project) out.push(...scan(skillsRoot("project", project), "project"));
  const pluginDirs = new Map<string, string>([[path.join(pluginRoot, "skills"), "claude-office"]]);
  for (const p of await plugins()) if (p.installPath && p.enabled !== false) pluginDirs.set(path.join(p.installPath, "skills"), p.id.split("@")[0]);
  const seen = new Set<string>();
  for (const [dir, id] of pluginDirs) {
    const key = path.resolve(dir).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(...scan(dir, "plugin", id));
  }
  return out;
}

/** Create or update a skill; `from` moves or renames an existing one first. */
export function saveSkill(scope: WritableScope, doc: SkillDoc, project?: string, from?: { scope: WritableScope; name: string }): SkillInfo {
  const errors = validateSkill(doc);
  if (errors.length) throw new CatalogError(400, errors.join("; "));
  const dir = skillFolder(scope, doc.name, project);
  if (from && (from.scope !== scope || from.name !== doc.name)) {
    const old = skillFolder(from.scope, from.name, project);
    if (!fs.existsSync(path.join(old, "SKILL.md"))) throw new CatalogError(404, `skill "${from.name}" not found`);
    if (fs.existsSync(dir)) throw new CatalogError(409, `a skill named "${doc.name}" already exists there`);
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.renameSync(old, dir);
  } else if (!from && fs.existsSync(path.join(dir, "SKILL.md"))) {
    throw new CatalogError(409, `a skill named "${doc.name}" already exists`);
  }
  fs.mkdirSync(dir, { recursive: true });
  writeFileAtomic(path.join(dir, "SKILL.md"), renderSkill(doc));
  return readSkill(dir, scope)!;
}

export function deleteSkill(scope: WritableScope, name: string, project?: string) {
  const dir = skillFolder(scope, name, project);
  if (!fs.existsSync(path.join(dir, "SKILL.md"))) throw new CatalogError(404, `skill "${name}" not found`);
  fs.rmSync(dir, { recursive: true, force: true });
}

/** Copy a file from disk into a skill's folder. */
export function attachSkillFile(scope: WritableScope, name: string, source: string, project?: string): SkillInfo {
  const dir = skillFolder(scope, name, project);
  if (!fs.existsSync(path.join(dir, "SKILL.md"))) throw new CatalogError(404, `skill "${name}" not found`);
  if (!path.isAbsolute(source) || !fs.existsSync(source) || !fs.statSync(source).isFile()) throw new CatalogError(400, `file not found: ${source}`);
  const target = path.join(dir, path.basename(source));
  if (fs.existsSync(target)) throw new CatalogError(409, `${path.basename(source)} is already in the skill`);
  fs.copyFileSync(source, target);
  return readSkill(dir, scope)!;
}

// ------------------------------------------------------------------ script tools

const toolFile = (name: string) => {
  if (!SCRIPT_NAME_RE.test(name)) throw new CatalogError(400, `"${name}" is not a valid tool name`);
  return path.join(paths.tools, `${name}.json`);
};

export function loadScriptTools(): ScriptTool[] {
  if (!fs.existsSync(paths.tools)) return [];
  const out: ScriptTool[] = [];
  for (const f of fs.readdirSync(paths.tools)) {
    if (!f.endsWith(".json")) continue;
    try {
      const t = JSON.parse(fs.readFileSync(path.join(paths.tools, f), "utf8")) as ScriptTool;
      if (t && typeof t.name === "string") out.push(t);
    } catch {
      // A broken file is skipped; the MCP server skips it too.
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function saveScriptTool(t: ScriptTool, previousName?: string): ScriptTool {
  const clean: ScriptTool = {
    name: String(t.name ?? "").trim(),
    description: String(t.description ?? "").trim(),
    command: String(t.command ?? "").trim(),
    cwd: t.cwd?.trim() || undefined,
    argsHint: t.argsHint?.trim() || undefined,
    risk: t.risk,
  };
  const errors = validateScriptTool(clean);
  if (errors.length) throw new CatalogError(400, errors.join("; "));
  if (previousName && !fs.existsSync(toolFile(previousName))) throw new CatalogError(404, `tool "${previousName}" not found`);
  if (clean.name !== previousName && fs.existsSync(toolFile(clean.name))) throw new CatalogError(409, `a tool named "${clean.name}" already exists`);
  fs.mkdirSync(paths.tools, { recursive: true });
  writeFileAtomic(toolFile(clean.name), JSON.stringify(clean, null, 2));
  if (previousName && previousName !== clean.name && fs.existsSync(toolFile(previousName))) fs.rmSync(toolFile(previousName));
  return clean;
}

export function deleteScriptTool(name: string) {
  const f = toolFile(name);
  if (!fs.existsSync(f)) throw new CatalogError(404, `tool "${name}" not found`);
  fs.rmSync(f);
}

/** Where a script tool runs: its own folder, or the project ("<project>" or empty). */
export function scriptCwd(t: ScriptTool, project?: string): string {
  const own = t.cwd && t.cwd !== "<project>" ? t.cwd : undefined;
  if (own) {
    const p = path.isAbsolute(own) ? own : project ? path.resolve(project, own) : undefined;
    if (!p) throw new CatalogError(400, "this tool's working folder is relative to the project: open a floor first");
    return p;
  }
  if (!project) throw new CatalogError(400, "this tool runs in the project folder: open a floor first");
  return project;
}

// ------------------------------------------------------------------ permission levels

export type PermissionLevel = "allowed" | "asks" | "blocked";

/** Built-in tools Claude Code runs without asking (they only read). */
const READ_ONLY = new Set(["Read", "Grep", "Glob", "Skill", "Agent", "AskUserQuestion", "SendMessage", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet", "TodoWrite"]);
const EDIT_TOOLS = new Set(["Edit", "Write", "NotebookEdit", "MultiEdit"]);

function readPermissions(file: string): { allow: string[]; ask: string[]; deny: string[]; defaultMode?: string } {
  try {
    const p = JSON.parse(fs.readFileSync(file, "utf8"))?.permissions ?? {};
    const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    return { allow: list(p.allow), ask: list(p.ask), deny: list(p.deny), defaultMode: typeof p.defaultMode === "string" ? p.defaultMode : undefined };
  } catch {
    return { allow: [], ask: [], deny: [] };
  }
}

/**
 * How Claude Code treats each tool for this project: blocked if a settings file denies the whole tool,
 * allowed if one allows it (or it only reads), otherwise it asks. Rules for specific commands, like
 * Bash(npm test:*), don't change the tool's overall level.
 */
export function permissionLevels(project?: string): { level: (tool: string) => PermissionLevel; sources: string[] } {
  const files = [path.join(claudeDir, "settings.json"), ...(project ? [path.join(project, ".claude", "settings.json"), path.join(project, ".claude", "settings.local.json")] : [])];
  const sources = files.filter((f) => fs.existsSync(f));
  const all = sources.map(readPermissions);
  const has = (key: "allow" | "ask" | "deny", tool: string) => all.some((p) => p[key].includes(tool));
  const mode = all.map((p) => p.defaultMode).filter(Boolean).pop();
  return {
    sources,
    level: (tool) => {
      if (has("deny", tool)) return "blocked";
      if (has("ask", tool)) return "asks";
      if (has("allow", tool) || READ_ONLY.has(tool)) return "allowed";
      if (mode === "bypassPermissions" || (mode === "acceptEdits" && EDIT_TOOLS.has(tool))) return "allowed";
      return "asks";
    },
  };
}
