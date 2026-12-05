// Directory › Roster: the inheritance tree of agent templates and the agent editor (model, effort,
// capability chips, look and behaviour), plus the sync and export dialogs.
import { useEffect, useMemo, useRef, useState } from "react";
import { ACCESSORIES, CLAUDE_COLORS, COLOR_HEX, type AgentTemplate, type ResolvedAgent } from "@claude-office/shared";
import { api } from "../api.ts";
import { scriptToolId, scriptToolName } from "@claude-office/shared";
import { EFFORT_LEVELS, fieldSource, isAutoOfficeTool, inheritedList, listChips, MODEL_CHOICES, modelChoice, modelName, toolChips } from "../capabilities.ts";
import { RISK_LEVEL } from "../catalogView.ts";
import { useLayout, useStore, type RosterData } from "../store.ts";
import { AgentBuilder } from "./Builder.tsx";
import { CapabilityRow, toolLabel, type PickerGroup } from "./Capabilities.tsx";

export const KNOWN_TOOLS = [
  "Read", "Grep", "Glob", "Edit", "Write", "NotebookEdit", "Bash", "PowerShell", "WebFetch", "WebSearch",
  "Skill", "Agent", "AskUserQuestion", "SendMessage", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet",
];
const PERMISSION_MODES = ["default", "acceptEdits", "auto", "dontAsk", "plan"];
const TOOL_NAME = /^[A-Za-z_][\w.\-:*]*(\(.*\))?$/;
const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const without = (arr: string[] | undefined, x: string) => (arr ?? []).filter((y) => y !== x);
const withItem = (arr: string[] | undefined, x: string) => [...without(arr, x), x];

