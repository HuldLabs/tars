// Gates that judge what the commit ADDS: no-foreign-runtime and the Rust test of TARS-RED-1.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const GATES = path.resolve(import.meta.dirname, "../../.ai/gates");
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|TARS_)/.test(k)));
let dir;
const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, env: ENV });
const put = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
  git("add", rel);
};
const run = (...a) => spawnSync(process.execPath, a, { cwd: dir, encoding: "utf8", env: { ...ENV, TARS_PROJECT: dir } }).status;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-diff-"));
  git("init", "-q");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it("no-foreign-runtime: old prose in a touched file passes, an added line does not", () => {
  const gate = () => run(path.join(GATES, "no-foreign-runtime/gate.mjs"));
  put(".ai/skills/x/SKILL.md", "python3 old.py\nend\n");
  expect(gate()).toBe(1);
  git("commit", "-qm", "old");
  put(".ai/skills/x/SKILL.md", "python3 old.py\nend\nmore text\n");
  expect(gate()).toBe(0);
  put(".ai/skills/x/SKILL.md", "python3 old.py\nend\npython3 new.py\n");
  expect(gate()).toBe(1);
});

it("TARS-RED-1: a fix that adds an inline Rust test passes, one that only touches the file does not", () => {
  const msg = path.join(dir, "msg");
  fs.writeFileSync(msg, "🐛 fix(x): y\n\nNo-Incident: fixture of the test\n");
  const gate = () => run(path.join(GATES, "commit-msg/validate-commit.mjs"), "--validate", msg);
  put("src/a.rs", "fn a() {}\n#[test]\nfn old() {}\n");
  git("commit", "-qm", "old");
  put("src/a.rs", "fn a() { 1; }\n#[test]\nfn old() {}\n");
  expect(gate()).toBe(1);
  put("src/a.rs", "fn a() { 1; }\n#[test]\nfn old() {}\n#[tokio::test]\nasync fn new() {}\n");
  expect(gate()).toBe(0);
});
