import { useState } from "react";
import type { InboxItem } from "@claude-office/shared";
import { api } from "../api.ts";
import { useStore } from "../store.ts";
import { agentNames, visibleAgents } from "../view.ts";

export function Inbox() {
  const office = useStore((s) => s.office);
  const floorId = useStore((s) => s.floorId);
  const [onlyFloor, setOnlyFloor] = useState(false);
  const items = (office?.inbox ?? []).filter((i) => !onlyFloor || i.sessionId === floorId).sort((a, b) => a.createdAt - b.createdAt);
  return (
    <aside className="inbox">
      <div className="inbox-head">
        <h2>Inbox</h2>
        <label className="muted small">
          <input type="checkbox" checked={onlyFloor} onChange={(e) => setOnlyFloor(e.target.checked)} /> this floor only
        </label>
      </div>
      {items.length === 0 && (
        <p className="muted empty">
          Nothing waits for you. Tool calls that need permission, and questions from agents, land here.
          <br />
          <span className="small">Shortcuts: A approves and D denies the oldest request.</span>
        </p>
      )}
      {items.map((item) => (
        <Card key={item.id} item={item} />
      ))}
    </aside>
  );
}

function Card({ item }: { item: InboxItem }) {
  const office = useStore((s) => s.office)!;
  const roster = useStore((s) => s.roster);
  const now = useStore((s) => s.now);
  const notify = useStore((s) => s.notify);
  const set = useStore((s) => s.set);
  const [note, setNote] = useState("");
  const [denying, setDenying] = useState(false);
  const [busy, setBusy] = useState(false);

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
    <div className={`card ${item.kind}`}>
      <div className="card-meta">
        <button className="chip" onClick={() => set({ floorId: item.sessionId, selectedAgent: item.agentKey })}>
          {floor?.name ?? "floor"}
        </button>
        <span className="who">{who}</span>
        <span className="left" title="After this the request goes back to the terminal">{left}s</span>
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
