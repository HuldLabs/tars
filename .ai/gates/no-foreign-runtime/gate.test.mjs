// Regression (worker passed with a bare `tars:runtime-ok`): the escape is a NAMED exemption —
// it must carry a motive. A bare marker, a single letter or a filename is not a motive.
import { describe, expect, it } from 'vitest'
import { julgaTexto, runtimesDeclarados } from './gate.mjs'

const fix = (linha) => julgaTexto('skill.md', linha)

describe('no-foreign-runtime — escape tars:runtime-ok exige motivo', () => {
  it('reprova o marcador sem motivo (nada, uma letra, um nome de arquivo)', () => {
    expect(fix('uv run pytest tests -q # tars:runtime-ok')).toHaveLength(1)
    expect(fix('python3 a.py # tars:runtime-ok — x')).toHaveLength(1)
    expect(fix('python3 a.py <!-- tars:runtime-ok — alvo -->')).toHaveLength(1)
  })

  it('isenta a linha com motivo em prosa (em-dash, dois-pontos, hifen)', () => {
    expect(fix('python3 a.py # tars:runtime-ok — PHP e o alvo auditado')).toHaveLength(0)
    expect(fix("uv run pytest x # tars:runtime-ok: because consumer example")).toHaveLength(0)
    expect(fix('Rscript x.R # tars:runtime-ok - target name only')).toHaveLength(0)
  })

  it('ainda reprova a invocacao estrangeira sem escape', () => {
    expect(fix('python3 a.py')).toEqual(['skill.md:1 — python'])
  })

  it('nao pega prosa nem identificador', () => {
    expect(fix("the pythonic helper does nothing")).toHaveLength(0)
    expect(fix('cp cpython.tar f')).toHaveLength(0)
  })

  it('o manifesto declara o runtime como prova', () => {
    expect(runtimesDeclarados('runtimes = ["python", "ruby"]')).toEqual(['python', 'ruby'])
  })
})

describe('no-foreign-runtime — bloco tars:nao-copia fecha sempre', () => {
  it('o bloco isenta so a si mesmo; o fechamento com info string nao isenta o resto', () => {
    const texto = ['```md tars:nao-copia', 'python3 dentro.py', '```md', 'python3 fora.py'].join('\n')
    expect(julgaTexto('skill.md', texto)).toEqual(['skill.md:4 — python'])
  })

  it('o fechamento simples encerra o bloco', () => {
    const texto = ['```tars:nao-copia', 'python3 dentro.py', '```', 'python3 fora.py'].join('\n')
    expect(julgaTexto('skill.md', texto)).toEqual(['skill.md:4 — python'])
  })
})
