import { resolveRoster, type AgentTemplate } from "@claude-office/shared";
import { describe, expect, it } from "vitest";
import { skillUsage, toolUsage, usageLine } from "../src/catalogView.ts";

const templates: AgentTemplate[] = [
  { id: "engineer", displayName: "Engineer", abstract: true, description: "d", skills: ["commits"], tools: { add: ["Read", "Bash"] } },
  { id: "be", displayName: "BE", extends: "engineer", skills: ["api-review"] },
  { id: "fe", displayName: "FE", extends: "engineer", tools: { remove: ["Bash"] } },
  { id: "writer", displayName: "Writer", description: "d", tools: { remove: ["Bash"] } },
];
const { resolved } = resolveRoster(templates);
const name = (id: string) => resolved[id]?.displayName ?? id;

describe("who uses a skill or tool", () => {
  it("counts agents and says when they all get it from one base", () => {
    expect(usageLine(skillUsage(resolved, "commits"), name)).toBe("2 agents · via Engineer");
    expect(usageLine(skillUsage(resolved, "api-review"), name)).toBe("BE");
    expect(usageLine(skillUsage(resolved, "nope"), name)).toBe("Not used");
  });
  it("counts agents with every tool unless they block it", () => {
    expect(toolUsage(resolved, "Bash").agents.map((a) => a.id)).toEqual(["be"]);
    expect(toolUsage(resolved, "WebFetch").agents.map((a) => a.id)).toEqual(["writer"]);
    expect(toolUsage(resolved, "Read").agents.map((a) => a.id).sort()).toEqual(["be", "fe", "writer"]);
  });
});
