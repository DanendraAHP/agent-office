import { useMemo, useState } from "react";
import { api } from "../api.ts";
import { useLayout, useStore } from "../store.ts";
import { baseName, STATUS_COLOR, visibleAgents } from "../view.ts";
import { computeSeating } from "@claude-office/shared";

export function FloorHeader() {
  const office = useStore((s) => s.office);
  const floorId = useStore((s) => s.floorId);
  const roster = useStore((s) => s.roster);
  const now = useStore((s) => s.now);
  const editing = useStore((s) => s.editing);
  const notify = useStore((s) => s.notify);
  const layout = useLayout();
  const [renaming, setRenaming] = useState<string | null>(null);

  const floor = floorId ? office?.floors[floorId] : undefined;
  const counts = useMemo(() => {
    const agents = visibleAgents(office, floorId, now).filter((a) => a.status !== "done");
    const absent = layout && roster ? computeSeating({ layout, roster: roster.resolved, agents }).idle.length : 0;
    return {
      working: agents.filter((a) => a.status === "working").length,
      reviewing: agents.filter((a) => a.status === "reviewing").length,
      waiting: office?.inbox.filter((i) => i.sessionId === floorId).length ?? 0,
      idle: agents.filter((a) => a.status === "idle").length,
      absent,
    };
  }, [office, floorId, now, layout, roster]);

  if (editing) return <div className="floor-header"><strong>Office editor</strong><span className="muted"> · drag to move, use the panel on the right to add rooms and furniture · right-drag pans · wheel zooms</span></div>;
  if (!floor) return <div className="floor-header muted">No floor selected</div>;

  const canResume = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(floor.sessionId);
  const reopen = () =>
    api<{ terminal: string }>(`floors/${floor.sessionId}/reopen`, { body: {} })
      .then((r) => notify(`Reopened "${floor.name}" in ${r.terminal}.`))
      .catch((e) => notify(e.message, "error"));

  const saveName = async () => {
    const name = renaming?.trim();
    setRenaming(null);
    if (!name || name === floor.name) return;
    await api(`floors/${floor.sessionId}`, { body: { name } }).catch((e) => notify(e.message, "error"));
  };

  return (
    <div className="floor-header">
      <div className="floor-line">
        Floor{" "}
        {renaming !== null ? (
          <input className="rename" autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} onBlur={saveName} onKeyDown={(e) => e.key === "Enter" && saveName()} />
        ) : (
          <strong className="editable" title="Click to rename" onClick={() => setRenaming(floor.name)}>
            {floor.name}
          </strong>
        )}
        {floor.lastPrompt && (
          <>
            {" "}· task: <strong>{floor.lastPrompt}</strong>
          </>
        )}
        <span className="muted"> · {baseName(floor.cwd)}</span>
        {floor.launch?.state === "starting" && <span className="launch-state"> · starting in {floor.launch.terminal}…</span>}
        {floor.launch?.state === "running" && !floor.endedAt && floor.sessionCwd && <span className="muted"> · open in {floor.launch.terminal}</span>}
        {(floor.launch?.state === "running" || floor.launch?.state === "starting") && !floor.endedAt && !floor.sessionCwd && now - floor.launch.at > 6000 && (
          <div className="terminal-hint">
            Claude Code is open in {floor.launch.terminal}. {floor.launch.task ? "If it doesn't start, check the terminal:" : "Type your first task there."} the first time you use a
            folder, Claude Code asks whether you trust it.
          </div>
        )}
        {floor.launch?.state === "failed" && <span className="launch-state failed"> · couldn't start: {floor.launch.error ?? "unknown error"}</span>}
        {floor.launch?.state === "closed" && floor.launch.error && <span className="launch-state failed"> · {floor.launch.error}</span>}
        {floor.endedAt && canResume && (
          <button className="btn small-btn" onClick={reopen}>
            Reopen in terminal
          </button>
        )}
        {floor.endedAt && (
          <button className="link-btn" onClick={() => api(`floors/${floor.sessionId}`, { method: "DELETE" }).catch((e) => notify(e.message, "error"))}>
            remove floor
          </button>
        )}
      </div>
      <div className="legend">
        <span><i style={{ background: STATUS_COLOR.working }} />Working <b>{counts.working}</b></span>
        <span><i style={{ background: STATUS_COLOR.reviewing }} />Reviewing <b>{counts.reviewing}</b></span>
        <span><i style={{ background: STATUS_COLOR.waiting }} />Waiting for you <b>{counts.waiting}</b></span>
        <span><i style={{ background: STATUS_COLOR.idle }} />Idle <b>{counts.idle}</b></span>
        <span><i className="hollow" />Not on this task <b>{counts.absent}</b></span>
      </div>
    </div>
  );
}
