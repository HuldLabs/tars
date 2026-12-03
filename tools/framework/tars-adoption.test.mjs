// The adoption lock: required by `tars check`, written only with every probe green, and stale when an input changes.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ADOPTION_LOCK, STEPS, proofStatus, prove } from "./tars-adoption.mjs";

const REPO = path.resolve(import.meta.dirname, "../..");
const VERSION = fs.readFileSync(path.join(REPO, ".ai/VERSION"), "utf8").trim();
const roots = [];
afterEach(() => {
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});

const write = (dir, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};
const reason = "reason written by the test fixture";
const TOML = `[tars]
version = "${VERSION}"
skills = ["tars-adoption"]
agent_gates = ["no-add-all"]
[gates]
pre-commit = ["gitleaks"]
commit-msg = ["commit-msg"]
[runtime]
container = "c"
user = "u"
path = "/p"
`;

/** A repo that passes every probe, with the real `no-add-all` gate of the catalog. */
function adoptedRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-adoption-"));
  roots.push(dir);
  const git = (...a) => execFileSync("git", a, { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  git("config", "core.hooksPath", ".githooks");
  write(dir, ".ai/tars.toml", TOML);
  write(dir, ".ai/tars.lock", JSON.stringify({ tars: { version: VERSION } }));
  write(dir, ".ai/gates-baseline.json", "{}");
  write(dir, ".ai/memory/INDEX.md", "# index");
  for (const f of ["BACKLOG.md", "HANDOFF.md", "evidence.md"]) write(dir, f, "x");
  for (const f of ["CLAUDE.md", "AGENTS.md"]) write(dir, f, "<!-- tars:boot -->");
  write(dir, ".gitignore", ".cache/\n");
  write(dir, ".claude/settings.json", '{"hooks":"no-add-all"}');
  for (const h of ["pre-commit", "commit-msg"]) write(dir, `.githooks/${h}`, "# Gerado por `tars sync`\n");
  fs.cpSync(path.join(REPO, ".ai/gates/no-add-all"), path.join(dir, ".ai/base/gates/no-add-all"), { recursive: true });
  for (const f of fs.readdirSync(path.join(REPO, ".ai/gates")).filter((n) => n.startsWith("lib-") && n.endsWith(".mjs")))
    fs.copyFileSync(path.join(REPO, ".ai/gates", f), path.join(dir, ".ai/base/gates", f));
  const d = { because: reason, evidence: "evidence.md" };
  const decisions = { "adopt/own-rules": d, "adopt/placement": d, "adopt/identity": d };
  for (const id of ["secrets", "doutrinas", "gates-locais", "hooks"]) decisions[`adopt/${id}`] = { because: reason };
  write(dir, ".ai/catalog-decisions.json", JSON.stringify(decisions));
  return dir;
}
/** Every tars command succeeds, except the bad commit message, which must be refused. */
const run = (cmd) => ({ status: cmd[0] === "hooks" ? 1 : 0, stdout: "ok" });
const unproven = (root, now) => proofStatus(root, now).open;
const go = (root, extra = {}) => prove({ root, run, log: () => {}, ...extra });

describe("adoption lock", () => {
  it("a repo without the lock has every step unproven", () => {
    expect(unproven(adoptedRepo())).toHaveLength(STEPS.length);
  });

  it("proves, writes the lock and leaves nothing open", () => {
    const dir = adoptedRepo();
    expect(go(dir).missing).toEqual([]);
    expect(unproven(dir)).toEqual([]);
  });

  it("writes nothing when a single step fails", () => {
    const dir = adoptedRepo();
    const r = go(dir, { run: (c) => ({ status: c[0] === "doctor" ? 1 : run(c).status }) });
    expect(r.missing).toEqual(["doctrines"]);
    expect(fs.existsSync(path.join(dir, ADOPTION_LOCK))).toBe(false);
  });

  it("a commit-msg hook that accepts a bad message fails the step", () => {
    expect(go(adoptedRepo(), { run: () => ({ status: 0 }) }).missing).toContain("git-hooks");
  });

  it("changing the evidence file makes only its steps stale", () => {
    const dir = adoptedRepo();
    go(dir);
    write(dir, "evidence.md", "changed");
    expect(unproven(dir).map((l) => l.split(":")[0])).toEqual(["adoption step own-rules", "adoption step placement", "adoption step identity"]);
  });

  it("is idempotent: same inputs, same bytes", () => {
    const dir = adoptedRepo();
    go(dir, { now: () => "t1" });
    const before = fs.readFileSync(path.join(dir, ADOPTION_LOCK), "utf8");
    go(dir, { now: () => "t2" });
    expect(fs.readFileSync(path.join(dir, ADOPTION_LOCK), "utf8")).toBe(before);
  });

  it("a forged lock passes check but not verify", () => {
    const dir = adoptedRepo();
    go(dir);
    fs.rmSync(path.join(dir, ".ai/base/gates/no-add-all"), { recursive: true });
    expect(unproven(dir)).toEqual([]);
    expect(go(dir, { write: false }).missing).toEqual(["agent-gates"]);
  });

  it("no vault section with a vault reference in the tree fails", () => {
    const dir = adoptedRepo();
    write(dir, "app.env", `KEY=${"op:"}//Vault/item/field`);
    execFileSync("git", ["add", "app.env"], { cwd: dir });
    expect(go(dir).missing).toEqual(["vault"]);
  });

  it("a decision without reason or evidence fails", () => {
    const dir = adoptedRepo();
    write(dir, ".ai/catalog-decisions.json", JSON.stringify({ "adopt/own-rules": { because: "ok" } }));
    expect(go(dir).missing).toEqual(expect.arrayContaining(["own-rules", "placement", "identity", "vault"]));
  });

  it("editing an unrelated part of the manifest keeps the other proofs valid", () => {
    const dir = adoptedRepo();
    go(dir);
    write(dir, ".ai/tars.toml", `${TOML}push = "gh"\n`);
    const stale = unproven(dir).map((l) => l.split(":")[0].replace("adoption step ", ""));
    expect(stale).toEqual(expect.arrayContaining(["manifest", "boot"]));
    expect(stale).not.toContain("placement");
  });

  const defer = (dir, extra) => {
    const f = path.join(dir, ".ai/catalog-decisions.json");
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, "utf8")), ...extra }));
  };

  it("an empty repo defers placement, and the first product file makes it due", () => {
    const dir = adoptedRepo();
    defer(dir, { "adopt/placement": { defer: { because: "no scaffold yet, families unknown" } } });
    expect(go(dir)).toMatchObject({ ok: true, deferred: ["placement"] });
    expect(unproven(dir)).toEqual([]);
    expect(proofStatus(dir).deferred).toHaveLength(1);
    write(dir, "src/a.ts", "x");
    execFileSync("git", ["add", "src/a.ts"], { cwd: dir });
    expect(unproven(dir)[0]).toMatch(/placement: the repo has product files now \(src\/a.ts\)/);
    expect(go(dir).missing).toEqual(["placement"]);
  });

  it("a step that is always possible cannot be deferred", () => {
    const dir = adoptedRepo();
    fs.rmSync(path.join(dir, ".ai/gates-baseline.json"));
    defer(dir, { "adopt/baseline": { defer: { because: "will be done some other day" } } });
    expect(go(dir).missing).toContain("baseline");
  });

  it("a step waiting for a person needs a date and a backlog item, and expires", () => {
    const dir = adoptedRepo();
    const until = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const because = "owner has not created the bot identity";
    defer(dir, { "adopt/identity": { defer: { because, until } } });
    expect(go(dir).missing).toEqual(["identity"]);
    write(dir, "BACKLOG.md", "ID-1 bot identity");
    defer(dir, { "adopt/identity": { defer: { because, until, backlog: "ID-1" } } });
    expect(go(dir).deferred).toEqual(["identity"]);
    expect(unproven(dir, Date.now() + 10 * 86_400_000)[0]).toMatch(/identity: deferral ended/);
  });

  // The unit tests inject `run`; this one goes through the real CLI (the first pilot crashed only there).
  it("the CLI proves step by step and `check` requires the lock", () => {
    const dir = adoptedRepo();
    const cli = (...a) => spawnSync(process.execPath, [path.join(REPO, "tools/framework/tars.mjs"), ...a], { cwd: dir, encoding: "utf8", env: { ...process.env, TARS_PROJECT: dir } });
    const r = cli("adopt", "--prove");
    expect(r.stdout + r.stderr).not.toMatch(/probe crashed/);
    expect(r.stdout).toMatch(/OK +agent-gates/);
    expect(r.status).toBe(1);
    const check = cli("check");
    expect(check.stderr).toMatch(/adoption step manifest: no proof/);
    expect(check.status).toBe(1);
    expect(cli("check", "--no-proof").stderr).not.toMatch(/adoption step/);
  });
});

it("the manifest step fails without the skill that carries the script", () => {
  const dir = adoptedRepo();
  write(dir, ".ai/tars.toml", TOML.replace('skills = ["tars-adoption"]\n', ""));
  expect(JSON.stringify(go(dir))).toContain('"missing":["manifest"]');
});
