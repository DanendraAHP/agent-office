// The agent builder: an inheritance tree of agent templates, a form to edit one, a live preview of the
// compiled Claude Code agent file, and actions to sync agents into Claude Code or export them as a plugin.
import { useEffect, useMemo, useState } from "react";
import { ACCESSORIES, CLAUDE_COLORS, COLOR_HEX, type AgentTemplate, type ResolvedAgent } from "@claude-office/shared";
import { api } from "../api.ts";
import { useLayout, useStore, type RosterData } from "../store.ts";

const KNOWN_TOOLS = [
  "Read", "Grep", "Glob", "Edit", "Write", "NotebookEdit", "Bash", "PowerShell", "WebFetch", "WebSearch",
  "Skill", "Agent", "AskUserQuestion", "SendMessage", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet",
];
const MODELS = ["", "inherit", "sonnet", "opus", "haiku", "fable"];
const EFFORTS = ["", "low", "medium", "high", "xhigh", "max"];
const PERMISSION_MODES = ["", "default", "acceptEdits", "auto", "dontAsk", "plan"];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const csv = (v: string[] | undefined) => (v ?? []).join(", ");
const fromCsv = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export function Roster() {
  const roster = useStore((s) => s.roster);
  const set = useStore((s) => s.set);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<AgentTemplate | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [dialog, setDialog] = useState<"sync" | "export" | null>(null);

  if (!roster) return null;
  const open = (id: string) => {
    const t = roster.templates.find((x) => x.id === id);
    if (!t) return;
    setSelected(id);
    setIsNew(false);
    setDraft(structuredClone(t));
  };
  const create = (parent?: string) => {
    const base = parent ? roster.resolved[parent] : undefined;
    setSelected(null);
    setIsNew(true);
    setDraft({ id: "", displayName: "", extends: parent, description: "", ...(base ? {} : { kind: "worker", tools: { add: ["Read", "Grep", "Glob"] } }) });
  };

  return (
    <aside className="roster">
      <div className="roster-head">
        <h2>Roster</h2>
        <span className="muted small">Agents add up along "extends": tools, skills, MCP servers and instructions.</span>
        <button className="close" onClick={() => set({ panel: "none" })}>×</button>
      </div>
      <div className="roster-body">
        <div className="tree">
          <div className="tree-actions">
            <button className="btn primary" onClick={() => create()}>New agent</button>
            <button className="btn" onClick={() => setDialog("sync")}>Sync to Claude Code</button>
            <button className="btn" onClick={() => setDialog("export")}>Export plugin</button>
          </div>
          <Tree roster={roster} selected={selected} onSelect={open} />
        </div>
        <div className="editor">
          {draft ? (
            <TemplateEditor
              key={`${selected ?? "new"}-${isNew}-${draft.extends ?? ""}`}
              initial={draft}
              isNew={isNew}
              roster={roster}
              onSaved={(id) => open(id)}
              onCreateChild={(id) => create(id)}
              onDeleted={() => {
                setDraft(null);
                setSelected(null);
              }}
            />
          ) : (
            <div className="muted empty">
              Pick an agent on the left, or create a new one. Built-in agents are read-only; customize them or create a child that extends them.
            </div>
          )}
        </div>
      </div>
      {dialog === "sync" && <SyncDialog onClose={() => setDialog(null)} />}
      {dialog === "export" && <ExportDialog onClose={() => setDialog(null)} roster={roster} />}
    </aside>
  );
}

