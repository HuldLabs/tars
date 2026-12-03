// SINGLE resolver of the JS runtime that runs a `.mjs` gate (R3: a single place).
//
// WHY IT EXISTS (Incident: `dist/tars` runs a gate with `process.execPath` = itself): in
// `bun build --compile` `process.execPath` is the `tars` binary ITSELF, NOT a JS runtime.
// The engine built `[process.execPath, <gate>.mjs, ...]`; the binary then received the gate path
// as a CLI ARGUMENT, did not recognize the command, exited 0 — and the engine announced
// "1 gate(s) ok." with NO gate having run (the commit went out without emoji, without trailer and without
// secrets scanned). Silent failure is what R4 forbids: a gate that does not run must SHOUT.
//
// RESOLUTION ORDER (the most faithful first):
//   1. `BUN_BE_BUN=1` + the executable itself — only when IT is a compiled bun binary.
//      The flag makes the compiled binary act LIKE `bun` (the bun doc: "BUN_BE_BUN=1 ... forces
//      the compiled executable to act like the bun CLI"), so it runs `.mjs` normally.
//      It is the only path when the consumer has neither Node nor bun on the PATH (a Python-only repo).
//   2. `process.execPath` — source: it is node/bun itself.
//   3. `node`/`bun` on the PATH — last resort (e.g.: a compiled binary where the flag does not work).
//   4. NOTHING: returns `null` and the caller SHOUTS naming the gate. Never a silent exit 0.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** Is the process itself a `bun build --compile` binary? (import.meta.url lands in `/$bunfs/`). */
export function isCompiledBun() {
  if (!process.versions?.bun) return false
  try {
    return fileURLToPath(import.meta.url).startsWith('/$bunfs/')
  } catch {
    return false
  }
}

/** Does the binary on the PATH answer? (spawnSync returns `error`, not `status`, when it does not exist.) */
function disponivel(bin) {
  try {
    const r = spawnSync(bin, ['--version'], { stdio: 'ignore' })
    return !r.error
  } catch {
    return false
  }
}

/**
 * The JS runtime to run `.mjs`. Returns `{ cmd, env }` (env already with `BUN_BE_BUN=1` when
 * the compiled binary re-executes itself) or `null` when NONE exists — the caller names the gate
 * and fails high. `compiled`, `execPath` and `tem` are injectable for the test.
 */
export function jsRuntime({
  compiled = isCompiledBun(),
  execPath = process.execPath,
  tem = disponivel,
} = {}) {
  if (compiled) return { cmd: execPath, env: { BUN_BE_BUN: '1' } }
  if (!execPath?.startsWith('/$bunfs/')) return { cmd: execPath, env: {} }
  for (const bin of ['node', 'bun']) if (tem(bin)) return { cmd: bin, env: {} }
  return null
}
