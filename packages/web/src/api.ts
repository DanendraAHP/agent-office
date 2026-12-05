// Talks to the office server: REST for actions, a WebSocket for live updates.
// The private token arrives once in the URL (?t=...), then lives in sessionStorage and leaves the address bar.
import type { ThemeId } from "@agent-office/shared";

const KEY = "agent-office-token";

function readToken(): string {
  const url = new URL(window.location.href);
  const fromUrl = url.searchParams.get("t");
  if (fromUrl) {
    sessionStorage.setItem(KEY, fromUrl);
    url.searchParams.delete("t");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    return fromUrl;
  }
  // claude-office-token: the key before the plugin was renamed.
  return sessionStorage.getItem(KEY) ?? sessionStorage.getItem("claude-office-token") ?? "";
}

export const token = readToken();

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = any>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: { "x-office-token": token, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: init.signal,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new ApiError(res.status, data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export type ServerMessage =
  | { type: "hello"; version: string; home?: string }
  | { type: "state"; state: import("@agent-office/shared").OfficeState }
  | { type: "roster"; templates: import("@agent-office/shared").AgentTemplate[]; builtInIds: string[]; resolved: Record<string, import("@agent-office/shared").ResolvedAgent>; errors: Record<string, string[]> }
  | { type: "layouts"; layouts: import("@agent-office/shared").Layout[]; activeLayoutId: string }
  | { type: "settings"; settings: Settings }
  | { type: "tick"; now: number };

export interface Settings {
  activeLayoutId: string;
  emAway: boolean;
  approvalTimeoutSec: number;
  recentFolders: string[];
  theme: ThemeId;
  themedNames: boolean;
  ambient: boolean;
}

/**
 * Keep a WebSocket open, reconnecting with backoff. `onStatus` gets the number of failed reconnects in a row.
 * Returns `stop` (close for good) and `retry` (reconnect now instead of waiting).
 */
export function connect(
  onMessage: (m: ServerMessage) => void,
  onStatus: (s: "open" | "closed" | "unauthorized", attempt: number) => void,
): { stop: () => void; retry: () => void } {
  let ws: WebSocket | null = null;
  let stopped = false;
  let delay = 500;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const open = () => {
    clearTimeout(timer);
    timer = undefined;
    if (stopped) return;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${proto}://${location.host}/ws?t=${encodeURIComponent(token)}`);
    ws = socket;
    let opened = false;
    socket.onopen = () => {
      opened = true;
      delay = 500;
      attempt = 0;
      onStatus("open", 0);
    };
    socket.onmessage = (e) => onMessage(JSON.parse(String(e.data)));
    socket.onclose = async () => {
      if (stopped || ws !== socket) return;
      if (!opened) {
        // Find out whether the server is down or the token is wrong.
        const ok = await fetch("/api/bootstrap", { headers: { "x-office-token": token } }).then((r) => r.status).catch(() => 0);
        if (ok === 401) return onStatus("unauthorized", attempt);
      }
      attempt += 1;
      onStatus("closed", attempt);
      timer = setTimeout(open, delay);
      delay = Math.min(delay * 2, 8000);
    };
  };
  open();
  return {
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      ws?.close();
    },
    retry: () => {
      if (stopped || (ws && ws.readyState <= WebSocket.OPEN)) return;
      delay = 500;
      open();
    },
  };
}
