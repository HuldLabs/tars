// Health of the PROJECT's releases (dev.23): the format the ecosystem expects, enforced by
// `tars doctor` — the same one Tars' own Release follows.
//
// Only applies AFTER the first release (`v*` tag): a repo that has not published yet does not fail for
// that (the owner, 14/10). With a release, it enforces:
//   - CHANGELOG.md exists;
//   - every `## ` header is only the version (`## 0.0.1-dev.3`): a date or text in the title made
//     `release-notes` merge sections silently (Endurance, 14/10);
//   - the LAST tag has its section (Kipp published `v0.0.2` with the CHANGELOG at `dev.1`);
//   - the last tag's section has the 4 subsections (versionamento-de-extracao.md);
//   - the top of the CHANGELOG is not BEHIND the last tag.
// Source: the local git tags — forge-agnostic (GitHub, Forgejo), no network.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { compareVersions, parseChangelog, versionKey } from './tars-upgrade.mjs'

export const SUBSECOES = ['### O que mudou', '### Por que', '### Arquivos impactados', '### O que o consumidor faz']
const CABECALHO_OK = /^##\s+\d+\.\d+\.\d+(?:-dev\.\d+)?\s*$/

/**
 * The PROJECT version: `package.json` > `pyproject.toml` ([project]/[tool.poetry]) > `VERSION` at
 * the root (a repo without a stack, e.g.: Endurance). `.ai/VERSION` does NOT count: it is the Tars catalog
 * version (versionamento-de-extracao.md), and in the consumer it is usually a leftover from the old scheme.
 */
export function versaoDoProjeto(project) {
  const pkg = join(project, 'package.json')
  if (existsSync(pkg)) {
    try {
      const v = JSON.parse(readFileSync(pkg, 'utf8')).version
      if (v) return { versao: v, fonte: 'package.json' }
    } catch {
      return { versao: null, fonte: 'package.json (JSON invalido)' }
    }
  }
  const py = join(project, 'pyproject.toml')
  if (existsSync(py)) {
    const m = /^\s*version\s*=\s*["']([^"']+)["']/m.exec(readFileSync(py, 'utf8'))
    if (m) return { versao: m[1], fonte: 'pyproject.toml' }
  }
  const raiz = join(project, 'VERSION')
  if (existsSync(raiz)) return { versao: readFileSync(raiz, 'utf8').trim(), fonte: 'VERSION' }
  return { versao: null, fonte: null }
}
// A candidate (`-rc.M`) carries the notes of its version and is never published: it has no section of its own (B11).
export function tagsDoGit(project) {
  const r = spawnSync('git', ['-C', project, 'tag', '-l', 'v*'], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.split('\n').map((t) => t.trim()).filter((t) => t && !/-rc\.\d+$/.test(t)) : []
}

/** `{ ativo, ultima, linhas: [{nome, ok, detalhe}] }`; without a release, `ativo: false` and nothing to enforce. */
export function releaseHealth(project, { tags = tagsDoGit(project) } = {}) {
  const versoes = tags.map((t) => t.replace(/^v/, '')).filter((v) => versionKey(v) !== null)
  if (!versoes.length) return { ativo: false, ultima: null, linhas: [] }
  const ultima = versoes.sort((a, b) => compareVersions(b, a))[0]
  const linhas = []
  const add = (nome, ok, detalhe) => linhas.push({ nome, ok, detalhe })
  const arq = join(project, 'CHANGELOG.md')
  if (!existsSync(arq)) {
    add('changelog', false, `ha' release (v${ultima}) e nao ha' CHANGELOG.md`)
    return { ativo: true, ultima, linhas }
  }
  const texto = readFileSync(arq, 'utf8')
  const ruins = texto.split('\n').filter((l) => /^##\s/.test(l) && !CABECALHO_OK.test(l))
  add(
    'cabecalho',
    !ruins.length,
    ruins.length ? `cabecalho fora do formato "## X.Y.Z[-dev.N]" (data ou texto no titulo junta secoes): ${ruins.slice(0, 3).join(' | ')}` : 'so\' a versao em cada "## "',
  )
  const blocos = parseChangelog(texto)
  const secao = blocos.find((b) => b.version === ultima)
  add('ultima-tag', !!secao, secao ? `v${ultima} tem secao` : `a ultima release (v${ultima}) nao tem secao "## ${ultima}" no CHANGELOG`)
  if (secao) {
    const faltam = SUBSECOES.filter((s) => !secao.corpo.includes(s))
    add('subsecoes', !faltam.length, faltam.length ? `secao ${ultima} sem: ${faltam.join(', ')}` : 'as 4 subsecoes')
  }
  // The version source must exist and match the top of the CHANGELOG (Endurance, 14/10: the version
  // lived only in the tag and in the CHANGELOG, and nothing flagged it).
  const fonte = versaoDoProjeto(project)
  const bate = fonte.versao && fonte.versao === blocos[0]?.version
  add(
    'fonte',
    !!bate,
    !fonte.versao
      ? 'sem fonte da versao: crie `VERSION` na raiz (ou a `version` do package.json/pyproject.toml)'
      : bate
        ? `${fonte.fonte} = ${fonte.versao} (= topo do CHANGELOG)`
        : `${fonte.fonte} = ${fonte.versao}, mas o topo do CHANGELOG e' ${blocos[0]?.version ?? '-'}`,
  )
  const topo = blocos[0]?.version
  const atras = topo && versionKey(topo) !== null && compareVersions(topo, ultima) < 0
  add('topo', !atras, atras ? `o topo do CHANGELOG (${topo}) esta' atras da ultima release (v${ultima})` : `topo ${topo ?? '-'}`)
  return { ativo: true, ultima, linhas }
}
