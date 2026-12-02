// The 44 px strip under the top bar. It is the only place for empty, loading, offline and launch
// messages, so nothing ever covers the office.
import { computeSeating, roleFromAgentType, type Floor } from "@claude-office/shared";
import { useMemo, useRef, useState } from "react";
import { api } from "../api.ts";
import { toggleEditing, useCopy, useLayout, useStore } from "../store.ts";
import { hhmm, shortPath, stripState, type FloorCounts, type StripState } from "../strip.ts";
import { clockLabel, timeAgo, visibleAgents } from "../view.ts";
import { Glyph } from "./Glyph.tsx";

export function FloorStrip() {
  const connection = useStore((s) => s.connection);
  const attempt = useStore((s) => s.connAttempt);
  const lastSeen = useStore((s) => s.lastSeen);
  const editing = useStore((s) => s.editing);
  const office = useStore((s) => s.office);
  const floorId = useStore((s) => s.floorId);
  const roster = useStore((s) => s.roster);
  const now = useStore((s) => s.now);
  const hiddenHints = useStore((s) => s.hiddenHints);
  const layout = useLayout();

  const agents = useMemo(() => visibleAgents(office, floorId, now), [office, floorId, now]);
  const absent = useMemo(
    () => (layout && roster && !editing ? computeSeating({ layout, roster: roster.resolved, agents: agents.filter((a) => a.status !== "done") }).idle.length : 0),
    [layout, roster, agents, editing],
  );
  const state = stripState({ connection, attempt, lastSeen, editing, office, floorId, now, hiddenHints, absent }, agents);
  return <StripView state={state} />;
}

function StripView({ state }: { state: StripState }) {
  switch (state.kind) {
    case "connecting":
      return (
        <div className="strip" role="status">
          <Glyph kind="starting" label="Connecting" />
          <span className="muted">Connecting to the office…</span>
        </div>
      );
    case "offline":
      return <OfflineStrip attempt={state.attempt} asOf={state.asOf} />;
    case "editing":
      return <EditingStrip />;
    case "empty":
      return <EmptyStrip />;
    case "no-floor":
      return (
        <div className="strip">
          <span className="muted">Pick a floor above.</span>
        </div>
      );
    case "failed":
      return <FailedStrip floor={state.floor} error={state.error} />;
    case "hint":
      return <HintStrip floor={state.floor} terminal={state.terminal} />;
    case "starting":
    case "closed":
    case "live":
      return <FloorLine state={state} />;
  }
}

function OfflineStrip({ attempt, asOf }: { attempt: number; asOf: number | null }) {
  const retry = useStore((s) => s.retry);
  return (
    <div className="strip warn" role="alert">
      <Glyph kind="starting" label="Reconnecting" />
      <strong className="strong">Office server is offline. Reconnecting… attempt {attempt}</strong>
      <span className="shrink">
        {asOf !== null ? (
          <>Showing the last known state from {hhmm(asOf)}. Agents keep working; their prompts fall back to the terminal.</>
        ) : (
          <>
            Start it with <code>claude-office start</code>, or run <code>/claude-office:office</code> in Claude Code.
          </>
        )}
      </span>
      <button className="btn warn-btn push" onClick={retry}>
        Retry now
      </button>
    </div>
  );
}

function EditingStrip() {
  const draft = useStore((s) => s.draft);
  const layouts = useStore((s) => s.layouts);
  const dirty = useStore((s) => s.dirty);
  const changes = useStore((s) => Math.abs(s.past.length - s.savedDepth) || 1);
  const name = layouts.find((l) => l.id === draft?.id)?.name ?? draft?.name ?? "Office";
  return (
    <div className="strip warn editing-strip">
      <strong className="strong">Office editor</strong>
      <span className="shrink">
        {name} · {dirty ? `${changes} unsaved change${changes === 1 ? "" : "s"}` : "no unsaved changes"}
      </span>
      <span className="push hint-keys">Drag to move · right-drag pans · wheel zooms · R rotates · Delete removes</span>
      <button className="btn accent" onClick={toggleEditing}>
        Exit editor
      </button>
    </div>
  );
}

function EmptyStrip() {
  const set = useStore((s) => s.set);
  const t = useCopy();
  return (
    <div className="strip">
      <strong>No floors yet.</strong>
      <button className="btn primary" onClick={() => set({ newFloorOpen: true, newFloorPrefill: null })}>
        + {t("newFloor")}
      </button>
      <span className="text-2 shrink">opens Claude Code in a terminal for one of your projects.</span>
      <span className="muted push nowrap">Sessions you start yourself show up too:</span>
      <code className="nowrap">claude --agent claude-office:tech-lead</code>
    </div>
  );
}

function FailedStrip({ floor, error }: { floor: Floor; error: string }) {
  const set = useStore((s) => s.set);
  const notify = useStore((s) => s.notify);
  const retry = () =>
    set({
      newFloorOpen: true,
      newFloorPrefill: {
        cwd: floor.cwd,
        name: floor.name,
        agent: floor.launch?.agent ? roleFromAgentType(floor.launch.agent) : null,
        prompt: floor.launch?.task,
        replaces: floor.sessionId,
      },
    });
  return (
    <div className="strip danger" role="alert">
      <span className="floor-id">{floor.name}</span>
      <span className="shrink">Couldn't start: {error}</span>
      <button className="btn push" onClick={retry}>
        Edit and retry
      </button>
      <button className="link-btn danger-link" onClick={() => removeFloor(floor, notify)}>
        Remove floor
      </button>
    </div>
  );
}

