// Talks to the office server: REST for actions, a WebSocket for live updates.
// The private token arrives once in the URL (?t=...), then lives in sessionStorage and leaves the address bar.

const KEY = "claude-office-token";

function readToken(): string {
  const url = new URL(window.location.href);
  const fromUrl = url.searchParams.get("t");
  if (fromUrl) {
    sessionStorage.setItem(KEY, fromUrl);
    url.searchParams.delete("t");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    return fromUrl;
  }
  return sessionStorage.getItem(KEY) ?? "";
}

export const token = readToken();

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: { "x-office-token": token, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new ApiError(res.status, data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export type ServerMessage =
  | { type: "hello"; version: string }
  | { type: "state"; state: import("@claude-office/shared").OfficeState }
  | { type: "roster"; templates: import("@claude-office/shared").AgentTemplate[]; builtInIds: string[]; resolved: Record<string, import("@claude-office/shared").ResolvedAgent>; errors: Record<string, string[]> }
  | { type: "layouts"; layouts: import("@claude-office/shared").Layout[]; activeLayoutId: string }
  | { type: "settings"; settings: Settings }
  | { type: "tick"; now: number };

export interface Settings {
  activeLayoutId: string;
  emAway: boolean;
  approvalTimeoutSec: number;
  recentFolders: string[];
}

/** Keep a WebSocket open, reconnecting with backoff. Returns a function that closes it for good. */
export function connect(onMessage: (m: ServerMessage) => void, onStatus: (s: "open" | "closed" | "unauthorized") => void): () => void {
  let ws: WebSocket | null = null;
  let stopped = false;
  let delay = 500;
  const open = () => {
    if (stopped) return;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    ws = new WebSocket(`${proto}://${location.host}/ws?t=${encodeURIComponent(token)}`);
    let opened = false;
    ws.onopen = () => {
      opened = true;
      delay = 500;
      onStatus("open");
    };
    ws.onmessage = (e) => onMessage(JSON.parse(String(e.data)));
    ws.onclose = async () => {
      if (stopped) return;
      if (!opened) {
        // Find out whether the server is down or the token is wrong.
        const ok = await fetch("/api/bootstrap", { headers: { "x-office-token": token } }).then((r) => r.status).catch(() => 0);
        if (ok === 401) return onStatus("unauthorized");
      }
      onStatus("closed");
      setTimeout(open, delay);
      delay = Math.min(delay * 2, 8000);
    };
  };
  open();
  return () => {
    stopped = true;
    ws?.close();
  };
}
