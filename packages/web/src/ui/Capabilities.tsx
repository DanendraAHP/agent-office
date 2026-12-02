// Capability chips (inherited / removed / own) and the picker that adds tools, skills and MCP servers.
import { useEffect, useRef, useState } from "react";
import type { Chip } from "../capabilities.ts";

export interface PickerGroup {
  name: string;
  items: Array<{ value: string; label: string }>;
}

/** "mcp__postgres__query" reads as "postgres.query". */
export function toolLabel(tool: string): string {
  const m = /^mcp__(.+?)__(.+)$/.exec(tool);
  return m ? `${m[1]}.${m[2]}` : tool;
}

export function CapabilityRow(props: {
  label: string;
  chips: Chip[];
  /** Display name of a template id, for "from Engineer". */
  nameOf: (id: string) => string;
  /** Click on an inherited chip (cross out) or a removed one (restore). */
  onToggleInherited: (name: string, crossOut: boolean) => void;
  onRemoveOwn: (name: string) => void;
  addLabel: string;
  picker: { groups: PickerGroup[]; isOn: (v: string) => boolean; onToggle: (v: string, on: boolean) => void; custom?: (v: string) => string | null; empty: string };
  format?: (name: string) => string;
  extra?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const fmt = props.format ?? ((x: string) => x);
  let lastFrom: string | undefined;
  return (
    <div className="cap-row">
      <span className="cap-label">{props.label}</span>
      <div className="cap-chips">
        {props.chips.map((c) => {
          const showFrom = c.from && c.from !== lastFrom && (c.state === "inherited" || c.state === "all");
          if (c.state === "inherited" || c.state === "all") lastFrom = c.from;
          if (c.state === "all")
            return (
              <span key={c.name} className="cap-chip inherited">
                {c.name}
                {c.from && <span className="from">from {props.nameOf(c.from)}</span>}
              </span>
            );
          if (c.state === "inherited")
            return (
              <button key={c.name} type="button" className="cap-chip inherited" title={`Inherited from ${props.nameOf(c.from ?? "")}. Click to cross it out for this agent.`} onClick={() => props.onToggleInherited(c.name, true)}>
                {fmt(c.name)}
                {showFrom && <span className="from">from {props.nameOf(c.from!)}</span>}
              </button>
            );
          if (c.state === "removed" || c.state === "blocked") {
            const word = c.state === "removed" ? "removed" : "blocked";
            return c.locked ? (
              <span key={c.name} className="cap-chip removed locked" title={`${word} by ${props.nameOf(c.from ?? "")}`}>
                {fmt(c.name)}
                <span className="from">
                  {word} by {props.nameOf(c.from ?? "")}
                </span>
              </span>
            ) : (
              <button key={c.name} type="button" className="cap-chip removed" title="Click to restore" onClick={() => props.onToggleInherited(c.name, false)}>
                {fmt(c.name)}
                <span className="from">{word} ↺</span>
              </button>
            );
          }
          return (
            <span key={c.name} className="cap-chip own">
              {fmt(c.name)}
              <button type="button" className="x" aria-label={`Remove ${c.name}`} onClick={() => props.onRemoveOwn(c.name)}>
                ×
              </button>
            </span>
          );
        })}
        <span className="cap-add-wrap">
          <button type="button" className="link-btn cap-add" onClick={() => setOpen(!open)} aria-expanded={open}>
            {props.addLabel}
          </button>
          {open && <Picker {...props.picker} format={fmt} onClose={() => setOpen(false)} />}
        </span>
        {props.extra}
      </div>
    </div>
  );
}

function Picker(props: {
  groups: PickerGroup[];
  isOn: (v: string) => boolean;
  onToggle: (v: string, on: boolean) => void;
  /** Returns an error message for a value typed by hand, or null if it can be added. Absent: no free entry. */
  custom?: (v: string) => string | null;
  empty: string;
  format: (v: string) => string;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => !box.current?.parentElement?.contains(e.target as Node) && props.onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      props.onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [props]);

  const query = q.trim();
  const ql = query.toLowerCase();
  const groups = props.groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !ql || i.label.toLowerCase().includes(ql) || i.value.toLowerCase().includes(ql)) }))
    .filter((g) => g.items.length);
  const exists = props.groups.some((g) => g.items.some((i) => i.value === query));
  const customError = query && !exists && props.custom ? props.custom(query) : null;
  const canAdd = !!query && !exists && !!props.custom && !customError;
  const add = () => {
    if (!canAdd) return;
    props.onToggle(query, true);
    setQ("");
  };

  return (
    <div className="picker" ref={box} role="dialog" aria-label="Add">
      <div className="picker-search">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} />
      </div>
      <div className="picker-list">
        {groups.map((g) => (
          <div key={g.name}>
            <div className="picker-group">{g.name}</div>
            {g.items.map((i) => (
              <label key={i.value} className="picker-item" title={i.value}>
                <input type="checkbox" checked={props.isOn(i.value)} onChange={(e) => props.onToggle(i.value, e.target.checked)} />
                <span className="mono">{i.label}</span>
              </label>
            ))}
          </div>
        ))}
        {!groups.length && !query && <p className="picker-empty">{props.empty}</p>}
        {query && !exists && props.custom && (
          <button type="button" className="picker-add" disabled={!canAdd} onClick={add}>
            {customError ?? `+ Add “${props.format(query)}”`}
          </button>
        )}
      </div>
    </div>
  );
}
