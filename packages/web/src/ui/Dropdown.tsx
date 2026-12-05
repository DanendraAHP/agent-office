// A select whose rows can carry a colour dot and a tag (lead agent with its model, layout "in use").
// Keyboard: ↑ ↓ Home End move, Enter or Space picks, Esc closes the list only.
import { useEffect, useId, useRef, useState } from "react";

export interface DropdownOption {
  value: string;
  label: string;
  dot?: string;
  tag?: { text: string; color?: string };
  /** Muted words after the label, e.g. "sync first". */
  note?: string;
}

export function Dropdown({ value, options, onChange, label, className = "" }: { value: string; options: DropdownOption[]; onChange: (v: string) => void; label: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const current = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", onDown);
    list.current?.focus();
    list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (open) list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (i: number) => {
    const o = options[i];
    setOpen(false);
    button.current?.focus();
    if (o && o.value !== value) onChange(o.value);
  };

  return (
    <div className={`dd ${className}`} ref={box}>
      <button
        ref={button}
        type="button"
        className="dd-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${current?.label ?? ""}`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show();
          }
        }}
      >
        {current && <Row o={current} />}
        <span className="caret" aria-hidden>
          ▾
        </span>
      </button>
      {open && (
        <ul
          ref={list}
          className="dd-list"
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={`${id}-${active}`}
          onKeyDown={(e) => {
            const move = (i: number) => (e.preventDefault(), setActive(Math.max(0, Math.min(options.length - 1, i))));
            if (e.key === "ArrowDown") move(active + 1);
            else if (e.key === "ArrowUp") move(active - 1);
            else if (e.key === "Home") move(0);
            else if (e.key === "End") move(options.length - 1);
            else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              pick(active);
            } else if (e.key === "Escape") {
              // Only the list closes, not the popover or sheet around it.
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              button.current?.focus();
            } else if (e.key === "Tab") setOpen(false);
          }}
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-${i}`}
              data-i={i}
              role="option"
              aria-selected={o.value === value}
              className={`${i === active ? "active" : ""}${o.value === value ? " on" : ""}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
            >
              <Row o={o} />
              {o.value === value && (
                <span className="check" aria-hidden>
                  ✓
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Row({ o }: { o: DropdownOption }) {
  return (
    <span className="dd-row">
      {o.dot && <i className="dd-dot" style={{ background: o.dot }} />}
      <span className="dd-label">{o.label}</span>
      {o.tag && (
        <span className="dd-tag" style={o.tag.color ? { color: o.tag.color } : undefined}>
          {o.tag.text}
        </span>
      )}
      {o.note && <span className="dd-note">{o.note}</span>}
    </span>
  );
}
