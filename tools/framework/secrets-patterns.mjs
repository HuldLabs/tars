// SINGLE list of PLAINTEXT SECRET patterns, shared by:
//   - `.githooks/pre-commit` (CONTENT guard, block 2b) — judges the staged diff;
//   - `tools/framework/ai-memory.mjs` (add/--doctor) — refuses secrets in memory.
// The hook is shell and does not import JS: it reads this file via `node --print` and assembles
// the `grep -E`. That way the list lives only here (it used to be duplicated in the hook).
// Origin: "CONTENT guard" block of .githooks/pre-commit + family of
// .ai/guards/block-secret-dump.sh. Port of the IDEA (not the engine) from Fabber.
export const SECRET_PATTERNS = [
  { id: "pem-private-key", label: "chave privada (PEM)", re: "-----BEGIN [A-Z ]*PRIVATE KEY-----" },
  { id: "aws-access-key-id", label: "AWS access key id", re: "AKIA[0-9A-Z]{16}" },
  { id: "aws-secret", label: "AWS secret access key", re: "(aws_secret_access_key|AWS_SECRET_ACCESS_KEY)[[:space:]]*[:=]" },
  { id: "github-token", label: "GitHub token", re: "(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}" },
  { id: "slack-token", label: "Slack token", re: "xox[abprs]-[A-Za-z0-9-]{10,}" },
  { id: "gitlab-pat", label: "GitLab PAT", re: "glpat-[A-Za-z0-9_-]{20,}" },
  { id: "google-api-key", label: "Google API key", re: "AIza[0-9A-Za-z_-]{35}" },
  { id: "age-secret-key", label: "chave age (AGE-SECRET-KEY)", re: "AGE-SECRET-KEY-[0-9A-Z]{10,}" },
  // Generic assignment: only counts with a literal value (not op://, ${VAR}, placeholder).
  {
    id: "generic-literal",
    label: "atribuicao generica de segredo com valor literal",
    re: "(secret|passwd|password|api[_-]?key|access[_-]?token|private[_-]?key)[[:space:]]*[:=][[:space:]]*[\"']?[A-Za-z0-9/+_-]{16,}",
    ignoreRe: "op://|\\$\\{?[A-Za-z_]|example|placeholder|<[a-z]+|xxx+|redacted",
  },
];

/** Compiles the patterns to the grep ERE format (used by the hook and by --doctor). */
export function secretRegexes() {
  return SECRET_PATTERNS.map((p) => ({ id: p.id, label: p.label, re: new RegExp(p.re, "i") }));
}

/**
 * The `id`s of the matched patterns — the STABLE key. It exists because whoever reports a finding (the
 * `tars secrets scan`) needs a name that does not change when the label is rewritten for
 * humans; `findSecrets` is its projection into labels, and both come from the SAME scan
 * (the pattern list is a single one; only what is returned changes).
 */
export function findSecretsIds(text) {
  const hits = [];
  for (const line of String(text).split(/\r?\n/)) {
    for (const p of SECRET_PATTERNS) {
      const re = new RegExp(p.re, "i");
      if (!re.test(line)) continue;
      if (p.ignoreRe && new RegExp(p.ignoreRe, "i").test(line)) continue;
      hits.push(p.id);
    }
  }
  return [...new Set(hits)];
}

/**
 * Looks for a secret in ANY line of the text. Returns the list of matched labels
 * (empty = clean). The `generic` one respects the `ignoreRe` (no literal value = not a secret).
 */
export function findSecrets(text) {
  const ids = new Set(findSecretsIds(text));
  return SECRET_PATTERNS.filter((p) => ids.has(p.id)).map((p) => p.label);
}
