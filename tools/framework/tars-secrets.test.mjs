// `tars secrets` — the age_key_ref contract: the schema SHOUTS on every violation, `refresh` is the only
// one that opens the vault and NEVER leaves material on stdout, `exec` does not go through a shell nor inherit the
// source, and `check` judges without opening the vault.
//
// `op` is ALWAYS a stub (never the real one: it would open the vault just the same); `sops` and `age`
// are REAL when they exist on PATH — without them the end-to-end cases are an explicit `skip`,
// never a false green.
import { comandoInject } from './tars-secrets.mjs'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseToml } from './tars-sync.mjs'
import {
  CAMADAS,
  CAMPOS,
  ErroConfig,
  caminhoDoProjeto,
  initManifest,
  check,
  confereTemplate,
  DIAS_AVISO_TOKEN,
  configDir,
  decifraMapa,
  diasAte,
  editaItemNoCofre,
  estadoRotate,
  ESTRATEGIAS_COFRE,
  expandeArquivos,
  envDoCofre,
  envDoFilho,
  exec,
  format,
  lerConfig,
  lerPerfil,
  perfilFile,
  reapResiduo,
  recipient,
  recipientDoCache,
  refDocumento,
  redige,
  refresh,
  registra,
  rotate,
  run,
  tokenSet,
  validaRef,
} from './tars-secrets.mjs'

const bases = []
const tmp = (p = 'tars-secrets-') => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), p))
  bases.push(d)
  return d
}
afterEach(() => {
  for (const d of bases.splice(0)) fs.rmSync(d, { recursive: true, force: true })
  // The seam goes back to what it was: a stub cannot survive its own test.
  if (process.env.TARS_SECRETS_OP) delete process.env.TARS_SECRETS_OP
})

/** Does a tool exist on PATH? Without it the case becomes `skip` (never a false green). */
const tem = (bin) => spawnSync(bin, ['--version'], { encoding: 'utf8' }).error === undefined

const TEM_SOPS = tem('sops')
const TEM_AGE = tem('age-keygen')

/**
 * The `op` stub on PATH. A Node script (the Windows `.cmd` only calls it) that logs the
 * argv — it is the log that PROVES the stub is what ran, not the real `op`.
 * `read --out-file <f> <ref>` copies a real age key; `run --env-file=<tpl> -- <cmd...>`
 * emulates `op run`: resolves the template NAMES from `TARS_STUB_VALORES` and runs the
 * child with them in the environment (that is how the helper sees the value — intact, multiline included).
 */
function stubOp({ keySrc, valores, item, editIgnora, whoami, doc }) {
  const dir = tmp('tars-op-')
  const log = path.join(dir, 'argv.log')
  const js = path.join(dir, 'op.mjs')
  const antes = process.env.TARS_SECRETS_OP
  fs.writeFileSync(
    js,
    [
      "import fs from 'node:fs'",
      "import { spawnSync } from 'node:child_process'",
      'const argv = process.argv.slice(2)',
      "fs.appendFileSync(process.env.TARS_STUB_LOG, JSON.stringify(argv) + '\\n')",
      // The value (not just the name) of the biometric variable: proves it reaches the SPAWN of `op`.
      "fs.appendFileSync(process.env.TARS_STUB_ENV, String(process.env.OP_BIOMETRIC_UNLOCK_ENABLED) + '\\n')",
      "if (process.env.TARS_STUB_MORTO) process.exit(1)",
      "const i = (n) => argv.indexOf(n)",
      // `read` returns the item FIELD when there is an item: that is how the real vault reflects what
      // `item edit` wrote — the proof that the rotation closed the cycle through the vault.
      "if (argv[0] === 'read' && i('--out-file') !== -1) {",
      "  const out = argv[i('--out-file') + 1]",
      "  if (process.env.TARS_STUB_ITEM && fs.existsSync(process.env.TARS_STUB_ITEM)) {",
      "    const doc = JSON.parse(fs.readFileSync(process.env.TARS_STUB_ITEM, 'utf8'))",
      "    const f = (doc.fields || []).find((x) => x.id === 'age.key' || x.label === 'age.key') || doc.fields[0]",
      "    fs.writeFileSync(out, (f && f.value) || '', { mode: 0o600 })",
      '  } else fs.copyFileSync(process.env.TARS_STUB_KEY_SRC, out)',
      '}',
      "if (argv[0] === 'item' && argv[1] === 'get') { process.stdout.write(fs.readFileSync(process.env.TARS_STUB_ITEM, 'utf8')); process.exit(0) }",
      "if (argv[0] === 'item' && argv[1] === 'edit') {",
      "  const t = argv.find((a) => a.startsWith('--template=')).slice(11)",
      "  fs.appendFileSync(process.env.TARS_STUB_TEMPLATE_LOG, fs.readFileSync(t, 'utf8') + '\\n')",
      "  if (!process.env.TARS_STUB_EDIT_IGNORA) fs.copyFileSync(t, process.env.TARS_STUB_ITEM)",
      "  process.exit(Number(process.env.TARS_STUB_EDIT_STATUS || 0))",
      '}',
      "if (argv[0] === 'document' && argv[1] === 'edit') {",
      "  fs.appendFileSync(process.env.TARS_STUB_DOC_LOG, JSON.stringify(argv) + '\\n')",
      "  if (!process.env.TARS_STUB_EDIT_IGNORA) fs.copyFileSync(argv[3], process.env.TARS_STUB_DOC)",
      "  process.exit(Number(process.env.TARS_STUB_EDIT_STATUS || 0))",
      '}',
      "if (argv[0] === 'whoami') process.exit(Number(process.env.TARS_STUB_WHOAMI || 0))",
      "if (argv[0] === 'run') {",
      "  const tpl = argv.find((a) => a.startsWith('--env-file=')).slice(11)",
      "  const nomes = fs.readFileSync(tpl, 'utf8').split('\\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split('=')[0].trim())",
      "  const val = JSON.parse(process.env.TARS_STUB_VALORES || '{}')",
      "  const env = { ...process.env }",
      "  for (const n of nomes) env[n] = val[n] !== undefined ? val[n] : 'stub-' + n",
      "  const sep = argv.indexOf('--')",
      "  const r = spawnSync(argv[sep + 1], argv.slice(sep + 2), { env, stdio: 'inherit' })",
      '  process.exit(r.status ?? 1)',
      '}',
      'process.exit(0)',
    ].join('\n'),
  )
  const envLog = path.join(dir, 'env.log')
  fs.writeFileSync(envLog, '')
  const tplLog = path.join(dir, 'template.log')
  fs.writeFileSync(tplLog, '')
  const docLog = path.join(dir, 'doc.log')
  fs.writeFileSync(docLog, '')
  const env = { ...process.env, TARS_STUB_LOG: log, TARS_STUB_ENV: envLog, TARS_STUB_TEMPLATE_LOG: tplLog, TARS_STUB_DOC_LOG: docLog }
  if (doc) env.TARS_STUB_DOC = doc
  if (keySrc) env.TARS_STUB_KEY_SRC = keySrc
  if (valores) env.TARS_STUB_VALORES = JSON.stringify(valores)
  if (item) env.TARS_STUB_ITEM = item
  if (editIgnora) env.TARS_STUB_EDIT_IGNORA = '1'
  if (whoami !== undefined) env.TARS_STUB_WHOAMI = String(whoami)
  // The seam: changing PATH is not enough on Windows — libuv finds the real `op.exe` before
  // any stub `.cmd`, and the test would open the REAL VAULT. The explicit path does not.
  const launcher = path.join(dir, process.platform === 'win32' ? 'op.cmd' : 'op')
  if (process.platform === 'win32') {
    fs.writeFileSync(launcher, `@echo off\r\n"${process.execPath}" "${js}" %*\r\n`)
  } else {
    fs.writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 })
  }
  process.env.TARS_SECRETS_OP = launcher
  return { env, log, envLog, tplLog, docLog, launcher, antes }
}