function Tree({ roster, selected, onSelect }: { roster: RosterData; selected: string | null; onSelect: (id: string) => void }) {
  const ids = new Set(roster.templates.map((t) => t.id));
  const children = new Map<string, AgentTemplate[]>();
  const roots: AgentTemplate[] = [];
  for (const t of roster.templates) {
    if (t.extends && ids.has(t.extends)) children.set(t.extends, [...(children.get(t.extends) ?? []), t]);
    else roots.push(t);
  }
  const sortT = (a: AgentTemplate, b: AgentTemplate) => Number(!!b.abstract) - Number(!!a.abstract) || a.displayName.localeCompare(b.displayName);
  const builtIn = new Set(roster.builtInIds);
  const render = (t: AgentTemplate, depth: number): React.ReactNode => {
    const r = roster.resolved[t.id];
    const errs = roster.errors[t.id];
    const color = r?.avatar.shirt ?? (t.color ? COLOR_HEX[t.color] : "#64748b");
    return (
      <div key={t.id}>
        <button className={`tree-row${selected === t.id ? " active" : ""}`} style={{ paddingLeft: 10 + depth * 16 }} onClick={() => onSelect(t.id)}>
          <i className="swatch" style={{ background: color }} />
          <span className="tname">{t.displayName}</span>
          {t.abstract && <span className="tag">base</span>}
          {t.builtIn && <span className="tag">built-in</span>}
          {!t.builtIn && builtIn.has(t.id) && <span className="tag custom">customized</span>}
          {errs && <span className="tag err" title={errs.join("\n")}>!</span>}
        </button>
        {(children.get(t.id) ?? []).sort(sortT).map((c) => render(c, depth + 1))}
      </div>
    );
  };
  return <div className="tree-list">{roots.sort(sortT).map((t) => render(t, 0))}</div>;
}

