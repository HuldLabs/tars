# Padrões de engenharia (standards)

> Regra sem comando que a prove é intenção. Cada padrão daqui tem três camadas: **especificação** (a norma
> externa: PEP, RFC, ECMA), **convenção** (a escolha do ecossistema) e **enforcement** (o gate ou o lint que
> reprova). Compilado em 20/11/2026 de kerr-crawler `docs/STANDARDS.md`, segtools `docs/STANDARDS.md`, fabber
> `FOUNDATION.md`, farmega `docs/governance/python-standards.md`, farmega.v2 `source-file-documentation`,
> tokenhood `cspell-curator` e agent-skills `python-engineering-standards`. O inventário completo (199 regras, com
> fonte e linha) foi medido no consumidor maromba.

## 1. Filosofias

Os mantras (R1 já existe?, KISS, SSOT, fail-fast, fail-loud, idempotência, modularidade, plugabilidade,
agnosticidade, hooks em tudo, consistência declarada, isolamento) moram em `.ai/rules/principles.md`: este
documento não os repete (SSOT). Somam-se, porque já valem em vários consumidores e faltavam aqui:

| Mantra | Regra | Fonte |
| --- | --- | --- |
| **Código como documentação** | Nome conta a história, docstring completa, comentário diz o porquê. Skill `code-as-doc` | fabber §1, kerr-crawler |
| **YAGNI** | Peça, abstração ou ferramenta só com gatilho real nomeado; capacidade aceita, mas diferida | tomo ADR-0002, fabber |
| **Regra de dois (DRY)** | Repetiu em 2 consumidores, vira compartilhado; antes disso nasce local | farmega ADR-021/024 |
| **Tudo configurável** | Padrão nomeado, nunca constante solta no fluxo; nome, caminho, porta e tema em config | kerr-crawler, segtools |
| **Formatos abertos** | RFC, ISO ou padrão de mercado em tudo que não é o executável (ex.: erro HTTP = RFC 9457) | kerr-crawler |
| **Zero legado** | Sem shim, alias ou fallback calado; quem move algo atualiza todos os usos no mesmo commit | fabber, farmega.v2 AP-008 |
| **Dry-run em escrita** | Operação que muda estado aceita `--dry-run` e percorre o caminho completo | segtools, farmega.v2 |
| **Escoteiro** | O que é tocado é corrigido (nome, docstring, comentário) no mesmo commit | kerr-crawler |
| **Regra de arquitetura é teste** | Fronteira de camada é provada por teste (import-linter, dependency-cruiser) | fabber, segtools, kerr |

## 2. Padrões de projeto e arquitetura

- **Ports & Adapters:** a porta é um `Protocol` no domínio; o adapter fica por engine; o domínio nunca importa o driver.
  A resolução do adapter é explícita (config → erro), sem fallback silencioso.
- **Camadas:** `core` (kernel puro) → `adapters` (I/O) → `modules` (plugáveis) → `apps` (borda, sem regra de
  negócio). Regra para classificar: se não sobe sem a peça, é core; se dá para desligar sem derrubar o sistema, é
  módulo; se estende o sistema sem tocar o core, é plugin.
- **Registry + auto-descoberta** para módulo e método; **Strategy**: método/fórmula é dado (asset versionado).
- **Read model** para leitura; **outbox** na transação; **fila no Postgres** (`SKIP LOCKED`, DLQ, jitter).
- **Identidade:** `bigint identity` interno + `uuid` v7 externo; slug nunca é identidade.
- **Banco guarda o "nunca"** (NOT NULL, UNIQUE, FK, CHECK); o código decide o resto.

## 3. Por linguagem

