// One table for both ends of each rule: the shell guard every consumer has and the JS gate.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { achar } from "../../.ai/gates/prod-guard/gate.mjs";

const GUARDS = path.resolve(import.meta.dirname, "../../.ai/guards");
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(TARS_PROD_ORDER|SEGTOOLS_ALLOW_DESTRUCTIVE)$/.test(k)));
const guard = (name, command) =>
  spawnSync("bash", [path.join(GUARDS, name)], { input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }), encoding: "utf8", env: ENV }).status;

const PROD = [
  ["allow", "cd ~/projects/seld && docker compose -f deploy/dev/compose.yaml up -d --build"],
  ["allow", "docker compose -f infra/app.dev.yaml restart api"],
  ["allow", "docker compose -p seld-dev stop"],
  ["allow", "grep -rn 'docker compose up' docs"],
  ["allow", 'rg "docker compose down" .'],
  ["allow", "cat > notes.md <<'EOF'\ndocker compose up -d\nEOF"],
  ["block", "docker compose up -d"],
  ["block", "docker compose -f deploy/prod/compose.yaml up -d"],
  ["block", "docker compose -f deploy/dev/compose.yaml -f deploy/prod/compose.yaml up -d"],
  ["block", "docker compose -f deploy/dev/compose.yaml up -d; docker compose up -d"],
  ["block", "docker compose -f deploy/dev/../prod/compose.yaml up -d"],
  ["block", "ssh nuc docker compose -f deploy/dev/compose.yaml up -d"],
  ["block", "DOCKER_HOST=ssh://nuc docker compose -f deploy/dev/compose.yaml up -d"],
  ["block", "docker --context nuc compose -f deploy/dev/compose.yaml up -d && docker compose up"],
  ["block", "docker compose -p seld-dev -f compose.yaml up"],
  ["block", 'bash -c "docker compose up -d"'],
  ["block", "bash <<'EOF'\ndocker compose up -d\nEOF"],
  ["block", "ssh nuc <<'EOF'\ndocker compose up -d\nEOF"],
  ["block", 'echo "$(docker compose up -d)"'],
  ["block", "printf 'docker compose up -d' | sh"],
  ["block", "docker compose -f deploy/dev/compose.yaml up -d && systemctl restart caddy"],
];

const SECRET = [
  ["allow", "mv x.env x.tpl"],
  ["allow", "op run --env-file refs.env -- ./start.sh"],
  ["allow", "head -3 notes.md && op run --env-file=refs.env -- ./start.sh"],
  ["allow", "cat > start.sh <<'EOF'\nop run --env-file refs.env -- cat file\nhead -5 .env\nEOF"],
  ["block", "cat .env.prod"],
  ["block", "cat .env"],
  ["block", "head -5 secrets/dev.env"],
  ["block", "op run --env-file refs.env -- cat refs.env"],
  ["block", "bash <<'EOF'\ncat .env\nEOF"],
  ["block", "bash -s <<EOF\ncat .env\nEOF"],
  ["block", "cat > out.txt <<EOF\n$(cat .env)\nEOF"],
  ["block", "ssh nuc <<'EOF'\ncat .env\nEOF"],
  ["block", "cat > a <<'EOF'\nx\nEOF\ncat .env"],
  ["block", "cat > a <<-'EOF'\nx\n\tEOF\ncat .env"],
  ["block", "wc -l <<< x; cat .env"],
];

describe("guard cases", () => {
  it.each(PROD)("production, both ends: %s %s", (want, cmd) => {
    expect([guard("block-destructive-commands.sh", cmd) === 2, achar(cmd) !== null]).toEqual([want === "block", want === "block"]);
  });
  it.each(SECRET)("secret dump: %s %s", (want, cmd) => {
    expect(guard("block-secret-dump.sh", cmd) === 2).toBe(want === "block");
  });
});