function TemplateEditor(props: {
  initial: AgentTemplate;
  isNew: boolean;
  roster: RosterData;
  onSaved: (id: string) => void;
  onCreateChild: (id: string) => void;
  onDeleted: () => void;
}) {
  const { roster, isNew } = props;
  const notify = useStore((s) => s.notify);
  const layout = useLayout();
  const [t, setT] = useState<AgentTemplate>(props.initial);
  const [tab, setTab] = useState<"form" | "md">("form");
  const [preview, setPreview] = useState<{ errors: string[]; markdown: string | null; resolved: ResolvedAgent | null } | null>(null);
  const [customTool, setCustomTool] = useState("");
  const readOnly = !!t.builtIn;
  const overridesBuiltIn = !t.builtIn && roster.builtInIds.includes(t.id);

  const update = (patch: Partial<AgentTemplate>) => setT((x) => ({ ...x, ...patch }));
  const id = isNew ? slug(t.id || t.displayName) : t.id;
  const candidate = useMemo(() => clean({ ...t, id }), [t, id]);

  useEffect(() => {
    if (!id) return setPreview(null);
    const h = setTimeout(() => {
      api("roster/preview", { body: { template: candidate } })
        .then(setPreview)
        .catch((e) => setPreview({ errors: [e.message], markdown: null, resolved: null }));
    }, 300);
    return () => clearTimeout(h);
  }, [candidate, id]);

  // ---------------------------------------------------------------- tools
  const parent = t.extends ? roster.resolved[t.extends] : undefined;
  const parentList = parent && parent.tools !== "all" ? parent.tools : [];
  const add = t.tools?.add ?? [];
  const remove = t.tools?.remove ?? [];
  const listMode = (parent && parent.tools !== "all") || add.length > 0;
  const allTools = [...new Set([...KNOWN_TOOLS, ...parentList, ...add, ...remove, ...(parent?.disallowedTools ?? [])])].filter((x) => !x.startsWith("mcp__plugin_claude-office"));
  const checked = (tool: string) =>
    listMode ? (parentList.includes(tool) || add.includes(tool)) && !remove.includes(tool) : !remove.includes(tool) && !parent?.disallowedTools.includes(tool);
  const toggle = (tool: string, on: boolean) => {
    const without = (arr: string[]) => arr.filter((x) => x !== tool);
    let nextAdd = add;
    let nextRemove = remove;
    if (listMode && !parentList.includes(tool)) nextAdd = on ? [...without(add), tool] : without(add);
    else nextRemove = on ? without(remove) : [...without(remove), tool];
    update({ tools: { add: nextAdd, remove: nextRemove } });
  };
  const setMode = (mode: "all" | "list") => update({ tools: mode === "all" ? { add: [], remove } : { add: ["Read", "Grep", "Glob"], remove: [] } });

  // ---------------------------------------------------------------- actions
  const save = async () => {
    try {
      const res = await api<{ errors: string[] }>(`roster/${id}`, { method: "PUT", body: { template: candidate } });
      notify(res.errors.length ? `Saved with problems: ${res.errors[0]}` : `Saved ${candidate.displayName}. Sync to use it in Claude Code.`, res.errors.length ? "error" : "info");
      props.onSaved(id);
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

  const inheritedPrompt = parent?.prompt;
  const descendants = useMemo(() => {
    const out = new Set<string>([t.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const x of roster.templates) if (x.extends && out.has(x.extends) && !out.has(x.id)) (out.add(x.id), (grew = true));
    }
    return out;
  }, [roster.templates, t.id]);

  return (
    <div className="template-editor">
      <div className="te-head">
        <h3>{isNew ? "New agent" : t.displayName}</h3>
        <div className="chain muted small">{preview?.resolved?.chain.join(" › ") ?? (t.extends ? `${t.extends} › ${id || "…"}` : id)}</div>
        <div className="tabs">
          <button className={tab === "form" ? "on" : ""} onClick={() => setTab("form")}>Settings</button>
          <button className={tab === "md" ? "on" : ""} onClick={() => setTab("md")}>Compiled .md</button>
        </div>
      </div>

      {readOnly && (
        <div className="notice">
          Built-in agent from the plugin (<code>claude-office:{t.id}</code>).
          <button className="btn" onClick={customize}>Customize</button>
          <button className="btn" onClick={() => props.onCreateChild(t.id)}>Create child</button>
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
          <div className="row2">
            <label>Display name<input value={t.displayName} onChange={(e) => update({ displayName: e.target.value })} placeholder="Data Engineer" /></label>
            <label>Agent id<input value={isNew ? t.id : t.id} disabled={!isNew} onChange={(e) => update({ id: e.target.value })} placeholder={slug(t.displayName) || "data-engineer"} /></label>
          </div>
          <div className="row2">
            <label>
              Extends
              <select value={t.extends ?? ""} onChange={(e) => update({ extends: e.target.value || undefined })}>
                <option value="">(nothing)</option>
                {roster.templates.filter((x) => !descendants.has(x.id) || isNew).filter((x) => x.id !== id).map((x) => (
                  <option key={x.id} value={x.id}>{x.displayName} ({x.id})</option>
                ))}
              </select>
            </label>
            <label className="check"><input type="checkbox" checked={!!t.abstract} onChange={(e) => update({ abstract: e.target.checked || undefined })} /> Base template (not exported)</label>
          </div>
          <label>
            Description <span className="muted small">Claude reads this to decide when to delegate to the agent.</span>
            <textarea rows={2} value={t.description ?? ""} onChange={(e) => update({ description: e.target.value })} placeholder={parent?.description ?? "Use for …"} />
          </label>

          <div className="row3">
            <label>Kind<select value={t.kind ?? ""} onChange={(e) => update({ kind: (e.target.value || undefined) as AgentTemplate["kind"] })}><option value="">{parent ? `(inherit: ${parent.kind})` : "worker"}</option><option value="worker">worker</option><option value="reviewer">reviewer</option><option value="lead">lead</option></select></label>
            <label>Room<select value={t.room ?? ""} onChange={(e) => update({ room: e.target.value || undefined })}><option value="">{parent?.room ? `(inherit: ${parent.room})` : "(hot desks)"}</option>{layout?.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
            <label>Model<select value={t.model ?? ""} onChange={(e) => update({ model: e.target.value || undefined })}>{MODELS.map((m) => <option key={m} value={m}>{m || (parent?.model ? `(inherit: ${parent.model})` : "(session default)")}</option>)}</select></label>
          </div>

          <div className="look">
            <span className="lbl">Look</span>
            <div className="swatches">
              {CLAUDE_COLORS.map((c) => (
                <button key={c} type="button" title={c} className={`sw${t.color === c ? " on" : ""}`} style={{ background: COLOR_HEX[c] }} onClick={() => update({ color: t.color === c ? undefined : c })} />
              ))}
            </div>
            <label className="inline">Shirt <input type="color" value={t.avatar?.shirt ?? preview?.resolved?.avatar.shirt ?? "#64748b"} onChange={(e) => update({ avatar: { ...t.avatar, shirt: e.target.value } })} /></label>
            <label className="inline">Accessory <select value={t.avatar?.accessory ?? ""} onChange={(e) => update({ avatar: { ...t.avatar, accessory: (e.target.value || undefined) as never } })}><option value="">(inherit)</option>{ACCESSORIES.map((a) => <option key={a}>{a}</option>)}</select></label>
          </div>

          <div className="tools">
            <div className="tools-head">
              <span className="lbl">Tools</span>
              {!(parent && parent.tools !== "all") && (
                <span className="mode">
                  <label><input type="radio" checked={!listMode} onChange={() => setMode("all")} /> Everything (minus unchecked)</label>
                  <label><input type="radio" checked={listMode} onChange={() => setMode("list")} /> Only checked tools</label>
                </span>
              )}
            </div>
            <div className="tool-grid">
              {allTools.map((tool) => {
                const inherited = parentList.includes(tool);
                const removed = inherited && remove.includes(tool);
                return (
                  <label key={tool} className={`tool${inherited ? " inherited" : ""}${removed ? " removed" : ""}`} title={inherited ? `inherited from ${parent?.toolSources[tool] ?? t.extends}` : ""}>
                    <input type="checkbox" checked={checked(tool)} onChange={(e) => toggle(tool, e.target.checked)} />
                    {tool}
                    {inherited && <span className="from">from {parent?.toolSources[tool] ?? t.extends}</span>}
                  </label>
                );
              })}
            </div>
            {listMode && (
              <div className="custom-tool">
                <input value={customTool} onChange={(e) => setCustomTool(e.target.value)} placeholder="Add an MCP tool, e.g. mcp__postgres__query" />
                <button type="button" className="btn" onClick={() => customTool.trim() && (toggle(customTool.trim(), true), setCustomTool(""))}>Add</button>
              </div>
            )}
            <p className="muted small">The office's own status and ask_em tools are added automatically.</p>
          </div>

          <div className="row2">
            <label>Skills <span className="muted small">comma separated</span><input value={csv(t.skills)} onChange={(e) => update({ skills: fromCsv(e.target.value) })} placeholder={csv(parent?.skills)} /></label>
            <label>MCP servers <span className="muted small">comma separated</span><input value={csv(t.mcpServers)} onChange={(e) => update({ mcpServers: fromCsv(e.target.value) })} placeholder={csv(parent?.mcpServers)} /></label>
          </div>
          <div className="row3">
            <label>Effort<select value={t.effort ?? ""} onChange={(e) => update({ effort: e.target.value || undefined })}>{EFFORTS.map((x) => <option key={x} value={x}>{x || "(inherit)"}</option>)}</select></label>
            <label>Permission mode<select value={t.permissionMode ?? ""} onChange={(e) => update({ permissionMode: e.target.value || undefined })}>{PERMISSION_MODES.map((x) => <option key={x} value={x}>{x || "(inherit)"}</option>)}</select></label>
            <label>Max turns<input type="number" min={1} value={t.maxTurns ?? ""} onChange={(e) => update({ maxTurns: e.target.value ? Number(e.target.value) : undefined })} /></label>
          </div>
          <div className="row3">
            <label className="check"><input type="checkbox" checked={t.isolation === "worktree"} onChange={(e) => update({ isolation: e.target.checked ? "worktree" : undefined })} /> Own git worktree</label>
            <label>Background<select value={t.background === undefined ? "" : String(t.background)} onChange={(e) => update({ background: e.target.value === "" ? undefined : e.target.value === "true" })}><option value="">(default)</option><option value="true">yes</option><option value="false">no</option></select></label>
            <label>Memory<select value={t.memory ?? ""} onChange={(e) => update({ memory: (e.target.value || undefined) as AgentTemplate["memory"] })}><option value="">(none)</option><option value="user">user</option><option value="project">project</option><option value="local">local</option></select></label>
          </div>

          {inheritedPrompt && (
            <details className="inherited-prompt">
              <summary>Inherited instructions ({parent?.chain.join(" › ")})</summary>
              <pre>{inheritedPrompt}</pre>
            </details>
          )}
          <label>
            Instructions for this agent
            <textarea rows={8} value={t.prompt ?? ""} onChange={(e) => update({ prompt: e.target.value })} placeholder="What this agent owns, how it works, what it must never do." />
          </label>
        </fieldset>
      )}

      <div className="te-actions">
        {!readOnly && <button className="btn primary" onClick={save} disabled={!id || !t.displayName}>Save</button>}
        {!isNew && <button className="btn" onClick={() => props.onCreateChild(t.id)}>Create child</button>}
        {!isNew && !t.builtIn && <button className="btn danger" onClick={remove_}>{overridesBuiltIn ? "Reset to built-in" : "Delete"}</button>}
      </div>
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

function SyncDialog({ onClose }: { onClose: () => void }) {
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
      <p className="muted small">Writes one agent file per custom agent. Built-in agents already come with the plugin as <code>claude-office:*</code>. Files you wrote yourself are never overwritten.</p>
      <label><input type="radio" checked={target === "user"} onChange={() => setTarget("user")} /> For me, in every project (<code>~/.claude/agents</code>)</label>
      <label><input type="radio" checked={target === "project"} onChange={() => setTarget("project")} /> For one project, to commit for the team (<code>&lt;project&gt;/.claude/agents</code>)</label>
      {target === "project" && <input value={projectDir} onChange={(e) => setProjectDir(e.target.value)} placeholder="C:\\path\\to\\project" />}
      <label><input type="checkbox" checked={includeBuiltIn} onChange={(e) => setIncludeBuiltIn(e.target.checked)} /> Also copy the built-in agents</label>
      {result && (
        <div className="result">
          <div>{result.dir}</div>
          <div>{result.written.length} written · {result.unchanged.length} unchanged · {result.removed.length} removed{result.skipped.length ? ` · ${result.skipped.length} skipped (not made by Claude Office)` : ""}</div>
          <div className="muted small">New agents are picked up by new Claude Code sessions. Check with /agents.</div>
        </div>
      )}
      <div className="te-actions">
        <button className="btn primary" onClick={run} disabled={target === "project" && !projectDir}>Sync</button>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

function ExportDialog({ onClose, roster }: { onClose: () => void; roster: RosterData }) {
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
      <p className="muted small">Creates a plugin and marketplace folder. Push it to GitHub and friends install it with <code>/plugin marketplace add owner/repo</code>.</p>
      <label>Plugin name<input value={name} onChange={(e) => setName(slug(e.target.value))} /></label>
      <label>Folder to create it in<input value={outDir} onChange={(e) => setOutDir(e.target.value)} placeholder="C:\\Users\\you\\projects" /></label>
      <div className="pick">
        {Object.values(roster.resolved).filter((r) => !r.abstract).map((r) => (
          <label key={r.id}><input type="checkbox" checked={ids.includes(r.id)} onChange={(e) => setIds(e.target.checked ? [...ids, r.id] : ids.filter((x) => x !== r.id))} /> {r.displayName}</label>
        ))}
      </div>
      {result && <div className="result">Created {result.root} ({result.files.length} files)</div>}
      <div className="te-actions">
        <button className="btn primary" onClick={run} disabled={!outDir || !name || !ids.length}>Export</button>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
