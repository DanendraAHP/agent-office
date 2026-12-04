// Directory › MCP servers: what Claude Code has configured (user, project, local, plugins), each server's
// status and tools, per-tool permission levels, and a three-step sheet to add or edit a server.
import { tokenize } from "@claude-office/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.ts";
import { loadMcp, mcpKey, projectQuery, testMcp, useStore, type McpServerInfo, type McpTestResult, type McpToolLevel } from "../store.ts";
import { baseName } from "../view.ts";
import { attachToAgent } from "./attach.ts";

const SCOPE_LABEL = { user: "mine", project: "project", local: "local", plugin: "plugin" } as const;

interface CatalogueEntry {
  label: string;
  name: string;
  transport: "stdio" | "http" | "sse";
  command?: string;
  url?: string;
  pairs?: Array<{ key: string; value: string; secret: boolean }>;
}

// Well-known servers to start from; the EM can change every field before testing.
const CATALOGUE: CatalogueEntry[] = [
  { label: "GitHub", name: "github", transport: "http", url: "https://api.githubcopilot.com/mcp/", pairs: [{ key: "Authorization", value: "Bearer ", secret: true }] },
  { label: "Sentry", name: "sentry", transport: "http", url: "https://mcp.sentry.dev/mcp" },
  { label: "Postgres", name: "postgres", transport: "stdio", command: "npx -y @modelcontextprotocol/server-postgres postgresql://localhost/mydb" },
  { label: "Jira", name: "atlassian", transport: "sse", url: "https://mcp.atlassian.com/v1/sse" },
  { label: "Playwright", name: "playwright", transport: "stdio", command: "npx @playwright/mcp@latest" },
];

function StatusShape({ status }: { status?: McpTestResult["status"] }) {
  const kind = status === "connected" ? "ok" : status === "needs-auth" ? "auth" : status === "error" ? "err" : "unknown";
  return <i className={`mcp-dot md-${kind}`} role="img" aria-label={status ?? "not tested yet"} />;
}

