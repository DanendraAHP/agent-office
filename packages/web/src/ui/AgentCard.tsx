import { fieldSource, modelChoice, modelName } from "../capabilities.ts";
import { openInRoster, useStore } from "../store.ts";
import { agentNames, STATUS_LABEL, timeAgo, visibleAgents } from "../view.ts";
import { Glyph } from "./Glyph.tsx";

export function AgentCard() {
  const key = useStore((s) => s.selectedAgent);
  const office = useStore((s) => s.office);
  const roster = useStore((s) => s.roster);
  const now = useStore((s) => s.now);
  const set = useStore((s) => s.set);
  if (!key || !office) return null;
  const a = office.agents[key];
  if (!a) return null;
  const names = agentNames(visibleAgents(office, a.sessionId, now), roster?.resolved);
  const template = roster?.resolved[a.role];
  const parent = a.parentKey ? office.agents[a.parentKey] : undefined;
  const children = Object.values(office.agents).filter((c) => c.parentKey === a.key);
  const request = office.inbox.find((i) => i.agentKey === a.key);
  const model = template ? fieldSource(roster!.templates, a.role, "model") : null;
  const effort = template ? fieldSource(roster!.templates, a.role, "effort") : null;
  const inheritedFrom = model && model.from.id !== a.role ? model.from.displayName : null;
  const showRequest = () => {
    useStore.getState().openInbox();
    requestAnimationFrame(() => document.querySelector(`[data-item="${request!.id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };

  return (
    <div className="agent-card" role="dialog" aria-label={names[a.key] ?? a.role}>
      <button className="close" aria-label="Close" onClick={() => set({ selectedAgent: null })}>
        ×
      </button>
      <h3>{names[a.key] ?? a.role}</h3>
      <div className="status-line">
        <Glyph kind={a.status} />
        {STATUS_LABEL[a.status]} · started {timeAgo(a.startedAt, now)}
      </div>
      {template && (
        <div className="model-line">
          {model && model.value !== "inherit" ? (
            <span className="model-chip">
              <i style={{ background: modelChoice(model.value)?.dot ?? "var(--muted)" }} />
              {modelName(model.value)}
            </span>
          ) : (
            <span className="model-chip muted">session model</span>
          )}
          {effort && <span className="effort-chip">effort {effort.value}</span>}
          {inheritedFrom && <span className="muted small">inherited from {inheritedFrom}</span>}
        </div>
      )}
      {a.task && a.task !== a.bubble && (
        <p>
          <span className="muted">Task</span> {a.task}
        </p>
      )}
      {a.bubble && (
        <p>
          <span className="muted">Now</span> {a.bubble}
        </p>
      )}
      <p className="muted small">
        {a.agentId === null ? "Main agent of this session" : (a.rawType ?? a.role)} · {a.toolCount} tool calls
        {parent && <> · delegated by {names[parent.key] ?? parent.role}</>}
        {children.length > 0 && <> · delegated to {children.length}</>}
      </p>
      {template?.description && <p className="muted small clamp">{template.description}</p>}
      {(template || request) && (
        <div className="card-actions">
          {template && (
            <button className="btn" onClick={() => openInRoster(a.role)}>
              Open in Roster
            </button>
          )}
          {request && (
            <button className="btn" onClick={showRequest}>
              Show request
            </button>
          )}
        </div>
      )}
    </div>
  );
}
