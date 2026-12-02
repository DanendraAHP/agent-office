// Shared types for Claude Office: events, office state, roster templates and layouts.

/** One normalized event. Produced from a raw Claude Code hook payload, or by the server itself. */
export type OfficeEvent =
  | { kind: "prompt"; ts: number; sessionId: string; cwd?: string; prompt: string; isTaskNotification: boolean; transcript?: string }
  | { kind: "tool_start"; ts: number; sessionId: string; cwd?: string; agentId: string | null; agentType: string | null; tool: string; toolUseId: string | null; input: unknown }
  | { kind: "tool_end"; ts: number; sessionId: string; cwd?: string; agentId: string | null; agentType: string | null; tool: string; toolUseId: string | null; input: unknown; response: unknown; ok: boolean; error?: string }
  | { kind: "subagent_start"; ts: number; sessionId: string; cwd?: string; agentId: string; agentType: string }
  | { kind: "subagent_stop"; ts: number; sessionId: string; cwd?: string; agentId: string; agentType: string; lastMessage?: string }
  | { kind: "stop"; ts: number; sessionId: string; cwd?: string; lastMessage?: string; failed?: boolean; transcript?: string }
  | { kind: "notification"; ts: number; sessionId: string; cwd?: string; agentId: string | null; message: string; notificationType?: string }
  | { kind: "session_end"; ts: number; sessionId: string; cwd?: string; reason?: string }
  | { kind: "task"; ts: number; sessionId: string; cwd?: string; agentId: string | null; phase: "created" | "completed"; subject: string }
  | { kind: "teammate_idle"; ts: number; sessionId: string; cwd?: string; agentId: string | null; agentType: string | null }
  | { kind: "status"; ts: number; sessionId: string; cwd?: string; agentId: string | null; agentType: string | null; text: string }
  | { kind: "floor_rename"; ts: number; sessionId: string; cwd?: string; name: string }
  // Emitted by the launcher when the office opens a terminal for a floor:
  | { kind: "floor_launch"; ts: number; sessionId: string; cwd: string; name: string; agent: string | null; terminal: string; resume?: boolean; task?: string }
  | { kind: "floor_launch_status"; ts: number; sessionId: string; state: "running" | "failed" | "closed"; error?: string; pid?: number }
  // Emitted by the approval broker, not by hooks:
  | { kind: "inbox_open"; ts: number; item: InboxItem }
  | { kind: "inbox_close"; ts: number; id: string; outcome: InboxOutcome };

export type InboxOutcome = "allowed" | "denied" | "answered" | "timeout" | "aborted" | "passed";

export type AgentStatus = "working" | "reviewing" | "waiting" | "idle" | "done";

export interface AgentInstance {
  /** `${sessionId}:${agentId ?? "main"}` */
  key: string;
  sessionId: string;
  /** null for the main thread of the session */
  agentId: string | null;
  /** Roster template id (e.g. "be-engineer") or a normalized built-in id (e.g. "explore"). */
  role: string;
  /** agent_type exactly as Claude Code reported it (e.g. "claude-office:be-engineer", "Explore"). */
  rawType: string | null;
  parentKey: string | null;
  status: AgentStatus;
  /** Latest activity text shown in the speech bubble. */
  bubble: string;
  /** Text the agent set itself through the office `status` tool; shown in preference to tool activity. */
  reported?: string;
  /** What the parent asked for when it delegated (Agent tool `description`). */
  task?: string;
  startedAt: number;
  updatedAt: number;
  endedAt?: number;
  /** Time of the last failed tool call, for a red flash in the UI. */
  errorAt?: number;
  toolCount: number;
}

/** Set when the office opened this floor's terminal itself. */
export interface FloorLaunch {
  state: "starting" | "running" | "failed" | "closed";
  /** The --agent the session was started with (e.g. "claude-office:tech-lead"), null for plain Claude. */
  agent: string | null;
  /** Human name of the terminal, e.g. "Windows Terminal". */
  terminal: string;
  at: number;
  error?: string;
  /** Process id of the launcher in the terminal, to notice a tab that was closed. */
  pid?: number;
  /** The first task given at launch, if any. */
  task?: string;
}

export interface Floor {
  sessionId: string;
  name: string;
  /** True once the EM renamed the floor; the default name no longer follows the cwd. */
  named: boolean;
  cwd: string;
  startedAt: number;
  updatedAt: number;
  endedAt?: number;
  lastPrompt?: string;
  launch?: FloorLaunch;
  /** The session's transcript file (from hooks); Reopen resumes only when it exists. */
  transcriptPath?: string;
  /** Folder the main session actually runs in (differs from cwd when it uses a git worktree); needed to resume. */
  sessionCwd?: string;
  /** Subagent role requested through the Agent tool, waiting for its SubagentStart, keyed by tool_use_id. */
  pendingDelegations: Record<string, { parentKey: string; subagentType: string; description: string }>;
}