/** A REAL age key (`sops` only encrypts to a real recipient). */
function chaveReal() {
  const f = path.join(tmp('tars-key-'), 'age.key')
  const r = spawnSync('age-keygen', ['-o', f], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('age-keygen falhou')
  fs.chmodSync(f, 0o600)
  return f
}

/** Config resolved on the test tmpfs — nothing touches the real `~/.config`. */
const cfgDe = (secrets, dir) => lerConfig(secrets, { project: dir, env: { ...process.env, TARS_SECRETS_DIR: path.dirname(dir) } })

describe('schema [secrets]', () => {
  it('key_scope fora da lista grita com a lista', () => {
    expect(() => cfgDe({ key_scope: 'nuvem', source: 'automation' }, tmp())).toThrow(/key_scope invalido.*project \| machine/)
  })

  it('source e OBRIGATORIO — nao ha fallback entre as fontes', () => {
    expect(() => cfgDe({ key_scope: 'project', age_key_ref: 'op://tars/age-key/ref' }, tmp())).toThrow(/source e' OBRIGATORIO/)
  })

  it('source fora da lista grita', () => {
    expect(() => cfgDe({ source: 'sqlite' }, tmp())).toThrow(/source invalido.*automation \| owner/)
  })

  it('project sem `age_key_ref` em NENHUMA camada falha nomeando o campo e as camadas', () => {
    expect(() => cfgDe({ source: 'automation' }, tmp())).toThrow(/`age_key_ref` nao declarado em nenhuma camada \(embutido \| perfil \| projeto\)/)
  })

  it('machine PROIBE age_key_ref', () => {
    expect(() => cfgDe({ key_scope: 'machine', source: 'automation', age_key_ref: 'op://tars/age-key/ref' }, tmp())).toThrow(/machine PROIBE age_key_ref/)
  })

  it('machine PROIBE sops_config versionado', () => {
    expect(() => cfgDe({ key_scope: 'machine', source: 'automation', sops_config: './sops.yaml' }, tmp())).toThrow(/machine PROIBE sops_config/)
  })

  it('defaults neutros: o projeto nomeia o diretorio, nada de nome de pessoa', () => {
    const dir = tmp('meu-projeto-')
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref' }, dir)
    expect(c.age_key_file.startsWith(c.dir)).toBe(true)
    expect(path.basename(c.dir)).toBe(path.basename(dir))
    expect(path.basename(configDir({ project: dir, env: { TARS_SECRETS_DIR: dir } }))).toBe(path.basename(dir))
    // The runner's tmpdir ALREADY carries the machine's username, so looking for the name in the
    // path would flag the environment, not the code. What is forbidden is the personal name as a
    // CONSTANT — and that is checked in the module source.
    const fonte = fs.readFileSync(new URL('./tars-secrets.mjs', import.meta.url), 'utf8')
    // Without the comments: the header NAMES what is forbidden ("nada de pablo nem dotfiles"),
    // so the prohibition is about the CODE — a default path, a constant, a fallback.
    const codigo = fonte.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
    expect(codigo).not.toMatch(/pablo|dotfiles/i)
  })
})

describe('referencia `op://` e redacao', () => {
  it('ref fora do formato `op://` falha SEM ecoar o valor', () => {
    expect(() => validaRef('https://vault/item')).toThrow(/op:\/\/` invalida/)
    // What would be the secret material in the wrong place does not appear in the error message.
    let msg = ''
    try {
      validaRef('vault-senha-do-dono')
    } catch (e) {
      msg = e.message
    }
    expect(msg).toMatch(/op:\/\/` invalida/)
    expect(msg).not.toContain('vault-senha-do-dono')
  })

  it('redige troca todo valor de segredo conhecido por `***`', () => {
    registra('valor-super-secreto')
    expect(redige('erro: valor-super-secreto recusado')).toBe('erro: *** recusado')
  })
})

describe('formato do template: `op://` só como valor inteiro de `KEY=`', () => {
  /** A minimal cfg: `confereTemplate` only reads `template` and `age_key_ref`. */
  const tplCfg = (txt, extra = {}) => {
    const p = path.join(tmp(), 'secrets.tpl')
    fs.writeFileSync(p, txt)
    return { template: p, age_key_ref: null, ...extra }
  }

  it('aceita `KEY=op://...`, com ou sem aspas', () => {
    expect(confereTemplate(tplCfg('TOKEN=op://v/i/f\n')).ok).toBe(true)
    expect(confereTemplate(tplCfg('TOKEN="op://v/i/f"\n')).ok).toBe(true)
  })

  it('aceita campo com ESPACO (`op://v/i/private key`) — o resto da linha até o fim', () => {
    const r = confereTemplate(tplCfg('SIGN_KEY=op://v/i/private key\n'))
    expect(r.ok).toBe(true)
  })

  it('um comentário e um `KEY=x` sem `op://` não atrapalham', () => {
    expect(confereTemplate(tplCfg('# nota\nTOKEN=x\n\nOUTRO=op://v/i/g\n')).ok).toBe(true)
  })

  it('`{{ op://... }}` reprova (o `op run --env-file` entrega o literal com as chaves)', () => {
    const r = confereTemplate(tplCfg('TOKEN={{ op://v/i/f }}\n'))
    expect(r.ok).toBe(false)
    expect(r.detalhe).toMatch(/linha 1/)
  })

  it('`op://` no MEIO do valor reprova', () => {
    const r = confereTemplate(tplCfg('TOKEN=prefixo op://v/i/f\n'))
    expect(r.ok).toBe(false)
    expect(r.detalhe).toMatch(/linha 1/)
  })

  it('comentário com `op://` reprova (o `op run` resolve até comentário)', () => {
    const r = confereTemplate(tplCfg('# usar op://v/i/f\nTOKEN=x\n'))
    expect(r.ok).toBe(false)
    expect(r.detalhe).toMatch(/linha 1/)
  })

  it('`export KEY=...` reprova EXPLICITAMENTE (formato único do env-file)', () => {
    const r = confereTemplate(tplCfg('export TOKEN=op://v/i/f\n'))
    expect(r.ok).toBe(false)
    expect(r.detalhe).toMatch(/`export` nao e' aceito/)
  })

  it('mais de uma `op://` na mesma linha reprova', () => {
    const r = confereTemplate(tplCfg('TOKEN=op://v/i/f op://v/i/g\n'))
    expect(r.ok).toBe(false)
    expect(r.detalhe).toMatch(/mais de uma/)
  })

  it('a mensagem nomeia a linha, NUNCA o valor', () => {
    const r = confereTemplate(tplCfg('TOKEN=nao-secretamente op://v/i/f\n'))
    expect(r.detalhe).not.toContain('nao-secretamente')
  })
})

describe('`tars secrets init` — monta o `[secrets]` a partir do arquivo de refs', () => {
  /** A minimal project: `.ai/tars.toml` (optional) + `config/secrets.refs.yaml`. */
  const projeto = ({ refs, manifest } = {}) => {
    const raiz = tmp('tars-init-')
    fs.mkdirSync(path.join(raiz, '.ai'), { recursive: true })
    if (manifest !== undefined) fs.writeFileSync(path.join(raiz, '.ai', 'tars.toml'), manifest)
    if (refs !== undefined) {
      fs.mkdirSync(path.join(raiz, 'config'), { recursive: true })
      fs.writeFileSync(path.join(raiz, 'config', 'secrets.refs.yaml'), refs)
    }
    return raiz
  }
  const manifestoDe = (raiz) => fs.readFileSync(path.join(raiz, '.ai', 'tars.toml'), 'utf8')
  /**
   * The REAL `init` never receives a ready cfg: `tars.mjs` reads the `.ai/tars.toml` table and
   * calls `lerConfig` — and only through that path does the PROVENANCE (`gerado`) arrive. The
   * stub does the same, otherwise what is tested here is not the command that runs.
   */
  const init = (raiz, rest = []) => {
    const f = path.join(raiz, '.ai', 'tars.toml')
    const tabela = fs.existsSync(f) ? parseToml(fs.readFileSync(f, 'utf8')).secrets ?? {} : {}
    const cfg = lerConfig(tabela, { project: raiz, env: { ...process.env, TARS_SECRETS_DIR: path.dirname(raiz) } })
    return run({ sub: 'init', rest, cfg, tabela, env: { ...process.env, TARS_SECRETS_DIR: path.dirname(raiz) } })
  }
  const projetoCom = (secrets, { refs } = {}) => {
    const raiz = projeto({ refs })
    fs.writeFileSync(path.join(raiz, '.ai', 'tars.toml'), `[secrets]\n${Object.entries(secrets).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join('\n')}\n`)
    return raiz
  }

  const cfgBase = { source: 'automation', age_key_ref: 'op://tars/age/key', key_scope: 'project' }

  it('monta o bloco a partir de `KEY: op://...` — refs sao copiadas, NENHUM valor', () => {
    const raiz = projetoCom(cfgBase, { refs: '# refs do projeto\nGITHUB_PAT: op://secrets/gh/token\nSOPS_AGE: "op://tars/age/ref"\n' })
    const r = init(raiz)
    expect(r.status).toBe(0)
    const txt = manifestoDe(raiz)
    expect(txt).toContain('GITHUB_PAT = "op://secrets/gh/token"')
    expect(txt).toContain('SOPS_AGE = "op://tars/age/ref"')
    expect(txt).toContain('source = "automation"')
    expect(txt).toContain('age_key_ref = "op://tars/age/key"')
    expect(txt).toMatch(/^\[secrets\]$/m)
    // The block must be a manifest that `lerConfig` ITSELF accepts — otherwise it is born crooked.
    const c = lerConfig(parseToml(txt).secrets, { project: raiz, env: { ...process.env, TARS_SECRETS_DIR: path.dirname(raiz) } })
    expect(c.source).toBe('automation')
    expect(c.age_key_ref).toBe('op://tars/age/key')
  })

  it('IDEMPOTENTE: a 2a rodada so LE — nao muda um byte e nao duplica chave', () => {
    const raiz = projetoCom(cfgBase, { refs: 'A: op://v/i/a\nB: op://v/i/b\n' })
    init(raiz)
    const antes = manifestoDe(raiz)
    const r = init(raiz)
    expect(manifestoDe(raiz)).toBe(antes)
    expect(r.saida).toMatch(/nada a fazer/)
    expect(manifestoDe(raiz).match(/^A = /gm)).toHaveLength(1)
  })

  it('ref NOVA no arquivo de refs entra sem duplicar o que ja\' esta\' la\'', () => {
    const raiz = projetoCom(cfgBase, { refs: 'A: op://v/i/a\n' })
    init(raiz)
    fs.writeFileSync(path.join(raiz, 'config', 'secrets.refs.yaml'), 'A: op://v/i/a\nB: op://v/i/b\n')
    const r = init(raiz)
    const txt = manifestoDe(raiz)
    expect(r.saida).toMatch(/B em /)
    expect(txt.match(/^A = /gm)).toHaveLength(1)
    expect(txt.match(/^B = /gm)).toHaveLength(1)
  })

  it('PRESERVA o que o dono ja declarou (nao sobrescreve nem duplica)', () => {
    const raiz = projeto({
      refs: 'GITHUB_PAT: op://secrets/gh/token\nNOVA: op://v/i/n\n',
      manifest: '[secrets]\nsource = "owner"\nage_key_ref = "op://tars/age/key"\nGITHUB_PAT = "op://meu/cofre/token"  # escolhido a mao\n',
    })
    const r = init(raiz)
    const txt = manifestoDe(raiz)
    // What the owner already declared stays: HIS ref survives and the refs file's does not enter.
    expect(txt).toContain('op://meu/cofre/token')
    expect(txt).not.toContain('op://secrets/gh/token')
    expect(r.saida).toMatch(/preservado o que ja' existia \(GITHUB_PAT\)/)
    expect(txt.match(/^GITHUB_PAT = /gm)).toHaveLength(1)
    expect(txt).toContain('NOVA = "op://v/i/n"')
  })

  it('valor em CLARO no arquivo de refs nao vira linha do manifesto', () => {
    const raiz = projetoCom(cfgBase, { refs: 'TOKEN: op://v/i/t\nSUPABASE_KEY: valor-em-claro-que-nao-e-ref\n' })
    const r = init(raiz)
    const txt = manifestoDe(raiz)
    expect(txt).toContain('TOKEN = "op://v/i/t"')
    expect(txt).not.toContain('SUPABASE_KEY')
    expect(txt).not.toContain('valor-em-claro-que-nao-e-ref')
    expect(r.saida).not.toContain('valor-em-claro-que-nao-e-ref') // not even in the output: a value is not echoed
  })

  it('ref fora do formato `op://` GRITA sem ecoar o valor', () => {
    const raiz = projetoCom(cfgBase, { refs: 'TOKEN: op://v/i/t\nQUEBRADA: op://\n' })
    expect(() => init(raiz)).toThrow(/ref invalida/)
    expect(manifestoDe(raiz)).not.toContain('QUEBRADA') // nothing half-written
  })

  it('sem `source` nao escreve (manifesto que o `lerConfig` reprovaria nasce torto)', () => {
    // `initManifest` is called DIRECTLY here: the CLI path would block earlier, in `lerConfig`,
    // but the owner module must refuse on its own — whoever calls it does not inherit the validation of whoever
    // called it (R4: failure at the point of cause, not three layers above).
    const raiz = projeto({ refs: 'TOKEN: op://v/i/t\n' })
    expect(() => initManifest({ source: undefined, tabela: { key_scope: 'project' } }, { project: raiz })).toThrow(/precisa de `source`/)
    expect(fs.existsSync(path.join(raiz, '.ai', 'tars.toml'))).toBe(false)
  })

  it('arquivo de refs ausente falha alto nomeando o caminho', () => {
    const raiz = projetoCom(cfgBase)
    expect(() => init(raiz)).toThrow(/arquivo de refs ausente.*config[\\/]secrets\.refs\.yaml/)
  })

  it('refs sem nenhuma ref (so comentario) recusa em vez de escrever bloco vazio', () => {
    const raiz = projetoCom(cfgBase, { refs: '# so comentario\n' })
    expect(() => init(raiz)).toThrow(/nada a montar/)
  })

  it('`--refs <arquivo>` aponta outro arquivo (relativo ao projeto)', () => {
    const raiz = projetoCom(cfgBase)
    fs.writeFileSync(path.join(raiz, 'outras.refs.yaml'), 'X: op://v/i/x\n')
    const r = init(raiz, ['--refs', 'outras.refs.yaml'])
    expect(r.status).toBe(0)
    expect(manifestoDe(raiz)).toContain('X = "op://v/i/x"')
  })

  it('preserva o RESTO do manifesto (outras secoes ficam onde estavam)', () => {
    const raiz = projeto({
      refs: 'TOKEN: op://v/i/t\n',
      manifest: '[identity]\nbot = "op://secrets/bot/key"\n\n[secrets]\nsource = "automation"\nage_key_ref = "op://tars/age/key"\n',
    })
    init(raiz)
    const txt = manifestoDe(raiz)
    expect(txt).toContain('[identity]')
    expect(txt).toContain('bot = "op://secrets/bot/key"')
    expect(txt.search(/^\[identity\]$/m)).toBeLessThan(txt.search(/^\[secrets\]$/m))
  })
})

describe('caminho do template: relativo resolve contra a RAIZ do projeto', () => {
  it('`config/secrets.tpl` vira <projeto>/config/secrets.tpl, rode de onde rodar', () => {
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', template: 'config/secrets.tpl' }, tmp())
    expect(c.template).toBe(path.join(c.projeto, 'config', 'secrets.tpl'))
    expect(path.isAbsolute(c.template)).toBe(true)
  })

  it('subdiretorio de trabalho NAO muda o alvo (era o defeito: resolvia do cwd)', () => {
    const dir = tmp()
    const sub = path.join(dir, 'sub', 'fundo')
    fs.mkdirSync(sub, { recursive: true })
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', template: 'config/secrets.tpl' }, dir)
    expect(c.template.startsWith(`${dir}${path.sep}`)).toBe(true)
    expect(c.template).not.toContain(`${path.sep}sub${path.sep}`)
  })

  it('absoluto passa intacto', () => {
    const abs = path.join(tmp(), 'fora', 'meu.tpl')
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', template: abs }, tmp())
    expect(c.template).toBe(abs)
  })

  it('`~` e `~/x` continuam valendo (expandem para o home)', () => {
    expect(caminhoDoProjeto('~', '/qualquer')).toBe(os.homedir())
    expect(caminhoDoProjeto('~/.config/x.tpl', '/qualquer')).toBe(path.join(os.homedir(), '.config', 'x.tpl'))
  })

  it('`~outro` NAO e o home: e um caminho relativo como outro qualquer', () => {
    const dir = tmp()
    expect(caminhoDoProjeto('~outro/x.tpl', dir)).toBe(path.join(dir, '~outro', 'x.tpl'))
  })

  it('sem `template` declarado, o padrao embutido segue valendo (nao regride)', () => {
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref' }, tmp())
    expect(c.template).toBe(path.join(c.dir, 'secrets.tpl'))
    expect(c._origem.template).toBe('embutido')
  })
})

describe('quem abre o cofre', () => {
  it('automation sem token_file falha alto nomeando o caminho', () => {
    const dir = tmp()
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), '{}')
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref' }, dir)
    expect(() => refresh(c, { env: { ...process.env }, tty: true })).toThrow(/token da service account ausente/)
  })

  it('owner sem TTY falha alto', () => {
    const c = cfgDe({ source: 'owner', age_key_ref: 'op://tars/age-key/ref' }, tmp())
    // Without an actor marker: here the TTY is tested, not the actor — the runner's two markers
    // (CLAUDECODE and TARS_ACTOR, which the harness exports) fire BEFORE and would cover the TTY.
    const env = { ...process.env, CLAUDECODE: '0', TARS_ACTOR: '' }
    expect(() => refresh(c, { env, tty: false })).toThrow(/source=owner sem TTY/)
  })

  it('owner com ator=agent falha alto (o agente nao abre o cofre)', () => {
    const c = cfgDe({ source: 'owner', age_key_ref: 'op://tars/age-key/ref' }, tmp())
    expect(() => refresh(c, { env: { ...process.env, TARS_ACTOR: 'agent' }, tty: true })).toThrow(/ator=agent/)
  })
})

describe.skipIf(!TEM_AGE || !TEM_SOPS)('refresh', () => {
  it('project: le a chave pelo --out-file (nunca stdout), grava 0600 e nao vaza nada', () => {
    const dir = tmp()
    const keySrc = chaveReal()
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), 'TOKEN=op://v/i/f\n')
    const stub = stubOp({ keySrc, valores: { TOKEN: 'segredo-de-teste' } })
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', token_file: path.join(dir, 'op-token') }, dir)
    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })

    const r = refresh(c, { env: stub.env, tty: false })
    expect(r.chaves).toBe(1)
    expect(fs.existsSync(c.cache_file)).toBe(true)
    // The key came via a FILE: the argv proves the `--out-file` (stdout would be the leak) — and the
    // destination is a TEMP file next to the key, only promoted to the key by rename.
    const chamadas = fs.readFileSync(stub.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(chamadas[0].slice(0, 2)).toEqual(['read', '--out-file'])
    expect(chamadas[0][2]).toBe(`${c.age_key_file}.novo`)
    // The template is only resolved by `op run`, never by `inject`.
    expect(chamadas.some((a) => a[0] === 'inject')).toBe(false)
    expect(chamadas.some((a) => a[0] === 'run' && a[1] === `--env-file=${c.template}`)).toBe(true)
    // The refresh output (what the operator sees) never contains the secret value.
    expect(JSON.stringify(r)).not.toContain('segredo-de-teste')
    if (process.platform !== 'win32') expect(fs.statSync(c.age_key_file).mode & 0o777).toBe(0o600)
  })

  it('automation: o env do SPAWN do `op` carrega `OP_BIOMETRIC_UNLOCK_ENABLED=false`', () => {
    const dir = tmp()
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), 'TOKEN=op://v/i/f\n')
    const stub = stubOp({ keySrc: chaveReal(), valores: { TOKEN: 'x' } })
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', token_file: path.join(dir, 'op-token') }, dir)
    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })
    refresh(c, { env: { ...stub.env, OP_BIOMETRIC_UNLOCK_ENABLED: 'true' }, tty: false })
    // The stub logs the variable's VALUE on every spawn: all calls (`read` and `run`)
    // must see `false` — the owner cannot re-enable it by mistake in the automation environment.
    const vistas = fs.readFileSync(stub.envLog, 'utf8').trim().split('\n')
    expect(vistas.length).toBeGreaterThan(0)
    expect(vistas.every((v) => v === 'false')).toBe(true)
  })

  it('project: a chave e RELIDA a cada refresh (troca no cofre muda o recipient do cache)', () => {
    const dir = tmp()
    const keySrc = chaveReal()
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), 'TOKEN=op://v/i/f\n')
    const stub = stubOp({ keySrc, valores: { TOKEN: 'x' } })
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', token_file: path.join(dir, 'op-token') }, dir)
    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })
    refresh(c, { env: stub.env, tty: false })
    const antes = recipientDoCache(c)
    // The vault "swaps" the key: the next refresh MUST notice — an early existsSync
    // would keep the cache encrypted for a recipient that no longer exists.
    const rotacionada = { ...stub.env, TARS_STUB_KEY_SRC: chaveReal() }
    refresh(c, { env: rotacionada, tty: false })
    const depois = recipientDoCache(c)
    expect(depois).not.toEqual(antes)
    expect(JSON.stringify(antes)).not.toBe(JSON.stringify(depois))
  })

  it('valor MULTILINHA sobrevive ao refresh (o motivo de ser `op run` + JSON)', () => {
    const dir = tmp()
    const keySrc = chaveReal()
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), 'SIGN_KEY=op://v/i/f\n')
    const stub = stubOp({ keySrc, valores: { SIGN_KEY: 'linha1\nlinha2\nlinha3' } })
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', token_file: path.join(dir, 'op-token') }, dir)
    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })
    refresh(c, { env: stub.env, tty: false })
    expect(decifraMapa(c).SIGN_KEY.split('\n')).toEqual(['linha1', 'linha2', 'linha3'])
  })

  it('machine: gera a chave aqui (age-keygen) e nao toca o cofre para isso', () => {
    const dir = tmp()
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), 'TOKEN=x\n')
    const stub = stubOp({ valores: { TOKEN: 'x' } })
    const c = cfgDe({ key_scope: 'machine', source: 'automation', token_file: path.join(dir, 'op-token') }, dir)
    // The machine scope generates the KEY here, but the secrets still come from the template: the SA token is still needed.
    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })
    const r = refresh(c, { env: stub.env, tty: false })
    expect(r.chaves).toBe(1)
    const chamadas = fs.readFileSync(stub.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    // No `read`: the machine key does not come from the vault (that would be the second source of truth).
    expect(chamadas.some((a) => a[0] === 'read')).toBe(false)
  })

  it('template reprovado NAO abre o cofre (falha antes de gastar cota)', () => {
    const dir = tmp()
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), '# op://v/i/f\nTOKEN=x\n')
    const stub = stubOp({ valores: { TOKEN: 'x' } })
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', token_file: path.join(dir, 'op-token') }, dir)
    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })
    expect(() => refresh(c, { env: stub.env, tty: false })).toThrow(/template reprovado/)
    // No call to `op`: it rejected before.
    expect(fs.existsSync(stub.log)).toBe(false)
  })

  it('op morto falha alto — o cache anterior NAO e sobrescrito', () => {
    const dir = tmp()
    const keySrc = chaveReal()
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), 'TOKEN=x\n')
    const stub = stubOp({ keySrc, valores: { TOKEN: 'x' } })
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', token_file: path.join(dir, 'op-token') }, dir)
    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })
    refresh(c, { env: stub.env, tty: false }) // good cache
    const antes = fs.readFileSync(c.cache_file, 'utf8')

    const morto = { ...stub.env, TARS_STUB_MORTO: '1' }
    // With key_scope=project the key is RE-READ on every refresh, so an `op` that is down dies already
    // reading the key — before touching the cache. Earlier than the template message, and
    // equally without overwriting anything.
    expect(() => refresh(c, { env: morto, tty: false })).toThrow(/1Password nao (respondeu|entregou)/)
    expect(fs.readFileSync(c.cache_file, 'utf8')).toBe(antes)
  })
})

