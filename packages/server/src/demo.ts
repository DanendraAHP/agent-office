// `agent-office demo`: fills the office with example floors by sending the same hook payloads Claude Code
// would send, including one real approval request and one ask_em question you can answer in the inbox.
// No Claude session runs and no tokens are spent.
import { OFFICE_PORT } from "@agent-office/shared";
import { officeEnv } from "@agent-office/shared/home";

const base = `http://127.0.0.1:${Number(officeEnv("PORT") ?? OFFICE_PORT)}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function hook(body: Record<string, unknown>) {
  await fetch(`${base}/hook/event`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

function floor(sessionId: string, cwd: string) {
  const common = { session_id: sessionId, cwd, permission_mode: "default", transcript_path: "" };
  let n = 0;
  const id = () => `toolu_demo_${sessionId.slice(-4)}_${++n}`;
  return {
    sessionId,
    prompt: (prompt: string) => hook({ ...common, hook_event_name: "UserPromptSubmit", prompt }),
    tool: (agent: { id: string; type: string } | null, tool_name: string, tool_input: Record<string, unknown>) =>
      hook({ ...common, hook_event_name: "PreToolUse", tool_name, tool_input, tool_use_id: id(), ...(agent ? { agent_id: agent.id, agent_type: agent.type } : {}) }),
    status: (agent: { id: string; type: string }, text: string) =>
      hook({ ...common, hook_event_name: "PreToolUse", tool_name: "mcp__plugin_agent-office_office__status", tool_input: { text }, tool_use_id: id(), agent_id: agent.id, agent_type: agent.type }),
    delegate: async (type: string, description: string, agentId: string) => {
      const tuid = id();
      await hook({ ...common, hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: type, description, prompt: description }, tool_use_id: tuid });
      await hook({ ...common, hook_event_name: "SubagentStart", agent_id: agentId, agent_type: type });
      await hook({ ...common, hook_event_name: "PostToolUse", tool_name: "Agent", tool_input: { subagent_type: type, description }, tool_response: { isAsync: true, agentId, status: "async_launched" }, tool_use_id: tuid });
      return { id: agentId, type };
    },
    finish: (agent: { id: string; type: string }) => hook({ ...common, hook_event_name: "SubagentStop", agent_id: agent.id, agent_type: agent.type }),
    stop: () => hook({ ...common, hook_event_name: "Stop", last_assistant_message: "" }),
    end: () => hook({ ...common, hook_event_name: "SessionEnd", reason: "other" }),
    permission: (agent: { id: string; type: string }, tool_name: string, tool_input: Record<string, unknown>) =>
      fetch(`${base}/hook/permission`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...common, hook_event_name: "PermissionRequest", agent_id: agent.id, agent_type: agent.type, tool_name, tool_input, permission_suggestions: [] }),
      }),
    ask: async (agent: { id: string; type: string }, question: string, options: string[]) => {
      await hook({ ...common, hook_event_name: "PreToolUse", tool_name: "mcp__plugin_agent-office_office__ask_em", tool_input: { question, options }, tool_use_id: id(), agent_id: agent.id, agent_type: agent.type });
      return fetch(`${base}/mcp/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, options }) });
    },
  };
}

export async function runDemo(opts: { minutes: number }) {
  const health = await fetch(`${base}/api/health`).then((r) => r.json()).catch(() => null);
  if (!health?.ok) throw new Error("the office is not running; start it with: agent-office start");
  const stamp = Date.now().toString(36);

  // A quiet floor from earlier, and a planning floor.
  const old = floor(`demo-monet-${stamp}`, "C:/work/monet");
  await old.prompt("tidy up the monet export script");
  await old.stop();
  const goals = floor(`demo-goals-${stamp}`, "C:/work/goals");
  await goals.prompt("plan Q3 goals for the budgeting team");
  const goalsSpec = await goals.delegate("agent-office:spec-writer", "Draft Q3 goals doc", "ademo01");
  await goals.status(goalsSpec, "drafting goals outline");

  // The busy floor, like a real peer-review afternoon.
  const rev = floor(`demo-rev-${stamp}`, "C:/work/pfm-backend");
  await hook({ session_id: rev.sessionId, hook_event_name: "UserPromptSubmit", cwd: "C:/work/pfm-backend", prompt: "/agent-office:floor REV-1234" });
  await rev.prompt("example: add date-range filter to budget list endpoint");
  await rev.tool(null, "Grep", { pattern: "listBudgets" });
  const spec = await rev.delegate("agent-office:spec-writer", "Draft the Jira ticket", "ademo11");
  await sleep(400);
  const be1 = await rev.delegate("agent-office:be-engineer", "Add from/to query params", "ademo12");
  await sleep(400);
  const be2 = await rev.delegate("agent-office:be-engineer", "Repository filter + tests", "ademo13");
  await sleep(400);
  const data = await rev.delegate("agent-office:data-engineer", "Index on budgets(created_at)", "ademo14");
  const qa = await rev.delegate("agent-office:qa-engineer", "curl checks against localhost:3000", "ademo15");
  const reviewer = await rev.delegate("agent-office:code-reviewer", "Peer review BE 2", "ademo16");
  const sre = await rev.delegate("agent-office:sre", "Check staging config", "ademo17");
  await rev.status(spec, "Jira draft ready");
  await rev.tool(be1, "Edit", { file_path: "src/budgets/budgets.controller.ts", old_string: "a", new_string: "b" });
  await rev.status(be2, "writing repository tests");
  await rev.status(data, "index + rollback ready");
  await rev.status(qa, "3 curls for localhost:3000");
  await rev.status(reviewer, "peer-reviewing B2 · 2 findings");
  await rev.status(sre, "staging Vault: no change");
  await rev.tool(null, "TaskUpdate", { subject: "tracking 4 subtasks" });
  await rev.finish(spec);

  console.log("Demo floors are in the office. Two items wait in your inbox:");
  console.log("  - BE Engineer 2 asks to run the tests (approve or deny it)");
  console.log("  - Data Engineer asks a question (pick an answer)");
  const permission = rev.permission(be2, "Bash", { command: "npx jest src/budgets --runInBand", description: "Run the budget tests" });
  const question = rev.ask(data, "Run the new index migration on staging now?", ["Yes, run it", "Wait for review"]);

  const until = Date.now() + opts.minutes * 60_000;
  const tick = setInterval(async () => {
    // Keep the busy floor looking busy.
    await rev.tool(be1, "Bash", { command: "npm run typecheck", description: "typecheck" }).catch(() => {});
  }, 20_000);

  const [p, q] = await Promise.all([
    permission.then(async (r) => (r.status === 204 ? "no decision (handed back to the terminal)" : JSON.stringify((await r.json()).hookSpecificOutput.decision))),
    question.then(async (r) => JSON.stringify(await r.json())),
  ]);
  console.log(`Permission answer: ${p}`);
  console.log(`Question answer:   ${q}`);
  await rev.tool(be2, "Bash", { command: "npx jest src/budgets --runInBand", description: "Run the budget tests" });

  console.log(`The demo keeps the floors busy for ${opts.minutes} minute(s); press Ctrl+C to stop sooner.`);
  const finish = async () => {
    clearInterval(tick);
    for (const f of [rev, goals, old]) await f.end().catch(() => {});
    console.log("Demo floors closed. Remove them from the office with 'remove floor'.");
    process.exit(0);
  };
  process.on("SIGINT", () => void finish());
  await sleep(Math.max(0, until - Date.now()));
  await finish();
}
