import type { InboxItem, OfficeState } from "@claude-office/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { cardTiming, LEAVE_MS, leaveKind, parseDiff, type LeaveKind } from "../inboxView.ts";
import { useCopy, useStore, type RosterData } from "../store.ts";
import { agentNames, visibleAgents } from "../view.ts";
import { Glyph } from "./Glyph.tsx";
import { answer, answeredHere, handBack, shortcutTarget, undoHandBack, type InboxAction } from "./inboxActions.ts";

/** The inbox column: a 360 px panel, or a 52 px rail when folded. */
export function InboxColumn() {
  // In the Directory the inbox stays a rail (new cards peek) unless the EM pinned it open.
  // Settings takes the panel's place, so the inbox folds to its rail while it is open.
  const open = useStore((s) => s.rail.open && s.panel !== "settings" && (s.panel !== "directory" || s.rail.mode === "pinned"));
  return open ? <InboxPanel /> : <InboxRail />;
}

interface Departed {
  item: InboxItem;
  kind: LeaveKind;
  at: number;
}

/** Cards that just left the inbox, kept for a moment: a short collapse, or a receipt that fades. */
function useDepartures(items: InboxItem[]): Departed[] {
  const prev = useRef(new Map<string, InboxItem>());
  const [gone, setGone] = useState<Departed[]>([]);
  const ids = useMemo(() => new Set(items.map((i) => i.id)), [items]);
  // Found during render, so the card turns into its leaving state in the same frame it disappears.
  const fresh = useMemo<Departed[]>(() => {
    const now = Date.now();
    return [...prev.current.values()].filter((i) => !ids.has(i.id)).map((item) => ({ item, kind: leaveKind(answeredHere.get(item.id), item.expiresAt, now), at: now }));
  }, [ids]);
  useEffect(() => {
    prev.current = new Map(items.map((i) => [i.id, i]));
    if (!fresh.length) return;
    for (const d of fresh) answeredHere.delete(d.item.id);
    const freshIds = new Set(fresh.map((d) => d.item.id));
    setGone((g) => [...g.filter((d) => !ids.has(d.item.id) && !freshIds.has(d.item.id)), ...fresh]);
  }, [fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!gone.length) return;
    const next = Math.min(...gone.map((d) => d.at + LEAVE_MS[d.kind]));
    const t = setTimeout(() => setGone((g) => g.filter((d) => Date.now() < d.at + LEAVE_MS[d.kind])), Math.max(0, next - Date.now()) + 20);
    return () => clearTimeout(t);
  }, [gone]);
  const freshIds = new Set(fresh.map((d) => d.item.id));
  return [...gone.filter((d) => !freshIds.has(d.item.id)), ...fresh];
}

