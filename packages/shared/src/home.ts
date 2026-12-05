// Where the office keeps its data, and its environment variables. Node only.
// The plugin was called claude-office before: an existing ~/.claude-office keeps being used (nothing is
// moved), and the old CLAUDE_OFFICE_* variables still work behind the new AGENT_OFFICE_* ones.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** AGENT_OFFICE_<name>, or the old CLAUDE_OFFICE_<name>. */
export function officeEnv(name: string): string | undefined {
  return process.env[`AGENT_OFFICE_${name}`] ?? process.env[`CLAUDE_OFFICE_${name}`];
}

/** The data folder: AGENT_OFFICE_HOME, else ~/.agent-office, else an existing ~/.claude-office from before the rename. */
export function officeHome(home = os.homedir(), exists: (p: string) => boolean = fs.existsSync): string {
  const set = officeEnv("HOME");
  if (set) return set;
  const current = path.join(home, ".agent-office");
  const legacy = path.join(home, ".claude-office");
  return !exists(current) && exists(legacy) ? legacy : current;
}
