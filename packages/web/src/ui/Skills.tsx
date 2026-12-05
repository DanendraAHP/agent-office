// Directory › Skills: Claude Code skills (yours, this project's, plugins'), with an editor for SKILL.md.
import { renderSkill, SKILL_NAME_RE, type SkillDoc, type SkillInfo } from "@claude-office/shared";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api.ts";
import { skillUsage, usageLine } from "../catalogView.ts";
import { loadCatalog, projectQuery, useStore } from "../store.ts";
import { shortPath } from "../strip.ts";
import { attachToAgent } from "./attach.ts";
import { skillDocFrom, skillDraftFrom, type SkillDraft } from "../builderDiff.ts";
import { SkillBuilder } from "./Builder.tsx";
import { CapabilityRow, toolLabel, type PickerGroup } from "./Capabilities.tsx";
import { KNOWN_TOOLS } from "./Roster.tsx";

type Filter = "all" | "user" | "project" | "plugin";
type Selection = { scope: SkillInfo["scope"]; name: string; plugin?: string } | "new" | null;

const SCOPE_TAG: Record<SkillInfo["scope"], string> = { user: "mine", project: "project", plugin: "plugin" };
const keyOf = (s: { scope: string; name: string; plugin?: string }) => `${s.scope}:${s.plugin ?? ""}:${s.name}`;

