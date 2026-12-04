// Directory › Tools: built-in tools (read-only, with their permission level), the EM's script tools
// (with a test run), and MCP tools by server.
import { placeholders, scriptToolId, validateScriptTool, type ScriptRisk, type ScriptTool } from "@claude-office/shared";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api.ts";
import { BUILT_IN_INFO, RISK_LEVEL, toolUsage } from "../catalogView.ts";
import { loadCatalog, mcpKey, projectQuery, useStore } from "../store.ts";
import { attachToAgent } from "./attach.ts";
import { Level } from "./Capabilities.tsx";

type Selection = { kind: "builtin"; name: string } | { kind: "script"; name: string } | { kind: "mcp"; tool: string } | { kind: "new" } | null;

interface RunResult {
  argv: string[];
  exitCode: number | null;
  durationMs: number;
  output: string;
  truncated: boolean;
  timedOut: boolean;
  error?: string;
}

const RISKS: Array<{ id: ScriptRisk; name: string; hint: string }> = [
  { id: "allow", name: "Allowed", hint: "Read-only or safe: runs without asking" },
  { id: "ask", name: "Ask me", hint: "Changes things: lands in your inbox" },
  { id: "deny", name: "Never", hint: "Listed, but agents are refused" },
];

const agentsLabel = (n: number) => `${n} agent${n === 1 ? "" : "s"}`;