export interface InboxPreview {
  title: string;
  body: string;
  /** Hint for the UI: "shell" | "diff" | "json" | "text" */
  format: "shell" | "diff" | "json" | "text";
  /** Lines added and removed, counted before the body was shortened (diffs only). */
  stats?: { add: number; del: number; files: number };
}

export interface InboxItem {
  id: string;
  kind: "permission" | "question";
  sessionId: string;
  agentKey: string;
  toolName?: string;
  toolInput?: unknown;
  preview: InboxPreview;
  question?: string;
  options?: string[];
  /** permission_suggestions from Claude Code, used for "Always allow". */
  suggestions?: unknown[];
  createdAt: number;
  /** When the server gives up and hands the decision back to the terminal. */
  expiresAt: number;
}

export interface OfficeState {
  floors: Record<string, Floor>;
  agents: Record<string, AgentInstance>;
  inbox: InboxItem[];
  /** Increases on every reduced event. */
  seq: number;
}

// ---------------------------------------------------------------- themes

/** Visual themes. They change colors, fonts, furniture and wording, never what a status means. */
export const THEMES = ["modern", "vikings", "fantasy", "renaissance", "futuristic"] as const;
export type ThemeId = (typeof THEMES)[number];

// ---------------------------------------------------------------- roster

export const CLAUDE_COLORS = ["red", "blue", "green", "yellow", "purple", "orange", "pink", "cyan"] as const;
export type ClaudeColor = (typeof CLAUDE_COLORS)[number];

export const ACCESSORIES = ["none", "glasses", "headset", "cap", "beanie", "tie", "crown"] as const;
export type Accessory = (typeof ACCESSORIES)[number];

export type AgentKind = "lead" | "worker" | "reviewer";

export interface AgentTemplate {
  id: string;
  displayName: string;
  /** Parent template id. Tools, skills, MCP servers and prompts add up along the chain. */
  extends?: string;
  /** A base template that is never exported as a Claude Code agent. */
  abstract?: boolean;
  description?: string;
  kind?: AgentKind;
  /** Layout room id where this role sits. */
  room?: string;
  color?: ClaudeColor;
  avatar?: { shirt?: string; skin?: string; hair?: string; accessory?: Accessory };
  /** `add` starts an explicit allow-list; without any `add` in the chain the agent inherits every tool. */
  tools?: { add?: string[]; remove?: string[] };
  skills?: string[];
  /** Inherited skills this template drops. */
  removeSkills?: string[];
  mcpServers?: string[];
  /** Inherited MCP servers this template drops. */
  removeMcpServers?: string[];
  model?: string;
  effort?: string;
  permissionMode?: string;
  isolation?: "worktree";
  background?: boolean;
  memory?: "user" | "project" | "local";
  maxTurns?: number;
  prompt?: string;
  /** Set by the server for templates that ship with the plugin; the UI shows them read-only. */
  builtIn?: boolean;
}

export interface ResolvedAgent {
  id: string;
  displayName: string;
  chain: string[];
  abstract: boolean;
  description: string;
  kind: AgentKind;
  room?: string;
  color?: ClaudeColor;
  avatar: { shirt: string; skin: string; hair: string; accessory: Accessory };
  /** "all" = inherit every tool (frontmatter `tools` omitted). */
  tools: string[] | "all";
  disallowedTools: string[];
  /** Tools contributed by each template in the chain, for the builder UI. */
  toolSources: Record<string, string>;
  skills: string[];
  mcpServers: string[];
  /** Which template in the chain added each skill / MCP server, for the builder UI. */
  skillSources: Record<string, string>;
  mcpSources: Record<string, string>;
  model?: string;
  effort?: string;
  permissionMode?: string;
  isolation?: "worktree";
  background?: boolean;
  memory?: "user" | "project" | "local";
  maxTurns?: number;
  prompt: string;
}

// ---------------------------------------------------------------- layout

export const ROOM_KINDS = ["em-office", "work", "meeting", "pantry", "library", "lobby"] as const;
export type RoomKind = (typeof ROOM_KINDS)[number];

export interface Room {
  id: string;
  name: string;
  kind: RoomKind;
  /** Tile coordinates of the top-left corner and size, in metres. */
  x: number;
  z: number;
  w: number;
  d: number;
  floorColor: string;
  wallColor?: string;
  /** Roster template ids that sit in this room. */
  roles: string[];
  subtitle?: string;
}

export const FURNITURE_TYPES = [
  "desk",
  "plant",
  "sofa",
  "meeting-table",
  "whiteboard",
  "coffee-machine",
  "bookshelf",
  "rug",
  "lamp",
  "server-rack",
  "water-cooler",
  "arcade",
] as const;
export type FurnitureType = (typeof FURNITURE_TYPES)[number];

export interface Furniture {
  id: string;
  type: FurnitureType;
  x: number;
  z: number;
  /** Quarter turns, 0..3. */
  rot: number;
  color?: string;
}

export interface Layout {
  id: string;
  name: string;
  version: 1;
  width: number;
  depth: number;
  rooms: Room[];
  furniture: Furniture[];
}