export function SkillsSection() {
  const catalog = useStore((s) => s.catalog);
  const roster = useStore((s) => s.roster);
  const ret = useStore((s) => s.directoryReturn);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Selection>(ret?.kind === "skills" ? "new" : null);
  const [prefill, setPrefill] = useState<SkillDoc | null>(null);
  const [builder, setBuilder] = useState<{ seed?: SkillDraft; scope?: "user" | "project" } | null>(null);
  const setStore = useStore((s) => s.set);
  useEffect(() => {
    const st = useStore.getState();
    if (builder && st.builderOpen !== "skills") setStore({ builderOpen: "skills" });
    if (!builder && st.builderOpen === "skills") setStore({ builderOpen: null });
  }, [builder, setStore]);
  useEffect(
    () => () => {
      if (useStore.getState().builderOpen === "skills") useStore.getState().set({ builderOpen: null });
    },
    [],
  );
  const startNew = (doc: SkillDoc | null) => {
    setPrefill(doc);
    setSelected("new");
  };

  useEffect(() => {
    if (ret?.kind === "skills") setSelected("new");
  }, [ret]);

  const skills = catalog?.skills ?? [];
  const q = query.trim().toLowerCase();
  const shown = skills
    .filter((s) => filter === "all" || s.scope === filter)
    .filter((s) => !q || s.name.includes(q) || s.description.toLowerCase().includes(q))
    .sort((a, b) => Number(a.scope === "plugin") - Number(b.scope === "plugin") || a.name.localeCompare(b.name));
  const current = selected && selected !== "new" ? skills.find((s) => keyOf(s) === keyOf(selected)) : undefined;
  if (builder) {
    return (
      <SkillBuilder
        seed={builder.seed}
        seedScope={builder.scope}
        onClose={() => setBuilder(null)}
        onSaved={(scope, name) => setSelected({ scope, name })}
        onBlank={(d) => (setBuilder(null), startNew(d ? skillDocFrom(d) : null))}
      />
    );
  }
  const nameOf = (id: string) => roster?.resolved[id]?.displayName ?? id;

  return (
    <div className="cat-split">
      <div className="cat-list">
        <div className="tree-actions">
          <input className="tree-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search skills" aria-label="Search skills" />
          <button className="btn primary" onClick={() => setBuilder({})} title="Describe it; Claude drafts the SKILL.md">
            New skill
          </button>
        </div>
        <div className="filter-chips" role="radiogroup" aria-label="Show">
          {(["all", "user", "project", "plugin"] as Filter[]).map((f) => (
            <button key={f} role="radio" aria-checked={filter === f} className={`fchip${filter === f ? " on" : ""}`} onClick={() => setFilter(f)}>
              {{ all: "All", user: "Mine", project: "This project", plugin: "Plugins" }[f]}
            </button>
          ))}
        </div>
        <div className="cat-rows">
          {!catalog && <p className="muted small pad">Loading…</p>}
          {catalog && !shown.length && <p className="muted small pad">{q ? "No skill matches." : "No skills here yet."}</p>}
          {shown.map((s) => (
            <button key={keyOf(s)} className={`skill-row${current && keyOf(current) === keyOf(s) ? " active" : ""}`} onClick={() => setSelected(s)}>
              <span className="skill-top">
                <span className="mono">{s.name}</span>
                <span className={`tag scope-${s.scope}`}>{SCOPE_TAG[s.scope]}</span>
              </span>
              <span className="skill-desc">{s.description || "No “when to use” yet"}</span>
              <span className="skill-use">{roster ? usageLine(skillUsage(roster.resolved, s.name), nameOf) : ""}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="editor">
        {selected === "new" ? (
          <SkillEditor key={`new:${prefill?.name ?? ""}`} prefill={prefill ?? undefined} onDone={(s) => setSelected(s)} onCopy={startNew} onRefine={(doc, scope) => setBuilder({ seed: skillDraftFrom(doc), scope })} />
        ) : current ? (
          <SkillEditor key={keyOf(current) + current.path} skill={current} onDone={(s) => setSelected(s)} onCopy={startNew} onRefine={(doc, scope) => setBuilder({ seed: skillDraftFrom(doc), scope })} />
        ) : (
          <div className="muted empty">Pick a skill, or create one. Skills are instructions Claude loads when a task matches their “when to use”.</div>
        )}
      </div>
    </div>
  );
}

function SkillEditor({ skill, prefill, onDone, onCopy, onRefine }: { skill?: SkillInfo; prefill?: SkillDoc; onDone: (s: Selection) => void; onCopy: (doc: SkillDoc) => void; onRefine: (doc: SkillDoc, scope: "user" | "project") => void }) {
  const roster = useStore((s) => s.roster);
  const catalog = useStore((s) => s.catalog);
  const home = useStore((s) => s.home);
  const ret = useStore((s) => s.directoryReturn);
  const set = useStore((s) => s.set);
  const notify = useStore((s) => s.notify);
  const isNew = !skill;
  const readOnly = skill?.scope === "plugin";
  const [doc, setDoc] = useState<SkillDoc>(() =>
    skill ? { name: skill.name, description: skill.description, allowedTools: skill.allowedTools, body: skill.body, extra: skill.extra } : (prefill ?? { name: "", description: "", allowedTools: [], body: "", extra: {} }),
  );
  const [scope, setScope] = useState<"user" | "project">(skill?.scope === "project" ? "project" : "user");
  const [tab, setTab] = useState<"edit" | "md">("edit");
  const [busy, setBusy] = useState(false);
  const update = (p: Partial<SkillDoc>) => setDoc((d) => ({ ...d, ...p }));
  const hasProject = !!catalog?.project;
  const nameOk = SKILL_NAME_RE.test(doc.name);
  const usage = roster ? skillUsage(roster.resolved, skill?.name ?? doc.name) : { agents: [] };
  const attachable = roster ? Object.values(roster.resolved).filter((r) => !r.abstract && !usage.agents.some((a) => a.id === r.id)) : [];

  const toolGroups: PickerGroup[] = useMemo(
    () => [
      { name: "Built-in", items: KNOWN_TOOLS.map((v) => ({ value: v, label: v })) },
      ...(catalog?.scripts.length ? [{ name: "Scripts", items: catalog.scripts.map((t) => ({ value: `mcp__plugin_claude-office_office__${t.name}`, label: t.name })) }] : []),
    ],
    [catalog],
  );

  const save = async (attachBack = false) => {
    setBusy(true);
    try {
      const from = skill && skill.scope !== "plugin" ? { scope: skill.scope as "user" | "project", name: skill.name } : undefined;
      await api(`skills/${scope}/${doc.name}${projectQuery()}`, { method: "PUT", body: { doc, from } });
      await loadCatalog();
      notify(`Saved ${doc.name}.`);
      if (attachBack && ret) {
        set({ pendingAttach: { kind: "skills", value: doc.name }, directoryReturn: null, directorySection: "roster" });
        return;
      }
      onDone({ scope, name: doc.name });
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!skill || !confirm(`Delete the skill ${skill.name}? Its folder and files are removed.`)) return;
    try {
      await api(`skills/${skill.scope}/${skill.name}${projectQuery()}`, { method: "DELETE" });
      await loadCatalog();
      onDone(null);
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };
  const attachFile = async () => {
    if (!skill) return;
    try {
      const { path } = await api<{ path: string | null }>("pick-file", { body: { title: `Attach a file to ${skill.name}` } });
      if (!path) return;
      await api(`skills/${skill.scope}/${skill.name}/files${projectQuery()}`, { body: { source: path } });
      await loadCatalog();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };
  const copyToMine = () => onCopy({ name: `${skill!.name}-copy`, description: skill!.description, allowedTools: skill!.allowedTools, body: skill!.body, extra: skill!.extra });

  return (
    <div className="agent-editor">
      <div className="ae-head">
        <div className="ae-title">
          <h3 className="mono">{doc.name || "New skill"}</h3>
          <div className="chain" title={skill?.path}>{skill ? shortPath(skill.path, home) : scope === "user" ? "~/.claude/skills/…/SKILL.md" : ".claude/skills/…/SKILL.md in the project"}</div>
        </div>
        <div className="ae-tabs" role="tablist">
          <button role="tab" aria-selected={tab === "edit"} className={tab === "edit" ? "on" : ""} onClick={() => setTab("edit")}>
            Edit
          </button>
          <button role="tab" aria-selected={tab === "md"} className={tab === "md" ? "on" : ""} onClick={() => setTab("md")}>
            Preview SKILL.md
          </button>
        </div>
      </div>
      <div className="ae-body">
        {readOnly && (
          <div className="notice">
            From the {skill!.plugin} plugin, so it's read-only here.
            <button className="btn" onClick={copyToMine} title="Start a skill of your own from this one">
              Copy to Mine
            </button>
          </div>
        )}
        {tab === "md" ? (
          <pre className="preview md">{renderSkill(doc)}</pre>
        ) : (
          <fieldset className="form" disabled={readOnly}>
            {isNew && (
              <label>
                Name <span className="muted">lowercase letters, digits and dashes; also the folder name</span>
                <input className="mono" value={doc.name} onChange={(e) => update({ name: e.target.value.toLowerCase() })} placeholder="postgres-migrations" autoFocus />
              </label>
            )}
            <label>
              <span>
                When to use <span className="muted">Claude reads this to decide whether to load the skill.</span>
              </span>
              <textarea className="plain" rows={2} value={doc.description} onChange={(e) => update({ description: e.target.value })} placeholder="Use when writing or reviewing a Postgres migration…" />
            </label>
            <label>
              Instructions
              <textarea className="prompt" rows={10} value={doc.body} onChange={(e) => update({ body: e.target.value })} placeholder={"# Postgres migrations\n1. Write the up and down migration together.\n2. …"} />
            </label>
            <div className="row2 top">
              <div className="ae-section">
                <span className="lbl">Files and scripts</span>
                <div className="file-list">
                  {(skill?.files ?? []).map((f) => (
                    <div key={f} className="file-row mono">
                      {f}
                    </div>
                  ))}
                  {!skill?.files.length && <div className="file-row muted">No files yet</div>}
                  {!readOnly && (
                    <button type="button" className="link-btn file-add" onClick={attachFile} disabled={!skill} title={skill ? "Copy a file into the skill's folder" : "Save the skill first"}>
                      + Attach file
                    </button>
                  )}
                </div>
              </div>
              <div className="ae-section">
                <CapabilityRow
                  label="Allowed tools while loaded"
                  stacked
                  chips={doc.allowedTools.map((name) => ({ name, state: "own" as const }))}
                  nameOf={(x) => x}
                  format={toolLabel}
                  onToggleInherited={() => {}}
                  onRemoveOwn={(v) => update({ allowedTools: doc.allowedTools.filter((x) => x !== v) })}
                  addLabel="+ Add"
                  picker={{
                    groups: toolGroups,
                    isOn: (v) => doc.allowedTools.includes(v),
                    onToggle: (v, on) => update({ allowedTools: on ? [...doc.allowedTools.filter((x) => x !== v), v] : doc.allowedTools.filter((x) => x !== v) }),
                    custom: (v) => (/^[A-Za-z_][\w.\-:*]*(\(.*\))?$/.test(v) ? null : "Not a valid tool name"),
                    empty: "No tools to show.",
                  }}
                />
                <div className="source-row">
                  <span className="lbl">Source</span>
                  <div className="seg-control" role="radiogroup" aria-label="Source">
                    <button type="button" role="radio" aria-checked={scope === "user"} className={scope === "user" ? "on" : ""} onClick={() => setScope("user")}>
                      Mine
                    </button>
                    <button type="button" role="radio" aria-checked={scope === "project"} className={scope === "project" ? "on" : ""} disabled={!hasProject} title={hasProject ? "Saved in the project, to commit for the team" : "Open a floor to save skills in its project"} onClick={() => setScope("project")}>
                      This project
                    </button>
                  </div>
                </div>
              </div>
            </div>
            {skill && (
              <div className="ae-section">
                <span className="lbl">Used by</span>
                <div className="cap-chips">
                  {usage.agents.map((a) => (
                    <span key={a.id} className="agent-chip">
                      <i style={{ background: a.avatar.shirt }} />
                      {a.displayName}
                    </span>
                  ))}
                  {!usage.agents.length && <span className="muted small">No agent uses it yet.</span>}
                  {attachable.length > 0 && (
                    <select className="attach-select" value="" aria-label="Attach to agent" onChange={(e) => e.target.value && attachToAgent(e.target.value, "skills", skill.name)}>
                      <option value="">+ Attach to agent</option>
                      {attachable.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.displayName}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            )}
          </fieldset>
        )}
      </div>
      {!readOnly && (
        <div className="ae-foot">
          <button className="btn primary" disabled={busy || !nameOk || !doc.description.trim()} onClick={() => save()}>
            {isNew ? "Create skill" : "Save"}
          </button>
          {isNew && ret?.kind === "skills" && (
            <button className="btn" disabled={busy || !nameOk || !doc.description.trim()} onClick={() => save(true)}>
              Create and attach to {ret.agentName}
            </button>
          )}
          <button className="btn" disabled={!doc.name || !doc.description.trim()} onClick={() => onRefine(doc, scope)} title="Describe what to change; Claude drafts it and you review each change">
            Refine with AI
          </button>
          {skill && (
            <button className="btn danger" onClick={remove}>
              Delete
            </button>
          )}
          {isNew && ret?.kind === "skills" && (
            <button className="btn ghost" onClick={() => set({ directoryReturn: null, directorySection: "roster" })}>
              Cancel
            </button>
          )}
          {ret?.kind === "skills" && <span className="ae-status">Opened from {ret.agentName} › + Add skill</span>}
        </div>
      )}
    </div>
  );
}
