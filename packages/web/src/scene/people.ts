// Who stands in the office for the current floor, and the links between them. Computed once and shared by
// the 3D scene (inside the canvas) and the label and link layer (HTML over the canvas).
import { computeSeating, type AgentStatus, type Layout, type Seating, type Spot } from "@claude-office/shared";
import { useMemo } from "react";
import { useLayout, useStore } from "../store.ts";
import type { GlyphKind } from "../strip.ts";
import { agentNames, avatarFor, visibleAgents, type Avatar } from "../view.ts";

export const EM_AVATAR: Avatar = { shirt: "#fb923c", skin: "#e8b48a", hair: "#1f2937", accessory: "crown" };

export interface ScenePerson {
  key: string;
  name: string;
  status: AgentStatus | "absent";
  glyph: GlyphKind;
  /** What the agent is doing (the old speech bubble). */
  activity: string;
  avatar: Avatar;
  spot: Spot;
  dim: boolean;
  isEm: boolean;
  /** A reviewer role: wizard hats and academician robes in the themed offices. */
  reviewer: boolean;
  /** The EM's open items on this floor. */
  badge: number;
  selected: boolean;
  errorAt?: number;
  /** Start walking from this character (the agent that delegated). */
  spawnFrom?: string | null;
  onClick?: () => void;
}

export interface SceneLink {
  id: string;
  from: string;
  to: string;
  kind: "deleg" | "wait";
}

export interface SceneData {
  layout: Layout | null;
  seating: Seating | null;
  people: ScenePerson[];
  links: SceneLink[];
}

export function useSceneData(): SceneData {
  const layout = useLayout();
  const editing = useStore((s) => s.editing);
  const office = useStore((s) => s.office);
  const floorId = useStore((s) => s.floorId);
  const roster = useStore((s) => s.roster);
  const now = useStore((s) => s.now);
  const selectedAgent = useStore((s) => s.selectedAgent);
  const emAway = useStore((s) => s.settings?.emAway ?? false);

  const resolved = useMemo(() => roster?.resolved ?? {}, [roster]);
  const agents = useMemo(() => visibleAgents(office, floorId, now), [office, floorId, now]);
  const seating = useMemo(() => (layout ? computeSeating({ layout, roster: resolved, agents }) : null), [layout, resolved, agents]);

  return useMemo(() => {
    if (!layout || !seating || editing) return { layout, seating, people: [], links: [] };
    const names = agentNames(agents, resolved);
    const floorInbox = office?.inbox.filter((i) => i.sessionId === floorId) ?? [];
    const people: ScenePerson[] = [];
    if (seating.em) {
      const status = floorInbox.length ? "waiting" : emAway ? "idle" : "working";
      people.push({
        key: "em",
        name: emAway ? "You · away" : "You",
        status,
        glyph: status,
        activity: "",
        avatar: EM_AVATAR,
        spot: seating.em,
        dim: false,
        isEm: true,
        reviewer: false,
        badge: floorInbox.length,
        selected: false,
        onClick: () => useStore.getState().openInbox(),
      });
    }
    for (const { role, spot } of seating.idle) {
      people.push({
        key: `idle:${role}`,
        name: resolved[role]?.displayName ?? role,
        status: "absent",
        glyph: "absent",
        activity: "",
        avatar: avatarFor(role, resolved),
        spot,
        dim: true,
        isEm: false,
        reviewer: resolved[role]?.kind === "reviewer",
        badge: 0,
        selected: false,
      });
    }
    for (const a of agents) {
      const spot = seating.agents[a.key];
      if (!spot) continue;
      people.push({
        key: a.key,
        name: names[a.key],
        status: a.status,
        glyph: a.status,
        activity: a.bubble ?? "",
        avatar: avatarFor(a.role, resolved),
        spot,
        dim: false,
        isEm: false,
        reviewer: resolved[a.role]?.kind === "reviewer",
        badge: 0,
        selected: selectedAgent === a.key,
        errorAt: a.errorAt,
        spawnFrom: a.parentKey,
        onClick: () => useStore.getState().set({ selectedAgent: a.key }),
      });
    }

    const links: SceneLink[] = [];
    const keys = new Set(agents.map((a) => a.key));
    for (const a of agents) {
      if (a.status !== "done" && a.parentKey && keys.has(a.parentKey)) links.push({ id: `d:${a.key}`, from: a.parentKey, to: a.key, kind: "deleg" });
    }
    for (const item of floorInbox) if (keys.has(item.agentKey) && seating.em) links.push({ id: `w:${item.id}`, from: item.agentKey, to: "em", kind: "wait" });
    return { layout, seating, people, links };
  }, [layout, seating, editing, agents, resolved, office, floorId, selectedAgent, emAway]);
}