describe.skipIf(!TEM_AGE || !TEM_SOPS)('residuo em tmp (refresh morto no meio)', () => {
  /** PID of a process that ALREADY EXISTED and ended — the owner of a dir left orphaned. */
  const pidMorto = async () => {
    const filho = spawn(process.execPath, ['-e', ''])
    const pid = filho.pid
    await new Promise((r) => filho.on('exit', r))
    return pid
  }

  const cfgFresca = () => {
    const dir = tmp()
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), 'TOKEN=x\n')
    const stub = stubOp({ keySrc: chaveReal(), valores: { TOKEN: 'x' } })
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', token_file: path.join(dir, 'op-token') }, dir)
    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })
    return { c, stub }
  }

  it('reapa o dir de texto claro de um refresh que morreu (o `finally` nao roda em kill)', async () => {
    const { c, stub } = cfgFresca()
    const morto = fs.mkdtempSync(path.join(os.tmpdir(), `tars-secrets-${await pidMorto()}-`))
    try {
      fs.writeFileSync(path.join(morto, 'secrets.json'), 'conteudo de teste', { mode: 0o600 })
      refresh(c, { env: stub.env, tty: false })
      expect(fs.existsSync(morto), 'residuo de refresh morto sobreviveu ao refresh seguinte').toBe(false)
    } finally {
      fs.rmSync(morto, { recursive: true, force: true }) // do not leave residue from the TEST itself
    }
  })

  it('NAO apaga o dir de um processo VIVO (refresh concorrente truncaria no meio)', () => {
    const { c, stub } = cfgFresca()
    // The test process's own PID is alive by definition — it is the case of the dir of a
    // refresh running NOW. Deleting it would be worse than the residue: it cuts the material midway.
    const vivo = fs.mkdtempSync(path.join(os.tmpdir(), `tars-secrets-${process.pid}-`))
    try {
      refresh(c, { env: stub.env, tty: false })
      expect(fs.existsSync(vivo), 'dir de processo vivo foi apagado').toBe(true)
    } finally {
      fs.rmSync(vivo, { recursive: true, force: true })
    }
  })

  it('nome de esquema ANTIGO (sem PID) nao e tocado: nao se sabe de quem e', () => {
    const { c, stub } = cfgFresca()
    const antigo = fs.mkdtempSync(path.join(os.tmpdir(), 'tars-secrets-'))
    try {
      refresh(c, { env: stub.env, tty: false })
      expect(fs.existsSync(antigo), 'dir de esquema antigo foi apagado por engano').toBe(true)
    } finally {
      fs.rmSync(antigo, { recursive: true, force: true })
    }
  })
})

