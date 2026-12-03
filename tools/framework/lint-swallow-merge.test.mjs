// A merge that stages nothing is not proof mode: old debt does not block it (TARS-BUG-32).
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

const GATE = path.resolve(import.meta.dirname, "../../.ai/gates/lint-swallow/gate.mjs");

it("lint-swallow ignores old debt in a merge with nothing staged, and only there", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-merge-"));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, env, encoding: "utf8" });
  const gate = () => spawnSync(process.execPath, [GATE], { cwd: dir, env: { ...env, TARS_PROJECT: dir } }).status;
  try {
    git("init", "-q", "-b", "main");
    fs.writeFileSync(path.join(dir, "a.mjs"), `try { x() } ${"catch"} {}\n`);
    git("add", "a.mjs");
    git("commit", "-qm", "old");
    git("switch", "-qc", "other");
    git("commit", "-qm", "empty", "--allow-empty");
    git("switch", "-q", "main");
    expect(gate()).toBe(1);
    git("merge", "-q", "--no-ff", "--no-commit", "other");
    expect(gate()).toBe(0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
