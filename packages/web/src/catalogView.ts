// Pure helpers for the Directory's Skills and Tools pages.
import type { ResolvedAgent } from "@claude-office/shared";

export const BUILT_IN_INFO: Record<string, string> = {
  Read: "Reads files, images and PDFs.",
  Grep: "Searches file contents.",
  Glob: "Finds files by name pattern.",
  Edit: "Changes part of a file.",
  Write: "Creates or overwrites a file.",
  NotebookEdit: "Edits Jupyter notebook cells.",
  Bash: "Runs shell commands.",
  PowerShell: "Runs PowerShell commands.",
  WebFetch: "Fetches a web page.",
  WebSearch: "Searches the web.",
  Skill: "Loads a skill's instructions.",
  Agent: "Hands work to a subagent.",
  AskUserQuestion: "Asks you a multiple-choice question in the terminal.",
  SendMessage: "Sends a message to a teammate.",
  TaskCreate: "Adds to the session's task list.",
  TaskUpdate: "Updates the session's task list.",
  TaskList: "Reads the session's task list.",
  TaskGet: "Reads one task.",
};

export interface Usage {
  agents: ResolvedAgent[];
  /** All of them get it from this one template (e.g. a base like Engineer). */
  via?: string;
}

/** Agents (not base templates) that have a skill. */
export function skillUsage(resolved: Record<string, ResolvedAgent>, skill: string): Usage {
  const agents = Object.values(resolved).filter((r) => !r.abstract && r.skills.includes(skill));
  const sources = new Set(agents.map((r) => r.skillSources[skill]));
  const only = sources.size === 1 ? [...sources][0] : undefined;
  return { agents, via: only && agents.length > 1 && !agents.some((r) => r.id === only) ? only : undefined };
}

/** Agents that may call a tool: it is on their list, or they take every tool and don't block it. */
export function toolUsage(resolved: Record<string, ResolvedAgent>, tool: string): Usage {
  const agents = Object.values(resolved).filter((r) => !r.abstract && (r.tools === "all" ? !r.disallowedTools.includes(tool) : r.tools.includes(tool)));
  return { agents };
}

/** "2 agents", "Tech Writer", "Not used", with "· via Engineer" when they share a source. */
export function usageLine(u: Usage, nameOf: (id: string) => string): string {
  if (!u.agents.length) return "Not used";
  const head = u.agents.length === 1 ? u.agents[0].displayName : `${u.agents.length} agents`;
  return u.via ? `${head} · via ${nameOf(u.via)}` : head;
}

export const LEVEL_LABEL = { allowed: "allowed", asks: "asks you", blocked: "blocked" } as const;
export const RISK_LEVEL = { allow: "allowed", ask: "asks", deny: "blocked" } as const;