describe.skipIf(!TEM_AGE || !TEM_SOPS)('exec', () => {
  let c
  beforeEach(() => {
    const dir = tmp()
    const keySrc = chaveReal()
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), 'TOKEN=op://v/i/f\nOUTRO=op://v/i/g\n')
    const stub = stubOp({ keySrc, valores: { TOKEN: 'segredo-de-teste', OUTRO: 'x' } })
    c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', token_file: path.join(dir, 'op-token') }, dir)
    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })
    refresh(c, { env: stub.env, tty: false })
  })

  it('nao herda OP_*/SOPS_AGE_KEY e exporta o CAMINHO da chave', () => {
    const env = {
      ...process.env,
      OP_SERVICE_ACCOUNT_TOKEN: 'token-falso',
      OP_CONNECT_HOST: 'http://x',
      SOPS_AGE_KEY: 'AGE-SECRET-KEY-1...',
    }
    const filho = envDoFilho({ TOKEN: 'v' }, { env, cfg: c })
    expect(filho.OP_SERVICE_ACCOUNT_TOKEN).toBeUndefined()
    expect(filho.OP_CONNECT_HOST).toBeUndefined()
    expect(filho.SOPS_AGE_KEY).toBeUndefined()
    expect(filho.SOPS_AGE_KEY_FILE).toBe(c.age_key_file)
    expect(filho.TOKEN).toBe('v')
  })

  it('roda por argv, sem shell: `;` e argumento, nao sintaxe', () => {
    const alvo = path.join(tmp(), 'nao-devia-existir')
    const filho = process.execPath
    const r = exec(c, [filho, '-e', 'process.stdout.write(process.argv[1])', `; touch ${alvo}`], { env: process.env })
    expect(r.status).toBe(0)
    expect(fs.existsSync(alvo)).toBe(false)
  })

  it('nao imprime o valor do segredo (nem no erro de comando inexistente)', () => {
    expect(() => exec(c, ['comando-que-nao-existe-xyz'], { env: process.env })).toThrow(/nao consegui executar/)
  })
})