| Linguagem | Especificação | Convenção | Enforcement (preset) |
| --- | --- | --- | --- |
| Python | PEP 20, 8, 257, 484, 526, 544, 557, 621, 723 | `code-as-doc/references/python.md`; só `uv`; pin `==` | `templates/tooling/python/` |
| TypeScript | ECMA-262, TSDoc | strict + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` + `noUnused*` | `templates/tooling/typescript/` |
| Rust | API Guidelines, rustdoc | `//!`/`///`, `# Errors`; `thiserror` na lib | clippy `-D warnings` (lacuna) |
| Shell | POSIX, bash | shebang + bloco `#`; `set -euo pipefail`; aspas | shellcheck (lacuna) |
| TOML/YAML | TOML 1.0.0, YAML 1.2.2 | cabeçalho `#` dizendo o que controla | `source-doc` (cabeçalho) |
| SQL | Postgres | `snake_case`, schema como fronteira, `COMMENT ON` no domínio | revisão |
| Markdown | CommonMark | texto em pt-BR acentuado | cspell |
| Todo arquivo | EditorConfig | LF, UTF-8, newline final | `templates/tooling/common/` |

**Documentação no arquivo:** veja `code-as-doc/references/language-conventions.md`, com o gate `source-doc`.

## 4. Nomes e idioma

- O código é em inglês: identificadores, rotas de API, docstrings, comentários, valores de enum e commits.
- Em português ficam a documentação (ADR, BACKLOG, HANDOFF, memória, docs) e a resposta ao dono. O texto que o
  usuário vê sai pelo i18n.
- **Nome:** função começa por verbo e objeto; booleano é pergunta (`is_`, `has_`); unidade vai no nome
  (`_ms`, `_kg`); `_at` marca instante. Não usar `tmp`, `data`, `res`, `Manager` nem `Helper`.
- **Arquivo:** `kebab-case` em minúsculas; `snake_case` só onde a linguagem exige.

## 5. Tooling distribuído (`templates/tooling/`)

Até esta versão o Tars não distribuía nenhuma config de ferramenta, e o ecossistema tinha 6 versões do ruff e
`line-length` 79, 100 e 120. O preset é o **piso**: o consumidor copia e só **acrescenta** regra. Cada exceção
vem com o motivo comentado.

O Tars atende várias stacks: o preset é **por stack**, e o consumidor copia `common/` mais a pasta de cada linguagem
que usa. Stack sem pasta ainda não tem preset (Rust, shell, SQL: lacuna da §6).

| Arquivo | O que cobra | Base medida |
| --- | --- | --- |
| `python/ruff.toml` | `E F I B SIM UP C90 N D ANN S110 S112 BLE001`, Google, mccabe 10, `line-length` 120; `ruff format` | maromba (o único que roda `D`, `ANN` e `C90`); farmega |
| `python/mypy.ini` | mypy `strict` + `warn_unreachable`; plugin do Pydantic quando houver | fabber, nexus, farmega.v2 (mypy strict) |
| `common/cspell.config.yaml` | en + pt-BR + es; dicionários oficiais fixados; dicionários próprios curados | tokenhood, farmega, maromba |
| `typescript/tsconfig.base.json` | a união das flags estritas de farmega/apps/web e kerr-crawler | farmega, kerr-crawler |
| `common/.editorconfig` | LF, UTF-8, indentação por tipo | farmega |

**Dicionário próprio:** fica em `.cspell/project-words.txt` (projeto e ferramentas) e em
`.cspell/<domínio>-terms.txt`. A curadoria segue a skill `cspell-curator`: corrigir o texto primeiro, rodar
`cspell trace`, e nunca virar lixeira.

## 6. Matriz de enforcement

| Regra | Gate | Estado |
| --- | --- | --- |
| Docstring de módulo e de símbolo público, nome com 3 caracteres ou mais, cabeçalho de TOML e shell | `source-doc` | gate |
| Exceção engolida | `lint-swallow` + ruff `S110/S112/BLE001` | gate + preset |
| Docstring completa (Args, Returns, Raises), tipos, complexidade | ruff `D`, `ANN`, `C90` | preset |
| Grafia e idioma do comentário | cspell + `flagWords` | preset |
| Pin exato de versão | gate local do consumidor (maromba `tools/gates.sh`) | a portar |
| Camadas | import-linter (Python), dependency-cruiser (TS) | por projeto |

