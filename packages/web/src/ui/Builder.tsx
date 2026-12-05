// AI builder helpers (designs 2c, 3d): describe an agent or a skill, Claude drafts it with the EM's own
// Claude Code, and every field the model changes waits for Accept or Reject before saving.
import { renderSkill, resolveRoster, type AgentTemplate } from "@claude-office/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.ts";
import { AGENT_FIELDS, decide, diffDrafts, editField, pendingCount, SKILL_FIELDS, skillDocFrom, type Change, type FieldDef, type SkillDraft } from "../builderDiff.ts";
import { listChips, MODEL_CHOICES, modelChoice, modelName, toolChips } from "../capabilities.ts";
import { currentProject, loadCatalog, projectQuery, useLayout, useStore } from "../store.ts";
import { attachToAgent } from "./attach.ts";
import { toolLabel } from "./Capabilities.tsx";
import { KNOWN_TOOLS } from "./Roster.tsx";

type Kind = "agent" | "skill";
type Phase = "empty" | "drafting" | "review" | "error" | "saved";

interface Turn {
  role: "user" | "assistant";
  text: string;
  draftNo?: number;
  changes?: number;
  /** A message whose draft was stopped: shown, but not sent to the model again. */
  stopped?: boolean;
}

interface BuilderResult<T> {
  note: string;
  draft: T;
  reasons: Record<string, string>;
  ms: number;
}

/** What exists, so Claude picks real templates, tools, skills and rooms. */
function builderContext() {
  const s = useStore.getState();
  const layout = s.draft ?? s.layouts.find((l) => l.id === s.activeLayoutId) ?? s.layouts[0];
  return {
    roster: (s.roster?.templates ?? []).map((t) => {
      const r = s.roster?.resolved[t.id];
      return { id: t.id, displayName: t.displayName, abstract: t.abstract, extends: t.extends, description: (r?.description ?? t.description ?? "").slice(0, 160), model: r?.model, tools: r?.tools, skills: r?.skills };
    }),
    skills: (s.catalog?.skills ?? []).map((k) => ({ name: k.name, description: k.description.slice(0, 160) })),
    scripts: (s.catalog?.scripts ?? []).map((t) => ({ name: t.name, description: t.description, risk: t.risk })),
    mcp: (s.mcp?.servers ?? []).filter((x) => x.scope !== "plugin").map((x) => ({ name: x.name, tools: (s.mcpStatus[`${x.scope}:${x.name}`]?.tools ?? []).map((t) => t.name) })),
    rooms: (layout?.rooms ?? []).map((r) => ({ id: r.id, name: r.name })),
    builtInTools: KNOWN_TOOLS,
  };
}

