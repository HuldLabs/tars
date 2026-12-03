#!/usr/bin/env node
// gate gitleaks — SECRET scan on what is going to be committed.
//
// Reimplements no secret pattern at all: if `gitleaks` is installed, it runs it
// (`protect --staged`, with the project's `.gitleaks.toml` when it exists) and propagates the exit
// code. Without gitleaks, it FAILS (fail-closed): a missing scan cannot become a "you may
// commit" — that is what Kipp saw when adopting dev.20 (14/10): the commit passed without a scan.
//
// Parameters (optional, in `[gates.params.gitleaks]` of `.ai/tars.toml`):
//   modo  = "staged" | "tree"  (default staged)
//   extra = list of extra arguments passed through to gitleaks
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const project = process.env.TARS_PROJECT ?? process.cwd()
const params = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')

// Binary absent => spawnSync returns `error` (not status): it is the only reliable sign of "not installed".
if (spawnSync('gitleaks', ['version'], { stdio: 'ignore' }).error) {
  console.error('gate gitleaks: binario ausente — segredo NAO foi varrido. Instale o gitleaks (versao fixa) e repita.')
  process.exit(1)
}

const args = params.modo === 'tree' ? ['detect', '--redact'] : ['protect', '--staged', '--redact']
const cfg = join(project, '.gitleaks.toml')
if (existsSync(cfg)) args.push('--config', cfg)
if (Array.isArray(params.extra)) args.push(...params.extra)

const r = spawnSync('gitleaks', args, { stdio: 'inherit' })
if (r.status !== 0) {
  console.error('\ngate gitleaks: possivel segredo no que vai ser commitado.')
  console.error('  remova/rotacione; falso-positivo = allowlist no .gitleaks.toml.')
}
process.exit(r.status ?? 1)
