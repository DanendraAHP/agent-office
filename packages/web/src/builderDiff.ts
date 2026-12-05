// The builder's review model: which fields a new draft changed, and what Accept / Reject do. Pure.
import type { AgentTemplate, SkillDoc } from "@claude-office/shared";

export interface SkillDraft {
  name: string;
  description: string;
  instructions: string;
  allowedTools: string[];
  shouldTrigger: string[];
  shouldNotTrigger: string[];
}

export interface FieldDef<T> {
  key: string;
  label: string;
  get: (d: T) => unknown;
  set: (d: T, v: any) => T;
  /** Keys in the model's `reasons` that explain this field. */
  reasonKeys?: string[];
}

export interface Change {
  field: string;
  from: unknown;
  to: unknown;
  reason?: string;
  status: "pending" | "accepted" | "rejected";
}

const scalar = <T extends object>(key: keyof T & string, label: string): FieldDef<T> => ({
  key,
  label,
  get: (d) => (d as any)[key] ?? "",
  set: (d, v) => ({ ...d, [key]: v === "" ? undefined : v }),
});
const listField = <T extends object>(key: keyof T & string, label: string): FieldDef<T> => ({
  key,
  label,
  get: (d) => (d as any)[key] ?? [],
  set: (d, v: string[]) => ({ ...d, [key]: v?.length ? v : undefined }),
});

export const AGENT_FIELDS: FieldDef<AgentTemplate>[] = [
  scalar("displayName", "Name"),
  scalar("extends", "Extends"),
  scalar("description", "Description"),
  scalar("model", "Model"),
  scalar("effort", "Effort"),
  {
    key: "tools",
    label: "Tools",
    get: (d) => ({ add: d.tools?.add ?? [], remove: d.tools?.remove ?? [] }),
    set: (d, v: { add: string[]; remove: string[] }) => ({ ...d, tools: v.add.length || v.remove.length ? v : undefined }),
    reasonKeys: ["toolsAdd", "toolsRemove"],
  },
  listField("skills", "Skills"),
  listField("mcpServers", "MCP servers"),
  {
    key: "isolation",
    label: "Git worktree",
    get: (d) => d.isolation === "worktree",
    set: (d, v: boolean) => ({ ...d, isolation: v ? "worktree" : undefined }),
  },
  scalar("permissionMode", "Permissions"),
  scalar("kind", "Kind"),
  scalar("room", "Room"),
  scalar("color", "Color"),
  scalar("prompt", "Instructions"),
];

export const SKILL_FIELDS: FieldDef<SkillDraft>[] = [
  scalar("name", "Name"),
  scalar("description", "When to use"),
  scalar("instructions", "Instructions"),
  listField("allowedTools", "Suggested tools"),
  {
    key: "triggers",
    label: "Should trigger on",
    get: (d) => ({ yes: d.shouldTrigger, no: d.shouldNotTrigger }),
    set: (d, v: { yes: string[]; no: string[] }) => ({ ...d, shouldTrigger: v.yes, shouldNotTrigger: v.no }),
  },
];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The fields a new draft changed, as pending changes, each with the model's reason. */
export function diffDrafts<T>(prev: T, next: T, fields: FieldDef<T>[], reasons: Record<string, string> = {}): Change[] {
  return fields
    .filter((f) => !same(f.get(prev), f.get(next)))
    .map((f) => ({
      field: f.key,
      from: f.get(prev),
      to: f.get(next),
      reason: [f.key, ...(f.reasonKeys ?? [])].map((k) => reasons[k]).find(Boolean),
      status: "pending" as const,
    }));
}

/** Accept keeps the new value (already in the draft); Reject puts the old one back. */
export function decide<T>(draft: T, changes: Change[], field: string, decision: "accepted" | "rejected", fields: FieldDef<T>[]): { draft: T; changes: Change[] } {
  const change = changes.find((c) => c.field === field && c.status === "pending");
  if (!change) return { draft, changes };
  const def = fields.find((f) => f.key === field)!;
  return {
    draft: decision === "rejected" ? def.set(draft, change.from) : draft,
    changes: changes.map((c) => (c === change ? { ...c, status: decision } : c)),
  };
}

/** Editing a field by hand counts as accepting its change. */
export function editField<T>(draft: T, changes: Change[], field: string, value: unknown, fields: FieldDef<T>[]): { draft: T; changes: Change[] } {
  const def = fields.find((f) => f.key === field)!;
  return { draft: def.set(draft, value), changes: changes.map((c) => (c.field === field && c.status === "pending" ? { ...c, status: "accepted" } : c)) };
}

export const pendingCount = (changes: Change[]) => changes.filter((c) => c.status === "pending").length;

const EXAMPLES = "## Examples";

/** SKILL.md body: the instructions, then the trigger examples. */
export function skillBody(d: SkillDraft): string {
  const parts = [d.instructions.trim()];
  if (d.shouldTrigger.length || d.shouldNotTrigger.length) {
    parts.push([EXAMPLES, ...d.shouldTrigger.map((x) => `- "${x}"`), ...d.shouldNotTrigger.map((x) => `- Not for: "${x}"`)].join("\n"));
  }
  return parts.filter(Boolean).join("\n\n");
}

export function skillDocFrom(d: SkillDraft, extra: Record<string, unknown> = {}): SkillDoc {
  return { name: d.name, description: d.description, allowedTools: d.allowedTools, body: skillBody(d), extra };
}

/** Back from SKILL.md: an examples section written by skillBody becomes trigger lists again. */
export function skillDraftFrom(doc: Pick<SkillDoc, "name" | "description" | "allowedTools" | "body">): SkillDraft {
  const i = doc.body.indexOf(`\n${EXAMPLES}\n`);
  const head = i >= 0 ? doc.body.slice(0, i) : doc.body;
  const yes: string[] = [];
  const no: string[] = [];
  if (i >= 0) {
    for (const line of doc.body.slice(i + EXAMPLES.length + 2).split("\n")) {
      const notFor = /^- Not for: "(.*)"$/.exec(line.trim());
      const ex = /^- "(.*)"$/.exec(line.trim());
      if (notFor) no.push(notFor[1]);
      else if (ex) yes.push(ex[1]);
    }
  }
  return { name: doc.name, description: doc.description, instructions: head.trim(), allowedTools: doc.allowedTools, shouldTrigger: yes, shouldNotTrigger: no };
}