export function ToolsSection() {
  const catalog = useStore((s) => s.catalog);
  const roster = useStore((s) => s.roster);
  const mcp = useStore((s) => s.mcp);
  const mcpStatus = useStore((s) => s.mcpStatus);
  const ret = useStore((s) => s.directoryReturn);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Selection>(ret?.kind === "tools" ? { kind: "new" } : null);
  const [allBuiltIn, setAllBuiltIn] = useState(false);
  const [openServers, setOpenServers] = useState<string[]>([]);

  useEffect(() => {
    if (ret?.kind === "tools") setSelected({ kind: "new" });
  }, [ret]);

  const q = query.trim().toLowerCase();
  const match = (s: string) => !q || s.toLowerCase().includes(q);
  const count = (tool: string) => (roster ? toolUsage(roster.resolved, tool).agents.length : 0);
  const builtIn = (catalog?.builtIn ?? []).filter((t) => match(t.name));
  const scripts = (catalog?.scripts ?? []).filter((t) => match(t.name) || match(t.description));
  // Configured servers with the tools their last test found, plus MCP tools agents name for servers not configured here.
  const mcpServers = useMemo(() => {
    const by = new Map<string, string[]>();
    for (const s of mcp?.servers ?? []) {
      if (s.scope === "plugin") continue;
      const tested = mcpStatus[mcpKey(s)]?.tools ?? [];
      by.set(s.name, [...new Set([...(by.get(s.name) ?? []), ...tested.map((t) => `mcp__${s.name}__${t.name}`)])]);
    }
    for (const t of roster?.templates ?? [])
      for (const tool of [...(t.tools?.add ?? []), ...(t.tools?.remove ?? [])]) {
        const m = /^mcp__(.+?)__(.+)$/.exec(tool);
        if (m && !tool.startsWith("mcp__plugin_claude-office_office__")) by.set(m[1], [...new Set([...(by.get(m[1]) ?? []), tool])]);
      }
    return [...by].sort();
  }, [roster, mcp, mcpStatus]);
  const serverInfo = (name: string) => mcp?.servers.find((s) => s.name === name && s.scope !== "plugin");
  const visibleBuiltIn = allBuiltIn || q ? builtIn : builtIn.slice(0, 6);
  const isSel = (s: Selection) => JSON.stringify(s) === JSON.stringify(selected);
  const current = selected?.kind === "script" ? catalog?.scripts.find((t) => t.name === selected.name) : undefined;

  return (
    <div className="cat-split tools">
      <div className="cat-list">
        <div className="tree-actions">
          <input className="tree-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tools" aria-label="Search tools" />
          <button className="btn primary" onClick={() => setSelected({ kind: "new" })}>
            Add script tool
          </button>
        </div>
        <div className="cat-rows">
          <div className="group-label">BUILT-IN · READ ONLY</div>
          {visibleBuiltIn.map((t) => (
            <button key={t.name} className={`tool-row${isSel({ kind: "builtin", name: t.name }) ? " active" : ""}`} onClick={() => setSelected({ kind: "builtin", name: t.name })}>
              <span className="tool-name">{t.name}</span>
              <Level level={t.level} />
              <span className="tool-count">{agentsLabel(count(t.name))}</span>
            </button>
          ))}
          {!allBuiltIn && !q && builtIn.length > 6 && (
            <button className="link-btn more" onClick={() => setAllBuiltIn(true)}>
              + {builtIn.length - 6} more
            </button>
          )}
          <div className="group-label">SCRIPTS · YOURS</div>
          {scripts.map((t) => (
            <button key={t.name} className={`tool-row${isSel({ kind: "script", name: t.name }) ? " active" : ""}`} onClick={() => setSelected({ kind: "script", name: t.name })}>
              <span className="tool-name mono">{t.name}</span>
              <Level level={RISK_LEVEL[t.risk]} />
              <span className="tool-count">{count(scriptToolId(t.name)) || "—"}</span>
            </button>
          ))}
          {selected?.kind === "new" && (
            <div className="tool-row active draft">
              <span className="tool-name mono">new script tool</span>
              <span className="tool-count">draft</span>
            </div>
          )}
          {!scripts.length && selected?.kind !== "new" && <p className="muted small pad">Commands agents may run, like a linter or a seed script.</p>}
          <div className="group-label">MCP · BY SERVER</div>
          {mcpServers.map(([server, tools]) => {
            const open = openServers.includes(server) || !!q;
            return (
              <div key={server}>
                <button className="tool-row server" aria-expanded={open} onClick={() => setOpenServers(open ? openServers.filter((x) => x !== server) : [...openServers, server])}>
                  <span className="caret">{open ? "▾" : "▸"}</span>
                  <span className="tool-name mono">{server}</span>
                  {(() => {
                    const info = serverInfo(server);
                    const st = info ? mcpStatus[mcpKey(info)]?.status : undefined;
                    if (st === "needs-auth") return <span className="tool-count warn">needs sign-in</span>;
                    if (st === "error") return <span className="tool-count err">error</span>;
                    return <span className="tool-count">{tools.length} tools</span>;
                  })()}
                </button>
                {open &&
                  tools.filter(match).map((tool) => (
                    <button key={tool} className={`tool-row sub${isSel({ kind: "mcp", tool }) ? " active" : ""}`} onClick={() => setSelected({ kind: "mcp", tool })}>
                      <span className="tool-name mono">{tool.replace(/^mcp__.+?__/, "")}</span>
                      {(() => {
                        const lv = serverInfo(server)?.levels[tool.replace(/^mcp__.+?__/, "")];
                        return <Level level={lv === "hidden" ? "blocked" : lv === "allowed" ? "allowed" : "asks"} />;
                      })()}
                      <span className="tool-count">{agentsLabel(count(tool))}</span>
                    </button>
                  ))}
              </div>
            );
          })}
          {!mcpServers.length && <p className="muted small pad">Add MCP servers in MCP servers; their tools show up here.</p>}
        </div>
      </div>
      <div className="editor">
        {selected?.kind === "new" ? (
          <ScriptToolEditor key="new" onDone={(name) => setSelected(name ? { kind: "script", name } : null)} />
        ) : selected?.kind === "script" && current ? (
          <ScriptToolEditor key={current.name} tool={current} onDone={(name) => setSelected(name ? { kind: "script", name } : null)} />
        ) : selected?.kind === "builtin" ? (
          <BuiltInTool name={selected.name} />
        ) : selected?.kind === "mcp" ? (
          <McpTool tool={selected.tool} />
        ) : (
          <div className="muted empty">Pick a tool to see who uses it, or add a script tool: a command your agents may run, with the risk level you choose.</div>
        )}
      </div>
    </div>
  );
}

function UsedBy({ tool, kind = "tools" }: { tool: string; kind?: "tools" }) {
  const roster = useStore((s) => s.roster);
  if (!roster) return null;
  const usage = toolUsage(roster.resolved, tool);
  const attachable = Object.values(roster.resolved).filter((r) => !r.abstract && !usage.agents.some((a) => a.id === r.id));
  return (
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
          <select className="attach-select" value="" aria-label="Attach to agent" onChange={(e) => e.target.value && attachToAgent(e.target.value, kind, tool)}>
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
  );
}

