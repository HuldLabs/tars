#!/usr/bin/env node
// gate docs-adr: doctrine `onde-mora-a-documentacao`. Judged on the staged index only:
//  (a) an ADR staged as `Status: aceito` without the `## Confirmação` section fails — the
//      ADR is intent, the confirmation is what proves it in code;
//  (b) code staged outside `docs/` that imports a `docs/engineering/spikes/` path fails —
//      a spike informs the product, its code is never copied nor imported.
// Pure read: never writes to the repo.
import { execFileSync } from 'node:child_process'

const project = process.env.TARS_PROJECT ?? process.cwd()
const ADR = /^docs\/(?:engineering\/)?adr\/.*\.md$/
const ACCEPTED = /^-?\s*Status:\s*aceito\b/im
const CONFIRMATION = /^##\s+Confirma[çc][ãa]o\s*$/im
const IMPORT = /(?:from\s+|import\s*\(?\s*|require\s*\(\s*)['"`][^'"`]*docs\/engineering\/spikes\//

const git = (args) => execFileSync('git', ['-C', project, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

// Code only: docs and directories never get judged by (b); `.cache/` is not a gate surface.
const isCode = (f) => !f.startsWith('docs/') && !f.startsWith('.cache/') && !f.endsWith('/') && /\.[cm]?[jt]sx?$|\.(py|rb|go|rs|java|kt|php|sh|vue|svelte)$/.test(f)

let staged
try {
  staged = git(['diff', '--cached', '--name-only', '--diff-filter=ACM', '-z']).split('\0').filter(Boolean)
} catch {
  console.error('gate docs-adr: no git - the staged index was NOT judged.')
  process.exit(1)
}

const blob = (f) => git(['show', `:${f}`])
const problems = []
for (const f of staged) {
  let text
  const read = () => (text ??= blob(f))
  if (ADR.test(f) && ACCEPTED.test(read()) && !CONFIRMATION.test(read()))
    problems.push(`${f}: status accepted without the "## Confirmação" section`)
  if (isCode(f) && IMPORT.test(read())) problems.push(`${f}: imports docs/engineering/spikes/ (spike code is never copied into the product)`)
}

if (problems.length) {
  console.error('gate docs-adr: doctrine onde-mora-a-documentacao (staged commit):')
  for (const p of problems) console.error(`  ${p}`)
  process.exit(1)
}
