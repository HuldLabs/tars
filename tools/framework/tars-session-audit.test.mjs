import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { sessionAudit } from "./tars-session-audit.mjs";

it("lists the owner messages and the answers whose numbers are not in the repo", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tars-audit-"));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  try {
    execFileSync("git", ["init", "-q"], { cwd: root, env });
    fs.writeFileSync(path.join(root, "HANDOFF.md"), "measured 1.234 and 56.7%\n");
    execFileSync("git", ["add", "HANDOFF.md"], { cwd: root, env });
    const pad = "x ".repeat(200);
    const msg = (type, text, extra = {}) => JSON.stringify({ type, message: { content: [{ type: "text", text }] }, ...extra });
    const t = path.join(root, "t.jsonl");
    fs.writeFileSync(t, [
      msg("user", "please measure it"),
      msg("user", "<system-reminder>noise"),
      msg("user", "tool output", { toolUseResult: {} }),
      msg("assistant", `${pad} 1,234 and 56,7%`),
      msg("assistant", `other ${pad} 9.876 and 43.2%`),
      '{"type":"user", broken',
    ].join("\n"));
    const r = await sessionAudit({ root, transcript: t, out: path.join(root, "out") });
    expect(r).toEqual({ owner: 1, answers: 1, broken: 1 });
    expect(fs.readFileSync(path.join(root, "out/unregistered.md"), "utf8")).toMatch(/9876/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
