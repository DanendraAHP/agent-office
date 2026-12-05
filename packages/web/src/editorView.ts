// Office editor helpers (design 4c): undo entries that changed nothing, and the room's seat hint. Pure.
import { roomContains, type Layout, type Room } from "@claude-office/shared";

export const sameLayout = (a: Layout | null, b: Layout | null) => JSON.stringify(a) === JSON.stringify(b);

/** A click that selected something but moved nothing leaves no undo entry behind. */
export function dropNoop(past: Layout[], draft: Layout): Layout[] {
  return past.length && sameLayout(past[past.length - 1], draft) ? past.slice(0, -1) : past;
}

/** Desks in the room that agents can sit at (the EM keeps the first desk of the EM office). */
export function seatCount(room: Room, layout: Layout): number {
  const desks = layout.furniture.filter((f) => f.type === "desk" && roomContains(room, f.x, f.z)).length;
  return room.kind === "em-office" ? Math.max(0, desks - 1) : desks;
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const andList = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** "A third Data Engineer would stand." */
function standing(seats: number, who: string): string {
  const ord = ORDINALS[seats];
  if (!ord) return `${who} number ${seats + 1} would stand.`;
  return `${/^[aeiou]/.test(ord) ? "An" : "A"} ${ord} ${who} would stand.`;
}

/** "2 desks = 2 seats. A third Data Engineer would stand." */
export function seatHint(room: Room, layout: Layout, nameOf: (role: string) => string): string {
  const seats = seatCount(room, layout);
  const roles = room.roles;
  const em = room.kind === "em-office" ? " (besides yours)" : "";
  if (!roles.length) return seats ? `${plural(seats, "desk")}${em} = ${plural(seats, "seat")}. Add a role to seat agents here.` : "No desks here yet.";
  if (!seats) return "No desks here yet: agents of this room would stand. Place a desk to give them a seat.";
  const head = `${plural(seats, "desk")}${em} = ${plural(seats, "seat")}`;
  if (roles.length === 1 && roles[0] !== "*") return `${head}. ${standing(seats, nameOf(roles[0]))}`;
  const names = roles.map((r) => (r === "*" ? "everyone without a room" : nameOf(r)));
  return `${head}, shared by ${andList(names)}. ${standing(seats, "agent")}`;
}
