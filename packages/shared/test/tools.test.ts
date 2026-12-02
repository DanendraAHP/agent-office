import { describe, expect, it } from "vitest";
import { buildArgv, previewScript, inputSchema, parseSkill, placeholders, renderSkill, scriptToolName, tokenize, validateScriptTool, validateSkill, type ScriptTool } from "../src/index.ts";

const lint: ScriptTool = { name: "lint-sql", description: "Lint SQL files", command: "./scripts/lint-sql.sh --config 'my conf.toml' {files}", risk: "allow", argsHint: "one or more .sql paths" };

describe("script tools", () => {
  it("validates names, commands and risk", () => {
    expect(validateScriptTool(lint)).toEqual([]);
    expect(validateScriptTool({ ...lint, name: "Lint SQL" })[0]).toMatch(/Name/);
    expect(validateScriptTool({ ...lint, name: "status" })[0]).toMatch(/office's own/);
    expect(validateScriptTool({ ...lint, command: "{files}" })[0]).toMatch(/start with a program/);
    expect(validateScriptTool({ ...lint, command: "echo 'oops" })[0]).toMatch(/unclosed quote/);
  });

  it("splits commands like a shell would, without running one", () => {
    expect(tokenize(`a "b c" 'd' e`)).toEqual({ tokens: ["a", "b c", "d", "e"] });
    expect(placeholders("x {files} --out={dir} {files}")).toEqual(["files", "dir"]);
  });

  it("expands placeholders into separate arguments", () => {
    expect(buildArgv(lint.command, { files: "a.sql  b.sql" })).toEqual({ argv: ["./scripts/lint-sql.sh", "--config", "my conf.toml", "a.sql", "b.sql"] });
    expect(buildArgv("tool --out={dir}", { dir: "C:\\tmp\\x" })).toEqual({ argv: ["tool", "--out=C:\\tmp\\x"] });
    expect(buildArgv("tool --out={dir}", { dir: "a b" })).toMatchObject({ error: expect.stringMatching(/single value/) });
    expect(buildArgv("npm test", { args: "-- --watch=false" })).toEqual({ argv: ["npm", "test", "--", "--watch=false"] });
  });

  it("refuses arguments that a shell would read", () => {
    for (const bad of ["a.sql & del *", "x | y", "$(rm)", "a;b", 'q"', "a\nb"]) expect(buildArgv(lint.command, { files: bad })).toHaveProperty("error");
  });

  it("describes its arguments to agents", () => {
    expect(inputSchema(lint)).toMatchObject({ required: ["files"], properties: { files: { type: "string" } } });
    expect(inputSchema({ ...lint, command: "npm test" })).toMatchObject({ properties: { args: { type: "string" } } });
  });

  it("shows the command an approval would run", () => {
    expect(previewScript(lint, { files: "a.sql" })).toBe('./scripts/lint-sql.sh --config "my conf.toml" a.sql');
  });

  it("recognises script tools by their full name", () => {
    expect(scriptToolName("mcp__plugin_claude-office_office__lint-sql")).toBe("lint-sql");
    expect(scriptToolName("mcp__plugin_claude-office_office__status")).toBeNull();
    expect(scriptToolName("Bash")).toBeNull();
  });
});

describe("skills", () => {
  const md = "---\nname: pg-migrations\ndescription: Use when writing a Postgres migration.\nallowed-tools: Read, Bash\ndisable-model-invocation: true\n---\n\n# Postgres migrations\n1. Write up and down together.\n";
  it("parses and writes SKILL.md, keeping unknown fields", () => {
    const s = parseSkill(md);
    expect(s).toEqual({
      name: "pg-migrations",
      description: "Use when writing a Postgres migration.",
      allowedTools: ["Read", "Bash"],
      body: "# Postgres migrations\n1. Write up and down together.\n",
      extra: { "disable-model-invocation": true },
    });
    expect(parseSkill(renderSkill(s))).toEqual(s);
  });
  it("reads a file without frontmatter as all instructions", () => {
    expect(parseSkill("Just text", "x")).toMatchObject({ name: "x", description: "", body: "Just text" });
  });
  it("needs a name and a 'when to use'", () => {
    expect(validateSkill({ name: "Bad Name", description: "" })).toHaveLength(2);
  });
});

describe("running a script tool", () => {
  it("runs without a shell and reports output, exit code and time", async () => {
    const { runScriptTool, formatRun } = await import("../src/runScript.ts");
    const t: ScriptTool = { name: "echo", description: "d", command: `node -e "console.log(process.argv.slice(1).join('|'))" {files}`, risk: "allow" };
    const r = await runScriptTool(t, { files: "a.sql b.sql" }, process.cwd(), { timeoutMs: 20_000 });
    expect(r.error).toBeUndefined();
    expect(r.exitCode).toBe(0);
    expect(r.output.trim()).toBe("a.sql|b.sql");
    expect(formatRun(r)).toMatch(/^a\.sql\|b\.sql\nexit 0 · \d+\.\d\d s$/);
    const bad = await runScriptTool(t, { files: "x & y" }, process.cwd(), { timeoutMs: 5_000 });
    expect(bad.error).toMatch(/isn't allowed/);
  });

  it("stops a command that takes too long", async () => {
    const { runScriptTool } = await import("../src/runScript.ts");
    const t: ScriptTool = { name: "slow", description: "d", command: `node -e "setTimeout(() => {}, 10000)"`, risk: "allow" };
    const r = await runScriptTool(t, {}, process.cwd(), { timeoutMs: 300 });
    expect(r.timedOut).toBe(true);
  });
});
