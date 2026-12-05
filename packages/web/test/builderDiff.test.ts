import type { AgentTemplate } from "@claude-office/shared";
import { describe, expect, it } from "vitest";
import { AGENT_FIELDS, decide, diffDrafts, editField, pendingCount, SKILL_FIELDS, skillBody, skillDraftFrom, type SkillDraft } from "../src/builderDiff.ts";

const draft1: AgentTemplate = { id: "pg", displayName: "Postgres Migrator", extends: "engineer", model: "sonnet", tools: { add: ["mcp__postgres__query"] }, prompt: "Rollbacks always." };
const draft2: AgentTemplate = { ...draft1, model: "haiku", tools: { add: ["mcp__postgres__query"], remove: ["Write"] }, isolation: "worktree" };

describe("reviewing a new draft", () => {
  it("lists the changed fields with the model's reasons", () => {
    const changes = diffDrafts(draft1, draft2, AGENT_FIELDS, { model: "You asked for Haiku.", toolsRemove: "Read-only on main." });
    expect(changes.map((c) => [c.field, c.reason])).toEqual([
      ["model", "You asked for Haiku."],
      ["tools", "Read-only on main."],
      ["isolation", undefined],
    ]);
    expect(changes[0]).toMatchObject({ from: "sonnet", to: "haiku", status: "pending" });
  });

  it("rejecting puts the old value back; accepting keeps the new one", () => {
    let state = { draft: draft2, changes: diffDrafts(draft1, draft2, AGENT_FIELDS) };
    state = decide(state.draft, state.changes, "model", "rejected", AGENT_FIELDS);
    expect(state.draft.model).toBe("sonnet");
    state = decide(state.draft, state.changes, "tools", "accepted", AGENT_FIELDS);
    expect(state.draft.tools).toEqual({ add: ["mcp__postgres__query"], remove: ["Write"] });
    state = decide(state.draft, state.changes, "isolation", "rejected", AGENT_FIELDS);
    expect(state.draft.isolation).toBeUndefined();
    expect(pendingCount(state.changes)).toBe(0);
  });

  it("editing a changed field by hand accepts it", () => {
    const { draft, changes } = editField(draft2, diffDrafts(draft1, draft2, AGENT_FIELDS), "model", "opus", AGENT_FIELDS);
    expect(draft.model).toBe("opus");
    expect(changes.find((c) => c.field === "model")!.status).toBe("accepted");
    expect(pendingCount(changes)).toBe(2);
  });
});

describe("skill drafts and SKILL.md", () => {
  const skill: SkillDraft = { name: "release-notes", description: "When asked for release notes", instructions: "# Release notes\n1. List merged PRs.", allowedTools: ["Read"], shouldTrigger: ["Draft notes for v2.4"], shouldNotTrigger: ["Write the PR description"] };
  it("writes examples into the body and reads them back", () => {
    const body = skillBody(skill);
    expect(body).toBe('# Release notes\n1. List merged PRs.\n\n## Examples\n- "Draft notes for v2.4"\n- Not for: "Write the PR description"');
    expect(skillDraftFrom({ name: skill.name, description: skill.description, allowedTools: skill.allowedTools, body })).toEqual(skill);
  });
  it("diffs trigger examples as one field", () => {
    const next = { ...skill, shouldTrigger: [...skill.shouldTrigger, "What shipped?"] };
    expect(diffDrafts(skill, next, SKILL_FIELDS).map((c) => c.field)).toEqual(["triggers"]);
  });
});