/** Shared state for both builders: the conversation, the draft, and the review of each change. */
function useBuilder<T>(kind: Kind, fields: FieldDef<T>[], seed?: T) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState<T | null>(seed ?? null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState<Phase>(seed ? "review" : "empty");
  const [error, setError] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  // A stopped message goes back into the composer.
  const [restore, setRestore] = useState<{ text: string; at: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const drafts = turns.filter((t) => t.role === "assistant").length;

  useEffect(() => () => abort.current?.abort(), []);
  // Leaving the Directory asks first while a draft isn't saved.
  useEffect(() => {
    const dirty = !!draft && phase !== "saved";
    if (useStore.getState().rosterDirty !== dirty) useStore.getState().set({ rosterDirty: dirty });
  }, [draft, phase]);
  useEffect(() => () => useStore.getState().set({ rosterDirty: false }), []);

  const send = async (text: string, history: Turn[] = turns) => {
    const message = text.trim();
    if (!message || phase === "drafting") return;
    // Asking for more builds on what's on screen: open changes count as accepted.
    const accepted = changes.map((c) => (c.status === "pending" ? { ...c, status: "accepted" as const } : c));
    setChanges(accepted);
    const nextTurns: Turn[] = [...history, { role: "user", text: message }];
    setTurns(nextTurns);
    setPhase("drafting");
    setError(null);
    setStartedAt(Date.now());
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const r = await api<BuilderResult<T>>("builder/draft", {
        body: { kind, messages: nextTurns.filter((t) => !t.stopped).map((t) => ({ role: t.role, text: t.text })), draft: draft ?? undefined, context: builderContext() },
        signal: ctrl.signal,
      });
      const found = draft ? diffDrafts(draft, r.draft, fields, r.reasons) : [];
      setChanges(found);
      setDraft(r.draft);
      setReasons((old) => ({ ...old, ...r.reasons }));
      setTurns([...nextTurns, { role: "assistant", text: r.note || "Here's a draft.", draftNo: drafts + 1, changes: draft ? found.length : undefined }]);
      setPhase("review");
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        setTurns([...history, { role: "user", text: message, stopped: true }, { role: "assistant", text: "Stopped. Your message is back in the box below.", stopped: true }]);
        setRestore({ text: message, at: Date.now() });
        setPhase(draft ? "review" : "empty");
      } else {
        setError((e as Error).message);
        setPhase("error");
      }
    } finally {
      abort.current = null;
    }
  };
  const retry = () => {
    const last = [...turns].reverse().find((t) => t.role === "user" && !t.stopped);
    if (!last) return;
    void send(last.text, turns.slice(0, turns.lastIndexOf(last)));
  };
  const onDecide = (field: string, d: "accepted" | "rejected") => {
    if (!draft) return;
    const r = decide(draft, changes, field, d, fields);
    setDraft(r.draft);
    setChanges(r.changes);
  };
  const acceptAll = () => setChanges((cs) => cs.map((c) => (c.status === "pending" ? { ...c, status: "accepted" } : c)));
  const onEdit = (field: string, value: unknown) => {
    if (!draft) return;
    const r = editField(draft, changes, field, value, fields);
    setDraft(r.draft);
    setChanges(r.changes);
  };
  // The model's reason for a field, unless its change was rejected.
  const reasonFor = (...keys: string[]) => (changes.some((c) => c.field === keys[0] && c.status === "rejected") ? undefined : keys.map((k) => reasons[k]).find(Boolean));
  return { turns, draft, setDraft, changes, reasons, reasonFor, restore, phase, setPhase, error, startedAt, send, retry, stop: () => abort.current?.abort(), onDecide, acceptAll, onEdit, pending: pendingCount(changes) };
}

type Builder<T> = ReturnType<typeof useBuilder<T>>;

