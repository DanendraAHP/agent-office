---
name: office
description: Open Claude Office, the 3D office that shows every agent in your Claude Code sessions and collects their approval requests in one inbox. Starts the local office server if it is not running.
disable-model-invocation: true
allowed-tools: Bash(claude-office *)
---

Start Claude Office and open it in the browser.

1. Run `claude-office start` with the Bash tool. It starts the local office server if needed and opens the office in the default browser.
2. If the command is not found, tell the user that Claude Office needs Node.js 20 or newer on the PATH, and that they can start it by hand with `node <plugin folder>/dist/cli.mjs start`.
3. Reply in one or two short lines: whether the office started or was already running, and that it opened in the browser. Do not repeat the URL, because it contains a private access token.