function BuiltInTool({ name }: { name: string }) {
  const catalog = useStore((s) => s.catalog);
  const home = useStore((s) => s.home);
  const level = catalog?.builtIn.find((t) => t.name === name)?.level ?? "asks";
  return (
    <div className="agent-editor">
      <div className="ae-head">
        <div className="ae-title">
          <h3>{name}</h3>
          <div className="chain">Built into Claude Code</div>
        </div>
      </div>
      <div className="ae-body">
        <p>{BUILT_IN_INFO[name] ?? "A Claude Code tool."}</p>
        <div className="ae-section">
          <span className="lbl">Permission</span>
          <div className="row-inline">
            <Level level={level} />
            <span className="muted small">
              {catalog?.sources.length ? `From your Claude Code settings (${catalog.sources.map((s) => s.replace(home, "~")).join(", ")}) and its defaults.` : "Claude Code's default for this tool."} Change it with /permissions in Claude Code.
            </span>
          </div>
        </div>
        <UsedBy tool={name} />
      </div>
    </div>
  );
}

function McpTool({ tool }: { tool: string }) {
  const m = /^mcp__(.+?)__(.+)$/.exec(tool);
  return (
    <div className="agent-editor">
      <div className="ae-head">
        <div className="ae-title">
          <h3 className="mono">{m?.[2] ?? tool}</h3>
          <div className="chain">MCP server {m?.[1]}</div>
        </div>
      </div>
      <div className="ae-body">
        <p className="muted">Change whether agents may use it, and its permission, on the server's page in MCP servers.</p>
        <UsedBy tool={tool} />
      </div>
    </div>
  );
}

