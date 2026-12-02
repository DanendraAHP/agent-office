import { describe, expect, it } from "vitest";
import { compileAgent, GENERATED_MARKER, OFFICE_TOOLS, parseTemplate, resolveRoster, serializeTemplate, type AgentTemplate } from "../src/index.ts";

const programmer: AgentTemplate = {
  id: "programmer",
  displayName: "Programmer",
  abstract: true,
  description: "Writes code.",
  tools: { add: ["Read", "Grep", "Glob", "Edit", "Write", "Bash"] },
  skills: ["tdd"],
  model: "sonnet",
  prompt: "Write small, tested changes.",
};
const dataEngineer: AgentTemplate = {
  id: "data-engineer",
  displayName: "Data Engineer",
  extends: "programmer",
  description: "Owns schemas and migrations.",
  tools: { add: ["mcp__postgres__query"], remove: ["Write"] },
  skills: ["sql-style"],
  color: "purple",
  prompt: "Always ship a rollback script.",
};

describe("resolveRoster", () => {
  it("adds up tools, skills and prompts along the extends chain", () => {
    const { resolved, errors } = resolveRoster([programmer, dataEngineer]);
    expect(errors).toEqual({});
    const r = resolved["data-engineer"];
    expect(r.chain).toEqual(["programmer", "data-engineer"]);
    expect(r.tools).toEqual(["Read", "Grep", "Glob", "Edit", "Bash", "mcp__postgres__query"]);
    expect(r.toolSources["mcp__postgres__query"]).toBe("data-engineer");
    expect(r.toolSources["Read"]).toBe("programmer");
    expect(r.skills).toEqual(["tdd", "sql-style"]);
    expect(r.model).toBe("sonnet");
    expect(r.color).toBe("purple");
    expect(r.avatar.shirt).toBe("#a855f7");
    expect(r.prompt).toBe("## Role: Programmer\n\nWrite small, tested changes.\n\n## Specialization: Data Engineer\n\nAlways ship a rollback script.");
    expect(resolved["programmer"].abstract).toBe(true);
    expect(r.abstract).toBe(false);
  });

  it("supports three levels", () => {
    const etl: AgentTemplate = { id: "etl-engineer", displayName: "ETL Engineer", extends: "data-engineer", tools: { add: ["WebFetch"] }, model: "opus" };
    const { resolved } = resolveRoster([programmer, dataEngineer, etl]);
    const r = resolved["etl-engineer"];
    expect(r.chain).toEqual(["programmer", "data-engineer", "etl-engineer"]);
    expect(r.tools).toContain("WebFetch");
    expect(r.tools).not.toContain("Write");
    expect(r.model).toBe("opus");
    expect(r.description).toBe("Owns schemas and migrations.");
  });

  it("inherits every tool when no template lists tools, and turns removals into disallowedTools", () => {
    const a: AgentTemplate = { id: "a", displayName: "A", description: "x", tools: { remove: ["Bash"] } };
    const { resolved } = resolveRoster([a]);
    expect(resolved.a.tools).toBe("all");
    expect(resolved.a.disallowedTools).toEqual(["Bash"]);
  });

  it("reports cycles, missing parents and bad fields", () => {
    const x: AgentTemplate = { id: "x", displayName: "X", extends: "y", description: "d" };
    const y: AgentTemplate = { id: "y", displayName: "Y", extends: "x", description: "d" };
    const orphan: AgentTemplate = { id: "orphan", displayName: "O", extends: "nobody", description: "d" };
    const bad: AgentTemplate = { id: "Bad:Name", displayName: "B", description: "d", color: "teal" as never };
    const noDesc: AgentTemplate = { id: "nodesc", displayName: "N" };
    const { resolved, errors } = resolveRoster([x, y, orphan, bad, noDesc]);
    expect(Object.keys(resolved)).toEqual([]);
    expect(errors.x[0]).toMatch(/cycle/);
    expect(errors.orphan[0]).toMatch(/does not exist/);
    expect(errors["Bad:Name"].join(" ")).toMatch(/lowercase/);
    expect(errors["Bad:Name"].join(" ")).toMatch(/color/);
    expect(errors.nodesc[0]).toMatch(/description is required/);
  });
});

describe("compileAgent", () => {
  it("writes a Claude Code agent file with the generated marker and office tools", () => {
    const { resolved } = resolveRoster([programmer, dataEngineer]);
    const md = compileAgent(resolved["data-engineer"]);
    expect(md.startsWith("---\n" + GENERATED_MARKER)).toBe(true);
    expect(md).toContain("name: data-engineer");
    expect(md).toContain("description: Owns schemas and migrations.");
    expect(md).toContain(`tools: Read, Grep, Glob, Edit, Bash, mcp__postgres__query, ${OFFICE_TOOLS.join(", ")}`);
    expect(md).toContain("color: purple");
    expect(md).toContain("skills:\n  - tdd\n  - sql-style");
    expect(md).toContain("You are the **Data Engineer**");
    expect(md).toContain("## Office protocol");
    expect(md).toMatchSnapshot();
  });

  it("leaves out fields that plugin agents ignore", () => {
    const t: AgentTemplate = { id: "p", displayName: "P", description: "d", permissionMode: "acceptEdits", mcpServers: ["pg"] };
    const { resolved } = resolveRoster([t]);
    expect(compileAgent(resolved.p, { forPlugin: true })).not.toMatch(/permissionMode|mcpServers/);
    expect(compileAgent(resolved.p)).toMatch(/permissionMode: acceptEdits/);
  });
});

describe("parse / serialize", () => {
  it("round-trips YAML and accepts a plain tools list", () => {
    const t = parseTemplate("id: qa\ndisplayName: QA\ndescription: Tests things\ntools: [Read, Bash]\nprompt: |\n  Test it.\n");
    expect(t.tools).toEqual({ add: ["Read", "Bash"] });
    const again = parseTemplate(serializeTemplate(t));
    expect(again).toEqual(t);
  });
});

describe("skills and MCP servers", () => {
  it("can drop inherited ones, and record where each came from", () => {
    const child: AgentTemplate = { id: "etl", displayName: "ETL", extends: "data-engineer", removeSkills: ["tdd"], mcpServers: ["github"], removeMcpServers: ["nope"] };
    const base = { ...programmer, mcpServers: ["postgres"] };
    const { resolved, errors } = resolveRoster([base, dataEngineer, child]);
    expect(errors).toEqual({});
    expect(resolved.etl.skills).toEqual(["sql-style"]);
    expect(resolved.etl.skillSources).toMatchObject({ "sql-style": "data-engineer" });
    expect(resolved.etl.mcpServers).toEqual(["postgres", "github"]);
    expect(resolved.etl.mcpSources).toEqual({ postgres: "programmer", github: "etl" });
  });

  it("reads the { add, remove } form too and writes it back as two plain lists", () => {
    const t = parseTemplate("id: x\ndisplayName: X\nskills:\n  add: [a]\n  remove: [b]\nmcpServers: [pg]\n");
    expect(t).toMatchObject({ skills: ["a"], removeSkills: ["b"], mcpServers: ["pg"] });
    expect(t.removeMcpServers).toBeUndefined();
    expect(parseTemplate(serializeTemplate(t))).toEqual(t);
  });
});