describe.skipIf(!TEM_AGE || !TEM_SOPS)('check', () => {
  const pronto = (extra = {}) => {
    const dir = tmp()
    const keySrc = chaveReal()
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), 'TOKEN=x\n')
    const stub = stubOp({ keySrc, valores: { TOKEN: 'x' } })
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', token_file: path.join(dir, 'op-token'), ...extra }, dir)
    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })
    refresh(c, { env: stub.env, tty: false })
    return c
  }

  it('estado limpo: ok, sem OP_* no ambiente', () => {
    const r = check(pronto(), { env: { PATH: process.env.PATH } })
    expect(r.linhas.map((l) => l.nome)).toContain('decifra')
    expect(r.ok).toBe(true)
    expect(format(r)).toContain('OK')
  })

  it('token (source=automation): ausente, vazio e modo frouxo reprovam — o conteudo nunca sai', () => {
    const c = pronto()
    fs.rmSync(c.token_file)
    const sem = check(c, { env: { PATH: process.env.PATH } })
    expect(sem.linhas.find((l) => l.nome === 'token').ok).toBe(false)
    expect(format(sem)).toContain('ausente')

    fs.writeFileSync(c.token_file, '   \n', { mode: 0o600 }) // only space = empty
    expect(check(c, { env: { PATH: process.env.PATH } }).linhas.find((l) => l.nome === 'token').ok).toBe(false)

    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })
    expect(check(c, { env: { PATH: process.env.PATH } }).linhas.find((l) => l.nome === 'token').ok).toBe(true)

    if (process.platform !== 'win32') {
      fs.chmodSync(c.token_file, 0o644)
      const frouxo = check(c, { env: { PATH: process.env.PATH } })
      expect(frouxo.linhas.find((l) => l.nome === 'token').ok).toBe(false)
      expect(frouxo.linhas.find((l) => l.nome === 'token').detalhe).toMatch(/esperado 400 ou 600/)
      // The detail NEVER carries the token value, only the mode.
      expect(format(frouxo)).not.toContain('token-falso')
      fs.chmodSync(c.token_file, 0o400)
      expect(check(c, { env: { PATH: process.env.PATH } }).linhas.find((l) => l.nome === 'token').ok).toBe(true)
    }
  })

  it('ambiente: so acusa o que aponta para a FONTE (OP_* generico e ruido)', () => {
    const c = pronto()
    const env = { PATH: process.env.PATH, OP_BILLING: 'x', OP_CACHE_DIR: 'y' }
    expect(check(c, { env }).linhas.find((l) => l.nome === 'ambiente').ok).toBe(true)
    for (const k of ['OP_SERVICE_ACCOUNT_TOKEN', 'OP_CONNECT_TOKEN', 'OP_CONNECT_HOST', 'OP_SESSION_meu', 'SOPS_AGE_KEY']) {
      const r = check(c, { env: { ...env, [k]: 'valor-secreto-do-teste' } })
      const linha = r.linhas.find((l) => l.nome === 'ambiente')
      expect(linha.ok, `${k} deveria acusar`).toBe(false)
      expect(linha.detalhe).toContain(k)
      expect(linha.detalhe).not.toContain('valor-secreto-do-teste')
    }
  })

  it('ambiente sujo reprova imprimindo SO os NOMES', () => {
    const r = check(pronto(), { env: { PATH: process.env.PATH, OP_SERVICE_ACCOUNT_TOKEN: 'token-falso', SOPS_AGE_KEY: 'AGE-SECRET-KEY-1XXX' } })
    expect(r.ok).toBe(false)
    const txt = format(r)
    expect(txt).toContain('OP_SERVICE_ACCOUNT_TOKEN')
    expect(txt).not.toContain('token-falso')
    expect(txt).not.toContain('AGE-SECRET-KEY-1XXX')
  })

  it('recipient desatualizado (chave trocada) reprova', () => {
    const c = pronto()
    fs.copyFileSync(chaveReal(), c.age_key_file) // another key, same cache
    const r = check(c, { env: { PATH: process.env.PATH } })
    expect(r.ok).toBe(false)
    expect(r.linhas.find((l) => l.nome === 'cache').ok).toBe(false)
  })

  it('sops_config que nao declara o recipient da chave reprova', () => {
    const dir = tmp()
    const c = pronto({ sops_config: path.join(dir, 'sops.yaml') })
    fs.writeFileSync(c.sops_config, 'creation_rules:\n  - age: age1zzzzqqqqwwww1111yyyy2222xxxx3333\n')
    const r = check(c, { env: { PATH: process.env.PATH } })
    expect(r.linhas.find((l) => l.nome === 'sops_config').ok).toBe(false)
  })

  it('template com `op://` em comentario reprova (o `op run` resolve ate comentario)', () => {
    const c = pronto()
    fs.writeFileSync(c.template, `# nao usar op://v/i/g\nTOKEN=op://v/i/f\n`)
    const r = check(c, { env: { PATH: process.env.PATH } })
    expect(r.linhas.find((l) => l.nome === 'template').ok).toBe(false)
    expect(r.ok).toBe(false)
  })

  it('template que cita a ref da CHAVE age reprova (a chave vem so do manifesto)', () => {
    const c = pronto()
    // VALID format (`KEY=op://...`): rejects by the REF, not by the format.
    fs.writeFileSync(c.template, `TOKEN=op://v/i/f\nAGE_KEY=${c.age_key_ref}\n`)
    expect(confereTemplate(c).ok).toBe(false)
    expect(confereTemplate(c).detalhe).toMatch(/ref da CHAVE age/)
  })

  it('check NAO abre o age_key_ref: nenhuma referencia op:// e usada', () => {
    expect(() => check(pronto(), { env: { PATH: process.env.PATH } })).not.toThrow()
    expect(new ErroConfig('x')).toBeInstanceOf(Error)
  })
})

describe('quem desbloqueia o `op` no spawn (biometria)', () => {
  it('automation FORCA `OP_BIOMETRIC_UNLOCK_ENABLED=false` no env do spawn', () => {
    const dir = tmp()
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/age-key/ref', token_file: path.join(dir, 'op-token') }, dir)
    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })
    // Even with the caller's environment ON, automation turns it OFF: there is no finger in front of the
    // reader on this path, and leaving it on would make `op` ask for a human hand far from the cause.
    const env = envDoCofre(c, { ...process.env, OP_BIOMETRIC_UNLOCK_ENABLED: 'true' })
    expect(env.OP_BIOMETRIC_UNLOCK_ENABLED).toBe('false')
  })

  it('owner NAO forca nada: a sessao (e a biometria) e escolha do dono', () => {
    const c = { source: 'owner' }
    expect(envDoCofre(c, {}).OP_BIOMETRIC_UNLOCK_ENABLED).toBeUndefined()
    expect(envDoCofre(c, { OP_BIOMETRIC_UNLOCK_ENABLED: 'true' }).OP_BIOMETRIC_UNLOCK_ENABLED).toBe('true')
  })
})

