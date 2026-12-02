// Answering inbox cards, shared by the cards and the A/D shortcuts.
import type { InboxItem, OfficeState } from "@claude-office/shared";
import { api, ApiError } from "../api.ts";
import { useStore } from "../store.ts";

export type InboxAction = { action: "allow" | "allow_always" | "pass" } | { action: "deny"; message?: string } | { action: "answer"; answer: string; note?: string };

/** How each card left, when it was answered from this page (read by the leave animation). */
export const answeredHere = new Map<string, InboxAction["action"]>();

/** Hand-backs wait this long so they can be undone: once sent, the terminal has the request. */
export const HAND_BACK_MS = 4000;
const handBackTimers = new Map<string, ReturnType<typeof setTimeout>>();

export async function answer(id: string, body: InboxAction): Promise<boolean> {
  answeredHere.set(id, body.action);
  try {
    await api(`inbox/${id}`, { body });
    return true;
  } catch (e) {
    answeredHere.delete(id);
    const gone = e instanceof ApiError && e.status === 410;
    // A hand-back that lost the race with the timeout went to the terminal anyway.
    if (gone && body.action === "pass") return true;
    useStore.getState().notify(gone ? "That request was already answered or timed out." : (e as Error).message, "error");
    return false;
  }
}

/** "To terminal": show a receipt with Undo, and send the hand-back when the undo window closes. */
export function handBack(id: string) {
  if (handBackTimers.has(id)) return;
  const set = useStore.getState().set;
  set({ handBacks: { ...useStore.getState().handBacks, [id]: Date.now() + HAND_BACK_MS } });
  handBackTimers.set(
    id,
    setTimeout(() => {
      handBackTimers.delete(id);
      // On success the receipt stays until the card leaves the inbox (App prunes it then), so the card never flashes back.
      void answer(id, { action: "pass" }).then((ok) => !ok && dropHandBack(id));
    }, HAND_BACK_MS),
  );
}

export function undoHandBack(id: string) {
  clearTimeout(handBackTimers.get(id));
  handBackTimers.delete(id);
  dropHandBack(id);
}

function dropHandBack(id: string) {
  const { handBacks, set } = useStore.getState();
  if (!(id in handBacks)) return;
  const next = { ...handBacks };
  delete next[id];
  set({ handBacks: next });
}

/** Forget hand-backs whose card has left the inbox. */
export function pruneHandBacks(ids: Set<string>) {
  const { handBacks, set } = useStore.getState();
  const keys = Object.keys(handBacks);
  if (keys.every((k) => ids.has(k))) return;
  set({ handBacks: Object.fromEntries(Object.entries(handBacks).filter(([k]) => ids.has(k))) });
}

/** The card A and D act on: the oldest permission on this floor, else the oldest anywhere. Hand-backs in progress are skipped. */
export function shortcutTarget(office: OfficeState | null, floorId: string | null, handBacks: Record<string, number>): InboxItem | undefined {
  const items = (office?.inbox ?? []).filter((i) => i.kind === "permission" && !(i.id in handBacks)).sort((a, b) => a.createdAt - b.createdAt);
  return items.find((i) => i.sessionId === floorId) ?? items[0];
}