/** Tree + editor. The selected agent lives in the store so the agent card can open one. */
export function RosterSection({ onDialog }: { onDialog: (d: "sync" | "export") => void }) {
  const roster = useStore((s) => s.roster);
  const selected = useStore((s) => s.rosterSelected);
  const set = useStore((s) => s.set);
  const [creating, setCreating] = useState<{ parent?: string; nonce: number } | null>(null);
  const [query, setQuery] = useState("");
  // The AI builder, for a new agent (no seed) or to refine one.
  const [builder, setBuilder] = useState<{ seed?: AgentTemplate } | null>(null);
  // A template just saved, until the roster broadcast brings it back.
  const saved = useRef(new Map<string, AgentTemplate>());
  useEffect(() => {
    const open = builder ? "roster" : null;
    const st = useStore.getState();
    if (open && st.builderOpen !== "roster") set({ builderOpen: "roster" });
    if (!open && st.builderOpen === "roster") set({ builderOpen: null });
  }, [builder, set]);
  useEffect(
    () => () => {
      if (useStore.getState().builderOpen === "roster") useStore.getState().set({ builderOpen: null });
    },
    [],
  );

  // The live office shows the edited agent's room, or the parent's while creating a child.
  const focusRole = creating ? (creating.parent ?? null) : selected;
  useEffect(() => {
    if (useStore.getState().rosterFocus !== focusRole) set({ rosterFocus: focusRole });
  }, [focusRole, set]);

  if (!roster) return null;
  const leave = () => !useStore.getState().rosterDirty || confirm("Discard unsaved changes to this agent?");
  const open = (id: string) => {
    if (id === selected && !creating) return;
    if (!leave()) return;
    setCreating(null);
    set({ rosterSelected: id, rosterDirty: false });
  };
  const create = (parent?: string) => {
    if (!leave()) return;
    setCreating({ parent, nonce: Date.now() });
    set({ rosterSelected: null, rosterDirty: false });
  };

  const openBuilder = (seed?: AgentTemplate) => {
    if (!seed && !leave()) return;
    setCreating(null);
    setBuilder({ seed });
  };
  if (builder) {
    return (
      <AgentBuilder
        seed={builder.seed}
        onClose={() => setBuilder(null)}
        onSaved={(id) => set({ rosterSelected: id })}
        onFromTemplate={(parent) => (setBuilder(null), create(parent))}
        onBlank={() => (setBuilder(null), set({ rosterDirty: false }), setCreating({ nonce: Date.now() }), set({ rosterSelected: null }))}
        onSync={() => onDialog("sync")}
      />
    );
  }

  const current = selected ? (roster.templates.find((t) => t.id === selected) ?? saved.current.get(selected)) : undefined;
  const initial: AgentTemplate | undefined = creating
    ? { id: "", displayName: "", extends: creating.parent, description: "", ...(creating.parent ? {} : { kind: "worker", tools: { add: ["Read", "Grep", "Glob"] } }) }
    : current;

  return (
    <div className="roster-split">
      <div className="tree">
        <div className="tree-actions">
          <input className="tree-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search agents" aria-label="Search agents" />
          <button className="btn primary" onClick={() => openBuilder()} title="Describe it, start from a template, or start blank">
            New agent
          </button>
        </div>
        <Tree roster={roster} selected={creating ? null : selected} query={query} onSelect={open} />
      </div>
      <div className="editor">
        {initial ? (
          <AgentEditor
            // Re-open the editor when the saved template changes (after a save, or an attach from Skills or Tools).
            key={creating ? `new:${creating.parent ?? ""}:${creating.nonce}` : `edit:${initial.id}:${hash(JSON.stringify(initial))}`}
            initial={initial}
            isNew={!!creating}
            roster={roster}
            onSaved={(t) => {
              saved.current.set(t.id, t);
              setCreating(null);
              set({ rosterSelected: t.id, rosterDirty: false });
            }}
            onCreateChild={(id) => create(id)}
            onDeleted={() => set({ rosterSelected: null, rosterDirty: false })}
            onSync={() => onDialog("sync")}
            onRefine={(t) => openBuilder(t)}
          />
        ) : (
          <div className="muted empty">Pick an agent on the left, or create a new one. Built-in agents are read-only; customize them or create a child that extends them.</div>
        )}
      </div>
    </div>
  );
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

function Tree({ roster, selected, query, onSelect }: { roster: RosterData; selected: string | null; query: string; onSelect: (id: string) => void }) {
  const ids = new Set(roster.templates.map((t) => t.id));
  const children = new Map<string, AgentTemplate[]>();
  const roots: AgentTemplate[] = [];
  for (const t of roster.templates) {
    if (t.extends && ids.has(t.extends)) children.set(t.extends, [...(children.get(t.extends) ?? []), t]);
    else roots.push(t);
  }
  const sortT = (a: AgentTemplate, b: AgentTemplate) => Number(!!b.abstract) - Number(!!a.abstract) || a.displayName.localeCompare(b.displayName);
  const builtIn = new Set(roster.builtInIds);
  const q = query.trim().toLowerCase();
  const row = (t: AgentTemplate, depth: number) => {
    const r = roster.resolved[t.id];
    const errs = roster.errors[t.id];
    const missingParent = !!t.extends && !ids.has(t.extends);
    const color = r?.avatar.shirt ?? (t.color ? COLOR_HEX[t.color] : "#64748b");
    return (
      <button key={t.id} className={`tree-row${selected === t.id ? " active" : ""}${errs ? " has-error" : ""}`} style={{ paddingLeft: 10 + depth * 16 }} onClick={() => onSelect(t.id)}>
        <i className="swatch" style={{ background: color }} />
        <span className="tname">{t.displayName}</span>
        {t.abstract && <span className="tag">base</span>}
        {t.builtIn && <span className="tag">built-in</span>}
        {!t.builtIn && builtIn.has(t.id) && <span className="tag custom">customized</span>}
        {missingParent ? (
          <span className="tag err">! extends missing</span>
        ) : (
          errs && (
            <span className="tag err" title={errs.join("\n")}>
              !
            </span>
          )
        )}
        <ModelTag templates={roster.templates} id={t.id} />
      </button>
    );
  };
  if (q) {
    const hits = roster.templates.filter((t) => t.displayName.toLowerCase().includes(q) || t.id.includes(q)).sort(sortT);
    return <div className="tree-list">{hits.length ? hits.map((t) => row(t, 0)) : <p className="muted small tree-none">No agent matches.</p>}</div>;
  }
  const render = (t: AgentTemplate, depth: number): React.ReactNode => (
    <div key={t.id}>
      {row(t, depth)}
      {(children.get(t.id) ?? []).sort(sortT).map((c) => render(c, depth + 1))}
    </div>
  );
  return <div className="tree-list">{roots.sort(sortT).map((t) => render(t, 0))}</div>;
}

/** "opus" in the model's color when the agent sets it; "↑ sonnet", muted, when inherited. */
function ModelTag({ templates, id }: { templates: AgentTemplate[]; id: string }) {
  const src = fieldSource(templates, id, "model");
  if (!src || src.value === "inherit") return null;
  const own = src.from.id === id;
  const choice = modelChoice(src.value);
  return (
    <span className={`model-tag${own ? "" : " inherited"}`} style={own ? { color: choice?.tag } : undefined} title={own ? "Model set here" : `Model inherited from ${src.from.displayName}`}>
      {own ? "" : "↑ "}
      {src.value}
    </span>
  );
}

function AgentEditor(props: {
  initial: AgentTemplate;
  isNew: boolean;
  roster: RosterData;
  onSaved: (t: AgentTemplate) => void;
  onCreateChild: (id: string) => void;
  onDeleted: () => void;
  onSync: () => void;
  /** Open the AI builder on this agent (with any unsaved edits). */
  onRefine: (t: AgentTemplate) => void;
}) {
  const { roster, isNew } = props;
  const notify = useStore((s) => s.notify);
  const set = useStore((s) => s.set);
  const catalog = useStore((s) => s.catalog);
  const mcp = useStore((s) => s.mcp);
  const mcpStatus = useStore((s) => s.mcpStatus);
  const pendingAttach = useStore((s) => s.pendingAttach);
  const layout = useLayout();
  const [t, setT] = useState<AgentTemplate>(props.initial);
  const [baseline, setBaseline] = useState(() => JSON.stringify(clean(props.initial)));
  const [tab, setTab] = useState<"form" | "md">("form");
  const [preview, setPreview] = useState<{ errors: string[]; markdown: string | null; resolved: ResolvedAgent | null } | null>(null);
  const [openRow, setOpenRow] = useState<"look" | "behaviour" | null>(null);
  const [showInherited, setShowInherited] = useState(false);
  const readOnly = !!t.builtIn;
  const overridesBuiltIn = !t.builtIn && roster.builtInIds.includes(t.id);

  const update = (patch: Partial<AgentTemplate>) => setT((x) => ({ ...x, ...patch }));
  const id = isNew ? slug(t.id || t.displayName) : t.id;
  const candidate = useMemo(() => clean({ ...t, id }), [t, id]);
  const dirty = !readOnly && JSON.stringify(candidate) !== baseline;

  useEffect(() => {
    set({ rosterDirty: dirty });
  }, [dirty, set]);
  useEffect(() => () => set({ rosterDirty: false }), [set]);

  useEffect(() => {
    if (!id) return setPreview(null);
    const h = setTimeout(() => {
      api("roster/preview", { body: { template: candidate } })
        .then(setPreview)
        .catch((e) => setPreview({ errors: [e.message], markdown: null, resolved: null }));
    }, 300);
    return () => clearTimeout(h);
  }, [candidate, id]);

  const parent = t.extends ? roster.resolved[t.extends] : undefined;
  const nameOf = (tid: string) => roster.templates.find((x) => x.id === tid)?.displayName ?? tid;
  const resolved = preview?.resolved ?? undefined;

  // ---------------------------------------------------------------- model and effort
  const inheritedModel = fieldSource(roster.templates, t.extends, "model");
  const inheritedEffort = fieldSource(roster.templates, t.extends, "effort");
  const model = !t.model || t.model === "inherit" ? "" : t.model;
  const customModel = model && !modelChoice(model) ? model : null;

  // ---------------------------------------------------------------- capabilities
  const tools = toolChips(t, parent);
  const parentList = parent && parent.tools !== "all" ? parent.tools : [];
  const add = t.tools?.add ?? [];
  const remove = t.tools?.remove ?? [];
  const setTools = (a: string[], r: string[]) => update({ tools: { add: a, remove: r } });
  const toolOn = (v: string) =>
    tools.mode === "list" ? (parentList.includes(v) || add.includes(v)) && !remove.includes(v) : !remove.includes(v) && !(parent?.disallowedTools ?? []).includes(v);
  const toggleTool = (v: string, on: boolean) => {
    if (tools.mode === "all") return setTools(add, on ? without(remove, v) : withItem(remove, v));
    if (parentList.includes(v)) return setTools(add, on ? without(remove, v) : withItem(remove, v));
    setTools(on ? withItem(add, v) : without(add, v), without(remove, v));
  };
  const knownTools = useMemo(() => {
    const all = new Set<string>();
    for (const x of roster.templates) for (const tool of [...(x.tools?.add ?? []), ...(x.tools?.remove ?? [])]) all.add(tool);
    for (const r of Object.values(roster.resolved)) if (r.tools !== "all") r.tools.forEach((tool) => all.add(tool));
    return [...all].filter((x) => !isAutoOfficeTool(x));
  }, [roster]);
  const toolGroups: PickerGroup[] = useMemo(() => {
    const byServer = new Map<string, string[]>();
    const mcpLevel = new Map<string, "allowed" | "asks" | "blocked">();
    for (const s of mcp?.servers ?? []) {
      if (s.scope === "plugin") continue;
      for (const t of mcpStatus[`${s.scope}:${s.name}`]?.tools ?? []) {
        const id = `mcp__${s.name}__${t.name}`;
        byServer.set(s.name, [...new Set([...(byServer.get(s.name) ?? []), id])]);
        const lv = s.levels[t.name];
        mcpLevel.set(id, lv === "hidden" ? "blocked" : lv === "allowed" ? "allowed" : "asks");
      }
    }
    for (const tool of knownTools) {
      const m = /^mcp__(.+?)__/.exec(tool);
      if (m && !scriptToolName(tool)) byServer.set(m[1], [...new Set([...(byServer.get(m[1]) ?? []), tool])]);
    }
    const others = knownTools.filter((x) => !x.startsWith("mcp__") && !KNOWN_TOOLS.includes(x));
    const levels = new Map((catalog?.builtIn ?? []).map((t) => [t.name, t.level]));
    const scripts = new Map((catalog?.scripts ?? []).map((t) => [scriptToolId(t.name), t]));
    for (const tool of knownTools) if (scriptToolName(tool) && !scripts.has(tool)) scripts.set(tool, undefined as never);
    return [
      { name: "Built-in", items: KNOWN_TOOLS.map((v) => ({ value: v, label: v, level: levels.get(v) })) },
      ...(scripts.size ? [{ name: "Scripts", items: [...scripts].map(([v, t]) => ({ value: v, label: toolLabel(v), level: t ? RISK_LEVEL[t.risk] : undefined })) }] : []),
      ...[...byServer].sort().map(([server, list]) => ({ name: `MCP · ${server}`, items: list.sort().map((v) => ({ value: v, label: toolLabel(v), level: mcpLevel.get(v) })) })),
      ...(others.length ? [{ name: "Other", items: others.map((v) => ({ value: v, label: v })) }] : []),
    ];
  }, [knownTools, catalog, mcp, mcpStatus]);
  const scriptLevel = (tool: string) => {
    const name = scriptToolName(tool);
    const t = name ? catalog?.scripts.find((x) => x.name === name) : undefined;
    return t ? RISK_LEVEL[t.risk] : undefined;
  };
  const goAdd = (kind: "tools" | "skills") => set({ directoryReturn: { agentName: t.displayName || "this agent", kind }, directorySection: kind });

  // A tool or skill added in the Directory with "Add and attach" lands on this draft.
  useEffect(() => {
    if (!pendingAttach) return;
    set({ pendingAttach: null });
    if (pendingAttach.kind === "skills") setT((x) => ({ ...x, skills: [...(x.skills ?? []).filter((v) => v !== pendingAttach.value), pendingAttach.value], removeSkills: (x.removeSkills ?? []).filter((v) => v !== pendingAttach.value) }));
    else setT((x) => ({ ...x, tools: { add: [...(x.tools?.add ?? []).filter((v) => v !== pendingAttach.value), pendingAttach.value], remove: (x.tools?.remove ?? []).filter((v) => v !== pendingAttach.value) } }));
  }, [pendingAttach, set]);

  const listRow = (kind: "skills" | "mcp") => {
    const ownKey = kind === "skills" ? "skills" : "mcpServers";
    const removeKey = kind === "skills" ? "removeSkills" : "removeMcpServers";
    const inherited = inheritedList(parent, kind);
    const own = t[ownKey];
    const removed = t[removeKey];
    const sources = kind === "skills" ? (parent?.skillSources ?? {}) : (parent?.mcpSources ?? {});
    const toggle = (v: string, on: boolean) => {
      if (inherited.includes(v)) update({ [removeKey]: on ? without(removed, v) : withItem(removed, v) });
      else update({ [ownKey]: on ? withItem(own, v) : without(own, v) });
    };
    const known = new Set<string>();
    for (const x of roster.templates) for (const v of [...(x[ownKey] ?? []), ...(x[removeKey] ?? [])]) known.add(v);
    const catalogSkills = kind === "skills" ? (catalog?.skills ?? []) : [];
    const scopeName = { user: "Mine", project: "This project", plugin: "Plugins" } as const;
    const skillGroups: PickerGroup[] = (["user", "project", "plugin"] as const)
      .map((sc) => ({ name: scopeName[sc], items: catalogSkills.filter((x) => x.scope === sc).map((x) => ({ value: x.name, label: x.name })) }))
      .filter((g) => g.items.length);
    const inCatalog = new Set(catalogSkills.map((x) => x.name));
    const rest = [...known].filter((v) => !inCatalog.has(v)).sort();
    return (
      <CapabilityRow
        label={kind === "skills" ? "Skills" : "MCP"}
        chips={listChips(own, removed, inherited, sources)}
        nameOf={nameOf}
        onToggleInherited={(v, crossOut) => toggle(v, !crossOut)}
        onRemoveOwn={(v) => toggle(v, false)}
        addLabel={kind === "skills" ? "+ Add skill" : "+ Add MCP server"}
        picker={{
          groups: [...skillGroups, ...(rest.length ? [{ name: "Used by your agents", items: rest.map((v) => ({ value: v, label: v })) }] : [])],
          isOn: (v) => (inherited.includes(v) ? !removed?.includes(v) : !!own?.includes(v)),
          onToggle: toggle,
          custom: (v) => (SKILL_NAME.test(v) ? null : "Use lowercase letters, digits and dashes"),
          empty: kind === "skills" ? "Type a skill's name to add it." : "Type an MCP server's name (as in .mcp.json) to add it.",
          footer: kind === "skills" ? { label: "+ Add new skill in Directory…", onClick: () => goAdd("skills") } : undefined,
        }}
      />
    );
  };

  // ---------------------------------------------------------------- actions
  const save = async () => {
    try {
      const res = await api<{ errors: string[] }>(`roster/${id}`, { method: "PUT", body: { template: candidate } });
      notify(res.errors.length ? `Saved with problems: ${res.errors[0]}` : `Saved ${candidate.displayName}. Sync to use it in Claude Code.`, res.errors.length ? "error" : "info");
      setBaseline(JSON.stringify(candidate));
      props.onSaved(candidate);
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };
  const remove_ = async () => {
    if (!confirm(overridesBuiltIn ? `Reset ${t.displayName} to the built-in version?` : `Delete ${t.displayName}?`)) return;
    await api(`roster/${t.id}`, { method: "DELETE" }).catch((e) => notify(e.message, "error"));
    props.onDeleted();
  };
  const customize = () => {
    const { builtIn: _b, ...copy } = t;
    setT(copy);
  };

  const descendants = useMemo(() => {
    const out = new Set<string>([t.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const x of roster.templates) if (x.extends && out.has(x.extends) && !out.has(x.id)) (out.add(x.id), (grew = true));
    }
    return out;
  }, [roster.templates, t.id]);

  // ---------------------------------------------------------------- summaries
  const accessory = t.avatar?.accessory ?? resolved?.avatar.accessory ?? parent?.avatar.accessory ?? "none";
  const roomId = t.room ?? resolved?.room ?? parent?.room;
  const roomName = layout?.rooms.find((r) => r.id === roomId)?.name.replace(/\s+·\s+.*$/, "") ?? "Hot desks";
  const shirt = t.avatar?.shirt ?? resolved?.avatar.shirt ?? (t.color ? COLOR_HEX[t.color] : (parent?.avatar.shirt ?? "#64748b"));
  const perm = t.permissionMode ?? resolved?.permissionMode ?? parent?.permissionMode ?? "default";
  const turns = t.maxTurns ?? resolved?.maxTurns ?? parent?.maxTurns;
  const worktree = (t.isolation ?? resolved?.isolation ?? parent?.isolation) === "worktree";
  const background = t.background ?? resolved?.background ?? parent?.background;
  const memory = t.memory ?? resolved?.memory ?? parent?.memory;
  const behaviour = [perm, turns ? `${turns} turns` : "no turn limit", worktree ? "worktree" : "same checkout", background ? "background" : null, memory ? `${memory} memory` : null, t.abstract ? "base template" : null]
    .filter(Boolean)
    .join(" · ");
  const inheritedPrompt = parent?.prompt ?? "";
  const status = readOnly ? "Built-in · read-only" : dirty ? "Unsaved changes" : isNew ? "" : "Saved";

  return (
    <div className="agent-editor">
      <div className="ae-head">
        <div className="ae-title">
          <h3>{isNew ? t.displayName || "New agent" : t.displayName}</h3>
          <div className="chain">{(preview?.resolved?.chain ?? [...(t.extends ? [t.extends] : []), id || "…"]).join(" › ")}</div>
        </div>
        <div className="ae-tabs" role="tablist">
          <button role="tab" aria-selected={tab === "form"} className={tab === "form" ? "on" : ""} onClick={() => setTab("form")}>
            Settings
          </button>
          <button role="tab" aria-selected={tab === "md"} className={tab === "md" ? "on" : ""} onClick={() => setTab("md")}>
            Compiled .md
          </button>
        </div>
      </div>

      <div className="ae-body">
        {readOnly && (
          <div className="notice">
            Built-in agent from the plugin (<code>claude-office:{t.id}</code>).
            <button className="btn" onClick={customize}>
              Customize
            </button>
            <button className="btn" onClick={() => props.onCreateChild(t.id)}>
              Create child
            </button>
          </div>
        )}
        {preview?.errors.length ? (
          <ul className="errors">
            {preview.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        ) : null}

        {tab === "md" ? (
          <pre className="preview md">{preview?.markdown ?? (preview?.resolved?.abstract ? "Base templates are not exported; their children are." : "Fix the problems above to see the file.")}</pre>
        ) : (
          <fieldset disabled={readOnly} className="form">
            {/* Identity */}
            <div className="row2">
              <label>
                Display name
                <input value={t.displayName} onChange={(e) => update({ displayName: e.target.value })} placeholder="Data Engineer" />
              </label>
              <label>
                Extends
                <select value={t.extends ?? ""} onChange={(e) => update({ extends: e.target.value || undefined })}>
                  <option value="">(nothing)</option>
                  {roster.templates
                    .filter((x) => !descendants.has(x.id) || isNew)
                    .filter((x) => x.id !== id)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.displayName} ({x.id})
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <label>
              <span>
                Description <span className="muted">Claude reads this to decide when to delegate.</span>
              </span>
              <textarea className="plain" rows={2} value={t.description ?? ""} onChange={(e) => update({ description: e.target.value })} placeholder={parent?.description ?? "Use for …"} />
            </label>

            {/* Model */}
            <div className="ae-section">
              <div className="ae-section-head">
                <span className="ae-h">Model</span>
                <span className="muted">{inheritedModel ? `Inherit uses ${inheritedModel.from.displayName}'s choice, or the floor's default.` : "Inherit uses the floor's model."}</span>
              </div>
              <div className="model-cards" role="radiogroup" aria-label="Model">
                <ModelCard
                  on={!model}
                  name="Inherit"
                  hint={inheritedModel ? `${modelName(inheritedModel.value)} from ${inheritedModel.from.displayName}` : "The floor's model"}
                  mono
                  onPick={() => update({ model: undefined })}
                />
                {MODEL_CHOICES.map((m) => (
                  <ModelCard key={m.id} on={model === m.id} name={m.name} hint={m.hint} dot={m.dot} onPick={() => update({ model: m.id })} />
                ))}
                {customModel && <ModelCard on name={customModel} hint="Set by hand in the template" mono onPick={() => {}} />}
              </div>
              <div className="effort">
                <span className="lbl">Effort</span>
                <div className="seg-control" role="radiogroup" aria-label="Effort">
                  {["", ...EFFORT_LEVELS].map((e) => (
                    <button
                      key={e || "inherit"}
                      type="button"
                      role="radio"
                      aria-checked={(t.effort ?? "") === e}
                      className={(t.effort ?? "") === e ? "on" : ""}
                      title={!e && inheritedEffort ? `${inheritedEffort.value}, from ${inheritedEffort.from.displayName}` : undefined}
                      onClick={() => update({ effort: e || undefined })}
                    >
                      {e || "inherit"}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Capabilities */}
            <div className="ae-section">
              <div className="ae-section-head">
                <span className="ae-h">Capabilities</span>
                <span className="muted">Blue chips are inherited. Click one to cross it out for this agent.</span>
              </div>
              {listRow("skills")}
              <CapabilityRow
                label="Tools"
                chips={tools.chips}
                nameOf={nameOf}
                format={toolLabel}
                levelOf={scriptLevel}
                onToggleInherited={(v, crossOut) => toggleTool(v, !crossOut)}
                onRemoveOwn={(v) => toggleTool(v, false)}
                addLabel={tools.mode === "all" ? "+ Block a tool" : "+ Add tool"}
                picker={{
                  groups: toolGroups,
                  isOn: toolOn,
                  onToggle: toggleTool,
                  custom: (v) => (TOOL_NAME.test(v) ? null : "Not a valid tool name"),
                  empty: "No tools to show.",
                  footer: { label: "+ Add new tool in Directory…", onClick: () => goAdd("tools") },
                }}
                extra={
                  !parentList.length && (
                    <button
                      type="button"
                      className="link-btn cap-mode"
                      title={tools.mode === "all" ? "Give this agent only the tools you list" : "Let this agent use every tool except blocked ones"}
                      onClick={() => setTools(tools.mode === "all" ? ["Read", "Grep", "Glob"] : [], tools.mode === "all" ? [] : remove)}
                    >
                      {tools.mode === "all" ? "Only listed tools…" : "Allow all tools"}
                    </button>
                  )
                }
              />
              {listRow("mcp")}
              <p className="muted small">The office's own status and ask_em tools are added automatically.</p>
            </div>

            {/* Look and seat */}
            <FoldRow
              title="Look and seat"
              open={openRow === "look"}
              onToggle={() => setOpenRow(openRow === "look" ? null : "look")}
              summary={
                <>
                  <i className="look-swatch" style={{ background: shirt }} />
                  <span>
                    {accessory === "none" ? "no accessory" : accessory} · {roomName}
                  </span>
                </>
              }
            >
              <div className="look">
                <span className="lbl">Color</span>
                <div className="swatches">
                  {CLAUDE_COLORS.map((c) => (
                    <button key={c} type="button" title={c} aria-label={c} className={`sw${t.color === c ? " on" : ""}`} style={{ background: COLOR_HEX[c] }} onClick={() => update({ color: t.color === c ? undefined : c })} />
                  ))}
                </div>
                <label className="inline">
                  Shirt <input type="color" value={shirt} onChange={(e) => update({ avatar: { ...t.avatar, shirt: e.target.value } })} />
                </label>
                <label className="inline">
                  Accessory
                  <select value={t.avatar?.accessory ?? ""} onChange={(e) => update({ avatar: { ...t.avatar, accessory: (e.target.value || undefined) as never } })}>
                    <option value="">(inherit)</option>
                    {ACCESSORIES.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="row2">
                <label>
                  Room
                  <select value={t.room ?? ""} onChange={(e) => update({ room: e.target.value || undefined })}>
                    <option value="">{parent?.room ? `(inherit: ${parent.room})` : "(hot desks)"}</option>
                    {layout?.rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Kind
                  <select value={t.kind ?? ""} onChange={(e) => update({ kind: (e.target.value || undefined) as AgentTemplate["kind"] })}>
                    <option value="">{parent ? `(inherit: ${parent.kind})` : "worker"}</option>
                    <option value="worker">worker</option>
                    <option value="reviewer">reviewer</option>
                    <option value="lead">lead</option>
                  </select>
                </label>
              </div>
            </FoldRow>

            {/* Behaviour */}
            <FoldRow title="Behaviour" open={openRow === "behaviour"} onToggle={() => setOpenRow(openRow === "behaviour" ? null : "behaviour")} summary={<span className="mono">{behaviour}</span>}>
              <div className="row3">
                <label>
                  Permission mode
                  <select value={t.permissionMode ?? ""} onChange={(e) => update({ permissionMode: e.target.value || undefined })}>
                    <option value="">(inherit)</option>
                    {PERMISSION_MODES.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Max turns
                  <input type="number" min={1} value={t.maxTurns ?? ""} placeholder={parent?.maxTurns ? String(parent.maxTurns) : "no limit"} onChange={(e) => update({ maxTurns: e.target.value ? Number(e.target.value) : undefined })} />
                </label>
                <label>
                  Memory
                  <select value={t.memory ?? ""} onChange={(e) => update({ memory: (e.target.value || undefined) as AgentTemplate["memory"] })}>
                    <option value="">(none)</option>
                    <option value="user">user</option>
                    <option value="project">project</option>
                    <option value="local">local</option>
                  </select>
                </label>
              </div>
              <div className="row3">
                <label className="check">
                  <input type="checkbox" checked={t.isolation === "worktree"} onChange={(e) => update({ isolation: e.target.checked ? "worktree" : undefined })} /> Own git worktree
                </label>
                <label>
                  Background
                  <select value={t.background === undefined ? "" : String(t.background)} onChange={(e) => update({ background: e.target.value === "" ? undefined : e.target.value === "true" })}>
                    <option value="">(default)</option>
                    <option value="true">yes</option>
                    <option value="false">no</option>
                  </select>
                </label>
                <label className="check">
                  <input type="checkbox" checked={!!t.abstract} onChange={(e) => update({ abstract: e.target.checked || undefined })} /> Base template (not exported)
                </label>
              </div>
              <label>
                Agent id
                <input value={isNew ? t.id : t.id} disabled={!isNew} onChange={(e) => update({ id: e.target.value })} placeholder={slug(t.displayName) || "data-engineer"} />
              </label>
            </FoldRow>

            {/* Instructions */}
            <div className="ae-section">
              <div className="ae-section-head">
                <span className="ae-h">Instructions</span>
                {inheritedPrompt && (
                  <button type="button" className="link-btn" onClick={() => setShowInherited(!showInherited)} aria-expanded={showInherited}>
                    {showInherited ? "▾" : "▸"} Inherited from {t.extends} ({inheritedPrompt.split("\n").length} lines)
                  </button>
                )}
              </div>
              {showInherited && <pre className="inherited-prompt">{inheritedPrompt}</pre>}
              <textarea className="prompt" rows={7} value={t.prompt ?? ""} onChange={(e) => update({ prompt: e.target.value })} placeholder="What this agent owns, how it works, what it must never do." aria-label="Instructions for this agent" />
            </div>
          </fieldset>
        )}
      </div>

      <div className="ae-foot">
        {!readOnly && (
          <button className="btn primary" onClick={save} disabled={!id || !t.displayName}>
            Save
          </button>
        )}
        {!readOnly && (
          <button className="btn" onClick={() => props.onRefine(candidate)} title="Describe what to change; Claude drafts it and you review each change">
            Refine with AI
          </button>
        )}
        {!isNew && (
          <button className="btn" onClick={() => props.onCreateChild(t.id)}>
            Create child
          </button>
        )}
        {!isNew && !t.builtIn && (
          <button className="btn danger" onClick={remove_}>
            {overridesBuiltIn ? "Reset to built-in" : "Delete"}
          </button>
        )}
        {status && <span className={`ae-status${dirty ? " dirty" : ""}`}>{status}</span>}
        {!readOnly && !dirty && !isNew && (
          <button className="link-btn" onClick={props.onSync}>
            Sync to Claude Code
          </button>
        )}
      </div>
    </div>
  );
}

function ModelCard({ on, name, hint, dot, mono, onPick }: { on: boolean; name: string; hint: string; dot?: string; mono?: boolean; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} className={`model-card${on ? " on" : ""}`} onClick={onPick}>
      <span className="mc-name">
        {dot && <i style={{ background: dot }} />}
        {name}
        {on && <span className="mc-check">✓</span>}
      </span>
      <span className={`mc-hint${mono ? " mono" : ""}`}>{hint}</span>
    </button>
  );
}

function FoldRow({ title, open, onToggle, summary, children }: { title: string; open: boolean; onToggle: () => void; summary: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={`fold${open ? " open" : ""}`}>
      <button type="button" className="fold-head" onClick={onToggle} aria-expanded={open}>
        <span className="ae-h">{title}</span>
        <span className="fold-summary">{summary}</span>
        <span className="fold-edit">{open ? "Done" : "Edit"}</span>
      </button>
      {open && <div className="fold-body">{children}</div>}
    </div>
  );
}

/** Drop empty strings, empty lists and empty objects so the YAML stays tidy. */
function clean(t: AgentTemplate): AgentTemplate {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t)) {
    if (v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) continue;
    if (k === "tools") {
      const tools = v as { add?: string[]; remove?: string[] };
      const c = { ...(tools.add?.length ? { add: tools.add } : {}), ...(tools.remove?.length ? { remove: tools.remove } : {}) };
      if (Object.keys(c).length) out.tools = c;
      continue;
    }
    if (k === "avatar") {
      const a = Object.fromEntries(Object.entries(v as object).filter(([, x]) => x));
      if (Object.keys(a).length) out.avatar = a;
      continue;
    }
    if (k === "builtIn") continue;
    out[k] = v;
  }
  return out as unknown as AgentTemplate;
}

export function SyncDialog({ onClose }: { onClose: () => void }) {
  const notify = useStore((s) => s.notify);
  const [target, setTarget] = useState<"user" | "project">("user");
  const [projectDir, setProjectDir] = useState("");
  const [includeBuiltIn, setIncludeBuiltIn] = useState(false);
  const [result, setResult] = useState<{ dir: string; written: string[]; unchanged: string[]; skipped: string[]; removed: string[] } | null>(null);
  const run = async () => {
    try {
      setResult(await api("roster/sync", { body: { target, projectDir: projectDir || undefined, includeBuiltIn } }));
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };
  return (
    <div className="dialog">
      <h3>Sync agents to Claude Code</h3>
      <p className="muted small">
        Writes one agent file per custom agent. Built-in agents already come with the plugin as <code>claude-office:*</code>. Files you wrote yourself are never overwritten.
      </p>
      <label>
        <input type="radio" checked={target === "user"} onChange={() => setTarget("user")} /> For me, in every project (<code>~/.claude/agents</code>)
      </label>
      <label>
        <input type="radio" checked={target === "project"} onChange={() => setTarget("project")} /> For one project, to commit for the team (<code>&lt;project&gt;/.claude/agents</code>)
      </label>
      {target === "project" && <input value={projectDir} onChange={(e) => setProjectDir(e.target.value)} placeholder="C:\\path\\to\\project" />}
      <label>
        <input type="checkbox" checked={includeBuiltIn} onChange={(e) => setIncludeBuiltIn(e.target.checked)} /> Also copy the built-in agents
      </label>
      {result && (
        <div className="result">
          <div>{result.dir}</div>
          <div>
            {result.written.length} written · {result.unchanged.length} unchanged · {result.removed.length} removed
            {result.skipped.length ? ` · ${result.skipped.length} skipped (not made by Claude Office)` : ""}
          </div>
          <div className="muted small">New agents are picked up by new Claude Code sessions. Check with /agents.</div>
        </div>
      )}
      <div className="te-actions">
        <button className="btn primary" onClick={run} disabled={target === "project" && !projectDir}>
          Sync
        </button>
        <button className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

export function ExportDialog({ onClose, roster }: { onClose: () => void; roster: RosterData }) {
  const notify = useStore((s) => s.notify);
  const [outDir, setOutDir] = useState("");
  const [name, setName] = useState("my-office-roster");
  const custom = roster.templates.filter((t) => !t.builtIn && !t.abstract).map((t) => t.id);
  const [ids, setIds] = useState<string[]>(custom);
  const [result, setResult] = useState<{ root: string; files: string[] } | null>(null);
  const run = async () => {
    try {
      setResult(await api("roster/export", { body: { outDir, name, ids } }));
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };
  return (
    <div className="dialog">
      <h3>Export agents as a plugin</h3>
      <p className="muted small">
        Creates a plugin and marketplace folder. Push it to GitHub and friends install it with <code>/plugin marketplace add owner/repo</code>.
      </p>
      <label>
        Plugin name
        <input value={name} onChange={(e) => setName(slug(e.target.value))} />
      </label>
      <label>
        Folder to create it in
        <input value={outDir} onChange={(e) => setOutDir(e.target.value)} placeholder="C:\\Users\\you\\projects" />
      </label>
      <div className="pick">
        {Object.values(roster.resolved)
          .filter((r) => !r.abstract)
          .map((r) => (
            <label key={r.id}>
              <input type="checkbox" checked={ids.includes(r.id)} onChange={(e) => setIds(e.target.checked ? [...ids, r.id] : ids.filter((x) => x !== r.id))} /> {r.displayName}
            </label>
          ))}
      </div>
      {result && (
        <div className="result">
          Created {result.root} ({result.files.length} files)
        </div>
      )}
      <div className="te-actions">
        <button className="btn primary" onClick={run} disabled={!outDir || !name || !ids.length}>
          Export
        </button>
        <button className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