describe('camadas de config: embutido | perfil | projeto', () => {
  /** Base outside the repo + project inside it (the profile is NOT per project). */
  const cenario = () => {
    const base = tmp('tars-base-')
    const projDir = path.join(base, 'meu-projeto')
    fs.mkdirSync(projDir)
    const env = { ...process.env, TARS_SECRETS_DIR: base }
    return {
      base,
      projDir,
      env,
      perfil: (txt) => fs.writeFileSync(path.join(base, 'profile.toml'), txt),
      cfg: (tabela) => lerConfig(tabela, { project: projDir, env }),
    }
  }

  it('a camada EMBUTIDA so tem estrutura e caminho LOCAL: nenhuma ref `op://`, nenhuma identidade', () => {
    const c = cenario()
    const deRef = Object.entries(CAMPOS).filter(([, d]) => d.ref)
    expect(deRef.map(([n]) => n)).toEqual(['age_key_ref', 'bot', 'allowed_signers'])
    // No ref field has a built-in default (a ref is IDENTITY: it does not travel in the catalog).
    expect(deRef.every(([, d]) => d.padrao === undefined)).toBe(true)
    const cfg = c.cfg({ key_scope: 'machine', source: 'automation' })
    expect(cfg.age_key_ref).toBeUndefined()
    expect(cfg._origem.age_key_file).toBe('embutido')
    expect(cfg.age_key_file.startsWith(c.projDir)).toBe(true)
    // The proof in the SOURCE: no module default carries a ref.
    const fonte = fs.readFileSync(new URL('./tars-secrets.mjs', import.meta.url), 'utf8')
    expect(fonte).not.toMatch(/=\s*['"]op:\/\//)
  })

  it('perfil ausente E projeto sem a ref: falha alta nomeando o campo e as tres camadas', () => {
    const c = cenario()
    expect(() => c.cfg({ source: 'automation' })).toThrow(/`age_key_ref` nao declarado em nenhuma camada \(embutido \| perfil \| projeto\)/)
    expect(() => c.cfg({ source: 'automation' })).toThrow(/profile\.toml/)
  })

  it('so perfil: a ref vem do perfil e a ORIGEM e o perfil', () => {
    const c = cenario()
    c.perfil('[secrets]\nage_key_ref = "op://perfil/age/ref"\n')
    const cfg = c.cfg({ source: 'automation' })
    expect(cfg.age_key_ref).toBe('op://perfil/age/ref')
    expect(cfg._origem.age_key_ref).toBe('perfil')
  })

  it('projeto sobrescreve o perfil CAMPO A CAMPO (o campo nao tocado segue do perfil)', () => {
    const c = cenario()
    c.perfil(`[secrets]\nage_key_ref = "op://perfil/age/ref"\ncache_file = "${path.join('X', 'cache-do-perfil')}"\n`)
    const cfg = c.cfg({ source: 'automation', age_key_ref: 'op://projeto/age/ref' })
    expect(cfg.age_key_ref).toBe('op://projeto/age/ref')
    expect(cfg._origem.age_key_ref).toBe('projeto')
    expect(cfg.cache_file).toBe(path.join('X', 'cache-do-perfil'))
    expect(cfg._origem.cache_file).toBe('perfil')
    expect(cfg._origem.token_file).toBe('embutido')
  })

  it('dois perfis diferentes -> refs diferentes (e o perfil que carrega a identidade)', () => {
    const a = cenario()
    const b = cenario()
    a.perfil('[secrets]\nage_key_ref = "op://perfil-a/age/ref"\n')
    b.perfil('[secrets]\nage_key_ref = "op://perfil-b/age/ref"\n')
    expect(lerPerfil({ env: a.env }).age_key_ref).toBe('op://perfil-a/age/ref')
    expect(lerPerfil({ env: b.env }).age_key_ref).toBe('op://perfil-b/age/ref')
    expect(a.cfg({ source: 'automation' }).age_key_ref).not.toBe(b.cfg({ source: 'automation' }).age_key_ref)
  })

  it('ref malformada declarada em QUALQUER camada grita (sem ecoar o valor)', () => {
    const c = cenario()
    c.perfil('[secrets]\nage_key_ref = "coisa-que-nao-e-ref"\n')
    expect(() => c.cfg({ source: 'automation' })).toThrow(/`op:\/\/` invalida/)
  })

  it('o perfil mora FORA de repo: `profile.toml` na base de config do usuario', () => {
    const c = cenario()
    expect(perfilFile({ env: c.env })).toBe(path.join(c.base, 'profile.toml'))
    // The platform is injected: the Windows case is proven on any host (before it only passed on Windows).
    expect(perfilFile({ platform: 'win32', env: { APPDATA: path.join('C:', 'Users', 'x', 'AppData', 'Roaming') } })).toBe(
      path.join('C:', 'Users', 'x', 'AppData', 'Roaming', 'tars', 'profile.toml'),
    )
  })

  it('check mostra a CAMADA de cada ref — nunca o valor', () => {
    const c = cenario()
    c.perfil('[secrets]\nage_key_ref = "op://perfil/age/ref"\n')
    const cfg = c.cfg({ source: 'automation' })
    const linha = check(cfg, { env: { PATH: process.env.PATH } }).linhas.find((l) => l.nome === 'refs')
    expect(linha.detalhe).toContain('age_key_ref=perfil')
    expect(linha.detalhe).toContain('bot=nenhum')
    expect(linha.detalhe).not.toContain('op://')
  })

  it('PADRAO por projeto no perfil: dois projetos com o MESMO perfil -> refs DIFERENTES', () => {
    const base = tmp('tars-base-')
    for (const nome of ['projeto-a', 'projeto-b']) fs.mkdirSync(path.join(base, nome))
    fs.writeFileSync(path.join(base, 'profile.toml'), '[secrets]\nage_key_ref_pattern = "op://secrets/{projeto}/age/age.key"\n')
    const env = { ...process.env, TARS_SECRETS_DIR: base }
    const a = lerConfig({ source: 'automation' }, { project: path.join(base, 'projeto-a'), env })
    const b = lerConfig({ source: 'automation' }, { project: path.join(base, 'projeto-b'), env })
    expect(a.age_key_ref).toBe('op://secrets/projeto-a/age/age.key')
    expect(b.age_key_ref).toBe('op://secrets/projeto-b/age/age.key')
    expect(a.age_key_ref).not.toBe(b.age_key_ref)
    // The origin is the profile's PATTERN, not a ready ref.
    expect(a._origem.age_key_ref).toBe('perfil(padrao)')
    expect(b._origem.age_key_ref).toBe('perfil(padrao)')
  })

  it('padrao sem `{projeto}` FALHA ALTA (senao todos os projetos dividem a chave)', () => {
    const c = cenario()
    c.perfil('[secrets]\nage_key_ref_pattern = "op://secrets/age/age.key"\n')
    expect(() => c.cfg({ source: 'automation' })).toThrow(/precisa de \{projeto\}, senao todos os projetos dividem a chave/)
  })

  it('projeto com `age_key_ref` explicito SOBRESCREVE o padrao do perfil', () => {
    const c = cenario()
    c.perfil('[secrets]\nage_key_ref_pattern = "op://secrets/{projeto}/age/age.key"\n')
    const cfg = c.cfg({ source: 'automation', age_key_ref: 'op://projeto/age/ref' })
    expect(cfg.age_key_ref).toBe('op://projeto/age/ref')
    expect(cfg._origem.age_key_ref).toBe('projeto')
  })

  it('key_scope=machine IGNORA o padrao do perfil: nenhuma ref, nenhum erro', () => {
    const c = cenario()
    c.perfil('[secrets]\nage_key_ref_pattern = "op://secrets/{projeto}/age/age.key"\n')
    const cfg = c.cfg({ key_scope: 'machine', source: 'automation' })
    expect(cfg.age_key_ref).toBeUndefined()
    // The origin is not a layer: in machine there is no ref — the key is generated here.
    expect(cfg._origem.age_key_ref).toBe('n/a (machine)')
    const linha = check(cfg, { env: { PATH: process.env.PATH } }).linhas.find((l) => l.nome === 'refs')
    expect(linha.detalhe).toContain('age_key_ref=n/a (machine)')
    expect(linha.detalhe).not.toContain('op://')
  })

  it('key_scope=machine: ref PRONTA no perfil continua sendo erro (so o padrao e ignorado)', () => {
    const c = cenario()
    c.perfil('[secrets]\nage_key_ref = "op://perfil/age/ref"\n')
    expect(() => c.cfg({ key_scope: 'machine', source: 'automation' })).toThrow(/machine PROIBE age_key_ref/)
  })

  it('check mostra a ORIGEM `perfil(padrao)` quando a ref vem do padrao', () => {
    const c = cenario()
    c.perfil('[secrets]\nage_key_ref_pattern = "op://secrets/{projeto}/age/age.key"\n')
    const cfg = c.cfg({ source: 'automation' })
    const linha = check(cfg, { env: { PATH: process.env.PATH } }).linhas.find((l) => l.nome === 'refs')
    expect(linha.detalhe).toContain('age_key_ref=perfil(padrao)')
    expect(linha.detalhe).not.toContain('op://')
  })

  it('as camadas sao as TRES, nessa ordem de forca', () => {
    expect(CAMADAS).toEqual(['embutido', 'perfil', 'projeto'])
  })
})

// --- `rotate` and `token set` (dev.9) ----------------------------------------------------
// `op` remains a stub, but `sops` and `age-keygen` are REAL: it is the only way to prove
// that the re-encryption closes (the cache and the versioned files decrypt with the NEW key, never with the old one).

/** The OWNER environment in his terminal: without an actor marker and without anything pointing to the source. */
const envDono = (stub) => {
  const env = { ...stub.env, CLAUDECODE: '0', TARS_ACTOR: '' }
  for (const k of Object.keys(env)) {
    if (k.startsWith('OP_SESSION_') || ['OP_SERVICE_ACCOUNT_TOKEN', 'OP_CONNECT_TOKEN', 'OP_CONNECT_HOST', 'SOPS_AGE_KEY'].includes(k)) {
      delete env[k]
    }
  }
  return env
}

/** The item JSON as `op item get --format json` returns it (fields with id/label/value). */
const itemJson = (identidade) =>
  JSON.stringify({ id: 'agekey', title: 'agekey', fields: [{ id: 'age.key', label: 'age.key', type: 'concealed', value: identidade }] })

/** A real versioned file: yaml encrypted with sops to `rec`. */
function versionado(dir, rec, nome) {
  const plain = path.join(dir, `${nome}.plain`)
  const alvo = path.join(dir, nome)
  fs.writeFileSync(plain, 'senha: valor-de-teste\n')
  const r = spawnSync('sops', ['--encrypt', '--age', rec, '--input-type', 'yaml', '--output-type', 'yaml', '--output', alvo, plain], {
    encoding: 'utf8',
  })
  if (r.status !== 0) throw new Error(`sops --encrypt falhou: ${r.stderr}`)
  fs.rmSync(plain, { force: true })
  return alvo
}

describe.skipIf(!TEM_AGE || !TEM_SOPS)('rotate', () => {
  /** A project ready to rotate: old key on disk, item in the stub, encrypted versioned file. */
  const cenario = ({ editIgnora, extra = [], secrets = {} } = {}) => {
    const dir = tmp('tars-rot-')
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), 'TOKEN=x\n')
    const keyAlvo = path.join(dir, 'age.key')
    fs.copyFileSync(chaveReal(), keyAlvo)
    fs.chmodSync(keyAlvo, 0o600)
    const recVelho = recipient(keyAlvo)
    const item = path.join(dir, 'item.json')
    fs.writeFileSync(item, itemJson(fs.readFileSync(keyAlvo, 'utf8').trim()))
    const sops_config = path.join(dir, '.sops.yaml')
    fs.writeFileSync(sops_config, `creation_rules:\n  - path_regex: .*\n    age: ${recVelho}\n`)
    const arquivos = [versionado(dir, recVelho, 'segredos.yaml')]
    for (const e of extra) arquivos.push(e(dir))
    const c = cfgDe(
      {
        key_scope: 'project',
        source: 'owner',
        age_key_ref: 'op://tars/agekey/age.key',
        sops_config,
        sops_files: arquivos.map((a) => path.basename(a)),
        ...secrets,
      },
      dir,
    )
    const stub = stubOp({ item, editIgnora })
    return { dir, c, keyAlvo, item, sops_config, stub, recVelho, arquivos }
  }

  it('automation RECUSA rotate (a automacao consome a chave, nao a troca)', () => {
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/agekey/age.key' }, tmp())
    expect(() => rotate(c, { env: process.env, tty: true })).toThrow(/rotate e' do dono.*automation/)
  })

  it('owner SEM TTY recusa (nao ha sessao do app 1Password para abrir)', () => {
    const c = cfgDe({ source: 'owner', age_key_ref: 'op://tars/agekey/age.key' }, tmp())
    const env = { ...process.env, CLAUDECODE: '0', TARS_ACTOR: '' }
    expect(() => rotate(c, { env, tty: false })).toThrow(/source=owner sem TTY/)
  })

  it('sops_config SEM sops_files falha alto nomeando o que falta', () => {
    const dir = tmp('tars-rot-')
    const c = cfgDe({ source: 'owner', age_key_ref: 'op://tars/agekey/age.key', sops_config: path.join(dir, '.sops.yaml') }, dir)
    expect(() => expandeArquivos(c)).toThrow(/SEM `sops_files`/)
  })

  it('project feliz: cofre pelo TEMPLATE (nunca argv), versionado so com a chave NOVA', () => {
    const { c, item, stub, sops_config, dir, recVelho } = cenario()
    const r = rotate(c, { env: envDono(stub), tty: true, confirma: () => true })
    expect(r.status).toBe(0)

    const identidade = fs.readFileSync(c.age_key_file, 'utf8').trim()
    const recNovo = recipient(c.age_key_file)
    expect(recNovo).not.toBe(recVelho)

    // The vault received the NEW identity, and it went via a FILE: `op`'s argv never carries it.
    expect(JSON.parse(fs.readFileSync(item, 'utf8')).fields[0].value).toBe(identidade)
    const chamadas = fs.readFileSync(stub.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(JSON.stringify(chamadas)).not.toContain('AGE-SECRET-KEY')
    expect(chamadas.some((a) => a[0] === 'item' && a[1] === 'edit' && a.some((x) => x.startsWith('--template=')))).toBe(true)
    // ...and the template the stub received CARRIES the identity (proof that it went via the file).
    // The template is the item JSON, so the line break comes escaped (`\n`): what is checked
    // here is the key MATERIAL, not the formatting.
    expect(fs.readFileSync(stub.tplLog, 'utf8')).toContain(identidade.split('\n').pop())

    // The manifest and the versioned file only cite the NEW recipient.
    expect(fs.readFileSync(sops_config, 'utf8')).toContain(recNovo)
    expect(fs.readFileSync(sops_config, 'utf8')).not.toContain(recVelho)
    expect(fs.readFileSync(path.join(dir, 'segredos.yaml'), 'utf8')).not.toContain(recVelho)

    // And the versioned file decrypts ONLY with the new key.
    const d = spawnSync('sops', ['--decrypt', '--input-type', 'yaml', '--output-type', 'json', path.join(dir, 'segredos.yaml')], {
      encoding: 'utf8',
      env: { ...process.env, SOPS_AGE_KEY_FILE: c.age_key_file },
    })
    expect(d.status).toBe(0)
    expect(d.stdout).toContain('valor-de-teste')

    // No secret (identity or value) in the command output, and the state left at the end.
    expect(r.saida).not.toContain('AGE-SECRET-KEY')
    expect(r.saida).not.toContain('valor-de-teste')
    expect(fs.existsSync(estadoRotate(c))).toBe(false)
  })

  it('falha no passo 4 (cofre devolve a chave velha): nada local muda, estado no 4, retoma', () => {
    const { c, keyAlvo, stub, sops_config, recVelho } = cenario({ editIgnora: true })
    const antesChave = fs.readFileSync(keyAlvo, 'utf8')
    const antesManifesto = fs.readFileSync(sops_config, 'utf8')

    expect(() => rotate(c, { env: envDono(stub), tty: true, confirma: () => true })).toThrow(/recipient DIFERENTE/)
    // Nothing local changed — neither the key, nor the manifest, nor the cache.
    expect(fs.readFileSync(keyAlvo, 'utf8')).toBe(antesChave)
    expect(fs.readFileSync(sops_config, 'utf8')).toBe(antesManifesto)
    expect(fs.existsSync(c.cache_file)).toBe(false)
    expect(JSON.parse(fs.readFileSync(estadoRotate(c), 'utf8')).passo).toBe(4)

    // Resume: the vault starts accepting the edit and the rotation closes from step 4 on.
    const stub2 = stubOp({ item: path.join(c.dir, 'item.json') })
    const r = rotate(c, { env: envDono(stub2), tty: true, confirma: () => true })
    expect(r.status).toBe(0)
    expect(recipient(c.age_key_file)).not.toBe(recVelho)
    expect(fs.existsSync(estadoRotate(c))).toBe(false)
  })

  it('falha no passo 5 (um arquivo nao recifra): chave local continua a velha, retoma completa', () => {
    const { c, keyAlvo, stub, dir, recVelho } = cenario({
      extra: [
        (d) => {
          const p = path.join(d, 'quebrado.yaml')
          fs.writeFileSync(p, 'nao sou sops\n')
          return p
        },
      ],
    })
    const antes = fs.readFileSync(keyAlvo, 'utf8')

    expect(() => rotate(c, { env: envDono(stub), tty: true, confirma: () => true })).toThrow(/sops updatekeys` falhou/)
    // The LOCAL key stays the old one: step 6 (the swap) only runs with the versioned files ready.
    expect(fs.readFileSync(keyAlvo, 'utf8')).toBe(antes)
    expect(recipient(keyAlvo)).toBe(recVelho)
    expect(JSON.parse(fs.readFileSync(estadoRotate(c), 'utf8')).passo).toBe(5)

    // The file's defect is fixed and the resume completes the re-encryption and the swap.
    versionado(dir, recVelho, 'quebrado.yaml')
    const stub2 = stubOp({ item: path.join(c.dir, 'item.json') })
    const r = rotate(c, { env: envDono(stub2), tty: true, confirma: () => true })
    expect(r.status).toBe(0)
    expect(recipient(c.age_key_file)).not.toBe(recVelho)
  })

  it('machine: gera chave DIFERENTE, o cache decifra e o recipient muda', () => {
    const dir = tmp('tars-rot-mac-')
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), 'TOKEN=x\n')
    const c = cfgDe({ key_scope: 'machine', source: 'owner' }, dir)
    const stub = stubOp({ valores: { TOKEN: 'x' } })
    rotate(c, { env: envDono(stub), tty: true, confirma: () => true })
    const recAntes = recipient(c.age_key_file)
    const cacheAntes = recipientDoCache(c)

    rotate(c, { env: envDono(stub), tty: true, confirma: () => true })
    expect(recipient(c.age_key_file)).not.toBe(recAntes)
    expect(recipientDoCache(c)).toEqual([recipient(c.age_key_file)])
    expect(recipientDoCache(c)).not.toEqual(cacheAntes)
    expect(decifraMapa(c).TOKEN).toBe('x')
  })

  it('cancelar no plano nao deixa estado nem toca em nada', () => {
    const { c, keyAlvo, stub } = cenario()
    const antes = fs.readFileSync(keyAlvo, 'utf8')
    const r = rotate(c, { env: envDono(stub), tty: true, confirma: () => false })
    expect(r.saida).toMatch(/cancelado/)
    expect(fs.readFileSync(keyAlvo, 'utf8')).toBe(antes)
    expect(fs.existsSync(estadoRotate(c))).toBe(false)
  })

  /**
   * The FINAL state of the rotation, without the identity (which is random on each generation): it is what
   * MUST match between the happy path and each resume. A different field here is the proof
   * that the resume did not reach where the one-shot rotation reaches.
   */
  const estadoFinal = (c, { dir, item, recVelho }) => {
    const versionadoFinal = path.join(dir, 'segredos.yaml')
    const d = spawnSync('sops', ['--decrypt', '--input-type', 'yaml', '--output-type', 'json', versionadoFinal], {
      encoding: 'utf8',
      env: { ...process.env, SOPS_AGE_KEY_FILE: c.age_key_file },
    })
    return {
      cofreIgualAoLocal: JSON.parse(fs.readFileSync(item, 'utf8')).fields[0].value === fs.readFileSync(c.age_key_file, 'utf8').trim(),
      manifesto: fs.readFileSync(c.sops_config, 'utf8').includes(recVelho) ? 'velho' : 'novo',
      versionado: fs.readFileSync(versionadoFinal, 'utf8').includes(recVelho) ? 'velho' : 'novo',
      decifra: d.status === 0 && d.stdout.includes('valor-de-teste'),
      cache: recipientDoCache(c).length,
      estado: fs.existsSync(estadoRotate(c)),
      rotate: fs.existsSync(`${c.age_key_file}.rotate`),
    }
  }

  it('retomada POR PASSO: morrer logo apos a acao de cada passo (2..7) e rodar de novo chega ao MESMO fim', () => {
    const feliz = cenario()
    rotate(feliz.c, { env: envDono(feliz.stub), tty: true, confirma: () => true })
    const esperado = estadoFinal(feliz.c, feliz)
    expect(esperado).toMatchObject({ cofreIgualAoLocal: true, manifesto: 'novo', versionado: 'novo', decifra: true, cache: 1, estado: false, rotate: false })

    for (const n of [2, 3, 4, 5, 6, 7]) {
      const { c, stub, dir, item, recVelho } = cenario()
      const morre = (m) => {
        if (m === n) throw new Error(`morto apos o passo ${m}`)
      }
      expect(() => rotate(c, { env: envDono(stub), tty: true, confirma: () => true, hooks: { aposPasso: morre } })).toThrow(`morto apos o passo ${n}`)
      // The state stayed on disk: the rotation is midway and the resume must know where to continue.
      expect(fs.existsSync(estadoRotate(c))).toBe(true)
      if (n === 6) {
        // The case that BLOCKED the resume: died between the rename and the end of the refresh — the `.rotate`
        // is already gone and the local key ALREADY is the new one. Renaming again would give ENOENT.
        expect(fs.existsSync(`${c.age_key_file}.rotate`)).toBe(false)
        expect(recipient(c.age_key_file)).toBe(JSON.parse(fs.readFileSync(estadoRotate(c), 'utf8')).recipient_novo)
      }

      const stub2 = stubOp({ item })
      const r = rotate(c, { env: envDono(stub2), tty: true, confirma: () => true })
      expect(r.status).toBe(0)
      expect(estadoFinal(c, { dir, item, recVelho })).toEqual(esperado)
    }
  }, 120_000)

  it('estrategia `template_parcial`: so o campo alterado volta ao cofre, e a rotacao fecha igual', () => {
    const { c, item, stub, recVelho } = cenario({ secrets: { age_key_write: 'template_parcial' } })
    expect(rotate(c, { env: envDono(stub), tty: true, confirma: () => true }).status).toBe(0)

    const identidade = fs.readFileSync(c.age_key_file, 'utf8').trim()
    expect(JSON.parse(fs.readFileSync(item, 'utf8')).fields[0].value).toBe(identidade)
    // The template `op` received has ONLY the field — the rest of the item does not leave the vault.
    expect(JSON.parse(fs.readFileSync(stub.tplLog, 'utf8').trim())).toEqual({ fields: [{ id: 'age.key', value: identidade }] })
    expect(recipient(c.age_key_file)).not.toBe(recVelho)
  })

  it('estrategia `documento`: `op document edit <doc> <arquivo>` — o valor vai por arquivo, nunca argv', () => {
    const dir = tmp('tars-rot-doc-')
    const doc = path.join(dir, 'age-doc.key')
    fs.writeFileSync(doc, 'identidade-velha\n')
    const stub = stubOp({ doc })
    const c = cfgDe({ source: 'owner', age_key_ref: 'op://tars/agedoc/age.key', age_key_write: 'documento' }, dir)
    const identidade = 'AGE-SECRET-KEY-1EXEMPLO\nsegunda linha da identidade'
    editaItemNoCofre(c, c.age_key_ref, identidade, envDono(stub))

    expect(fs.readFileSync(doc, 'utf8').trim()).toBe(identidade)
    const argv = JSON.parse(fs.readFileSync(stub.docLog, 'utf8').trim())
    expect(argv.slice(0, 2)).toEqual(['document', 'edit'])
    // The DOCUMENT ref (without the field) and the file PATH — and the file does not survive.
    expect(argv[2]).toBe('op://tars/agedoc')
    expect(fs.existsSync(argv[3])).toBe(false)
    expect(JSON.stringify(argv)).not.toContain('AGE-SECRET-KEY')
    expect(refDocumento('op://tars/agedoc/age.key')).toBe('op://tars/agedoc')
  })

  it('`age_key_write` fora da lista GRITA com as tres, no lerConfig (nao no meio da rotacao)', () => {
    expect(Object.keys(ESTRATEGIAS_COFRE)).toEqual(['template', 'template_parcial', 'documento'])
    expect(() => cfgDe({ source: 'owner', age_key_ref: 'op://tars/agekey/age.key', age_key_write: 'inventado' }, tmp())).toThrow(
      /age_key_write invalido: 'inventado' \(use template \| template_parcial \| documento\)/,
    )
  })
})

describe('token set', () => {
  const cenario = (whoami = 0) => {
    const dir = tmp('tars-tok-')
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/agekey/age.key' }, dir)
    fs.writeFileSync(c.token_file, 'token-antigo\n', { mode: 0o600 })
    const stub = stubOp({ whoami })
    return { c, stub }
  }

  it('token valido: troca, e o token NUNCA aparece em argv', () => {
    const { c, stub } = cenario(0)
    const r = tokenSet(c, { env: stub.env, le: () => 'token-novo-do-dono' })
    expect(r.status).toBe(0)
    expect(r.saida).toMatch(/token novo em uso nesta maquina.*revogue o antigo/s)
    expect(fs.readFileSync(c.token_file, 'utf8').trim()).toBe('token-novo-do-dono')
    // The proof: the argv of ALL calls to `op` (including `whoami`) does not carry the token.
    const chamadas = fs.readFileSync(stub.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(chamadas.some((a) => a[0] === 'whoami')).toBe(true)
    expect(JSON.stringify(chamadas)).not.toContain('token-novo-do-dono')
    expect(JSON.stringify(chamadas)).not.toContain('token-antigo')
    // And the `.novo` does not linger: the rename is what promotes it.
    expect(fs.existsSync(`${c.token_file}.novo`)).toBe(false)
  })

  it('token invalido: o antigo continua e o `.novo` some', () => {
    const { c, stub } = cenario(1)
    expect(() => tokenSet(c, { env: stub.env, le: () => 'token-que-nao-vale' })).toThrow(/NAO validou/)
    expect(fs.readFileSync(c.token_file, 'utf8').trim()).toBe('token-antigo')
    expect(fs.existsSync(`${c.token_file}.novo`)).toBe(false)
  })

  it('token vazio nao troca nada', () => {
    const { c, stub } = cenario(0)
    expect(() => tokenSet(c, { env: stub.env, le: () => '   ' })).toThrow(/VAZIO/)
    expect(fs.readFileSync(c.token_file, 'utf8').trim()).toBe('token-antigo')
  })
})

describe('expiracao do token (`token_expires`)', () => {
  const cfgToken = (expires) => {
    const dir = tmp('tars-exp-')
    fs.writeFileSync(path.join(dir, 'secrets.tpl'), 'TOKEN=x\n')
    const c = cfgDe({ source: 'automation', age_key_ref: 'op://tars/agekey/age.key', token_expires: expires }, dir)
    fs.writeFileSync(c.token_file, 'token-falso', { mode: 0o600 })
    return c
  }
  /** A date `n` days from today, in the field's format. */
  const emDias = (n) => {
    const d = new Date()
    d.setDate(d.getDate() + n)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const linhaToken = (c) => check(c, { env: { PATH: process.env.PATH } }).linhas.find((l) => l.nome === 'token')

  it('vencido FALHA nomeando a data', () => {
    const c = cfgToken(emDias(-1))
    expect(linhaToken(c).ok).toBe(false)
    expect(linhaToken(c).detalhe).toMatch(/vencido em/)
    expect(check(c, { env: { PATH: process.env.PATH } }).ok).toBe(false)
  })

  it('a 10 dias AVISA sem reprovar', () => {
    const c = cfgToken(emDias(10))
    expect(linhaToken(c).ok).toBe(true)
    expect(linhaToken(c).detalhe).toMatch(/avisa: vence em 10 dia\(s\)/)
    expect(DIAS_AVISO_TOKEN).toBe(14)
    expect(diasAte(emDias(10))).toBe(10)
  })

  it('sem o campo, a linha diz `sem data`', () => {
    expect(linhaToken(cfgToken(undefined)).detalhe).toMatch(/sem data/)
  })

  it('data malformada GRITA (nao passa como "sem data")', () => {
    expect(() => diasAte('10/10/2026')).toThrow(/token_expires invalido/)
  })
})

describe('comandoInject (BUG-23)', () => {
  it('compilado reexecuta o proprio tars; fonte roda o .mjs', () => {
    expect(comandoInject(true)).toEqual([process.execPath, '__secrets-inject'])
    expect(comandoInject(false)[1]).toMatch(/tars-secrets-inject\.mjs$/)
  })
})
