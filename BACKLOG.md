# BACKLOG — Tars

> **Fonte única.** Uma linha por item; detalhe em **link**, nunca parágrafo na célula. Todo
> pedido vira item **na hora** (mesmo cru); só entra na fila quando **ready**. Ao entregar, o
> item sai daqui e vai para o `CHANGELOG` (fato, um lugar).

## Legenda de maturidade
`a-confirmar` → `nao-refinado` → `ready` → `in-progress` → `blocked` → `fixed`

## Fila
- [x] **Estender o gate `api-contract` com verbos e permissões (R10–R12).** [Entrega na dev.32](CHANGELOG.md#001-dev32).

| # | item | estado | detalhe |
|---|---|---|---|
| SURFACE-MAP | **Superfície por contribuição em todo o ecossistema (dono 04/12)** | nao-refinado | um item de superfície (rota de API, página, tela do desktop, comando da CLI, ferramenta do MCP, item de menu) = um arquivo no módulo dono; a lista é compilada, como o menu do Kerr (`modules/<m>/nav.py` → `core/application/navigation.py`); proibida a segunda lista à mão (ex.: `routes` do `module.toml`). **Ordem do dono: implementar, testar e padronizar primeiro, escrever depois.** (1) piloto na API do SELD (`seld:docs/PLANO-ADEQUACAO.md` R17 e1) até ficar verde e estável; (2) só então doutrina em `.ai/governance/`, gate `surface-map` (lógica do `kerr:tools/gates/route_map_gate.py`, que já cobra tela ↔ pasta) e skills; (3) web e menu, CLI, MCP e desktop, cada um pelo mesmo caminho; (4) o contrato de módulo `kerr:docs/CORE-MODULE-PLUGIN.md` muda-se para o Tars. Pesquisa com fonte: `seld:docs/research/rota-por-arquivo-2026-12-04.md` |
| BOUNDARY-ALLOWLIST | **Fronteira fecha por padrão, cobrada por gate (dono 04/12)** | nao-refinado | classe medida no SELD 04/12 (seld#132 e o PR seguinte): `/api/auth` fechava só o já traduzido e deixava aberta a gestão de clientes OAuth; chave de produto barrada por regex de nomes; `auth` digitado errado caía no ramo privilegiado; lista de auditoria à mão sem cadastro nem reset. O `fail-closed` não pega (outra forma). Ordem do dono, piloto antes: (1) no SELD, teste por fronteira contra o universo real (todos os endpoints do roteador = conjunto aberto declarado) e enum fechado no compilador — feito; (2) gate `boundary`: cada fronteira se declara no `.ai/tars.toml` (`[[boundaries]]` nome, comando que lista o universo, lista do que é permitido); reprova conjunto aberto ≠ declarado e roteador sem fronteira declarada; (3) regra de árvore no `fail-closed`, só aviso: comparação com string cujo `else` concede, `Set.has`/regex que só nega com padrão que libera; (4) doutrina e skill depois do piloto verde |
| JS-PRESETS | **Preset de lint por stack inclui JavaScript/TypeScript (dono 04/12)** | nao-refinado | medido no SELD 04/12 (seld#134 → #136): dois nomes indefinidos chegaram à `main` depois de dividir um arquivo; toda página respondeu 500 e só o e2e de laboratório viu. Origem: o preset de lint do ecossistema só nomeia Python (`code-as-doc` §5 Enforcement: ruff `D`/`N`/`ANN`/`C90`; o gate `presets` do SELD rodava ruff e mypy e nada no Node). Correção no piloto: `eslint` 9.17.0 fixado em `apps/id` com `no-undef` e `no-unused-vars`, rodado pelo gate `presets` no commit e no `task test` (`seld:tools/gates/presets.py`, teste `core/tests/test_presets_gate.py`). Falta no Tars: preset por stack (Node: eslint `no-undef`; TS: `tsc --noEmit`), nomeado na skill e cobrado em todo consumidor com `.mjs`/`.ts` |
| PR-ONLY-UPSTREAM | **PR só para upstream; o repo do próprio projeto vai direto à `main` (dono 07/12)** | ready | a regra de boot "Git: commit atômico, push na hora, entrega por PR para a `main`" (`.ai/base/governance/git.md`, AGENTS.md dos consumidores) conflita com a ordem do dono de 07/12 no Kerr e no SELD: PR só para repo upstream (Tars, dependência de terceiro); no repo do próprio projeto, commit atômico direto na `main` e push na hora. Medido em 07/12: o Kerr abriu 3 PRs (#68–#70) para mudanças do próprio repo e o dono recusou. Falta: reescrever a regra em `git.md` e no boot, e o guard que bloqueia commit na `main` passar a valer só para upstream |
| CODE-EN-MSG | **Mensagens técnicas de log e erro em inglês** | ready | os comentários saíram na dev.31; as strings do motor, gates e guards ainda misturam os idiomas. Muda saída que teste e consumidor leem: fatia própria |
| BOOT-CURTO | **Boot menor, com leitura garantida por área** | nao-refinado | adiado pelo dono em 03/12 (foco no SELD). Desenho, lacunas e ordem: `docs/PESQUISA-LEITURA-POR-AREA.md` |
| API-GATE-EXT | **`api-contract` com Spectral, oasdiff e Schemathesis** | nao-refinado | a dev.31 traz snapshot, quebra de rota, método e campo obrigatório (com `$ref`); não julga requisição, enum nem corpo aninhado |
| FABBER-INV | **Invariantes do fabber-ecommerce que o Tars não tem** (levantamento 03/12, `fabber-ecommerce/docs/dev/architecture/architectural-premises.md` e specs; conferido por busca nas `rules/` e `governance/`) | nao-refinado | **Código:** dependência num sentido só (`apps/`→`modules/`→`core/`, INV-ARQ-1); adaptador sem estado (ARQ-4); escrita atômica de arquivo pelo núcleo (ARQ-6); um ponto de entrada por fluxo crítico (ARQ-7); "regra que não é teste é sugestão" (§2); script de automação em Python, shell só para orquestração de SO (INV-LANG-1); calibração "não trazer generalização para variação fora do horizonte" (§7). **Infra:** passo de IaC que afirma estado precisa de teste negativo onde deve falhar (INV-IAC-1, sem gate nem lá); estado ambiente da sessão (ssh-agent, credencial do shell) não é dependência (§2.2); deploy é imagem versionada + troca, nunca `git pull` na VM (INV-ENV-3); host só Docker + uv + op (INV-HOST-1); `op` só no provisionamento, nunca no caminho de execução (INV-SEC-2); `.env` nunca versionado, `ref.env` com `op://` (INV-SEC-3); segredo separado por ambiente (INV-ENV-1); dev/staging `noindex` (INV-ENV-2); remover recurso dinâmico do Pulumi em dois applies (§2.3). **Git/CI:** branch `<tipo>/<slug>` (INV-GIT-3); gate de CI de segurança bloqueante (INV-CI-1); artefato de produção sem fonte, segredo nem source map (INV-CI-2). **Resiliência:** reconciliar operação `RUNNING` órfã ao subir; retry por classe de erro; healthcheck que valida o conteúdo, não só a porta (§6). **Segurança web:** identificador vindo do cliente nunca é autorização sozinho (INV-SEG-9); função `SECURITY DEFINER` confere autorização primeiro (SEG-10); DTO na fronteira servidor→cliente (SEG-3); acesso a dado só por módulo `server-only` (SEG-4/5); Server Action reconfere autenticação (SEG-6); `NEXT_PUBLIC_*` só valor público (SEG-2); preço e total calculados no servidor (SEG-8); flag avaliada no servidor (INV-FLAG-1). Já existem no Tars: zero legado/alias (AP-008), `.cache/` descartável, push direto em `main` bloqueado, SemVer, `git add` explícito. Decidir com o dono o que vira regra e gate |
| ACTION-SWEEP | **Prova de comportamento das ações na tela (dono 07/12)** | nao-refinado | o gate `action-idempotent` (dev.32) é heurística por linha e não vê handler síncrono que chama função assíncrona noutro arquivo. Falta a camada de comportamento no PR: varredura Playwright que atrasa a API, dá duplo clique em cada acionador e cobra **um** pedido, `aria-busy` na espera e erro visível na falha (molde: `kerr:apps/web/.sweep.tmp.mjs`, hoje só para os vazios). Medido em 07/12 com o gate em modo prova: SELD 17, Kerr 22, Trantt 1 acionadores feitos à mão (`setBusy(true)`, listener `async`), que entram como linha de base de cada consumidor |
| CI-RECIPE | **Workflow de CI pronto para o consumidor (dono 07/12)** | nao-refinado | o `docs/adocao.md` diz "em CI, baixe o binário e rode `tars check` e `tars doctor`", mas nenhum consumidor tem o workflow e o `doctor` só prova as doutrinas em repo sintético. Entregar um modelo (`templates/ci/tars.yml`) que baixa a Release conferindo `sha256sums` e roda `tars check`, `tars doctor` e `tars hooks pre-commit` (sem staged = modo prova na árvore inteira, descontada a linha de base), para todo gate — `action-idempotent`, `api-contract`, `colocacao-arquivo` — julgar o PR fora da máquina do agente |
| AGNOSTIC-CORE | **Núcleo agnóstico, cobrado por gate (dono 16/12: "hooks, módulos, plugins, adapters, modularidade, hookabilidade, idempotência, agnosticidade devem ser padrões em nossos repos")** | nao-refinado | o núcleo de cada repo não cita produto nem provedor (Trantt, Stripe, Mercado Pago, Salesforce) e não importa SDK de terceiro; só o adaptador pode. Reprodução: SELD tem só uma guarda pontual contra "Trantt" no SQL; SELD ADR-0009 §5b exige que cada papel (autoridade comercial, mensageria) aceite outro ocupante |
| IDEMPOTENT-RERUN | **Migração, seed e backfill rodados duas vezes = zero mudança (mantra Idempotência)** | nao-refinado | hoje só o `action-idempotent` existe, e só para ações de tela; nenhum gate roda migração e seed de novo e compara o estado |
| UNIT-KIND | **Manifesto declara o tipo da peça (núcleo, módulo, plugin, adaptador) e o gate confere as setas** | nao-refinado | régua em `kerr/docs/CORE-MODULE-PLUGIN.md`; SELD e Trantt usam `module.toml` sem o tipo; núcleo que importa módulo passa calado |
| ROLE-CONTRACT | **Papel entre produtos: contrato escrito + teste com segundo ocupante fingido + guarda do nome** | nao-refinado | SELD ADR-0009 §5b (16/12): o SELD conhece papéis, nunca produtos; hoje só `commercial_authority` tem parte disso. Inclui os pontos de hook antes/depois/ao falhar nas portas |
| MAPAS | **Mapas de produto do SELD e do Trantt** | ready | a skill `mapa-produto` está no catálogo; o mapa é de cada repo |

## Só do dono

| # | item | o que falta |
|---|---|---|
| AUTOR-T | Commits da dev.31 com autor `t <a@b>` na `main` (9 do lote e 5 merges) | decidido em 03/12: manter, sem reescrever a `main` |
| E8-STACK-DEVCONTAINER | `tars doctor` confere marcadores de stack contra as features do devcontainer (Endurance, Kerr, SEO Brain, Homelab; 02/11) | aprovado pelo dono em 03/12; em execução |
| H1-SSH-AGENT | `tars identity ssh-agent` com a chave de `[identity].key_cache` (Homelab, 02/11) | adiado pelo dono em 03/12; reabre quando um segundo projeto pedir |
| PROCEDENCIA | Procedência do código portado (kerr, 08/11; SELD ADR-0002 §7.4) | recusada pelo dono em 03/12: o ecossistema ainda não tem peças maduras e consolidadas para isso |
| AVISO-TESTE | Aviso de segurança vira teste gerado por LLM, rodado pelo segtools (kerr, 08/11; SELD ADR-0002 §7.4) | PoC aprovada em 03/12: 5 falhas conhecidas; o teste falha na versão vulnerável e passa na corrigida |

## Bugs reportados por consumidores

- [ ] **Gate `api-contract` não lê snapshot OpenAPI acima de 1 MiB (trantt, 17/12/2026, binário de 10/12).**
  Reprodução: `apps/api/openapi.json` do Trantt com 1.053.797 bytes no índice; `git commit` → `gate api-contract:
  cannot read the staged snapshot apps/api/openapi.json: spawnSync git ENOBUFS`. Causa: `.ai/gates/api-contract/gate.mjs`
  chama `spawnSync('git', ['show', ...])` (linhas 58 e 312) e o comando gerador (250) sem `maxBuffer`; o padrão do Node é
  1 MiB. Correção: `maxBuffer` explícito (ex.: 64 MiB) nas três chamadas, com teste de snapshot acima de 1 MiB.
  Contorno no consumidor (não é dívida, é melhoria): o Trantt passou a referenciar os esquemas repetidos por
  `$ref` (`apps/api/api/contract.mjs`, commit `2138a7d`), e o snapshot caiu para 725 KB.

- [ ] **`tars gates baseline` aborta quando um gate `local` em Python não implementa `--findings` (trantt e kerr,
  08/12/2026, dev.32).** Reprodução (Trantt): com `local = ["tools/gates/sql_swallow.py", ...]` no `.ai/tars.toml`,
  `tars gates baseline` sai com `cannot collect findings for tools/gates/sql_swallow.py: exit 1` e
  `FileNotFoundError: '--findings'` (o script trata todo argumento como arquivo). Kerr: o mesmo com
  `local = ["tools/gates.sh"]` (`--findings` vai ao `tools/gates.sh`, que não o conhece). Causa:
  `tars-gates-baseline.mjs` `collectGateFindings` roda cada gate listado, inclusive os `local`, com `--findings`;
  só `action-idempotent`, `api-contract`, `lint-swallow` e `source-doc` o implementam, e a dev.32 passou a abortar
  a coleta que falha (correto para o catálogo). Efeito: nenhum consumidor com gate `local` consegue gravar a base.
  Contorno usado na adoção da dev.32: esvaziar `local = []` no `tars.toml`, rodar `tars gates baseline` e restaurar o
  arquivo (a base só guarda gates do catálogo). Correção esperada: o baseline ignora (ou pede opt-in explícito de)
  gate `local`; teste que reprova antes com um `local` que sai 1 em `--findings`.

- [ ] **`rulesync generate` e o teste de dogfood discordam da ordem dos guards em `.claude/settings.json` (kerr,
  08/12/2026).** Reprodução: na `main` (com `#140`), `npx rulesync generate` troca a ordem de `block-secret-dump.sh` e
  `block-destructive-commands.sh` no `PreToolUse`; com o arquivo gerado, `tools/framework/tars-self.test.mjs` ("o sync
  roda sobre o proprio catalogo...") e o teste de `claudeSettings` em `tars.test.mjs` reprovam (deep equal). Com o
  arquivo da `main`, os dois passam. Efeito: quem obedece ao `ai-layer-check` e regenera quebra a suíte. Contorno no
  #141: manter o arquivo da `main` sem regenerar.

Regra do dono (11/10, `.ai/rules/principles.md`): bug do Tars reportado por um consumidor
**entra na próxima release** e o `CHANGELOG` **lista os reportados que fechou**. O consumidor
**reporta aqui** com **repo, data e reprodução** — três campos, nesta ordem. Contorno local só
é temporário e fica registrado como dívida nomeada no consumidor.

- **DELIVERY-PATH (seld, 06/12/2026).** A metodologia de entrega (commit → push → PR → merge) é do Tars (boot "Git:
  commit atômico, push na hora, entrega por PR", `.ai/governance/git.md`, skill `daneel` §4), mas o caminho executável
  não é: (1) o POP "Push" da skill `daneel` aponta para `.cache/gh-daneel-push.sh`, arquivo descartável que nenhum
  consumidor recebe (não existe no SELD); (2) não há comando de entrega padrão, e cada projeto inventa o seu (SELD
  `task ship` e um `.cache/p1/ship.py` fora do git; Kerr outro), o que gera caminhos paralelos; (3) `tars secrets
  git-credential` falha com "source e' OBRIGATORIO" sem dizer onde declarar nem o caminho pelo `gh`. Reprodução: no
  `segtools-dev`, `cd /projects/seld && git fetch origin` → `fatal: could not read Username`; o mesmo com
  `-c credential.helper='!gh auth git-credential'` funciona. Efeito: depois de troca de conta/compactação o agente não
  achou como entregar e garimpou o histórico. Correção proposta: comando de entrega único no Tars (push pelo `gh` da
  Daneel, PR, squash, falha alta que nomeia o pré-requisito que falta: `npm ci` da worktree, grupo de testes,
  credencial), distribuído pelo `tars sync`; o POP da `daneel` aponta para ele; o `task ship` do consumidor só o chama.
  Contorno no SELD (dívida nomeada): push por `-c credential.helper='!gh auth git-credential'`.
- **HANDOFF-CURSOR (kerr, 04/12/2026, rodada dev.31-rc.4).** `tars handoff check` lê como cursor a primeira seção cujo
  título tem "estado/status/sessão/agora" em qualquer lugar: no Kerr pegou `## ▶️ CURSOR 28/11 — ... (o estado mora nas
  fontes)` (linha 63) e não o cursor do topo (`## ▶️ CURSOR 02/12 noite`, linha 7, com "Próximo passo"), e reprova o
  passo `memory` da adoção. Reprodução: `tars handoff check` na `main` do Kerr. Correção proposta: o cursor é a primeira
  seção que nomeia estado **ou** `CURSOR`, a que vier antes (`topoDoHandoff`, `tools/framework/tars-handoff.mjs`).
- **API-CONTRACT-UNION (seld, 04/12/2026) — corrigido no #132, sem versão.** O gate comparava `type` com `===`; no
  OpenAPI 3.1 o tipo anulável é lista (`["array","null"]`) e todo commit do SELD reprovava com "array,null -> array,null".
  Reprodução: qualquer commit no SELD com a dev.31. Entra na lista da dev.32.
- **API-CONTRACT-STAGE (seld, 04/12/2026) — corrigido neste PR, sem versão.** O `GATE.md` mandava ligar o gate no
  `pre-commit`, mas o trailer `Breaking:` mora na mensagem, que só existe no `commit-msg`: nenhuma quebra intencional
  passava. Reprodução: renomear uma rota no SELD com `Breaking:` na mensagem e o gate no `pre-commit`. Correção: o gate
  vai no `commit-msg`; sem mensagem e com quebra, falha nomeando a ligação errada. Entra na lista da dev.32.
- **SYNC-TEST-LEFTOVER (seld, 04/12/2026).** Depois do #126, quem já tinha um gate com `*.test.mjs` copiado guarda o
  arquivo: o hash do catálogo não muda e o `sync` não recopia. Só atinge quem adotou `docs-adr` antes do #126 (as
  worktrees da rodada). Correção proposta: o `sync` apaga de `.ai/base/` o `*.test.mjs` que o catálogo não copia.

- **repo** — de onde veio (`segtools`, `kipp`, `farmega.v2`, …).
- **data** — quando apareceu (AAAA-MM-DD).
- **reprodução** — o comando que falha e a saída literal. Sem isso o item nasce **`a-confirmar`**
  (não vira dívida infinita: um report sem reprodução não bloqueia release, mas também não
  fecha por decreto).

| # | repo | data | reprodução | estado |
|---|---|---|---|---|
| RG-OPEN-1 | tars (sessão SELD) | 2026-12-04 | commit que toca `.ai/gates/` com `.ai/VERSION` = `0.0.1-dev.31` sem tag: `release-guard` diz "`.ai/VERSION nao subiu`" e manda subir; o agente subiu para dev.32 (Tars #120), desfeito no #121 com `Level-Approved`. O #118 só passou pelo escape `No-Release` | fechado nesta branch: versão sem tag aceita a nota na seção dela; abrir a próxima exige `Level-Approved` (`levels.test.mjs`, 3 casos vermelhos no gate antigo) |

## 🔎 Auditoria 02–04/12 (registrado em 04/12)
- [ ] API-STD-1: linha própria do padrão de rota (`api-standards.md` + gate `api-contract`, dev.31).
- [ ] H1 ssh-agent; aviso do Tars que vira teste; procedência do código portado; `serve_quando`/canal `next`.
- [ ] "Commit/teste/PR no devcontainer, nunca no host" em `principles.md`.
- [ ] Stop hook "trava automática" (adiado pelo dono).
- [ ] Registrar tag v0.0.1-dev.30 e o #121 (Level-Approved) no HANDOFF.
