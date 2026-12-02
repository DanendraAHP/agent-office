// Claude Code skills: a folder with a SKILL.md (YAML frontmatter + instructions) and optional files.
import YAML from "yaml";

export type SkillScope = "user" | "project" | "plugin";

export interface SkillDoc {
  name: string;
  /** "When to use": Claude reads it to decide whether to load the skill. */
  description: string;
  /** Tools the skill may use without asking while it is loaded (`allowed-tools`). */
  allowedTools: string[];
  /** The instructions (markdown body). */
  body: string;
  /** Other frontmatter fields, kept as they are. */
  extra: Record<string, unknown>;
}

export interface SkillInfo extends SkillDoc {
  scope: SkillScope;
  /** Plugin id for plugin skills. */
  plugin?: string;
  /** Absolute path of SKILL.md. */
  path: string;
  /** Other files in the skill folder, relative, forward slashes. */
  files: string[];
}

export const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

export function parseSkill(text: string, fallbackName = ""): SkillDoc {
  const m = FRONTMATTER.exec(text);
  let fm: Record<string, unknown> = {};
  let body = text;
  if (m) {
    try {
      const parsed = YAML.parse(m[1]);
      if (parsed && typeof parsed === "object") fm = parsed as Record<string, unknown>;
    } catch {
      // A broken frontmatter is shown as part of the body rather than lost.
      fm = {};
    }
    body = m[2];
  }
  const { name, description, "allowed-tools": allowed, ...extra } = fm;
  const allowedTools = Array.isArray(allowed)
    ? allowed.map(String)
    : typeof allowed === "string"
      ? allowed.split(",").map((s) => s.trim()).filter(Boolean)
      : [];
  return { name: String(name ?? fallbackName), description: String(description ?? "").trim(), allowedTools, body: body.replace(/^\n+/, ""), extra };
}

export function renderSkill(s: SkillDoc): string {
  const fm: Record<string, unknown> = { name: s.name, description: s.description.trim() };
  if (s.allowedTools.length) fm["allowed-tools"] = s.allowedTools.join(", ");
  Object.assign(fm, s.extra);
  return `---\n${YAML.stringify(fm, { lineWidth: 0 }).trimEnd()}\n---\n\n${s.body.trim()}\n`;
}

export function validateSkill(s: Pick<SkillDoc, "name" | "description">): string[] {
  const e: string[] = [];
  if (!SKILL_NAME_RE.test(s.name)) e.push("Name: lowercase letters, digits and dashes, up to 64 characters");
  if (!s.description.trim()) e.push("When to use is required: Claude reads it to decide whether to load the skill");
  return e;
}
