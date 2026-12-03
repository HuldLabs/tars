// JS runtime resolver (Incident: `dist/tars` runs a gate with `process.execPath` = itself).
//
// The table covers the FOUR cases that decide the fate of the `.mjs` gate:
//   compiled bun binary -> re-executes the binary itself with `BUN_BE_BUN=1` (becomes `bun`);
//   source (node/bun)     -> `process.execPath` itself;
//   binary without the flag -> `node`/`bun` from the PATH;
//   no runtime            -> `null`, and the ENGINE shouts (it cannot exit 0 silently).
import { describe, expect, it } from 'vitest'
import { jsRuntime } from './tars-runtime.mjs'

const execPath = '/usr/local/bin/algum-runtime'
const bunfs = '/$bunfs/root/tars'

describe('jsRuntime — resolvedor do runtime dos gates .mjs', () => {
  it('binario bun compilado: reexecuta a SI MESMO com BUN_BE_BUN=1', () => {
    expect(jsRuntime({ compiled: true, execPath: bunfs, tem: () => false })).toEqual({
      cmd: bunfs,
      env: { BUN_BE_BUN: '1' },
    })
  })

  it('fonte (node ou bun): o proprio process.execPath, sem flag', () => {
    expect(jsRuntime({ compiled: false, execPath, tem: () => false })).toEqual({ cmd: execPath, env: {} })
  })

  it('execPath dentro do bunfs sem o flag de compilado: cai para node/bun do PATH', () => {
    expect(jsRuntime({ compiled: false, execPath: bunfs, tem: (b) => b === 'node' })).toEqual({ cmd: 'node', env: {} })
    expect(jsRuntime({ compiled: false, execPath: bunfs, tem: (b) => b === 'bun' })).toEqual({ cmd: 'bun', env: {} })
  })

  it('nenhum runtime: null (quem chama falha alto, nunca exit 0)', () => {
    expect(jsRuntime({ compiled: false, execPath: bunfs, tem: () => false })).toBeNull()
  })
})
