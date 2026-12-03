// TARS-INCIDENTE-AUTO slice 1: the ledger stops being written by hand.
// What these tests PROVE: an empty field is refused NAMING the field; id/date/repo are
// derived; the entry passes the SAME pre-commit schema (`validateLedgerEntry`); the
// recurrence (same tag + >= 50% of the words) sets `recorrencia` and prints RECORRENTE; and the
// 2nd occurrence prints the harness-postmortem reminder.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { validateLedgerEntry } from './ai-memory.mjs'
import {
  chaveDaFlag,
  incidentAdd,
  palavrasIguais,
  recorrenciaDe,
  slugify,
} from './tars-incident.mjs'
// The two doctor helpers live in the OWNER module of `tars doctor` (the INCIDENTES line is from there).
import { citaGuarda, incidentesSemGuarda } from './tars-doctrines.mjs'

const BASE = { title: 'Queda do MCP durante a sessao', what: 'o MCP caiu', cause: 'sem supervisao', fix: 'vigiar o MCP', source: 'sessao:abc123' }

/** Runs add against a temporary file and returns the result + the recorded lines. */
function add(over = {}, existentes = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inc-'))
  const file = path.join(dir, 'incident-ledger.jsonl')
  if (existentes.length) fs.writeFileSync(file, existentes.map((e) => JSON.stringify(e)).join('\n') + '\n')
  const r = incidentAdd({ ...BASE, ...over, file, hoje: '2026-10-07' })
  const linhas = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  return { r, linhas, file, dir }
}

describe('tars incident add', () => {
  it('gera id (slug do titulo), data e repo; o `+` de --o-que vira `o_que`', () => {
    const { r, linhas } = add({ repo: 'meu-projeto' })
    expect(r.entrada.id).toBe('inc-queda-do-mcp-durante-a-sessao')
    expect(r.entrada.date).toBe('2026-10-07')
    expect(r.entrada.repo).toBe('meu_projeto')
    expect(r.entrada.what).toBe('o MCP caiu')
    expect(chaveDaFlag('--my-flag')).toBe('my_flag')
    expect(linhas).toHaveLength(1)
    expect(linhas[0].id).toBe(r.entrada.id)
  })

  it('a entrada gravada passa no esquema do pre-commit (fonte unica: validateLedgerEntry)', () => {
    const { linhas } = add({ tags: 'mcp, coordenacao' })
    expect(validateLedgerEntry(linhas[0])).toEqual([])
    expect(linhas[0].recurrence).toBe(1)
    expect(linhas[0].tags).toEqual(['mcp', 'coordenacao'])
  })

  it('recusa campo vazio NOMEANDO o campo (e nao grava nada)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inc-'))
    const file = path.join(dir, 'l.jsonl')
    expect(() => incidentAdd({ ...BASE, cause: '   ', file })).toThrow(/--cause/)
    expect(() => incidentAdd({ title: '', what: 'x', cause: 'y', fix: 'z', file })).toThrow(/--title/)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('recusa fonte vazia (o esquema exige prova) e segredo em texto puro', () => {
    expect(() => add({ source: '' })).toThrow(/source vazio/)
    expect(() => add({ what: 'token ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789' })).toThrow(/segredo/)
  })

  it('recusa dois incidentes de conteudo IDENTICO (mesma prova)', () => {
    const { r } = add()
    // Same proof schema (the `fonte`) + same identity: ai-memory's `addEntry` refuses.
    expect(() => incidentAdd({ ...r.entrada, file: r.file })).toThrow(/duplicata exata/)
  })

  it('id slug colide: ganha sufixo -2 e nunca repete', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inc-'))
    const file = path.join(dir, 'incident-ledger.jsonl')
    const t = 'Falha de rede no despacho'
    const r1 = incidentAdd({ ...BASE, title: t, file, hoje: '2026-10-07' })
    // The 2nd differs in the CONTENT (the id does not enter the identity): same subject, new id.
    const r2 = incidentAdd({ ...BASE, title: t, what: 'o mesmo tema, outra medicao', file, hoje: '2026-10-07' })
    expect(r1.entrada.id).toBe('inc-falha-de-rede-no-despacho')
    expect(r2.entrada.id).toBe('inc-falha-de-rede-no-despacho-2')
  })
})

