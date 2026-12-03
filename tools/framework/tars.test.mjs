// `tars.mjs` — the dispatcher. This slice's contract is only ROUTING (R3): every
// subcommand must reach the OWNER module and the right function, with no new logic here.
// That is why the test asserts the dispatch, not the effect (the effect already has its own
// test in `tars-*.test.mjs`).
import { describe, expect, it, vi } from 'vitest'
import { COMMANDS, argValue } from './tars.mjs'
import { HOOKS } from './tars-sync.mjs'

describe('tars — despacho', () => {
  it('expoe exatamente os subcomandos do desenho', () => {
    // `upgrade-notes` came with the upgrade path (ecc63bd, TARS-VERSAO item 6): the
    // consumer reads the notes between the `.ai/tars.lock` version and the current one.
    // `incident` came with TARS-INCIDENTE-AUTO slice 1 (the ledger is no longer written by hand).
    // `secrets` came with dev.9: the PROJECT vault, declared in `[secrets]` of `.ai/tars.toml`.
    // `acessos` came with the Daneel skill (phase 3): the GENERATED access inventory.
    // `curation` came with curation slice 2: the routine by POINTER (docs/CURATION.md).
    // `identity` came with the 14/10 release (TARS-BUG-5): the automation identity that
    // Endurance needs for v0.1.0 (docs/decisoes-20260808 §Sequence/§SSH).
    // `gates` came with curation a1 (item B3.3): the adoption BASELINE
    // (`tars gates baseline [--prune]`) — the gate only fails what is not in the baseline.
    expect(Object.keys(COMMANDS).sort()).toEqual(['acessos', 'adopt', 'catalog', 'check', 'check-refs', 'curation', 'doctor', 'gates', 'git', 'handoff', 'hooks', 'identity', 'incident', 'init', 'memory', 'promote', 'release', 'release-notes', 'secrets', 'self-update', 'session', 'sync', 'upgrade-notes', 'verify'])
  })

  it('check e' + ' sync com --check (um despacho, nao duas logicas)', () => {
    expect(typeof COMMANDS.check).toBe('function')
    expect(typeof COMMANDS.sync).toBe('function')
  })

  it('hooks valida o hook contra a fonte unica (HOOKS do tars-sync)', async () => {
    // Without a hook, the dispatch fails LOUDLY and cites the valid hooks (the list comes from tars-sync).
    await expect(COMMANDS.hooks([], process.cwd())).rejects.toThrow(/pre-commit/)
    expect(HOOKS).toContain('commit-msg')
  })

  it('promote exige --area e --item', async () => {
    await expect(COMMANDS.promote([], process.cwd())).rejects.toThrow(/--area/)
    await expect(COMMANDS.promote(['--area', 'memory'], process.cwd())).rejects.toThrow(/--item/)
  })

  // `curation` without `--tars`/TARS_HOME fell into the WRONG module's `findTars` (the curation
  // one does not export it): "mod.findTars is not a function". The catalog is found by sync, like the others.
  it('curation pelo CLI: acha o catalogo sem --tars e imprime o relatorio', async () => {
    const antes = process.env.TARS_HOME
    delete process.env.TARS_HOME
    const log = console.log
    console.log = () => {}
    const linhas = []
    try {
      console.log = (x) => linhas.push(String(x))
      await COMMANDS.curation([], process.cwd()) // the text report is the owner's path
      expect(linhas.join('\n')).toMatch(/# curadoria/)
    } finally {
      console.log = log
      if (antes !== undefined) process.env.TARS_HOME = antes
    }
  })

  it('argValue le o par --nome <v>', () => {
    expect(argValue(['--tars', '/x', '--project', '/y'], '--tars')).toBe('/x')
    expect(argValue(['--tars', '/x'], '--project')).toBeNull()
  })
})