function InboxPanel() {
  const office = useStore((s) => s.office);
  const floorId = useStore((s) => s.floorId);
  const handBacks = useStore((s) => s.handBacks);
  const offline = useStore((s) => s.connection === "closed");
  const collapse = useStore((s) => s.collapseInbox);
  const t = useCopy();
  const [onlyFloor, setOnlyFloor] = useState(false);
  const all = office?.inbox ?? [];
  const gone = useDepartures(all);
  const shown = (i: InboxItem) => !onlyFloor || i.sessionId === floorId;
  const rows = [...all.map((item) => ({ item, gone: undefined as Departed | undefined })), ...gone.map((d) => ({ item: d.item, gone: d }))]
    .filter((r) => shown(r.item))
    .sort((a, b) => a.item.createdAt - b.item.createdAt);
  const target = offline ? undefined : shortcutTarget(office, floorId, handBacks);
  const waiting = all.filter((i) => !(i.id in handBacks)).length;

  return (
    <aside className="inbox" aria-label={t("inbox")}>
      <div className="inbox-head">
        <h2>{t("inbox")}</h2>
        <span className={`count${offline || !waiting ? " grey" : ""}`}>{waiting}</span>
        {offline ? (
          <span className="muted small push">paused</span>
        ) : (
          <>
            <label className="toggle push">
              <input type="checkbox" role="switch" checked={onlyFloor} onChange={(e) => setOnlyFloor(e.target.checked)} />
              <span className="track" aria-hidden />
              this floor only
            </label>
            <button className="icon-btn small" title="Fold into the rail" aria-label="Fold the inbox into the rail" onClick={collapse}>
              ⇥
            </button>
          </>
        )}
      </div>
      {offline && <div className="inbox-note">You can't answer until the office reconnects. Requests that are still waiting go back to their terminal when their timer runs out.</div>}
      <div className="inbox-list">
        {rows.length === 0 && <p className="muted empty">Nothing waits for you. Tool calls that need permission, and questions from agents, land here.</p>}
        {rows.map(({ item, gone }) =>
          gone ? (
            <Gone key={item.id} d={gone} />
          ) : item.id in handBacks ? (
            <HandingBack key={item.id} item={item} deadline={handBacks[item.id]} />
          ) : (
            <Card key={item.id} item={item} offline={offline} isTarget={item.id === target?.id} />
          ),
        )}
      </div>
      {!offline && <div className="inbox-keys">A approve oldest · D deny · Esc close</div>}
    </aside>
  );
}

function InboxRail() {
  const count = useStore((s) => s.office?.inbox.length ?? 0);
  const pulseAt = useStore((s) => s.rail.pulseAt);
  const open = useStore((s) => s.openInbox);
  const t = useCopy();
  return (
    // Re-mounting on a new arrival replays the pulse animation; folding the panel later doesn't pulse.
    <aside key={pulseAt} className={`rail${count ? " has-items" : ""}${Date.now() - pulseAt < 1500 ? " pulse" : ""}`} aria-label={t("inbox")}>
      <button className="icon-btn rail-open" title="Open the inbox" aria-label={`Open the inbox, ${count} waiting`} onClick={open}>
        ⇤
      </button>
      <button className="rail-label" onClick={open} tabIndex={-1}>
        {t("inbox")}
      </button>
      <span className={`rail-badge${count ? " on" : ""}`}>{count}</span>
      <Peek />
    </aside>
  );
}

/** A new card that arrived while the EM was typing in the Directory. */
function Peek() {
  const office = useStore((s) => s.office);
  const roster = useStore((s) => s.roster);
  const id = useStore((s) => s.rail.peek);
  const openPeek = useStore((s) => s.openPeek);
  const dismiss = useStore((s) => s.dismissPeek);
  const item = office?.inbox.find((i) => i.id === id);
  if (!item || !office) return null;
  return (
    <div className="peek" role="status">
      <button className="peek-body" onClick={openPeek}>
        <span className="peek-who">
          <Glyph kind="waiting" />
          <b>{agentLabel(office, roster, item)}</b>
        </span>
        <span className="peek-title">{titleOf(item)}</span>
      </button>
      <button className="close" aria-label="Dismiss" onClick={dismiss}>
        ×
      </button>
    </div>
  );
}

const titleOf = (item: InboxItem) => (item.kind === "question" ? (item.question ?? "Question") : item.preview.title);

function agentLabel(office: OfficeState, roster: RosterData | null, item: InboxItem) {
  return agentNames(visibleAgents(office, item.sessionId, Date.now()), roster?.resolved)[item.agentKey] ?? "Agent";
}

function Card({ item, offline, isTarget }: { item: InboxItem; offline: boolean; isTarget: boolean }) {
  const office = useStore((s) => s.office)!;
  const roster = useStore((s) => s.roster);
  const now = useStore((s) => s.now);
  const set = useStore((s) => s.set);
  const t = useCopy();
  const [note, setNote] = useState("");
  const [denying, setDenying] = useState(false);
  const [sending, setSending] = useState(false);

  const who = agentLabel(office, roster, item);
  const floor = office.floors[item.sessionId];
  const timing = cardTiming(item, now);
  const urgent = timing.urgent && !offline;
  const disabled = sending || offline;
  const question = item.kind === "question";
  const send = async (body: InboxAction) => {
    setSending(true);
    if (!(await answer(item.id, body))) setSending(false);
  };

  return (
    <div className={`card ${item.kind}${urgent ? " urgent" : ""}${offline ? " stale" : ""}`} data-item={item.id} role="group" aria-label={`${who}: ${titleOf(item)}`}>
      <div className="card-meta">
        <button className="chip" title="Show this agent" onClick={() => set({ floorId: item.sessionId, selectedAgent: item.agentKey })}>
          {floor?.name ?? "floor"}
        </button>
        <Glyph kind="waiting" />
        <span className="who">{who}</span>
        {question && <span className="q-tag">QUESTION</span>}
        <span className="left" title="After this the request goes back to the terminal">
          {offline ? "—" : `${timing.left}s`}
        </span>
      </div>
      {!offline && (
        <div className="timer">
          <div style={{ width: `${timing.pct}%` }} />
        </div>
      )}
      <h3>{titleOf(item)}</h3>
      {!question && item.preview.body && <Preview item={item} />}
      {urgent && <div className="urgent-note">Goes back to the terminal in {timing.left} s</div>}
      {question ? (
        <>
          <div className="buttons">
            {(item.options?.length ? item.options : ["Yes", "No"]).map((o) => (
              <button key={o} className="btn primary" disabled={disabled} onClick={() => send({ action: "answer", answer: o, note: note.trim() || undefined })}>
                {o}
              </button>
            ))}
          </div>
          <input className="note-input" placeholder="Optional note to the agent" value={note} disabled={offline} onChange={(e) => setNote(e.target.value)} />
        </>
      ) : denying ? (
        <div className="deny-row">
          <textarea
            autoFocus
            rows={2}
            aria-label="Note to the agent"
            placeholder="Tell the agent why, or what to do instead"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send({ action: "deny", message: note.trim() || undefined });
              }
              if (e.key === "Escape") {
                e.stopPropagation();
                setDenying(false);
              }
            }}
          />
          <div className="deny-actions">
            <button className="btn danger filled" disabled={disabled} onClick={() => send({ action: "deny", message: note.trim() || undefined })}>
              Deny
            </button>
            <button className="btn" onClick={() => setDenying(false)}>
              Back
            </button>
            <span className="hint push">Enter sends</span>
          </div>
        </div>
      ) : (
        <div className="buttons">
          <button className="btn primary" disabled={disabled} onClick={() => send({ action: "allow" })}>
            {t("approve")}
            {isTarget && <kbd>A</kbd>}
          </button>
          <button className="btn" disabled={disabled} title="Approve, and don't ask again for this kind of call in this session" onClick={() => send({ action: "allow_always" })}>
            {t("always")}
          </button>
          <button className="btn danger" disabled={disabled} onClick={() => setDenying(true)}>
            {t("deny")}
            {isTarget && <kbd>D</kbd>}
          </button>
          {!urgent && (
            <button className="btn ghost" disabled={disabled} title="Answer it in the terminal instead (you can undo for 4 s)" onClick={() => handBack(item.id)}>
              To terminal
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Preview({ item }: { item: InboxItem }) {
  const { format, body, stats } = item.preview;
  const [expanded, setExpanded] = useState(false);
  if (format !== "diff") {
    return <pre className={`preview ${format}`}>{format === "shell" ? `$ ${body}` : body}</pre>;
  }
  const { file, lines } = parseDiff(body);
  const long = lines.length > 6;
  return (
    <>
      <pre className={`preview diff${long && !expanded ? " collapsed" : ""}`}>
        <div className="file">{file}</div>
        {lines.map((l, i) => (
          <div key={i} className={l.kind}>
            {l.text}
          </div>
        ))}
      </pre>
      <div className="diff-foot">
        {stats && (
          <>
            <span className="add">+{stats.add}</span>
            <span className="del">−{stats.del}</span>
            <span>
              · {stats.files} file{stats.files === 1 ? "" : "s"}
            </span>
          </>
        )}
        {long && (
          <button className="link-btn push" onClick={() => setExpanded(!expanded)}>
            {expanded ? "Collapse" : "Expand"}
          </button>
        )}
      </div>
    </>
  );
}

/** "To terminal" was clicked: a one-line receipt with Undo until the hand-back is sent. */
function HandingBack({ item, deadline }: { item: InboxItem; deadline: number }) {
  const office = useStore((s) => s.office)!;
  const roster = useStore((s) => s.roster);
  const now = useStore((s) => s.now);
  const left = Math.ceil((deadline - now) / 1000);
  return (
    <div className="receipt" role="status">
      <Glyph kind="closed" />
      <span className="receipt-text">
        <b>{agentLabel(office, roster, item)}</b> · {titleOf(item)} {left > 0 ? "goes back to the terminal" : "is going back to the terminal…"}
      </span>
      {left > 0 && (
        <button className="link-btn" onClick={() => undoHandBack(item.id)}>
          Undo {left}s
        </button>
      )}
    </div>
  );
}

const GONE_TEXT: Partial<Record<LeaveKind, string>> = {
  "handed-back": "went back to the terminal",
  "timed-out": "went back to the terminal: no answer in time",
  elsewhere: "was answered in the terminal",
};

/** A card that just left: answered here collapses; anything else leaves a receipt that fades. */
function Gone({ d }: { d: Departed }) {
  const office = useStore((s) => s.office);
  const roster = useStore((s) => s.roster);
  const text = GONE_TEXT[d.kind];
  if (!text) {
    const label = d.kind === "approved" ? "✓ Approved" : d.kind === "denied" ? "✕ Denied" : "✓ Answered";
    return (
      <div className={`card leaving ${d.kind}`} aria-hidden>
        <span className="leaving-label">{label}</span> {titleOf(d.item)}
      </div>
    );
  }
  return (
    <div className="receipt fading" style={{ animationDuration: `${LEAVE_MS[d.kind]}ms` }} role="status">
      <Glyph kind="closed" />
      <span className="receipt-text">
        <b>{office ? agentLabel(office, roster, d.item) : "Agent"}</b> · {titleOf(d.item)} {text}
      </span>
    </div>
  );
}
