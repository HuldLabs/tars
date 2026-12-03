import { describe, expect, it } from 'vitest'
import { julgar, levelChanges } from './gate.mjs'

describe('release-guard levels', () => {
  it.each([
    ['0.0.1-dev.31', '0.0.1-dev.32', []],
    ['0.0.1-dev.31', '1.0.0-dev.32', ['major', 'patch']],
    ['0.0.1-dev.31', '0.0.2-dev.1', ['patch']],
    ['0.0.1-dev.31', '0.0.1-dev.33', ['skipping N']],
    ['0.0.1-dev.31', '0.0.1', ['dropping -dev']],
  ])('%s to %s', (a, b, kinds) => expect(levelChanges(a, b)).toEqual(kinds))
  it('judges the version even when the commit touches nothing else', () => {
    expect(julgar('/', { arquivos: ['.ai/VERSION'], head: '0.0.1-dev.31', atual: '1.0.0-dev.32', mensagem: 'x' }).ok).toBe(false)
  })
})
