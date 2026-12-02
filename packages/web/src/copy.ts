// Wording that changes with the theme when "Use themed names" is on. Status meanings never change.
import type { ThemeId } from "@claude-office/shared";

export const THEME_NAME: Record<ThemeId, string> = {
  modern: "Modern",
  vikings: "Vikings",
  fantasy: "Fantasy",
  renaissance: "Renaissance",
  futuristic: "Futuristic",
};

/** Longer names, for the theme picker. */
export const THEME_TITLE: Record<ThemeId, string> = {
  modern: "Modern office",
  vikings: "Vikings",
  fantasy: "Fantasy medieval",
  renaissance: "Renaissance",
  futuristic: "Futuristic",
};

const COPY = {
  newFloor: { modern: "New floor", vikings: "Raise a hall", fantasy: "Raise a banner", renaissance: "New commission", futuristic: "LAUNCH DECK" },
  inbox: { modern: "Inbox", vikings: "Petitions", fantasy: "Quest log", renaissance: "Correspondence", futuristic: "INCOMING" },
  approve: { modern: "Approve", vikings: "Grant", fantasy: "Seal it", renaissance: "Commission", futuristic: "AUTHORIZE" },
  always: { modern: "Always allow", vikings: "Always grant", fantasy: "Seal always", renaissance: "Always", futuristic: "ALWAYS" },
  deny: { modern: "Deny…", vikings: "Refuse…", fantasy: "Strike…", renaissance: "Decline…", futuristic: "REJECT…" },
  task: { modern: "task", vikings: "saga", fantasy: "quest", renaissance: "commission", futuristic: "MISSION" },
  waitingTab: { modern: "waiting for you", vikings: "awaits the Jarl", fantasy: "awaits your seal", renaissance: "awaits the patron", futuristic: "awaiting command" },
  editOffice: { modern: "Edit office", vikings: "Edit office", fantasy: "Edit keep", renaissance: "Edit palazzo", futuristic: "EDIT STATION" },
} satisfies Record<string, Record<ThemeId, string>>;

export type CopyKey = keyof typeof COPY;

export function copyFor(key: CopyKey, theme: ThemeId, themed: boolean): string {
  return COPY[key][themed ? theme : "modern"];
}
