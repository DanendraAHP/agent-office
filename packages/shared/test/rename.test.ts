// The plugin was called claude-office before it became agent-office: what was saved or recorded under the
// old name keeps working.
import path from "node:path";
import { describe, expect, it } from "vitest";
import { officeHome } from "../src/home.ts";
import { normalizeHook, officeToolName } from "../src/normalize.ts";
import { resolveRoster } from "../src/roster.ts";
import { OFFICE_MCP_PREFIX, scriptToolName, upgradeToolName } from "../src/scriptTools.ts";

describe("after the rename to agent-office", () => {
  it("keeps using an existing ~/.claude-office", () => {
    const saved = { a: process.env.AGENT_OFFICE_HOME, c: process.env.CLAUDE_OFFICE_HOME };
    delete process.env.AGENT_OFFICE_HOME;
    delete process.env.CLAUDE_OFFICE_HOME;
    try {
      const home = path.join("h");
      expect(officeHome(home, () => false)).toBe(path.join(home, ".agent-office"));
      expect(officeHome(home, (p) => p.endsWith(".claude-office"))).toBe(path.join(home, ".claude-office"));
      expect(officeHome(home, () => true)).toBe(path.join(home, ".agent-office"));
      process.env.CLAUDE_OFFICE_HOME = "old-env";
      expect(officeHome(home, () => false)).toBe("old-env");
      process.env.AGENT_OFFICE_HOME = "new-env";
      expect(officeHome(home, () => false)).toBe("new-env");
    } finally {
      if (saved.a === undefined) delete process.env.AGENT_OFFICE_HOME;
      else process.env.AGENT_OFFICE_HOME = saved.a;
      if (saved.c === undefined) delete process.env.CLAUDE_OFFICE_HOME;
      else process.env.CLAUDE_OFFICE_HOME = saved.c;
    }
  });

  it("reads the office's own tools and /floor under either name", () => {
    expect(officeToolName("mcp__plugin_claude-office_office__status")).toBe("status");
    expect(officeToolName("mcp__plugin_agent-office_office__ask_em")).toBe("ask_em");
    expect(normalizeHook({ session_id: "s", hook_event_name: "UserPromptSubmit", cwd: "/p", prompt: "/claude-office:floor REV-9 tidy" })).toMatchObject({ kind: "floor_rename", name: "REV-9 tidy" });
    expect(normalizeHook({ session_id: "s", hook_event_name: "UserPromptSubmit", cwd: "/p", prompt: "/agent-office:floor REV-9 tidy" })).toMatchObject({ kind: "floor_rename", name: "REV-9 tidy" });
  });

  it("compiles script tools saved under the old name with the new one", () => {
    expect(upgradeToolName("mcp__plugin_claude-office_office__lint-sql")).toBe(`${OFFICE_MCP_PREFIX}lint-sql`);
    expect(upgradeToolName("Bash")).toBe("Bash");
    expect(scriptToolName("mcp__plugin_claude-office_office__lint-sql")).toBe("lint-sql");
    const { resolved, errors } = resolveRoster([{ id: "a", displayName: "A", description: "Lints SQL.", tools: { add: ["Read", "mcp__plugin_claude-office_office__lint-sql"] } }]);
    expect(errors).toEqual({});
    expect(resolved.a.tools).toContain(`${OFFICE_MCP_PREFIX}lint-sql`);
    expect(JSON.stringify(resolved.a.tools)).not.toContain("claude-office");
  });
});