function ScriptToolEditor({ tool, onDone }: { tool?: ScriptTool; onDone: (name: string | null) => void }) {
  const catalog = useStore((s) => s.catalog);
  const ret = useStore((s) => s.directoryReturn);
  const set = useStore((s) => s.set);
  const notify = useStore((s) => s.notify);
  const isNew = !tool;
  const [t, setT] = useState<ScriptTool>(tool ?? { name: "", description: "", command: "", cwd: "", argsHint: "", risk: "ask" });
  const [values, setValues] = useState<Record<string, string>>({});
  const [run, setRun] = useState<RunResult | null>(null);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const update = (p: Partial<ScriptTool>) => setT((x) => ({ ...x, ...p }));
  const args = placeholders(t.command);
  const errors = validateScriptTool(t);
  const fromAgent = isNew && ret?.kind === "tools";

  const save = async (attachBack = false) => {
    setBusy(true);
    try {
      const { tool: saved } = await api<{ tool: ScriptTool }>(`tools/${isNew ? t.name : tool!.name}`, { method: "PUT", body: { tool: t, create: isNew } });
      await loadCatalog();
      notify(`${isNew ? "Added" : "Saved"} ${saved.name}. Sessions see it as a tool of the office MCP server.`);
      if (attachBack && ret) {
        set({ pendingAttach: { kind: "tools", value: scriptToolId(saved.name) }, directoryReturn: null, directorySection: "roster" });
        return;
      }
      onDone(saved.name);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!tool || !confirm(`Delete the script tool ${tool.name}? Agents that list it lose it.`)) return;
    try {
      await api(`tools/${tool.name}`, { method: "DELETE" });
      await loadCatalog();
      onDone(null);
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };
  const testRun = async () => {
    setRunning(true);
    setRun(null);
    try {
      setRun(await api<RunResult>(`tools/test${projectQuery()}`, { body: { tool: t, values } }));
    } catch (e) {
      setRun({ argv: [], exitCode: null, durationMs: 0, output: "", truncated: false, timedOut: false, error: (e as Error).message });
    } finally {
      setRunning(false);
    }
  };
  const cancel = () => (fromAgent ? set({ directoryReturn: null, directorySection: "roster" }) : onDone(null));

  return (
    <div className="agent-editor">
      <div className="ae-head">
        <div className="ae-title">
          <h3>
            {isNew ? "Add script tool" : <span className="mono">{tool!.name}</span>} <span className="muted small">A command or script that agents may run</span>
          </h3>
        </div>
      </div>
      <div className="ae-body">
        <div className="form">
          <div className="row2">
            <label>
              Name
              <input className="mono" value={t.name} onChange={(e) => update({ name: e.target.value.toLowerCase() })} placeholder="lint-sql" autoFocus={isNew} />
            </label>
            <label>
              Working folder
              <input className="mono" value={t.cwd ?? ""} onChange={(e) => update({ cwd: e.target.value })} placeholder="<project>" />
            </label>
          </div>
          <label>
            <span>
              Command <span className="muted">{"{name}"} becomes an argument agents fill in. No shell: use bash or cmd /c for shell features.</span>
            </span>
            <input className="mono cmd" value={t.command} onChange={(e) => update({ command: e.target.value })} placeholder="./scripts/lint-sql.sh {files}" />
          </label>
          <div className="row2">
            <label>
              Description
              <input value={t.description} onChange={(e) => update({ description: e.target.value })} placeholder="Lint SQL files with sqlfluff using the repo config" />
            </label>
            <label>
              Arguments hint
              <input className="mono" value={t.argsHint ?? ""} onChange={(e) => update({ argsHint: e.target.value })} placeholder="files: one or more .sql paths" />
            </label>
          </div>
          <div className="ae-section">
            <span className="lbl">Risk and permission</span>
            <div className="risk-cards" role="radiogroup" aria-label="Risk">
              {RISKS.map((r) => (
                <button key={r.id} type="button" role="radio" aria-checked={t.risk === r.id} className={`risk-card rk-${r.id}${t.risk === r.id ? " on" : ""}`} onClick={() => update({ risk: r.id })}>
                  <span className="rc-name">
                    <i />
                    {r.name}
                    {t.risk === r.id && <span className="mc-check">✓</span>}
                  </span>
                  <span className="rc-hint">{r.hint}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="ae-section">
            <div className="test-head">
              <span className="lbl">Test run</span>
              <div className="test-args">
                {(args.length ? args : ["args"]).map((a) => (
                  <input key={a} className="mono" aria-label={a} placeholder={args.length ? a : "arguments (optional)"} value={values[a] ?? ""} onChange={(e) => setValues({ ...values, [a]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && testRun()} />
                ))}
                <button type="button" className="btn" onClick={testRun} disabled={running || !t.command.trim()}>
                  {running ? "Running…" : "▶ Run"}
                </button>
              </div>
            </div>
            {run && (
              <>
                <pre className="preview run-out">
                  {run.argv.length > 0 && <div className="muted">$ {run.argv.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")}</div>}
                  {run.error ? <div className="err">{run.error}</div> : run.output.trimEnd()}
                  {run.truncated && <div className="muted">… output cut short</div>}
                  {!run.error && <div className="muted">{run.timedOut ? "stopped: took longer than 30 s" : `exit ${run.exitCode} · ${(run.durationMs / 1000).toFixed(2)} s`}</div>}
                </pre>
                <p className="muted small">
                  {run.error
                    ? catalog?.project
                      ? "Fix the command and run it again."
                      : "Open a floor so the test can run in its project folder."
                    : run.exitCode === 0
                      ? "It ran and returned exit 0. Agents see the same output."
                      : `It ran and returned exit ${run.exitCode}. Agents see the same output, so a linter's non-zero exit is fine.`}
                </p>
              </>
            )}
          </div>
          {!isNew && <UsedBy tool={scriptToolId(tool!.name)} />}
          {errors.length > 0 && (t.name || t.command || t.description) && (
            <ul className="errors">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="ae-foot">
        <button className="btn primary" disabled={busy || errors.length > 0} onClick={() => save()}>
          {isNew ? "Add tool" : "Save"}
        </button>
        {fromAgent && (
          <button className="btn" disabled={busy || errors.length > 0} onClick={() => save(true)}>
            Add and attach to {ret!.agentName}
          </button>
        )}
        {(isNew || fromAgent) && (
          <button className="btn ghost" onClick={cancel}>
            Cancel
          </button>
        )}
        {!isNew && (
          <button className="btn danger" onClick={remove}>
            Delete
          </button>
        )}
        {fromAgent && <span className="ae-status">Opened from {ret!.agentName} › + Add tool</span>}
      </div>
    </div>
  );
}
