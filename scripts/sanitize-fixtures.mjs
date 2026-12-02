// Turns raw hook recordings (fixtures/raw/*.ndjson, git-ignored) into sanitized fixtures that are safe to commit:
// one file per session, hook bodies only, with local paths and user names replaced.
// Usage: node scripts/sanitize-fixtures.mjs <raw.ndjson> <name-for-session-1> [<name-for-session-2> ...]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [, , rawFile, ...names] = process.argv;
if (!rawFile || names.length === 0) {
  console.error("usage: node scripts/sanitize-fixtures.mjs <raw.ndjson> <name> [<name> ...]");
  process.exit(1);
}

const home = os.homedir();
const forms = (p) => [p, p.replace(/\\/g, "/"), p.replace(/[\\/:]/g, "-")];

/** Replace local paths inside every string value (works on parsed data, so JSON escaping is not an issue). */
function scrubValue(v, cwd) {
  if (typeof v === "string") {
    let s = v;
    if (cwd) {
      const [win, fwd, dashed] = forms(cwd);
      s = s.split(win).join("C:\\work\\sample").split(fwd).join("C:/work/sample").split(dashed).join("C--work-sample");
    }
    const [win, fwd, dashed] = forms(home);
    s = s.split(win).join("C:\\Users\\dev").split(fwd).join("C:/Users/dev").split(dashed).join("C--Users-dev");
    const user = path.basename(home);
    return s.split(user).join("dev");
  }
  if (Array.isArray(v)) return v.map((x) => scrubValue(x, cwd));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubValue(x, cwd)]));
  return v;
}

const records = fs.readFileSync(rawFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const bySession = new Map();
for (const r of records) {
  const b = r.body;
  if (!b || typeof b !== "object" || !b.session_id) continue;
  if (!bySession.has(b.session_id)) bySession.set(b.session_id, []);
  bySession.get(b.session_id).push(b);
}

const sessions = [...bySession.entries()];
names.forEach((name, i) => {
  const entry = sessions[i];
  if (!entry) return console.warn(`no session #${i + 1} in ${rawFile}`);
  const [, bodies] = entry;
  const cwd = bodies.find((b) => b.cwd)?.cwd;
  const out = bodies.map((b) => {
    const copy = { ...b };
    if (copy.transcript_path) copy.transcript_path = "C:\\Users\\dev\\.claude\\projects\\C--work-sample\\" + copy.session_id + ".jsonl";
    if (copy.scratchpad_dir) copy.scratchpad_dir = "C:\\Users\\dev\\AppData\\Local\\Temp\\claude\\scratchpad";
    if (copy.agent_transcript_path) copy.agent_transcript_path = "C:\\Users\\dev\\.claude\\projects\\C--work-sample\\subagents\\agent.jsonl";
    return JSON.stringify(scrubValue(copy, cwd));
  });
  const file = path.join("fixtures", `${name}.ndjson`);
  fs.writeFileSync(file, out.join("\n") + "\n");
  console.log(`wrote ${file} (${out.length} events)`);
});
