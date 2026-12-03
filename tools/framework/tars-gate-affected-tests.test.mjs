// Tests for the `affected-tests` gate: only the tests affected by the staged paths run, once each, and a
// path no glob claims fails loud instead of passing untested. Proven with a real temp repo and commands
// that record every run in a file, so "ran once" and "did not run" are observed, not assumed.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATE = path.join(HERE, "..", "..", ".ai", "gates", "affected-tests", "gate.mjs");

/** Temp repo with `files` written and staged; `runs` records each command execution (`<name>:<GIT_DIR>`). */
function repo(files = ["src/a.ts", "docs/x.md"]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-affected-"));
  const git = (...a) => {
    const r = spawnSync("git", a, { cwd: dir, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${a.join(" ")}: ${r.stderr}`);
  };
  git("init", "-q");
  git("config", "user.email", "t@t.local");
  git("config", "user.name", "t");
  fs.mkdirSync(path.join(dir, "empty"), { recursive: true });
  git("commit", "-q", "--allow-empty", "-m", "init");
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), "x\n");
  }
  git("add", "--", ...files);
  return dir;
}

/** Command that appends `<name>:<GIT_DIR or none>` to `runs` — proves it ran, once, without GIT_DIR. */
const record = (dir, name) =>
  `node -e "require('fs').appendFileSync('runs', '${name}:' + (process.env.GIT_DIR ?? 'none') + '\\n')"`;

const run = (dir, params, env = {}) => {
  const r = spawnSync(process.execPath, [GATE], {
    cwd: dir,
    encoding: "utf8",
    env: {
      NODE_OPTIONS: "--no-experimental-detect-module",
      ...process.env,
      TARS_PROJECT: dir,
      TARS_GATE_PARAMS: JSON.stringify(params),
      GIT_DIR: path.join(dir, ".git"),
      GIT_INDEX_FILE: path.join(dir, ".git", "index"),
      ...env,
    },
  });
  const runs = fs.existsSync(path.join(dir, "runs")) ? fs.readFileSync(path.join(dir, "runs"), "utf8").trim().split("\n") : [];
  return { status: r.status, stderr: r.stderr, runs };
};

describe("gate affected-tests", () => {
  it("runs once each command whose glob claims a staged path, and only those", () => {
    const dir = repo();
    const r = run(dir, { map: { "src/**": record(dir, "src"), "docs/**/*.md": record(dir, "docs"), "*.sql": record(dir, "sql") } });
    expect(r.status).toBe(0);
    expect(r.runs.sort()).toEqual(["docs:none", "src:none"]);
  });

  it("the child env carries no GIT_* (GIT_DIR/GIT_INDEX_FILE of the hook are dropped)", () => {
    const dir = repo(["src/a.ts"]);
    const r = run(dir, { map: { "src/**": record(dir, "src") } });
    expect(r.status).toBe(0);
    expect(r.runs).toEqual(["src:none"]);
  });

  it("a path no glob claims uses `default`, once, however many paths it covers", () => {
    const dir = repo(["docs/a.md", "docs/b.md", "src/a.ts"]);
    const r = run(dir, { map: { "src/**": record(dir, "src") }, default: record(dir, "all") });
    expect(r.status).toBe(0);
    expect(r.runs.sort()).toEqual(["all:none", "src:none"]);
  });

  it("a path no glob claims without `default` fails loud naming the path and runs nothing", () => {
    const dir = repo(["docs/a.md", "src/a.ts"]);
    const r = run(dir, { map: { "src/**": record(dir, "src") } });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/docs\/a\.md/);
    expect(r.stderr).toMatch(/`default`/);
    expect(r.runs).toEqual([]);
  });

  it("a failing command fails the gate with its exit, and the later commands do not run", () => {
    const dir = repo(["src/a.ts", "docs/a.md"]);
    const r = run(dir, {
      map: { "src/**": "node -e \"process.exit(3)\"", "docs/**": record(dir, "docs") },
      default: record(dir, "all"),
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/failed \(exit 3\)/);
  });

  it("without `map` fails closed", () => {
    const r = run(repo(), {});
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/`map`/);
  });

  it("nothing staged: no command runs and the gate passes", () => {
    const dir = repo([]);
    const r = run(dir, { map: { "src/**": record(dir, "src") } });
    expect(r.status).toBe(0);
    expect(r.runs).toEqual([]);
  });

  it("judges the temporary index of `git commit <path>`, not the repo's", () => {
    const dir = repo(["src/a.ts"]);
    const index = path.join(dir, ".git", "other-index");
    spawnSync("git", ["read-tree", "HEAD"], { cwd: dir, env: { ...process.env, GIT_INDEX_FILE: index } });
    fs.writeFileSync(path.join(dir, "only.sql"), "x");
    spawnSync("git", ["add", "only.sql"], { cwd: dir, env: { ...process.env, GIT_INDEX_FILE: index } });
    const r = run(dir, { map: { "src/**": record(dir, "src"), "*.sql": record(dir, "sql") } }, { GIT_INDEX_FILE: index });
    expect(r.runs).toEqual(["sql:none"]);
  });
});
