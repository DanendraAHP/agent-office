import { api } from "../api.ts";
import { useStore } from "../store.ts";

export function SettingsPanel() {
  const settings = useStore((s) => s.settings);
  const set = useStore((s) => s.set);
  const notify = useStore((s) => s.notify);
  if (!settings) return null;
  const put = (body: Record<string, unknown>) => api("settings", { method: "PUT", body }).catch((e) => notify(e.message, "error"));
  return (
    <aside className="settings">
      <div className="roster-head">
        <h2>Settings</h2>
        <button className="close" onClick={() => set({ panel: "none" })}>×</button>
      </div>
      <label className="switch">
        <input type="checkbox" checked={settings.emAway} onChange={(e) => put({ emAway: e.target.checked })} />
        <span>
          <strong>EM away</strong>: send every approval straight to the terminal instead of the office inbox.
        </span>
      </label>
      <label>
        Hand a request back to the terminal after <strong>{settings.approvalTimeoutSec} s</strong>
        <input type="range" min={10} max={290} step={10} value={settings.approvalTimeoutSec} onChange={(e) => put({ approvalTimeoutSec: Number(e.target.value) })} />
      </label>
      <h3>Start a floor</h3>
      <p className="muted">Each Claude Code session is a floor. Start one with the Tech Lead as its main agent:</p>
      <pre>claude --agent claude-office:tech-lead</pre>
      <p className="muted">Name the floor from inside the session with <code>/claude-office:floor REV-123 date filter</code>, or click its name in the office.</p>
      <h3>Command line</h3>
      <pre>{`claude-office start | stop | status | open | url
claude-office sync [--project DIR] [--all]`}</pre>
    </aside>
  );
}