export function McpSection() {
  const mcp = useStore((s) => s.mcp);
  const status = useStore((s) => s.mcpStatus);
  const roster = useStore((s) => s.roster);
  const project = useStore((s) => (s.floorId ? (s.office?.floors[s.floorId]?.cwd ?? null) : null));
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ edit?: McpServerInfo } | null>(null);
  const testing = useRef(new Set<string>());

  useEffect(() => {
    void loadMcp();
  }, [project]);

  // Check servers that haven't been tested yet, two at a time, so the list shows their state.
  useEffect(() => {
    const todo = (mcp?.servers ?? []).filter((s) => !status[mcpKey(s)] && !testing.current.has(mcpKey(s)));
    let active = 0;
    const next = () => {
      while (active < 2 && todo.length) {
        const s = todo.shift()!;
        testing.current.add(mcpKey(s));
        active++;
        void testMcp(s).finally(() => {
          active--;
          next();
        });
      }
    };
    next();
  }, [mcp]); // eslint-disable-line react-hooks/exhaustive-deps

  const usedBy = (name: string) => (roster ? Object.values(roster.resolved).filter((r) => !r.abstract && r.mcpServers.includes(name)) : []);
  const q = query.trim().toLowerCase();
  const servers = (mcp?.servers ?? []).filter((s) => !q || s.name.toLowerCase().includes(q) || s.target.toLowerCase().includes(q));
  const current = servers.find((s) => mcpKey(s) === selected) ?? mcp?.servers.find((s) => mcpKey(s) === selected);

  return (
    <div className="cat-split">
      <div className="cat-list">
        <div className="tree-actions">
          <input className="tree-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search servers" aria-label="Search servers" />
          <button className="btn primary" onClick={() => setSheet({})}>
            Add server
          </button>
        </div>
        <div className="cat-rows">
          {!mcp && <p className="muted small pad">Loading…</p>}
          {mcp && !servers.length && <p className="muted small pad">{q ? "No server matches." : "No MCP servers yet. Add one to give agents tools like GitHub, Sentry or a database."}</p>}
          {servers.map((s) => {
            const st = status[mcpKey(s)];
            const agents = usedBy(s.name).length;
            const line =
              st?.status === "error"
                ? "error"
                : st?.status === "needs-auth"
                  ? "needs sign-in"
                  : [s.transport === "stdio" ? "local command" : "remote URL", st?.tools ? `${st.tools.length} tools` : st ? null : "checking…"].filter(Boolean).join(" · ");
            return (
              <button key={mcpKey(s)} className={`skill-row${selected === mcpKey(s) ? " active" : ""}`} onClick={() => setSelected(mcpKey(s))}>
                <span className="skill-top">
                  <span className="mcp-name">
                    <StatusShape status={st?.status} />
                    <span className="mono">{s.name}</span>
                  </span>
                  <span className={`tag scope-${s.scope}`}>{s.plugin ?? SCOPE_LABEL[s.scope]}</span>
                </span>
                <span className={`skill-use st-${st?.status ?? "none"}`}>
                  {line}
                  {agents ? ` · ${agents} agent${agents === 1 ? "" : "s"}` : ""}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="editor">
        {sheet ? (
          <AddSheet edit={sheet.edit} onClose={(key) => (setSheet(null), key && setSelected(key))} />
        ) : current ? (
          <ServerDetail key={mcpKey(current)} server={current} onEdit={() => setSheet({ edit: current })} onRemoved={() => setSelected(null)} />
        ) : (
          <div className="muted empty">Pick a server to see its tools and who uses it, or add one. Servers here are the ones Claude Code loads for this floor's project.</div>
        )}
      </div>
    </div>
  );
}

function ServerDetail({ server, onEdit, onRemoved }: { server: McpServerInfo; onEdit: () => void; onRemoved: () => void }) {
  const st = useStore((s) => s.mcpStatus[mcpKey(server)]);
  const roster = useStore((s) => s.roster);
  const notify = useStore((s) => s.notify);
  const [retrying, setRetrying] = useState(false);
  const [levels, setLevels] = useState(server.levels);
  const editable = server.scope !== "plugin";
  const agents = roster ? Object.values(roster.resolved).filter((r) => !r.abstract && r.mcpServers.includes(server.name)) : [];
  const attachable = roster ? Object.values(roster.resolved).filter((r) => !r.abstract && !r.mcpServers.includes(server.name)) : [];

  const retry = async () => {
    setRetrying(true);
    await testMcp(server);
    setRetrying(false);
  };
  const setLevel = async (tool: string, level: McpToolLevel) => {
    const next = { ...levels, [tool]: level };
    setLevels(next);
    try {
      await api(`mcp/${server.scope}/${server.name}/levels${projectQuery()}`, { method: "PUT", body: { levels: { [tool]: level } } });
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };
  const remove = async () => {
    if (!confirm(`Remove ${server.name} from Claude Code (${server.scope} scope)? Its permission entries made here go too.`)) return;
    try {
      await api(`mcp/${server.scope}/${server.name}${projectQuery()}`, { method: "DELETE" });
      await loadMcp();
      onRemoved();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  return (
    <div className="agent-editor">
      <div className="ae-head">
        <div className="ae-title">
          <h3 className="mono">{server.name}</h3>
          <div className="chain">
            {server.plugin ? `from the ${server.plugin} plugin` : { user: "Mine (your user config)", project: "This project (.mcp.json)", local: "Local to this project, just for you" }[server.scope as "user"]} ·{" "}
            {server.transport === "stdio" ? "local command" : server.transport === "sse" ? "remote URL (SSE)" : "remote URL"}
          </div>
        </div>
      </div>
      <div className="ae-body">
        <McpStatusBox server={server} status={st} retrying={retrying} onRetry={retry} />
        <div className="ae-section">
          <span className="lbl">Connection</span>
          <pre className="preview">{server.target}</pre>
          {[...server.env, ...server.headers].length > 0 && <KeyValues server={server} />}
        </div>
        {st?.tools && (
          <div className="ae-section">
            <div className="ae-section-head">
              <span className="ae-h">Tools</span>
              <span className="muted">{editable ? "Off means agents never see the tool. Allowed runs without asking." : "Plugin servers are read-only here."}</span>
            </div>
            <ToolLevels tools={st.tools} levels={levels} disabled={!editable} onChange={setLevel} />
          </div>
        )}
        <div className="ae-section">
          <span className="lbl">Used by</span>
          <div className="cap-chips">
            {agents.map((a) => (
              <span key={a.id} className="agent-chip">
                <i style={{ background: a.avatar.shirt }} />
                {a.displayName}
              </span>
            ))}
            {!agents.length && <span className="muted small">No agent lists it. Agents that take every tool can still use it.</span>}
            {attachable.length > 0 && (
              <select className="attach-select" value="" aria-label="Attach to agent" onChange={(e) => e.target.value && attachToAgent(e.target.value, "mcp", server.name)}>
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
      </div>
      {editable && (
        <div className="ae-foot">
          {server.scope !== "local" && (
            <button className="btn" onClick={onEdit}>
              Edit
            </button>
          )}
          <button className="btn danger" onClick={remove}>
            Remove
          </button>
          {server.scope === "local" && <span className="ae-status">Local servers are edited with claude mcp in a terminal.</span>}
        </div>
      )}
    </div>
  );
}

function McpStatusBox({ server, status, retrying, onRetry }: { server: { name: string }; status?: McpTestResult; retrying: boolean; onRetry: () => void }) {
  if (!status) return <div className="mcp-status st-none">Checking the server…</div>;
  if (status.status === "connected")
    return (
      <div className="mcp-status st-ok">
        <StatusShape status="connected" /> Connected in {(status.ms / 1000).toFixed(1)} s · {status.tools?.length ?? 0} tools found
      </div>
    );
  return (
    <div className={`mcp-status st-${status.status === "needs-auth" ? "auth" : status.status === "error" ? "err" : "none"}`}>
      <div className="mcp-status-line">
        <StatusShape status={status.status} />
        <span>
          {status.status === "needs-auth" ? (
            <>
              Needs sign-in. Run <code>claude mcp login {server.name}</code> in a terminal, or <code>/mcp</code> in Claude Code.
            </>
          ) : (
            status.error
          )}
        </span>
        <button className="btn push" onClick={onRetry} disabled={retrying}>
          {retrying ? "Checking…" : "Retry"}
        </button>
      </div>
    </div>
  );
}

/** env / headers with secrets masked; "show" reveals one for 10 s. */
function KeyValues({ server }: { server: McpServerInfo }) {
  const notify = useStore((s) => s.notify);
  const [shown, setShown] = useState<Record<string, string>>({});
  const show = async (key: string) => {
    try {
      const { value } = await api<{ value: string }>(`mcp/${server.scope}/${server.name}/secret${projectQuery()}${projectQuery() ? "&" : "?"}key=${encodeURIComponent(key)}`);
      setShown((s) => ({ ...s, [key]: value }));
      setTimeout(() => setShown((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== key))), 10_000);
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };
  return (
    <div className="kv-grid">
      {[...server.env, ...server.headers].map((p) => (
        <div key={p.key} className="kv-row">
          <span className="mono kv-key">{p.key}</span>
          <span className="mono kv-val">{shown[p.key] ?? p.value}</span>
          {p.secret && !p.value.startsWith("${") && server.scope !== "plugin" && (
            <button className="link-btn" onClick={() => show(p.key)} disabled={!!shown[p.key]}>
              show
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function ToolLevels({ tools, levels, disabled, onChange, limit }: { tools: NonNullable<McpTestResult["tools"]>; levels: Record<string, McpToolLevel>; disabled?: boolean; onChange: (tool: string, l: McpToolLevel) => void; limit?: number }) {
  const [all, setAll] = useState(false);
  const shown = all || !limit ? tools : tools.slice(0, limit);
  return (
    <>
      <div className="mcp-tools">
        {shown.map((t) => {
          const level = levels[t.name] ?? "asks";
          const on = level !== "hidden";
          return (
            <div key={t.name} className={`mcp-tool${on ? "" : " off"}`}>
              <label className="toggle">
                <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(t.name, e.target.checked ? (t.readOnly ? "allowed" : "asks") : "hidden")} />
                <span className="track" aria-hidden />
              </label>
              <span className="mcp-tool-text">
                <span className="mono">{t.name}</span>
                {t.description && <span className="muted small">{t.description}</span>}
              </span>
              {on ? (
                <select className={`level-select lv-${level}`} value={level} disabled={disabled} aria-label={`${t.name} permission`} onChange={(e) => onChange(t.name, e.target.value as McpToolLevel)}>
                  <option value="allowed">● allowed</option>
                  <option value="asks">○ asks you</option>
                </select>
              ) : (
                <span className="muted small">hidden</span>
              )}
            </div>
          );
        })}
      </div>
      {limit && !all && tools.length > limit && (
        <button type="button" className="link-btn more" onClick={() => setAll(true)}>
          + {tools.length - limit} more tools
        </button>
      )}
    </>
  );
}

interface Pair {
  key: string;
  value: string;
  secret: boolean;
}

/** Add or edit a server: 1 Pick → 2 Connect (test) → 3 Choose tools. */
function AddSheet({ edit, onClose }: { edit?: McpServerInfo; onClose: (selectKey?: string) => void }) {
  const roster = useStore((s) => s.roster);
  const project = useStore((s) => s.mcp?.project ?? null);
  const notify = useStore((s) => s.notify);
  const [picked, setPicked] = useState<string | null>(edit ? "edit" : null);
  const [name, setName] = useState(edit?.name ?? "");
  const [transport, setTransport] = useState<"stdio" | "http" | "sse">(edit?.transport ?? "stdio");
  const [target, setTarget] = useState(edit?.target ?? "");
  const [pairs, setPairs] = useState<Pair[]>(edit ? [...edit.env, ...edit.headers] : []);
  const [scope, setScope] = useState<"user" | "project">(edit?.scope === "project" ? "project" : project ? "project" : "user");
  const [test, setTest] = useState<McpTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [levels, setLevels] = useState<Record<string, McpToolLevel>>(edit?.levels ?? {});
  const [attach, setAttach] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const agents = roster ? Object.values(roster.resolved).filter((r) => !r.abstract) : [];

  const config = useMemo(() => {
    const obj = Object.fromEntries(pairs.filter((p) => p.key.trim()).map((p) => [p.key.trim(), p.value]));
    if (transport === "stdio") {
      const tok = tokenize(target);
      const words = "tokens" in tok ? tok.tokens : target.split(/\s+/);
      return { type: "stdio" as const, command: words[0] ?? "", args: words.slice(1), env: obj };
    }
    return { type: transport, url: target.trim(), headers: obj };
  }, [transport, target, pairs]);

  const pick = (c: CatalogueEntry | null) => {
    setPicked(c?.label ?? "hand");
    setTest(null);
    if (!c) return;
    setName(c.name);
    setTransport(c.transport);
    setTarget(c.command ?? c.url ?? "");
    setPairs(c.pairs ?? []);
  };
  const runTest = async () => {
    setTesting(true);
    setTest(null);
    try {
      const r = await api<McpTestResult>(`mcp/test${projectQuery()}`, { body: { config, keepFrom: edit ? { scope: edit.scope, name: edit.name } : undefined } });
      setTest(r);
      // Read-only tools start allowed; the rest ask; keep levels the EM already set.
      if (r.tools) setLevels((old) => Object.fromEntries(r.tools!.map((t) => [t.name, old[t.name] ?? (t.readOnly ? "allowed" : "asks")])));
    } catch (e) {
      setTest({ status: "error", ms: 0, error: (e as Error).message });
    } finally {
      setTesting(false);
    }
  };
  const connected = test?.status === "connected";
  const nameOk = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name);
  const canSave = nameOk && !!target.trim() && (connected || test?.status === "needs-auth" || test?.status === "unsupported");

  const save = async () => {
    setSaving(true);
    try {
      const r = await api<{ references: string[] }>(`mcp/${scope}/${name}${projectQuery()}`, {
        method: "PUT",
        body: { config, secretKeys: pairs.filter((p) => p.secret).map((p) => p.key), levels: connected ? levels : undefined, previous: edit ? { scope: edit.scope, name: edit.name } : undefined },
      });
      for (const id of attach) await attachToAgent(id, "mcp", name);
      await loadMcp();
      const st = useStore.getState();
      if (test) st.set({ mcpStatus: { ...st.mcpStatus, [`${scope}:${name}`]: { ...test, at: Date.now() } } });
      notify(
        r.references.length
          ? `Saved to .mcp.json. It holds ${r.references.join(", ")}: set those in your environment before starting Claude Code.`
          : `Saved ${name}. New Claude Code sessions load it${scope === "project" ? " after you approve it once" : ""}.`,
      );
      onClose(`${scope}:${name}`);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };

  const setPair = (i: number, p: Partial<Pair>) => setPairs((ps) => ps.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const step = (n: number, label: string, done: boolean, active: boolean) => (
    <span className={`step${done ? " done" : ""}${active ? " active" : ""}`}>
      {n} {label}
      {done && " ✓"}
    </span>
  );

  return (
    <div className="agent-editor sheet">
      <div className="ae-head">
        <div className="ae-title steps">
          <h3>{edit ? `Edit ${edit.name}` : "Add MCP server"}</h3>
          {step(1, "Pick", !!picked, !picked)}
          <span className="step-sep">—</span>
          {step(2, "Connect", connected, !!picked && !connected)}
          <span className="step-sep">—</span>
          {step(3, "Choose tools", false, connected)}
        </div>
        <button className="close" aria-label="Close" onClick={() => onClose()}>
          ×
        </button>
      </div>
      <div className="sheet-body">
        <div className="sheet-left">
          {!edit && (
            <>
              <div className="group-label flush">CATALOGUE</div>
              <div className="catalogue">
                {CATALOGUE.map((c) => (
                  <button key={c.label} className={`cat-card${picked === c.label ? " on" : ""}`} onClick={() => pick(c)}>
                    {c.label}
                  </button>
                ))}
                <button className={`cat-card dashed${picked === "hand" ? " on" : ""}`} onClick={() => pick(null)}>
                  Enter by hand
                </button>
              </div>
            </>
          )}
          {picked && (
            <div className="form">
              <div className="group-label flush">CONNECTION</div>
              <label>
                Name
                <input className="mono" value={name} onChange={(e) => setName(e.target.value)} placeholder="sentry" disabled={!!edit} />
              </label>
              <div className="seg-control" role="radiogroup" aria-label="Transport">
                <button type="button" role="radio" aria-checked={transport === "stdio"} className={transport === "stdio" ? "on" : ""} onClick={() => (setTransport("stdio"), setTest(null))}>
                  Local command
                </button>
                <button type="button" role="radio" aria-checked={transport !== "stdio"} className={transport !== "stdio" ? "on" : ""} onClick={() => (setTransport(transport === "sse" ? "sse" : "http"), setTest(null))}>
                  Remote URL{transport === "sse" ? " (SSE)" : ""}
                </button>
              </div>
              <input className="mono" aria-label={transport === "stdio" ? "Command" : "URL"} value={target} onChange={(e) => (setTarget(e.target.value), setTest(null))} placeholder={transport === "stdio" ? "npx -y @modelcontextprotocol/server-postgres postgresql://…" : "https://mcp.example.com/mcp"} />
              <span className="lbl">{transport === "stdio" ? "Environment and secrets" : "Headers and secrets"}</span>
              <div className="kv-edit">
                {pairs.map((p, i) => (
                  <div key={i} className="kv-edit-row">
                    <input className="mono" value={p.key} onChange={(e) => setPair(i, { key: e.target.value })} placeholder="KEY" aria-label="Name" />
                    <SecretInput value={p.value} secret={p.secret} onChange={(v) => setPair(i, { value: v })} />
                    <button type="button" className={`icon-btn small${p.secret ? " on" : ""}`} title={p.secret ? "Secret: masked, and kept out of .mcp.json" : "Mark as secret"} aria-pressed={p.secret} onClick={() => setPair(i, { secret: !p.secret })}>
                      🔒
                    </button>
                    <button type="button" className="icon-btn small" aria-label="Remove" onClick={() => setPairs(pairs.filter((_, j) => j !== i))}>
                      ×
                    </button>
                  </div>
                ))}
                <button type="button" className="link-btn left" onClick={() => setPairs([...pairs, { key: "", value: "", secret: false }])}>
                  + Add {transport === "stdio" ? "variable" : "header"}
                </button>
              </div>
              <div className="source-row">
                <span className="lbl">Scope</span>
                <div className="seg-control" role="radiogroup" aria-label="Scope">
                  <button type="button" role="radio" aria-checked={scope === "user"} className={scope === "user" ? "on" : ""} disabled={!!edit} onClick={() => setScope("user")}>
                    Mine
                  </button>
                  <button type="button" role="radio" aria-checked={scope === "project"} className={scope === "project" ? "on" : ""} disabled={!project || !!edit} title={project ? undefined : "Open a floor to save servers in its project"} onClick={() => setScope("project")}>
                    This project
                  </button>
                </div>
              </div>
              {scope === "project" && pairs.some((p) => p.secret) && <p className="muted small">Secrets are written to .mcp.json as $&#123;NAME&#125; references, not their values; set them in your environment.</p>}
              <button type="button" className="btn" onClick={runTest} disabled={testing || !target.trim()}>
                {testing ? "Connecting…" : connected ? "Test again" : "Test connection"}
              </button>
              {test && <McpStatusBox server={{ name: name || "server" }} status={test} retrying={testing} onRetry={runTest} />}
            </div>
          )}
        </div>
        <div className={`sheet-right${connected ? "" : " locked"}`}>
          <div className="ae-section-head">
            <span className="ae-h">Tools to expose</span>
            <span className="muted">Off means agents never see the tool.</span>
            {connected && (
              <button
                type="button"
                className="link-btn push"
                onClick={() => setLevels((l) => ({ ...l, ...Object.fromEntries((test!.tools ?? []).filter((t) => t.readOnly).map((t) => [t.name, "allowed" as const])) }))}
              >
                All read-only on
              </button>
            )}
          </div>
          {connected ? (
            <ToolLevels tools={test!.tools ?? []} levels={levels} limit={8} onChange={(tool, level) => setLevels((l) => ({ ...l, [tool]: level }))} />
          ) : (
            <p className="muted small">Test the connection to choose which tools agents get. {test?.status === "needs-auth" ? "This server needs a sign-in first; you can add it now and choose tools later." : ""}</p>
          )}
          {!edit && (
            <div className="ae-section">
              <span className="lbl">Attach to agents now (optional)</span>
              <div className="cap-chips">
                {agents.map((a) => (
                  <button key={a.id} type="button" className={`agent-chip pick${attach.includes(a.id) ? " on" : ""}`} aria-pressed={attach.includes(a.id)} onClick={() => setAttach(attach.includes(a.id) ? attach.filter((x) => x !== a.id) : [...attach, a.id])}>
                    <i style={{ background: a.avatar.shirt }} />
                    {a.displayName}
                    {attach.includes(a.id) && " ✓"}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="ae-foot">
        <button className="btn primary" onClick={save} disabled={saving || !canSave} title={canSave ? undefined : "Test the connection first"}>
          {saving ? "Saving…" : edit ? "Save" : "Add server"}
        </button>
        <button className="btn" onClick={() => onClose()}>
          {edit ? "Cancel" : "Back"}
        </button>
        <span className="ae-status">{scope === "project" ? `Saved to .mcp.json in ${project ? baseName(project) : "the project"}` : "Saved to your Claude Code user config"}</span>
      </div>
    </div>
  );
}

/** A value field that masks secrets; the eye shows it for 10 s. */
function SecretInput({ value, secret, onChange }: { value: string; secret: boolean; onChange: (v: string) => void }) {
  const [reveal, setReveal] = useState(false);
  useEffect(() => {
    if (!reveal) return;
    const t = setTimeout(() => setReveal(false), 10_000);
    return () => clearTimeout(t);
  }, [reveal]);
  const masked = value.startsWith("••••");
  return (
    <span className="secret-input">
      <input className="mono" type={secret && !reveal && !masked ? "password" : "text"} value={value} onChange={(e) => onChange(e.target.value)} placeholder="value" aria-label="Value" />
      {secret && !masked && value && (
        <button type="button" className="link-btn" onClick={() => setReveal(!reveal)}>
          {reveal ? "hide" : "show"}
        </button>
      )}
    </span>
  );
}
