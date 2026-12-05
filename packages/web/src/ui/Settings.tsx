// Settings (design 4d): a 400 px sheet in the inbox's place; the inbox folds to its rail meanwhile.
import { THEMES, type ThemeId } from "@claude-office/shared";
import { api, type Settings } from "../api.ts";
import { THEME_TITLE } from "../copy.ts";
import { useReducedMotion } from "../motion.ts";
import { useStore } from "../store.ts";
import { ThemeThumb } from "./ThemeThumb.tsx";

/** Change settings now (the office follows at once) and save them. */
export function putSettings(patch: Partial<Settings>) {
  const { settings, set, notify } = useStore.getState();
  if (!settings) return;
  set({ settings: { ...settings, ...patch } });
  api("settings", { method: "PUT", body: patch }).catch((e) => notify((e as Error).message, "error"));
}

export function SettingsPanel() {
  const settings = useStore((s) => s.settings);
  const set = useStore((s) => s.set);
  const reduced = useReducedMotion();
  if (!settings) return null;
  const theme = settings.theme ?? "modern";
  const pickTheme = (id: ThemeId) => id !== theme && putSettings({ theme: id });

  return (
    <aside className="settings" aria-label="Settings">
      <div className="settings-head">
        <h2>Settings</h2>
        <button className="close" aria-label="Close settings" onClick={() => set({ panel: "none" })}>
          ×
        </button>
      </div>

      <section aria-labelledby="set-theme">
        <h3 className="set-label" id="set-theme">
          THEME
        </h3>
        <div className="theme-cards" role="radiogroup" aria-labelledby="set-theme">
          {THEMES.map((id) => (
            <button key={id} type="button" role="radio" aria-checked={id === theme} className={`theme-card${id === theme ? " on" : ""}`} onClick={() => pickTheme(id)}>
              <div className="thumb" data-theme={id}>
                <ThemeThumb theme={id} />
              </div>
              <span className="theme-name">
                {THEME_TITLE[id]}
                {id === theme && <span aria-hidden> ✓</span>}
              </span>
            </button>
          ))}
          <p className="theme-note">Status meanings and shapes never change between themes. Only the shades shift.</p>
        </div>
        <label className="toggle set-toggle">
          <input type="checkbox" role="switch" checked={settings.themedNames} onChange={(e) => putSettings({ themedNames: e.target.checked })} />
          <span className="track" aria-hidden />
          Use themed names <span className="muted small">rooms, buttons, inbox title</span>
        </label>
        <label className={`toggle set-toggle${reduced ? " disabled" : ""}`}>
          <input type="checkbox" role="switch" checked={settings.ambient && !reduced} disabled={reduced} onChange={(e) => putSettings({ ambient: e.target.checked })} />
          <span className="track" aria-hidden />
          Ambient effects <span className="muted small">{reduced ? "off: your system asks for reduced motion" : "snow, flicker, holograms"}</span>
        </label>
      </section>

      <section aria-labelledby="set-approvals">
        <h3 className="set-label" id="set-approvals">
          APPROVALS
        </h3>
        <label className="toggle set-toggle">
          <input type="checkbox" role="switch" checked={settings.emAway} onChange={(e) => putSettings({ emAway: e.target.checked })} />
          <span className="track" aria-hidden />
          <span>
            <strong>EM away</strong>: send every approval straight to the terminal
          </span>
        </label>
        <label className="set-range">
          <span>Hand a request back to the terminal after</span>
          <strong>{settings.approvalTimeoutSec} s</strong>
          <input type="range" min={10} max={290} step={10} value={settings.approvalTimeoutSec} onChange={(e) => putSettings({ approvalTimeoutSec: Number(e.target.value) })} />
        </label>
      </section>

      <section aria-labelledby="set-start">
        <h3 className="set-label" id="set-start">
          START A FLOOR
        </h3>
        <p>Each Claude Code session is a floor. Start one with the Tech Lead as its main agent:</p>
        <pre>claude --agent claude-office:tech-lead</pre>
        <p className="muted small">
          Name it from inside the session with <code>/claude-office:floor REV-123 date filter</code>, or click its name in the office.
        </p>
        <p className="muted small">
          More commands: <span className="mono">claude-office start · stop · status · open · url · sync</span>
        </p>
      </section>
    </aside>
  );
}
