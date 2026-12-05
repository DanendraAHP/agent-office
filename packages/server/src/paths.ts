import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { officeEnv, officeHome } from "@agent-office/shared/home";

/** The installed plugin folder: this file is bundled into <plugin>/dist/*.mjs. */
export const pluginRoot = officeEnv("PLUGIN_ROOT") ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Where the office keeps its own data (roster, layouts, settings, token); ~/.claude-office from before the rename stays in use. */
export const dataDir = officeHome();

/** Claude Code's user config folder (agents are synced into <claudeDir>/agents). */
export const claudeDir = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), ".claude");

export const paths = {
  token: path.join(dataDir, "token"),
  settings: path.join(dataDir, "settings.json"),
  state: path.join(dataDir, "state.json"),
  roster: path.join(dataDir, "roster"),
  layouts: path.join(dataDir, "layouts"),
  /** Script tools: one JSON file each (also read by the MCP server). */
  tools: path.join(dataDir, "tools"),
  /** Claude Code permission entries the office added (so it only ever removes its own). */
  permissions: path.join(dataDir, "permissions.json"),
  log: path.join(dataDir, "server.log"),
  pid: path.join(dataDir, "server.pid"),
  builtInRoster: officeEnv("BUILTIN_ROSTER") ?? path.join(pluginRoot, "roster"),
  web: path.join(pluginRoot, "dist", "web"),
  server: path.join(pluginRoot, "dist", "server.mjs"),
};
