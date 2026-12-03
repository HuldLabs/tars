// Own TMPDIR per suite run: workers inherit the environment, so every os.tmpdir() of the
// tests lands here, and teardown deletes it all at once (see vitest.config.mjs).
import { chmodSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Some tests leave files without write permission; without this the rm fails halfway.
function liberaEscrita(dir) {
  for (const nome of readdirSync(dir)) {
    const p = join(dir, nome)
    const st = statSync(p, { throwIfNoEntry: false })
    if (!st) continue
    chmodSync(p, st.mode | 0o700)
    if (st.isDirectory()) liberaEscrita(p)
  }
}

export default function setup() {
  const raiz = mkdtempSync(join(tmpdir(), 'tars-suite-'))
  process.env.TMPDIR = raiz
  return () => {
    liberaEscrita(raiz)
    rmSync(raiz, { recursive: true, force: true })
  }
}