function HintStrip({ floor, terminal }: { floor: Floor; terminal: string }) {
  const set = useStore((s) => s.set);
  const hidden = useStore((s) => s.hiddenHints);
  return (
    <div className="strip warn hint-strip" role="status">
      <span className="floor-id">{floor.name}</span>
      <span className="shrink">
        Claude Code is open in {terminal}. <strong>{floor.launch?.task ? "If it doesn't start, check the terminal." : "Type your first task there."}</strong> The first time you use a folder,
        Claude Code asks whether you trust it.
      </span>
      <button className="link-btn warn-link push" onClick={() => set({ hiddenHints: [...hidden, floor.sessionId] })}>
        Hide
      </button>
    </div>
  );
}

/** The normal strip for a floor: name, task, folder, then status on the right. */
function FloorLine({ state }: { state: Extract<StripState, { kind: "starting" | "closed" | "live" }> }) {
  const floor = state.floor;
  const home = useStore((s) => s.home);
  const now = useStore((s) => s.now);
  const notify = useStore((s) => s.notify);
  const t = useCopy();
  const [renaming, setRenaming] = useState<string | null>(null);
  const cancelled = useRef(false);

  const saveName = async () => {
    const name = renaming?.trim();
    setRenaming(null);
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    if (!name || name === floor.name) return;
    await api(`floors/${floor.sessionId}`, { body: { name } }).catch((e) => notify(e.message, "error"));
  };

  if (renaming !== null) {
    return (
      <div className="strip">
        <input
          className="rename"
          autoFocus
          aria-label="Floor name"
          value={renaming}
          onChange={(e) => setRenaming(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.stopPropagation();
              cancelled.current = true;
              e.currentTarget.blur();
            }
          }}
        />
        <span className="muted small">Enter saves · Esc cancels</span>
      </div>
    );
  }

  const task = floor.lastPrompt ?? floor.launch?.task;
  return (
    <div className="strip">
      <div className="strip-left">
        <button className="floor-id editable" title="Click to rename" onClick={() => setRenaming(floor.name)}>
          {floor.name}
        </button>
        {task && (
          <>
            <span className="muted">{t("task")}</span>
            <span className="task">{task}</span>
          </>
        )}
        <span className="folder" title={floor.cwd}>
          {shortPath(floor.cwd, home)}
          {state.kind === "live" && state.openIn && ` · open in ${state.openIn}`}
        </span>
      </div>
      {state.kind === "starting" && (
        <span className="push launching">
          <Glyph kind="starting" /> Starting in {state.terminal}…
        </span>
      )}
      {state.kind === "closed" && <ClosedActions floor={floor} error={state.error} now={now} />}
      {state.kind === "live" && <Legend counts={state.counts} quiet={state.quiet} lastActivity={floor.updatedAt} now={now} />}
    </div>
  );
}

function ClosedActions({ floor, error, now }: { floor: Floor; error?: string; now: number }) {
  const notify = useStore((s) => s.notify);
  const canResume = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(floor.sessionId);
  const reopen = () =>
    api<{ terminal: string }>(`floors/${floor.sessionId}/reopen`, { body: {} })
      .then((r) => notify(`Reopened "${floor.name}" in ${r.terminal}.`))
      .catch((e) => notify(e.message, "error"));
  return (
    <>
      <span className="closed-at nowrap">
        <Glyph kind="closed" /> Closed {clockLabel(floor.endedAt!, now)}
      </span>
      {error && <span className="error-text shrink">{error}</span>}
      <span className="push" />
      {canResume && (
        <button className="btn" onClick={reopen}>
          Reopen in terminal
        </button>
      )}
      <button className="link-btn muted-link" onClick={() => removeFloor(floor, notify)}>
        Remove floor
      </button>
    </>
  );
}

function Legend({ counts, quiet, lastActivity, now }: { counts: FloorCounts; quiet: boolean; lastActivity: number; now: number }) {
  const t = useCopy();
  return (
    <div className="legend push" aria-label="Agents on this floor">
      {quiet ? (
        <span className="muted">All quiet · last activity {timeAgo(lastActivity, now)}</span>
      ) : (
        <>
          <span>
            <Glyph kind="working" />
            Working <b>{counts.working}</b>
          </span>
          <span>
            <Glyph kind="reviewing" />
            Reviewing <b>{counts.reviewing}</b>
          </span>
          <span>
            <Glyph kind="waiting" />
            Waiting for you <b>{counts.waiting}</b>
          </span>
        </>
      )}
      <span>
        <Glyph kind="idle" />
        Idle <b>{counts.idle}</b>
      </span>
      <span>
        <Glyph kind="absent" />
        Not on this {t("task")} <b>{counts.absent}</b>
      </span>
    </div>
  );
}

function removeFloor(floor: Floor, notify: (text: string, kind?: "info" | "error") => void) {
  api(`floors/${floor.sessionId}`, { method: "DELETE" }).catch((e) => notify(e.message, "error"));
}
