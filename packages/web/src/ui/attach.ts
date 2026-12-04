// Attach a skill or tool to an agent from the Directory's Skills and Tools pages.
import { api } from "../api.ts";
import { useStore } from "../store.ts";

const without = (arr: string[] | undefined, x: string) => (arr ?? []).filter((y) => y !== x);

/** Adds the skill or tool to the agent's template and saves it. Returns false if the EM backed out. */
export async function attachToAgent(agentId: string, kind: "skills" | "tools" | "mcp", value: string): Promise<boolean> {
  const { roster, rosterSelected, rosterDirty, notify } = useStore.getState();
  const t = roster?.templates.find((x) => x.id === agentId);
  if (!t || !roster) return false;
  if (t.builtIn && !confirm(`${t.displayName} is a built-in agent. Attaching makes your own customized copy of it. Continue?`)) return false;
  if (rosterSelected === agentId && rosterDirty && !confirm(`${t.displayName} has unsaved changes in the Roster. Discard them?`)) return false;
  const { builtIn: _b, ...copy } = t;
  if (kind === "skills") {
    copy.skills = [...without(copy.skills, value), value];
    const rs = without(copy.removeSkills, value);
    copy.removeSkills = rs.length ? rs : undefined;
  } else if (kind === "mcp") {
    copy.mcpServers = [...without(copy.mcpServers, value), value];
    const rm = without(copy.removeMcpServers, value);
    copy.removeMcpServers = rm.length ? rm : undefined;
  } else {
    const resolved = roster.resolved[agentId];
    const add = copy.tools?.add ?? [];
    const remove = without(copy.tools?.remove, value);
    // An agent with every tool already has it once it isn't blocked; otherwise it goes on the list.
    copy.tools = { add: resolved?.tools === "all" && !add.length ? add : [...without(add, value), value], remove };
  }
  try {
    await api(`roster/${agentId}`, { method: "PUT", body: { template: copy } });
    notify(`Attached to ${t.displayName}. Sync to use it in Claude Code.`);
    return true;
  } catch (e) {
    notify((e as Error).message, "error");
    return false;
  }
}