function Chat<T>({ b, title, head, examples, suggestions, placeholder, onFillMyself }: { b: Builder<T>; title: React.ReactNode; head?: React.ReactNode; examples: string[]; suggestions: string[]; placeholder: string; onFillMyself: () => void }) {
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const now = useStore((s) => s.now);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [b.turns.length, b.phase]);
  useEffect(() => {
    if (b.restore) setText(b.restore.text);
  }, [b.restore]);
  // Refining: something is on screen already, so chips ask for changes instead of filling in an example.
  const refining = b.turns.length > 0 || !!b.draft;
  const send = (t = text) => {
    if (!t.trim()) return;
    void b.send(t);
    setText("");
  };
  return (
    <div className="bl-chat">
      <div className="bl-chat-head">
        {title}
        {head}
      </div>
      <div className="bl-turns" ref={list}>
        {!b.turns.length && b.phase !== "drafting" && (
          <div className="bl-empty">
            <p className="muted small">
              {b.draft
                ? "Say what to change. Claude drafts it with your Claude Code, and each field it changes waits for your Accept or Reject."
                : "Describe it in your own words. Claude drafts it with your Claude Code; you review each change before saving."}
            </p>
          </div>
        )}
        {b.turns.map((t, i) =>
          t.role === "user" ? (
            <div key={i} className={`bl-user${t.stopped ? " stopped" : ""}`}>
              {t.text}
            </div>
          ) : (
            <div key={i} className={`bl-assistant${t.stopped ? " stopped" : ""}`}>
              {t.draftNo && (
                <div className="group-label flush">
                  DRAFT {t.draftNo}
                  {t.changes !== undefined ? ` · ${t.changes} CHANGE${t.changes === 1 ? "" : "S"}` : ""}
                </div>
              )}
              <p>{t.text}</p>
            </div>
          ),
        )}
        {b.phase === "drafting" && (
          <div className="bl-drafting" role="status">
            <div className="group-label flush">DRAFTING</div>
            <div className="bl-spin">
              <i className="glyph g-starting" /> Claude is drafting{now - b.startedAt > 1500 ? ` · ${Math.round((now - b.startedAt) / 1000)} s` : "…"}
            </div>
            <div className="shimmer" />
            <div className="shimmer short" />
            <button className="link-btn left" onClick={b.stop}>
              Stop
            </button>
          </div>
        )}
        {b.phase === "error" && (
          <div className="bl-error" role="alert">
            <div className="errors-box">Couldn't reach the model to draft this ({b.error}). Your description is kept.</div>
            <div className="row-inline">
              <button className="btn" onClick={b.retry}>
                Try again
              </button>
              <button className="link-btn" onClick={onFillMyself}>
                Fill it in myself
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="bl-compose">
        <div className="cap-chips">
          {(refining ? suggestions : examples).map((s) => (
            <button key={s} className="fchip" onClick={() => (refining ? send(s) : setText(s))} disabled={b.phase === "drafting"}>
              {s}
            </button>
          ))}
        </div>
        <div className="bl-input">
          <textarea
            rows={2}
            value={text}
            placeholder={refining ? "Refine the draft…" : placeholder}
            aria-label="Message to the builder"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button className="btn primary" onClick={() => send()} disabled={!text.trim() || b.phase === "drafting"}>
            Send <kbd>Ctrl↵</kbd>
          </button>
        </div>
      </div>
    </div>
  );
}

/** One field of the draft; yellow with Accept / Reject while the model's change waits. */
function FieldCard({ label, change, reason, onDecide, wide, children }: { label: string; change?: Change; reason?: string; onDecide: (d: "accepted" | "rejected") => void; wide?: boolean; children: React.ReactNode }) {
  const pending = change?.status === "pending";
  return (
    <div className={`bl-field${wide ? " wide" : ""}`}>
      <div className="bl-field-head">
        <span className="lbl">{label}</span>
        {pending && <span className="changed-tag">CHANGED</span>}
        {pending && (
          <span className="bl-decide">
            <button className="btn accept" onClick={() => onDecide("accepted")}>
              Accept
            </button>
            <button className="btn" onClick={() => onDecide("rejected")}>
              Reject
            </button>
          </span>
        )}
      </div>
      <div className={`bl-field-body${pending ? " changed" : ""}`}>
        {children}
        {reason && <div className="bl-why">Why: {reason}</div>}
      </div>
    </div>
  );
}

const fromTo = (from: unknown, to: React.ReactNode) =>
  from !== "" && from !== undefined && from !== false ? (
    <span className="bl-fromto">
      <s>{String(from)}</s> → {to}
    </span>
  ) : (
    to
  );

// ------------------------------------------------------------------ agent builder

export function AgentBuilder({ seed, onClose, onSaved, onFromTemplate, onBlank, onSync }: { seed?: AgentTemplate; onClose: () => void; onSaved: (id: string) => void; onFromTemplate: (parent: string) => void; onBlank: () => void; onSync: () => void }) {
  const roster = useStore((s) => s.roster);
  const layout = useLayout();
  const notify = useStore((s) => s.notify);
  const set = useStore((s) => s.set);
  const b = useBuilder<AgentTemplate>("agent", AGENT_FIELDS, seed);
  const [mode, setMode] = useState<"describe" | "template">("describe");
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const d = b.draft;
  const change = (f: string) => b.changes.find((c) => c.field === f && c.status === "pending");
  const reason = (f: string) => (f === "tools" ? b.reasonFor("tools", "toolsAdd", "toolsRemove") : b.reasonFor(f));
  const show = (f: string, v: unknown) => (f === "room" && v ? (layout?.rooms.find((r) => r.id === v)?.name.replace(/s+·.*$/, "") ?? String(v)) : String(v));
  const nameOf = (id: string) => roster?.templates.find((t) => t.id === id)?.displayName ?? id;

  // Resolve the draft against the roster to show inherited tools and skills.
  const parent = useMemo(() => {
    if (!d?.extends || !roster) return undefined;
    return roster.resolved[d.extends] ?? resolveRoster(roster.templates).resolved[d.extends];
  }, [d?.extends, roster]);

  const save = async (tryIt = false) => {
    if (!d || !roster) return;
    setSaving(true);
    try {
      // A new agent never overwrites one that exists: postgres-migrator-2, -3, …
      // Saving again after more refining updates the agent saved the first time.
      let id = savedId ?? d.id;
      for (let n = 2; !seed && !savedId && roster.templates.some((t) => t.id === id); n++) id = `${d.id}-${n}`;
      const template: AgentTemplate = { ...d, id };
      const res = await api<{ errors: string[] }>(`roster/${id}`, { method: "PUT", body: { template } });
      if (res.errors.length) notify(`Saved with problems: ${res.errors[0]}`, "error");
      setSavedId(id);
      b.setPhase("saved");
      onSaved(id);
      if (tryIt) set({ newFloorOpen: true, newFloorPrefill: { cwd: currentProject() ?? "", agent: id } });
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };

  const head = (
    <div className="seg-control" role="radiogroup" aria-label="Start from">
      <button role="radio" aria-checked={mode === "describe"} className={mode === "describe" ? "on" : ""} onClick={() => setMode("describe")}>
        Describe it
      </button>
      <button role="radio" aria-checked={mode === "template"} className={mode === "template" ? "on" : ""} onClick={() => setMode("template")}>
        From template
      </button>
      <button role="radio" aria-checked={false} onClick={onBlank}>
        Blank
      </button>
    </div>
  );

  return (
    <div className="builder">
      {mode === "template" ? (
        <div className="bl-chat">
          <div className="bl-chat-head">
            <BuilderTitle crumb="Roster" title="New agent" onClose={onClose} />
            {head}
          </div>
          <div className="bl-turns">
            <p className="muted small">Pick a template to extend. Your agent inherits its tools, skills and instructions.</p>
            {(roster?.templates ?? []).map((t) => (
              <button key={t.id} className="tree-row" onClick={() => onFromTemplate(t.id)}>
                <span className="tname">{t.displayName}</span>
                {t.abstract && <span className="tag">base</span>}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <Chat
          b={b}
          title={<BuilderTitle crumb="Roster" title={seed ? `Refine ${seed.displayName}` : "New agent"} onClose={onClose} />}
          head={!seed && head}
          examples={["Security-minded reviewer", "Docs updater", "A data engineer who writes Postgres migrations with rollbacks and never touches production"]}
          suggestions={["Explain the tools", "Stricter permissions", "Shorter instructions"]}
          placeholder="e.g. a reviewer who only checks accessibility in React components"
          onFillMyself={onBlank}
        />
      )}
      <div className="bl-draft">
        <div className="ae-head">
          <div className="ae-title">
            <h3>{d?.displayName || "New agent"}</h3>
            <div className="chain">{d ? [...(d.extends ? [d.extends] : []), d.id].join(" › ") : "The draft shows here"}</div>
          </div>
          {b.pending > 0 && (
            <div className="bl-pending">
              <span className="changed-dot" /> {b.pending} change{b.pending === 1 ? "" : "s"} to review
              <button className="link-btn" onClick={b.acceptAll}>
                Accept all
              </button>
            </div>
          )}
        </div>
        <div className={`ae-body${b.phase === "drafting" ? " bl-busy" : ""}`}>
          {b.phase === "saved" && savedId ? (
            <div className="bl-saved">
              <div className="mcp-status st-ok">
                ✓ <b>{d?.displayName}</b> saved to the roster
              </div>
              <p className="muted small">It sits in {layout?.rooms.find((r) => r.id === (d?.room ?? parent?.room))?.name.replace(/\s+·.*$/, "") ?? "the hot desks"} and is ready for the next floor. Sync it to use it from Claude Code directly.</p>
              <div className="row-inline">
                <button className="btn primary" onClick={() => set({ newFloorOpen: true, newFloorPrefill: { cwd: currentProject() ?? "", agent: savedId } })}>
                  Try it on a floor
                </button>
                <button className="btn" onClick={onSync}>
                  Sync
                </button>
                <button className="link-btn" onClick={onClose}>
                  Open in the editor
                </button>
              </div>
            </div>
          ) : !d ? (
            <p className="muted">Describe the agent on the left. The draft shows here, with a reason for each choice.</p>
          ) : (
            <div className="bl-grid">
              <FieldCard label="Name" change={change("displayName")} reason={reason("displayName")} onDecide={(x) => b.onDecide("displayName", x)}>
                <input value={d.displayName} onChange={(e) => b.onEdit("displayName", e.target.value)} aria-label="Name" />
              </FieldCard>
              <FieldCard label="Extends" change={change("extends")} reason={reason("extends")} onDecide={(x) => b.onDecide("extends", x)}>
                <div className="bl-value">{fromTo(change("extends") ? nameOf(String(change("extends")!.from)) : "", d.extends ? nameOf(d.extends) : "(nothing)")}</div>
              </FieldCard>
              <FieldCard label="Model" change={change("model")} reason={reason("model")} onDecide={(x) => b.onDecide("model", x)}>
                <div className="bl-value">
                  {change("model") ? (
                    fromTo(change("model")!.from ? modelName(String(change("model")!.from)) : "Inherit", <ModelName id={d.model} />)
                  ) : (
                    <select value={d.model ?? ""} onChange={(e) => b.onEdit("model", e.target.value)} aria-label="Model">
                      <option value="">Inherit</option>
                      {MODEL_CHOICES.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {d.effort && <span className="muted small"> · effort {d.effort}</span>}
                </div>
              </FieldCard>
              <FieldCard label="Git worktree" change={change("isolation")} reason={reason("isolation")} onDecide={(x) => b.onDecide("isolation", x)}>
                <label className="toggle bl-toggle">
                  <input type="checkbox" role="switch" checked={d.isolation === "worktree"} onChange={(e) => b.onEdit("isolation", e.target.checked)} />
                  <span className="track" aria-hidden />
                  Own git worktree
                </label>
              </FieldCard>
              <FieldCard wide label="Tools" change={change("tools")} reason={reason("tools")} onDecide={(x) => b.onDecide("tools", x)}>
                <Chips chips={toolChips(d, parent).chips} format={toolLabel} />
              </FieldCard>
              <FieldCard label="Skills" change={change("skills")} reason={reason("skills")} onDecide={(x) => b.onDecide("skills", x)}>
                <Chips chips={listChips(d.skills, d.removeSkills, parent?.skills ?? [], parent?.skillSources ?? {})} />
              </FieldCard>
              <FieldCard label="MCP servers" change={change("mcpServers")} reason={reason("mcpServers")} onDecide={(x) => b.onDecide("mcpServers", x)}>
                <Chips chips={listChips(d.mcpServers, d.removeMcpServers, parent?.mcpServers ?? [], parent?.mcpSources ?? {})} />
              </FieldCard>
              <FieldCard wide label="Description" change={change("description")} reason={reason("description")} onDecide={(x) => b.onDecide("description", x)}>
                <textarea className="plain" rows={2} value={d.description ?? ""} onChange={(e) => b.onEdit("description", e.target.value)} aria-label="Description" />
              </FieldCard>
              {(["permissionMode", "kind", "room", "color", "effort"] as const).map((f) =>
                change(f) || d[f] ? (
                  <FieldCard key={f} label={AGENT_FIELDS.find((x) => x.key === f)!.label} change={change(f)} reason={reason(f)} onDecide={(x) => b.onDecide(f, x)}>
                    <div className="bl-value">{fromTo(change(f)?.from ? show(f, change(f)!.from) : "", d[f] ? show(f, d[f]) : "(inherit)")}</div>
                  </FieldCard>
                ) : null,
              )}
              <FieldCard wide label="Instructions" change={change("prompt")} reason={reason("prompt")} onDecide={(x) => b.onDecide("prompt", x)}>
                <textarea className="prompt" rows={6} value={d.prompt ?? ""} onChange={(e) => b.onEdit("prompt", e.target.value)} aria-label="Instructions" />
              </FieldCard>
            </div>
          )}
        </div>
        {b.phase !== "saved" && (
          <div className="ae-foot">
            <button className="btn primary" disabled={!d || b.pending > 0 || b.phase === "drafting" || saving} onClick={() => save()}>
              Save agent
            </button>
            <button className="btn" disabled={!d || b.pending > 0 || b.phase === "drafting" || saving} onClick={() => save(true)}>
              Save and try it on a new floor
            </button>
            <span className="ae-status">{b.pending > 0 ? "Saving unlocks once you've accepted or rejected every change." : d ? "Ready to save" : ""}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function ModelName({ id }: { id?: string }) {
  const m = modelChoice(id);
  if (!id) return <>Inherit</>;
  return (
    <span className="bl-model">
      <i style={{ background: m?.dot }} />
      {m?.name ?? id}
    </span>
  );
}

function Chips({ chips, format = (x: string) => x }: { chips: ReturnType<typeof listChips>; format?: (x: string) => string }) {
  if (!chips.length) return <span className="muted small">none</span>;
  return (
    <div className="cap-chips">
      {chips.map((c) => (
        <span key={c.name} className={`cap-chip ${c.state === "all" ? "inherited" : c.state === "blocked" ? "removed" : c.state}`}>
          {c.state === "all" ? c.name : format(c.name)}
        </span>
      ))}
    </div>
  );
}

function BuilderTitle({ crumb, title, onClose }: { crumb: string; title: string; onClose: () => void }) {
  return (
    <div className="bl-title">
      <span className="muted small">{crumb} ›</span>
      <h3>{title}</h3>
      <button className="close push" aria-label="Close the builder" onClick={onClose}>
        ×
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ skill builder

export function SkillBuilder({ seed, seedScope, onClose, onSaved, onBlank }: { seed?: SkillDraft; seedScope?: "user" | "project"; onClose: () => void; onSaved: (scope: "user" | "project", name: string) => void; onBlank: (draft?: SkillDraft) => void }) {
  const roster = useStore((s) => s.roster);
  const project = useStore((s) => s.catalog?.project ?? null);
  const notify = useStore((s) => s.notify);
  const b = useBuilder<SkillDraft>("skill", SKILL_FIELDS, seed);
  const [scope, setScope] = useState<"user" | "project">(seedScope ?? "user");
  const [saving, setSaving] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [savedAs, setSavedAs] = useState<{ scope: "user" | "project"; name: string } | null>(null);
  const d = b.draft;
  const change = (f: string) => b.changes.find((c) => c.field === f && c.status === "pending");
  const reason = (f: string) => b.reasonFor(f);
  const agents = roster ? Object.values(roster.resolved).filter((r) => !r.abstract) : [];

  const save = async (attachTo?: string) => {
    if (!d) return;
    setSaving(true);
    try {
      const doc = skillDocFrom(d);
      // Saving again after more refining replaces what was saved the first time.
      const from = savedAs ?? (seed ? { scope: seedScope ?? "user", name: seed.name } : undefined);
      await api(`skills/${scope}/${d.name}${projectQuery()}`, { method: "PUT", body: { doc, from } });
      await loadCatalog();
      if (attachTo) await attachToAgent(attachTo, "skills", d.name);
      setSavedName(d.name);
      setSavedAs({ scope, name: d.name });
      b.setPhase("saved");
      onSaved(scope, d.name);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };
  const locked = !d || b.pending > 0 || b.phase === "drafting" || saving;

  return (
    <div className="builder skill">
      <Chat
        b={b}
        title={<BuilderTitle crumb="Skills" title={seed ? `Refine ${seed.name}` : "New skill · describe it"} onClose={onClose} />}
        examples={["How we write release notes: group by user-facing change, link the PR, no internal ticket ids", "Checklist for reviewing a database migration"]}
        suggestions={["Add an example", "Fewer steps", "Make it stricter"]}
        placeholder="What should Claude know how to do?"
        onFillMyself={() => onBlank(d ?? undefined)}
      />
      <div className="bl-draft">
        <div className="ae-head">
          <div className="ae-title">
            <h3 className="mono">{d?.name || "new skill"}</h3>
            <div className="chain">{scope === "user" ? "~/.claude/skills" : ".claude/skills in the project"}</div>
          </div>
          {b.pending > 0 && (
            <div className="bl-pending">
              <span className="changed-dot" /> {b.pending} change{b.pending === 1 ? "" : "s"} to review
              <button className="link-btn" onClick={b.acceptAll}>
                Accept all
              </button>
            </div>
          )}
        </div>
        <div className={`ae-body${b.phase === "drafting" ? " bl-busy" : ""}`}>
          {b.phase === "saved" && savedName ? (
            <div className="bl-saved">
              <div className="mcp-status st-ok">
                ✓ <b className="mono">{savedName}</b> saved
              </div>
              <div className="row-inline">
                <select className="attach-select" value="" aria-label="Attach to agent" onChange={(e) => e.target.value && attachToAgent(e.target.value, "skills", savedName)}>
                  <option value="">+ Attach to agent</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.displayName}
                    </option>
                  ))}
                </select>
                <button className="link-btn" onClick={onClose}>
                  Open the skill
                </button>
              </div>
            </div>
          ) : !d ? (
            <p className="muted">Describe the skill on the left. The draft shows here, next to its SKILL.md.</p>
          ) : (
            <div className="bl-grid one">
              <FieldCard label="Name" change={change("name")} reason={reason("name")} onDecide={(x) => b.onDecide("name", x)}>
                <input className="mono" value={d.name} onChange={(e) => b.onEdit("name", e.target.value.toLowerCase())} aria-label="Name" />
              </FieldCard>
              <FieldCard label="When to use" change={change("description")} reason={reason("description")} onDecide={(x) => b.onDecide("description", x)}>
                <textarea className="plain" rows={3} value={d.description} onChange={(e) => b.onEdit("description", e.target.value)} aria-label="When to use" />
              </FieldCard>
              <FieldCard label="Instructions" change={change("instructions")} reason={reason("instructions")} onDecide={(x) => b.onDecide("instructions", x)}>
                <textarea className="prompt" rows={7} value={d.instructions} onChange={(e) => b.onEdit("instructions", e.target.value)} aria-label="Instructions" />
              </FieldCard>
              <FieldCard label="Should trigger on" change={change("triggers")} reason={reason("triggers")} onDecide={(x) => b.onDecide("triggers", x)}>
                <ul className="bl-triggers">
                  {d.shouldTrigger.map((x) => (
                    <li key={x} className="yes">
                      ✓ “{x}”
                    </li>
                  ))}
                  {d.shouldNotTrigger.map((x) => (
                    <li key={x} className="no">
                      ✕ “{x}” <span className="muted">(not this skill)</span>
                    </li>
                  ))}
                </ul>
              </FieldCard>
              <FieldCard label="Suggested tools" change={change("allowedTools")} reason={reason("allowedTools")} onDecide={(x) => b.onDecide("allowedTools", x)}>
                <Chips chips={d.allowedTools.map((name) => ({ name, state: "own" as const }))} format={toolLabel} />
              </FieldCard>
              <div className="source-row">
                <span className="lbl">Source</span>
                <div className="seg-control" role="radiogroup" aria-label="Source">
                  <button type="button" role="radio" aria-checked={scope === "user"} className={scope === "user" ? "on" : ""} onClick={() => setScope("user")}>
                    Mine
                  </button>
                  <button type="button" role="radio" aria-checked={scope === "project"} className={scope === "project" ? "on" : ""} disabled={!project} onClick={() => setScope("project")}>
                    This project
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        {b.phase !== "saved" && (
          <div className="ae-foot">
            <button className="btn primary" disabled={locked} onClick={() => save()}>
              Save skill
            </button>
            <select className="attach-select" value="" disabled={locked} aria-label="Save and attach to" onChange={(e) => e.target.value && save(e.target.value)}>
              <option value="">Save and attach to…</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.displayName}
                </option>
              ))}
            </select>
            <span className="ae-status">{b.phase === "drafting" ? "Waiting for the draft" : b.pending > 0 ? "Saving unlocks once you've accepted or rejected every change." : ""}</span>
          </div>
        )}
      </div>
      <div className="bl-preview">
        <div className="bl-preview-head">
          <span className="mono">SKILL.md</span>
          <span className="muted small">preview · read-only</span>
        </div>
        <pre className={`skill-md${b.phase === "drafting" ? " bl-busy" : ""}`}>{d ? renderSkill(skillDocFrom(d)) : ""}</pre>
      </div>
    </div>
  );
}
