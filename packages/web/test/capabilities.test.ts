import { resolveRoster, type AgentTemplate } from "@claude-office/shared";
import { describe, expect, it } from "vitest";
import { fieldSource, listChips, toolChips } from "../src/capabilities.ts";

const engineer: AgentTemplate = { id: "engineer", displayName: "Engineer", abstract: true, description: "d", model: "sonnet", tools: { add: ["Read", "Grep", "Write"] }, skills: ["conventional-commits"] };
const data: AgentTemplate = { id: "data", displayName: "Data", extends: "engineer", tools: { add: ["mcp__postgres__query"], remove: ["Write"] }, skills: ["pg-migrations"] };
const open: AgentTemplate = { id: "open", displayName: "Open", description: "d", tools: { remove: ["WebFetch"] } };
const templates = [engineer, data, open];
const { resolved } = resolveRoster(templates);

describe("model and other inherited values", () => {
  it("finds the nearest template that sets a field", () => {
    expect(fieldSource(templates, "data", "model")).toMatchObject({ value: "sonnet", from: { id: "engineer" } });
    expect(fieldSource(templates, "open", "model")).toBeNull();
  });
});

describe("capability chips", () => {
  it("marks inherited, removed and own tools", () => {
    const { mode, chips } = toolChips(data, resolved.engineer);
    expect(mode).toBe("list");
    expect(chips).toEqual([
      { name: "Read", state: "inherited", from: "engineer" },
      { name: "Grep", state: "inherited", from: "engineer" },
      { name: "Write", state: "removed", from: "engineer" },
      { name: "mcp__postgres__query", state: "own" },
    ]);
  });

  it("shows 'all tools' plus blocked ones when nothing narrows the list", () => {
    const { mode, chips } = toolChips(open, undefined);
    expect(mode).toBe("all");
    expect(chips.map((c) => `${c.name}:${c.state}`)).toEqual(["All tools:all", "WebFetch:blocked"]);
    const child: AgentTemplate = { id: "c", displayName: "C", extends: "open", tools: { remove: ["Bash"] } };
    const kids = toolChips(child, resolved.open).chips;
    expect(kids.find((c) => c.name === "WebFetch")).toMatchObject({ state: "blocked", locked: true });
    expect(kids.find((c) => c.name === "Bash")).toMatchObject({ state: "blocked" });
    expect(kids.find((c) => c.name === "Bash")!.locked).toBeUndefined();
  });

  it("shows script tools as chips but not the office's automatic status and ask_em", () => {
    const child: AgentTemplate = { id: "c", displayName: "C", extends: "engineer", tools: { add: ["mcp__plugin_claude-office_office__lint-sql", "mcp__plugin_claude-office_office__status"] } };
    expect(toolChips(child, resolved.engineer).chips.filter((x) => x.state === "own").map((x) => x.name)).toEqual(["mcp__plugin_claude-office_office__lint-sql"]);
  });

  it("lists skills with where they came from", () => {
    const child: AgentTemplate = { id: "c", displayName: "C", extends: "data", removeSkills: ["conventional-commits"], skills: ["etl"] };
    expect(listChips(child.skills, child.removeSkills, resolved.data.skills, resolved.data.skillSources)).toEqual([
      { name: "conventional-commits", state: "removed", from: "engineer" },
      { name: "pg-migrations", state: "inherited", from: "data" },
      { name: "etl", state: "own" },
    ]);
  });
});