## Decisões do dono

- **`line-length` = 120** (20/11/2026), padrão do Tars para todo consumidor. Antes havia 79 (doc do farmega, sem
  gate), 100 (6 repos) e 120 (maromba).

- **Stack Python (20/11/2026):** formatter `ruff format` (6 repos usavam, nenhum usava Black) e checker mypy
  `--strict`. O ty é mais rápido mas segue em Beta (0.0.107); no maromba o mypy strict achou 11 erros (2 bugs
  reais), e o ty padrão achou 1. Reavaliar o ty quando ele sair do Beta.

## Decisões abertas (do dono)

- Preset de Rust, shell e SQL (lacuna da §6): a escolher quando um consumidor dessas stacks pedir.

## 7. Lacunas gerais (contrib do kerr, 02/12/2026)

Padrões que nenhum arquivo do Tars cobre ainda. API e banco têm documento próprio: `api-standards.md` (borda HTTP) e `data-standards.md` (Postgres).
Cada linha diz a norma de mercado a portar (R1) e o estado (`adotar agora` ou `com consumidor`, como em
`api-standards.md`).

| Tema | Regra proposta | Norma / referência | Estado |
| --- | --- | --- | --- |
| **Pirâmide de testes** | Unidade no `core`, integração com banco real em container (rede do agente), contrato na borda, e2e só no caminho crítico; teste falho nunca é pulado | — | adotar agora |
| **Teste por propriedade** | Regra com invariante (permissão, cálculo, parser) ganha teste gerado | Hypothesis, fast-check | adotar agora |
| **Mutação** | Núcleo de autorização e de cálculo mede sobrevivência de mutantes antes da release | mutmut, Stryker | com consumidor |
| **Observabilidade** | Log estruturado JSON com `request_id`/`trace_id`; traço e métricas por OpenTelemetry; nada de `print` (como fazer: `.ai/governance/observabilidade.md`) | OpenTelemetry | adotar agora |
| **SLO e orçamento de erro** | Toda peça em produção declara SLO e alerta pelo consumo do orçamento, não por limiar solto | Google SRE | com consumidor |
| **Cadeia de suprimentos** | SBOM a cada release; varredura de vulnerabilidade no CI; ação do CI fixada por hash | CycloneDX/SPDX, OSV, SLSA | adotar agora |
| **Dependências** | Atualização automática em lote semanal com teste; pin exato já vale (§6) | Renovate | adotar agora |
| **Migração de banco** | Só para frente, expandir → migrar → contrair; nunca quebra a versão anterior no ar; backup conferido antes | — | adotar agora |
| **Backup e restauração** | Restauração testada em cronograma, não só backup feito (gate `backup-coverage` cobre a existência) | — | adotar agora |
| **Feature flag** | Flag tem dono e data de remoção; flag sem uso é lixo (SOP de limpeza) | OpenFeature | com consumidor |
| **Acessibilidade** | Tela passa WCAG 2.2 AA, medida por axe no CI | WCAG 2.2 | adotar agora |
| **i18n** | Todo texto de tela por chave; data, número e moeda pelo locale | ICU MessageFormat, CLDR | adotar agora |
| **Orçamento de performance** | Rota e tela com p95 declarado; regressão acima do orçamento reprova | Core Web Vitals | com consumidor |
| **Segurança de aplicação** | Checklist por release; SAST no CI; cabeçalhos de segurança na borda | OWASP ASVS 5, OWASP API Top 10 | adotar agora |
| **Modelagem de ameaça** | Peça com dado de terceiro ou autorização nasce com ameaças listadas no ADR | STRIDE | adotar agora |
| **Registro de decisão** | Decisão de arquitetura em ADR com alternativas e PoC medida | MADR | adotado (vários consumidores) — a unificar aqui |
| **Commits e versão** | Já cobertos por `git.md`, `release.md` e `versionamento-de-extracao.md` | Conventional Commits, SemVer | adotado |
