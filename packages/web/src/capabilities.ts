// Pure helpers for the agent editor: models, where an inherited value comes from, and the capability chips
// (inherited / removed / own) for tools, skills and MCP servers.
import type { AgentTemplate, ResolvedAgent } from "@claude-office/shared";

export interface ModelChoice {
  id: string;
  name: string;
  hint: string;
  /** Dot on the model card and the agent card chip. */
  dot: string;
  /** Text color of the model tag in the roster tree. */
  tag: string;
}

// The hints are the designer's wording (design handoff, "Open items"), kept as approved.
export const MODEL_CHOICES: ModelChoice[] = [
  { id: "sonnet", name: "Sonnet", hint: "Balanced default for everyday coding.", dot: "#60a5fa", tag: "var(--model-sonnet)" },
  { id: "opus", name: "Opus", hint: "Deepest reasoning, slower and pricier.", dot: "#c4b5fd", tag: "var(--model-opus)" },
  { id: "haiku", name: "Haiku", hint: "Fast and light for routine work.", dot: "#4ade80", tag: "var(--model-haiku)" },
  { id: "fable", name: "Fable", hint: "Creative, expressive writing and ideas.", dot: "#facc15", tag: "var(--model-fable)" },
];

export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"];

export const modelChoice = (id: string | undefined) => MODEL_CHOICES.find((m) => m.id === id);
export const modelName = (id: string) => modelChoice(id)?.name ?? id;

/** The nearest template in `id`'s extends chain (itself included) that sets `field`. */
export function fieldSource<K extends keyof AgentTemplate>(templates: AgentTemplate[], id: string | undefined, field: K): { value: NonNullable<AgentTemplate[K]>; from: AgentTemplate } | null {
  const byId = new Map(templates.map((t) => [t.id, t]));
  const seen = new Set<string>();
  let cur = id ? byId.get(id) : undefined;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    const v = cur[field];
    if (v !== undefined && v !== "") return { value: v as NonNullable<AgentTemplate[K]>, from: cur };
    cur = cur.extends ? byId.get(cur.extends) : undefined;
  }
  return null;
}

export type ChipState = "inherited" | "removed" | "own" | "all" | "blocked";

export interface Chip {
  name: string;
  state: ChipState;
  /** The template that added it (inherited chips). */
  from?: string;
  /** Inherited removals can't be restored here; the parent removed them. */
  locked?: boolean;
}

/** The office's own status and ask_em tools are added to every agent automatically; script tools are shown. */
const hidden = (tool: string) => tool === "mcp__plugin_claude-office_office__status" || tool === "mcp__plugin_claude-office_office__ask_em";
export { hidden as isAutoOfficeTool };

export interface ToolChips {
  /** "all": the agent may use every tool except the blocked ones; "list": only the listed tools. */
  mode: "all" | "list";
  chips: Chip[];
}

export function toolChips(t: AgentTemplate, parent: ResolvedAgent | undefined): ToolChips {
  const add = t.tools?.add ?? [];
  const remove = t.tools?.remove ?? [];
  const parentList = parent && parent.tools !== "all" ? parent.tools : null;
  if (parentList) {
    const chips: Chip[] = [
      ...parentList.filter((x) => !hidden(x)).map((name): Chip => ({ name, state: remove.includes(name) ? "removed" : "inherited", from: parent!.toolSources[name] })),
      ...add.filter((x) => !parentList.includes(x) && !hidden(x)).map((name): Chip => ({ name, state: "own" })),
    ];
    return { mode: "list", chips };
  }
  if (add.length) return { mode: "list", chips: add.filter((x) => !hidden(x)).map((name) => ({ name, state: "own" })) };
  const blockedByParent = parent?.disallowedTools ?? [];
  return {
    mode: "all",
    chips: [
      { name: "All tools", state: "all", from: parent ? parent.chain[parent.chain.length - 1] : undefined },
      ...blockedByParent.map((name): Chip => ({ name, state: "blocked", from: parent!.toolSources[name] ?? parent!.id, locked: true })),
      ...remove.filter((x) => !blockedByParent.includes(x)).map((name): Chip => ({ name, state: "blocked" })),
    ],
  };
}

/** Skills or MCP servers: inherited (crossable), removed (restorable) and own. */
export function listChips(own: string[] | undefined, removed: string[] | undefined, inherited: string[], sources: Record<string, string>): Chip[] {
  return [
    ...inherited.map((name): Chip => ({ name, state: removed?.includes(name) ? "removed" : "inherited", from: sources[name] })),
    ...(own ?? []).filter((x) => !inherited.includes(x)).map((name): Chip => ({ name, state: "own" })),
  ];
}

/** What a parent passes down for skills / MCP servers (its resolved list already has its own removals applied). */
export const inheritedList = (parent: ResolvedAgent | undefined, kind: "skills" | "mcp") => (kind === "skills" ? (parent?.skills ?? []) : (parent?.mcpServers ?? []));
