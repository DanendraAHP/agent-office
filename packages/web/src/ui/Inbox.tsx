import { useState } from "react";
import type { InboxItem } from "@claude-office/shared";
import { api } from "../api.ts";
import { useCopy, useStore } from "../store.ts";
import { agentNames, visibleAgents } from "../view.ts";

/** The inbox column: a 360 px panel, or a 52 px rail when folded. */
export function InboxColumn() {
  const open = useStore((s) => s.rail.open);
  return open ? <InboxPanel /> : <InboxRail />;
}

function InboxPanel() {
  const office = useStore((s) => s.office);
  const floorId = useStore((s) => s.floorId);
  const offline = useStore((s) => s.connection === "closed");
  const collapse = useStore((s) => s.collapseInbox);
  const t = useCopy();
  const [onlyFloor, setOnlyFloor] = useState(false);
  const all = office?.inbox ?? [];
  const items = all.filter((i) => !onlyFloor || i.sessionId === floorId).sort((a, b) => a.createdAt - b.createdAt);
  return (
    <aside className="inbox" aria-label={t("inbox")}>
      <div className="inbox-head">
        <h2>{t("inbox")}</h2>
        <span className={`count${offline || !all.length ? " grey" : ""}`}>{all.length}</span>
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
        {items.length === 0 && (
          <p className="muted empty">
            Nothing waits for you. Tool calls that need permission, and questions from agents, land here.
          </p>
        )}
        {items.map((item) => (
          <Card key={item.id} item={item} offline={offline} />
        ))}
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
  const id = useStore((s) => s.rail.peek);
  const openPeek = useStore((s) => s.openPeek);
  const dismiss = useStore((s) => s.dismissPeek);
  const item = office?.inbox.find((i) => i.id === id);
  if (!item || !office) return null;
  return (
    <div className="peek" role="status">
      <button className="peek-body" onClick={openPeek}>
        <span className="chip">{office.floors[item.sessionId]?.name ?? "floor"}</span>
        <span className="peek-title">{item.kind === "question" ? item.question : item.preview.title}</span>
      </button>
      <button className="close" aria-label="Dismiss" onClick={dismiss}>
        ×
      </button>
    </div>
  );
}

function Card({ item, offline }: { item: InboxItem; offline: boolean }) {
  const office = useStore((s) => s.office)!;
  const roster = useStore((s) => s.roster);
  const now = useStore((s) => s.now);
  const notify = useStore((s) => s.notify);
  const set = useStore((s) => s.set);
  const [note, setNote] = useState("");
  const [denying, setDenying] = useState(false);
  const [working, setBusy] = useState(false);
  const busy = working || offline;

  const floor = office.floors[item.sessionId];
  const agents = visibleAgents(office, item.sessionId, now);
  const who = agentNames(agents, roster?.resolved)[item.agentKey] ?? "Agent";
  const left = Math.max(0, Math.round((item.expiresAt - now) / 1000));
  const pct = Math.max(0, Math.min(100, ((item.expiresAt - now) / (item.expiresAt - item.createdAt)) * 100));

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api(`inbox/${item.id}`, { body });
    } catch (e) {
      notify((e as Error).message === "HTTP 410" || (e as any).status === 410 ? "That request was already answered or timed out." : (e as Error).message, "error");
      setBusy(false);
    }
  };

  return (
    <div className={`card ${item.kind}${offline ? " stale" : ""}`}>
      <div className="card-meta">
        <button className="chip" onClick={() => set({ floorId: item.sessionId, selectedAgent: item.agentKey })}>
          {floor?.name ?? "floor"}
        </button>
        <span className="who">{who}</span>
        <span className="left" title="After this the request goes back to the terminal">{offline ? "—" : `${left}s`}</span>
      </div>
      <div className="timer"><div style={{ width: `${pct}%` }} /></div>
      <h3>{item.kind === "question" ? item.question : item.preview.title}</h3>
      {item.kind === "permission" && item.preview.body && <Preview format={item.preview.format} body={item.preview.body} />}
      {item.kind === "question" ? (
        <div className="options">
          {(item.options?.length ? item.options : ["Yes", "No"]).map((o) => (
            <button key={o} className="btn primary" disabled={busy} onClick={() => act({ action: "answer", answer: o, note: note || undefined })}>
              {o}
            </button>
          ))}
          <input placeholder="Optional note to the agent" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      ) : denying ? (
        <div className="deny-row">
          <input autoFocus placeholder="Tell the agent why, or what to do instead" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && act({ action: "deny", message: note })} />
          <button className="btn danger" disabled={busy} onClick={() => act({ action: "deny", message: note })}>Deny</button>
          <button className="btn" onClick={() => setDenying(false)}>Back</button>
        </div>
      ) : (
        <div className="buttons">
          <button className="btn primary" disabled={busy} onClick={() => act({ action: "allow" })}>Approve</button>
          <button className="btn" disabled={busy} title="Approve, and don't ask again for this kind of call in this session" onClick={() => act({ action: "allow_always" })}>Always allow</button>
          <button className="btn danger" disabled={busy} onClick={() => setDenying(true)}>Deny…</button>
          <button className="btn ghost" disabled={busy} title="Answer in the terminal instead" onClick={() => act({ action: "pass" })}>To terminal</button>
        </div>
      )}
    </div>
  );
}

function Preview({ format, body }: { format: string; body: string }) {
  if (format === "diff") {
    return (
      <pre className="preview diff">
        {body.split("\n").map((l, i) => (
          <div key={i} className={l.startsWith("+ ") ? "add" : l.startsWith("- ") ? "del" : ""}>
            {l}
          </div>
        ))}
      </pre>
    );
  }
  return <pre className={`preview ${format}`}>{format === "shell" ? `$ ${body}` : body}</pre>;
}
