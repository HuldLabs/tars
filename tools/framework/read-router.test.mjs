// The read router judges the context since the last compaction, whole files, and fails closed.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentGateHooks } from "./tars-sync.mjs";

const GATE = path.resolve(import.meta.dirname, "../../.ai/gates/read-router");
let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-router-"));
  fs.mkdirSync(path.join(dir, ".ai"));
  fs.writeFileSync(path.join(dir, "doc.md"), "line\n".repeat(50));
  routes({});
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const routes = (extra) =>
  fs.writeFileSync(path.join(dir, ".ai/routes.json"), JSON.stringify({ routes: [{ area: "web", paths: ["apps/**/*.ts"], read: ["doc.md"], ...extra }] }));
let n = 0;
const use = (name, input, id = `t${n++}`) => JSON.stringify({ message: { content: [{ type: "tool_use", id, name, input }] } });
const read = (extra = {}, id) => use("Read", { file_path: path.join(dir, "doc.md"), ...extra }, id);
const error = (id) => JSON.stringify({ message: { content: [{ type: "tool_result", tool_use_id: id, is_error: true }] } });
const COMPACT = JSON.stringify({ type: "system", subtype: "compact_boundary" });
const edit = (lines, file = "apps/a/b.ts") => {
  const transcript = path.join(dir, "t.jsonl");
  if (lines) fs.writeFileSync(transcript, lines.join("\n") + "\n");
  const input = JSON.stringify({ tool_name: "Edit", tool_input: { file_path: path.join(dir, file) }, transcript_path: transcript, cwd: dir });
  return spawnSync("sh", [path.join(GATE, "read-router.sh")], { input, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
};

describe("read-router", () => {
  it("denies without the reading, allows with it, ignores other areas", () => {
    const r = edit([use("Bash", {})]);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/web: read doc\.md/);
    expect(edit([read()]).status).toBe(0);
    expect(edit([use("Bash", {})], "README.md").status).toBe(0);
    expect(edit([use("Bash", {})], "apps/a.ts").status).toBe(2);
  });
  it("a partial read says from which line; two parts complete it", () => {
    expect(edit([read({ limit: 20 })]).stderr).toMatch(/from line 21/);
    expect(edit([read({ limit: 20 }), read({ offset: 21 })]).status).toBe(0);
  });
  it("a failed read and a read before the compaction do not count", () => {
    expect(edit([read({}, "x"), error("x")]).status).toBe(2);
    expect(edit([read(), COMPACT, use("Bash", {})]).status).toBe(2);
    expect(edit([read(), COMPACT, read()]).status).toBe(0);
  });
  it("finds the compaction across a transcript bigger than a chunk", () => {
    const filler = JSON.stringify({ pad: "é".repeat(3 * 1024 * 1024) });
    expect(edit([read(), COMPACT, filler, filler, use("Bash", {})]).status).toBe(2);
    expect(edit([COMPACT, read(), filler, filler]).status).toBe(0);
  });
  it("requires the skill, and suggest only warns", () => {
    routes({ read: [], skills: ["daneel"] });
    expect(edit([use("Bash", {})]).status).toBe(2);
    expect(edit([use("Skill", { skill: "daneel" })]).status).toBe(0);
    routes({ enforce: "suggest" });
    const r = edit([use("Bash", {})]);
    expect([r.status, /read doc\.md/.test(r.stderr)]).toEqual([0, true]);
  });
  it("fails closed without a transcript or with a broken route", () => {
    expect(edit(null).status).toBe(2);
    routes({ read: ["gone.md"] });
    expect(edit([read()]).stderr).toMatch(/does not exist/);
  });
  it("without routes it does nothing", () => {
    fs.rmSync(path.join(dir, ".ai/routes.json"));
    expect(edit(null).status).toBe(0);
  });
  it("the sync wires it on the edit tools, and the shell gates on Bash", () => {
    for (const g of ["read-router", "no-add-all"]) fs.cpSync(path.join(GATE, "..", g), path.join(dir, ".ai/base/gates", g), { recursive: true });
    const hooks = agentGateHooks(dir, { agentGates: ["no-add-all", "read-router"] });
    expect(hooks.map((h) => h.matcher)).toEqual(["Bash", "Edit|Write|MultiEdit|NotebookEdit"]);
  });
});