describe('tars incident — recorrencia', () => {
  it('mesma tag + >= 50% das palavras marca recorrencia 2 e imprime RECORRENTE', () => {
    const antigo = { id: 'inc-x', date: '2026-10-01', title: 'Queda do MCP durante a sessao', what: 'a', cause: 'b', fix: 'c', recurrence: 1, source: ['s'], tags: ['mcp'] }
    const { r, linhas } = add({ tags: 'mcp' }, [antigo])
    expect(r.ids).toEqual(['inc-x'])
    expect(r.recurrence).toBe(2)
    expect(linhas.at(-1).recurrence).toBe(2)
    expect(r.saida).toContain('RECORRENTE: inc-x')
    expect(r.saida).toContain('harness-postmortem: proponha mudanca de guarda/hook (1-5 linhas)')
  })

  it('tag diferente NAO e recorrencia (mesmo titulo)', () => {
    const antigo = { id: 'inc-x', date: '2026-10-01', title: 'Queda do MCP durante a sessao', what: 'a', cause: 'b', fix: 'c', recurrence: 1, source: ['s'], tags: ['docker'] }
    const { r } = add({ tags: 'mcp' }, [antigo])
    expect(r.ids).toEqual([])
    expect(r.recurrence).toBe(1)
    expect(r.saida).not.toContain('RECORRENTE')
  })

  it('titulo com menos de 50% das palavras nao conta', () => {
    expect(palavrasIguais('Queda do MCP durante a sessao', 'Outra coisa totalmente diferente aqui')).toBeLessThan(0.5)
    const ent = { title: 'Queda do MCP durante a sessao', tags: ['mcp'] }
    expect(recorrenciaDe(ent, [{ id: 'inc-y', title: 'Outra coisa', tags: ['mcp'] }]).recurrence).toBe(1)
  })

  it('a 3a ocorrencia conta 3 (recorrencia e numero, nao booleano)', () => {
    const a = { id: 'inc-a', title: 'Queda do MCP durante a sessao', tags: ['mcp'], recurrence: 2 }
    const b = { id: 'inc-b', title: 'Queda do MCP durante a sessao', tags: ['mcp'], recurrence: 1 }
    expect(recorrenciaDe({ title: 'Queda do MCP durante a sessao', tags: ['mcp'] }, [a, b]).recurrence).toBe(3)
  })
})

describe('tars doctor — incidentes recorrentes sem guarda', () => {
  it('citaGuarda aceita sha, arquivo com extensao e regra BR-*/ADR-*/SEG-*', () => {
    expect(citaGuarda('8120aeb6 (sem fallback literal)')).toBe(true)
    expect(citaGuarda('tools/framework/ai-memory.mjs:115')).toBe(true)
    expect(citaGuarda('BR-12 proibe default literal')).toBe(true)
    expect(citaGuarda('o agente vai lembrar na proxima vez')).toBe(false)
    expect(citaGuarda('')).toBe(false)
  })

  it('lista so os recorrentes sem guarda (booleano legado true e numero >= 2)', () => {
    const inc = (over) => ({ id: 'inc-x', fix: 'nada citado aqui', ...over })
    const sem = incidentesSemGuarda([
      inc({ id: 'inc-bool', recurrence: true }),
      inc({ id: 'inc-num', recurrence: 3 }),
      inc({ id: 'inc-com-guarda', recurrence: 2, fix: 'commit deadbee mais o hook tools/x.mjs' }),
      inc({ id: 'inc-primeira', recurrence: 1 }),
      inc({ id: 'inc-false', recurrence: false }),
    ]).map((e) => e.id)
    expect(sem).toEqual(['inc-bool', 'inc-num'])
  })

  it('slugify: acento, espaco e simbolo viram o mesmo slug', () => {
    expect(slugify('Queda do MCP — sessão')).toBe('queda-do-mcp-sessao')
  })
})
