# BACKLOG — Tars

> **Fonte única.** Uma linha por item; detalhe em **link**, nunca parágrafo na célula. Todo
> pedido vira item **na hora** (mesmo cru); só entra na fila quando **ready**. Ao entregar, o
> item sai daqui e vai para o `CHANGELOG` (fato, um lugar).

## Legenda de maturidade
`a-confirmar` → `nao-refinado` → `ready` → `in-progress` → `blocked` → `fixed`

## Em andamento
- [ ] **BUG (reportado pelo kerr, 08/11): `lint-swallow` roda no checkout do `TARS_PROJECT`, não na worktree do commit.**
  Reprodução: no kerr, `git worktree add .cache/wt-X -b feat/x HEAD`; dentro dela `git add <arquivo>` e `git commit`.
  O gate lê `git diff --cached` com cwd=/projects/kerr (índice vazio ali), cai em "modo prova" e reprova 62
  arquivos alheios. Esperado: o gate usa o `git rev-parse --show-toplevel` do commit (a worktree). Contorno
  temporário (dívida nomeada): commitar pelo `.cache/coordkerr-wt-commit.sh`. Origem do relato: worker SB-169.

| # | item | estado | detalhe |
|---|---|---|---|
| API-STD-1 | **Doutrina de API, de banco e lacunas gerais de standards** (contrib kerr, 02/12/2026) | proposed | `api-standards.md` (com code-as-doc no OpenAPI e idioma §10–11), `data-standards.md` (das PoCs do SELD; particionamento não medido) e §7 de lacunas em `engineering-standards.md`. Falta: gate `api-contract` (snapshot, Spectral, oasdiff, Schemathesis); alinhar a tabela de idioma do boot (commit e comentário em inglês, decisão do dono 20–21/11 e 02/12); ADRs dos consumidores apontarem para cá; CHANGELOG na release |
| POST-COMMIT-PUSH | **O hook `post-commit` que o §9 de `segredos-e-identidade` cita como gate não existe no catálogo** | nao-refinado | reportado pelo ai-asset-studio (02/12/2026). Reprodução: `ls .githooks` em ai-asset-studio, nutrelu e kerr → só `commit-msg`, `pre-commit`, `prepare-commit-msg`. O §9 diz "Gate: Hook `post-commit` (só ator agente)". Contorno no ai-asset-studio (`fcd3f8f`): `.githooks/post-commit` chama `tools/daneel-push.sh` (POP da skill `daneel`). Proposta: o catálogo entrega esse par e o `tars doctor` reprova commit local sem push |
| AVISO-SALTO | **Modelo do aviso: nota de salto** | nao-refinado | mudança no próprio self-update (ex.: token opcional da dev.27) só vale depois de instalada; o aviso precisa de um campo "só neste salto" |
| GH-ACTIONS-BILLING | **Cobrança de Actions da HuldLabs travada** | blocked | reportado pelo coord Tomo (14/10): o CI do HuldLabs/tomo#24 não inicia. Ação do dono (billing da org); a próxima Release do Tars depende do mesmo Actions |
| GITLEAKS-FP | **Allowlist do gitleaks para `.ai/governance/licoes-plataforma.md:12`** | ready | varredura do histórico inteiro (319 commits, 14/10): 1 achado `private-key`, falso positivo (texto da lição cita o cabeçalho `BEGIN OPENSSH PRIVATE KEY`) |
| WT-CLEAN | **Limpar worktrees antigas** (`rel19` e 12 com alteração: a3, a4, daneel, g2, g3, hook-main, hookexec, k0, licoes, novo-repo, rel2, rel3) | ready | conferir cada uma antes de apagar |
| ADOPT-GHCR | **Secret GHCR por repo no `tars adopt`** | nao-refinado | herdado do coord anterior (14/10) |
| IMG-TRIXIE | **Imagem em trixie** | nao-refinado | herdado do coord anterior (14/10) |
| INIT-SKILL | **Skill única de adoção e atualização do Tars, ponto central da implementação** (pedido do dono, 27/11); `init`, `adopt` e `sync --upgrade` a exigem | nao-refinado | ver §INIT-SKILL abaixo |

### INIT-SKILL — a skill de adoção e atualização, ponto central (dono, 27/11)

Pedido do dono, ampliado em 27/11: a skill de adoção e de atualização do Tars vale tanto para projeto novo quanto
para projeto que já existe. Ela é o **ponto central da implementação** e reúne tudo o que é necessário: todo o
conhecimento, os passos, as etapas e os contextos. A skill é uma só e tem três entradas:
- **Repo novo:** `init` e o nascimento pelo `novo-repo.md`.
- **Repo existente:** `adopt`.
- **Atualização:** `self-update`, `sync --upgrade`, `upgrade-notes` e o `catalog` do que é novo.

Cada entrada tem as etapas na ordem, o contexto de cada decisão (o que ler, o que medir no repo e como decidir entre
adotar, adaptar e recusar), a prova de cada passo e o que fazer quando algo dá errado. Hoje esse conteúdo está
espalhado em `docs/adocao.md`, `docs/avaliar-catalogo.md`, `governance/novo-repo.md`, `governance/release.md`,
`governance/versionamento-de-extracao.md`, no README (manifesto, memória, doctor, verify) e nas fichas `GATE.md`.
Esses arquivos passam a apontar para a skill (SSOT) ou a ser apontados por ela, nunca duplicados.

Pedido do dono: o processo de init exige a leitura e o uso de uma skill de init, que contempla tudo, para que nada
seja esquecido. A origem é a adoção no GETT, em 27/11. O agente rodou `init`, `catalog`, `sync`, `baseline` e
`adopt`, e todos saíram com código 0. Mesmo assim, a adoção terminou sem decidir o contrato, a memória, as doutrinas
próprias, os parâmetros dos gates nem o motivo de `[secrets]` e `[gates].local` vazios. O dono percebeu.

**Origem:** o roteiro está espalhado entre `docs/adocao.md` §2–§3 e `docs/avaliar-catalogo.md`. Os comandos só
cobram o que cada um enxerga. Nada obriga a ler o roteiro inteiro, e nada reprova a adoção pela metade.

**Pronto quando:**
1. **Skill nova `tars-adopt`** (ou `init`) no catálogo. É a fonte única do roteiro: os docs apontam para ela e não
   repetem o texto. Ela leva um checklist com a saída que prova cada passo:
   - manifesto;
   - avaliação de **todas** as áreas do catálogo: gates, skills, guards, governance, rules, memory e contracts;
   - parâmetros de cada gate adotado (`[gates.params.*]`, por exemplo `lesson`, `allow`, `modo`);
   - vocabulário da memória (`tags.toml`, `failure-modes.toml`, `friction-taxonomy.toml`), conferido com
     `tars memory tags --check`;
   - doutrinas próprias (`[[doctrine]]`), tiradas das regras escritas no repo (contrato, docs);
   - gates locais;
   - segredos e identidade, ou o motivo de não ter;
   - hooks alheios (`--adopt`);
   - linha de base;
   - boot (`rules`, `.ai/context-digest.txt`);
   - gates de agente;
   - memória e o par `BACKLOG`/`HANDOFF`;
   - contrato do binário quando o repo é produto (ADR-0002);
   - fonte de versão e CHANGELOG para a primeira versão (`release.md`);
   - registro no huldlabs (`novo-repo.md`).
2. **O `tars init` e o `tars adopt` exigem a skill.** Os dois a declaram no manifesto e o `sync` a copia. O `adopt`
   só sai OK quando cada passo do checklist está decidido: adotado, recusado com motivo (`catalogo-decisoes.json`)
   ou aviso mantido com motivo escrito. Hoje o `adopt` dá OK com aviso sem motivo.
3. **Toda decisão fica registrada.** O `catalogo-decisoes.json` aceita também `memory/*`, `contracts/*`, `rules/*`,
   `secrets` e `gates-local`, e o `catalog` cobra cada uma.
4. **A mesma skill vale na atualização.** Ela roda em todo `sync --upgrade`, como manda `avaliar-catalogo.md`
   §"Em toda atualização".
5. **Prova:** um teste adota um repo de exemplo pela metade (sem decidir os contratos) e o `adopt` reprova, nomeando
   o passo que falta.

**Vizinho (R1):** o roteador de leitura e skills obrigatórias, pedido pelo Tomo em 13/11 (§Reportados 13/11), com
pesquisa em `tomo/docs/PESQUISA-ROTEADOR-SKILLS.md`. O roteador obriga a ler a skill da área antes de editar; a
INIT-SKILL é a primeira rota dele, a da adoção. Desenhar os dois juntos, para não nascerem dois mecanismos.

### INIT-SKILL, insumo do SELD (03/12/2026, nao-refinado)

Falhas medidas na adoção do SELD, em três tentativas (`17afc5a`, HuldLabs/seld#79, HuldLabs/seld#80), e o que cada uma pede:

| Falha | Por que passou | O que pede |
|---|---|---|
| Adoção declarada com hooks desligados (11/10 a 03/12) | nada liga a afirmação à prova | `tars adopt --prove` grava um recibo (passo, comando, exit, hash do manifesto); `check` reprova recibo velho ou ausente |
| Item decidido sem ler a ficha inteira | `catalogo-decisoes.json` aceita qualquer texto e o adotado não exige motivo | decisão com `porque`, `evidencia` (arquivo do repo) e o hash da ficha; ficha mudou, a decisão volta a pendente |
| Recusa errada (`segtools-content`) e adoção errada (skills da loja Fabber) | ficha sem aplicabilidade | `serve_quando` e `nao_serve_quando` no frontmatter, e nome sem produto em skill genérica |
| Checkout além da tag com a mesma versão | versão sozinha no lock | lock com origem e commit; canal `next` explícito, para adotar antes da release sem o `check` reprovar |
| `rules`, `memory` e `contracts` sem avaliação | `AREAS` do catalog tem 4 de 7 | já pedido (CATALOG-AREAS) |
| Matriz que só espelhava a árvore | o gate passa com qualquer matriz | `adopt` exige doc de taxonomia e caso negativo por família; família de raiz inteira avisa |
| Régua de outro repo usada neste | a definição de módulo não tem dono por repo | modelo `TAXONOMY.tpl.md` obrigatório e citado no boot |
| `.cache/` fora do `.gitignore` | `adopt` não olha | item novo do `adopt` |
| Aviso tratado como decidido | `adopt` sai 0 com aviso sem motivo | aviso sem motivo escrito reprova |
| Comando inexistente no roteiro (`memory tags --check`) | doc sem teste | teste que roda todo comando citado nos docs |
| Como operar o Tars e o devcontainer | `adocao.md` fala de instalar; não diz container, usuário, identidade nem worktree | bloco `[runtime]` no manifesto (container, usuário, caminho, identidade, push); o digest o imprime e um guard nega fora dele |
| Boot longo e igual para tudo | 19,7 KB de `rules` em toda sessão; roteiro não entra | roteador por área (`PESQUISA-ROTEADOR-SKILLS.md` do tomo): núcleo curto mais leitura exigida por caminho, com hook que nega a edição sem leitura |
| Digest não diz o estado da adoção | só branch e BACKLOG | digest com versão, recibo, pendentes e avisos |

Vizinhos ainda fora da main: `wip/2026-11-13` (HuldLabs/tars#93, B1, B3, B5, B10) repete parte; `boot-git-method` cobre o push;
HuldLabs/tars#92 traz padrões de API e dados sem gate. Os três conflitam ou esperam o dono.

## Mudança de doutrina pedida pelo dono (20/11)

- [ ] **Idioma do sistema: tudo em inglês** (dono, 20/11/2026, vale para todos os projetos). Código, rotas de API,
  docstrings, comentários de código, nomes de função, variável, arquivo, tabela, branch, **mensagem de commit** e
  texto de log/erro técnico: **inglês**. Português só no que o usuário lê (texto de tela, rotas e slugs públicos
  voltados ao usuário) e nas traduções (i18n). **Documentação** (ADR, BACKLOG, HANDOFF, pesquisa, docs) **continua em
  português**, e a resposta ao dono também. Muda: `.ai/rules/principles.md` §"Idioma: identificador em inglês,
  texto em português" (a tabela põe comentário de código e mensagem de commit na coluna do português); o adaptador
  que gera o boot dos consumidores; e conferir se os gates de `commit-msg` exigem campos em português (`origem`,
  `hipoteses`) e passam a aceitar os equivalentes em inglês. Pronto = doutrina emendada, `tars sync` levando a
  regra, consumidores avisados no CHANGELOG.
| LEDGER-EN | **Schema do incident-ledger em inglês** | nao-refinado | as chaves (`classe`, `destino`, `contorno`, `fonte`, `ambiente`…) estão em português, contra a regra do dono de identificador em inglês (20/11); migrar com leitura das duas formas por um ciclo. Mesmo caso: as chaves do bloco `Lesson:` exigido pelo gate de commit (`erro`, `porque`, `causa raiz`, `origem`, `hipoteses`, `correcao`, `propagacao`) e o texto dele, que vai para o histórico e por isso é inglês. Pedido do nutrelu (21/11), que adicionou `contorno` no padrão atual |
| DECISIONS-EN | **Chaves de `.ai/catalogo-decisoes.json` em inglês** (`porque`, `evidencia`, `ficha`) | ready | 03/12: o bloco de commit já reprova português; faltam as decisões e o ledger (LEDGER-EN). Reprovar com a troca, sem ler as duas formas |
| CODE-EN | **Comentários, docstrings e mensagens do código em inglês** | ready | 03/12, dono: traduzir o motor, gates e guards; prova = código sem comentário igual e suíte verde |
| DOC-GATES | **Gates da doutrina de documentação** | nao-refinado | (a) ADR `aceito` sem seção `## Confirmação` reprova; (b) código de produto que importa `docs/engineering/spikes/` reprova; (c) `tars doctor` aceita `docs/engineering/adr/` além de `docs/adr/`. Origem: `onde-mora-a-documentacao.md` (nutrelu, 21/11) |

## Metodologias do ecossistema (pedido do dono, 14/10)

A doutrina `release` (`.ai/governance/release.md`) é a primeira. Faltam, no mesmo formato (papéis, passo a passo, quando falha, quem cobra), cada uma um item da fila:
- **Rollback**: voltar uma versão publicada (binário, imagem, lock do consumidor) e um deploy; quando se faz rollback e quando se publica a correção para frente; prova de que voltou.
- **Deploy**: do artefato publicado ao ambiente (homelab: receitas pyinfra, produção só com ordem do dono, `TARS_PROD_ORDER`), promoção entre ambientes, verificação pós-deploy.
- **Hotfix**: correção urgente sobre uma versão publicada (branch, versão, Release e aviso).
- **Incidente em produção**: detectar, conter, comunicar, corrigir e registrar no ledger (liga com `incidente-vira-prevencao.md`).
- **Atualização de dependências**: bump de peças do ecossistema (Tars na base do Endurance) e de terceiros, com cadência e gate.
- **`tars release prepare`** (Endurance, 14/10): montar o PR final pelo modelo `templates/PR-RELEASE.tpl.md`, subindo a fonte da versão, abrindo a seção do CHANGELOG e listando os bugs reportados.
- **Gate de nível da versão**: o `release-guard` reprova commit que muda a versão para fora de `dev.N+1` (sai de `-dev`, sobe patch/minor/major) sem o trailer `Nivel-Aprovado: <data> <onde o dono confirmou>` — a regra de `release.md` §Quem decide o nível vira cobrança.
- **Descontinuar**: tirar de uso uma versão, feature ou peça sem quebrar o consumidor.
- **Procedência do código portado (proposta, aguarda o dono; kerr 08/11)**: a R1 porta lógica e trechos de outros
  projetos e bibliotecas, e a falha da origem vem junto, invisível ao `npm audit`/Dependabot (casam versão de pacote,
  não trecho copiado). Manifesto por repo (origem: repo, commit, arquivo → destino) + checagem periódica dos avisos e
  correções da origem para reaplicar. Fonte: SELD ADR-0002 §7.4.
- **Aviso vira teste (proposta, aguarda o dono; kerr 08/11)**: com LLM o atacante transforma CVE em teste contra
  qualquer código em minutos. Na defesa: cada aviso novo das dependências e da origem das peças portadas vira teste
  automático gerado por LLM e rodado no gate contra as superfícies do consumidor. Motor: o **segtools** (testes de
  segurança em clientes autorizados; aperfeiçoar, não criar), com a skill `security-testing`.
  Fonte: SELD ADR-0002 §7.4.

## Bugs reportados por consumidores

### Reportados 03/12 (seld)

### Reportados 27/11 (kerr)
- **[BUG] guarda de produção barra o compose de dev local e até um `grep` do texto** — repo: `kerr` (e `seld`);
  data: 27/11/2026. Reprodução: (1) `cd ~/projects/seld && docker compose -f deploy/dev/compose.yaml up -d --build`
  → `block-destructive-commands.sh` e o hook 5 barram com "muda producao", embora o alvo seja o container local
  `seld-auth-dev`; (2) um comando só de leitura que contém o texto `docker compose up/down` dentro de um `grep`
  também é barrado. Esperado: compose cujo `-f` aponta para `deploy/dev/`, `*.dev.yaml` ou projeto `*-dev` passa
  sem ordem (dev local não é produção); o casamento olha o comando executado, não texto dentro de argumento de
  `grep`/`echo`. Obtido: todo `compose up` exige `TARS_PROD_ORDER`, o que força pedir ordem ao dono para dev local
  (o dono reclamou em 27/11: "não é mudança em produção! estamos em dev local!"). Contorno: `TARS_PROD_ORDER` na
  linha, com a ordem do dono. Correção: lista de alvos de dev no guarda, com teste que libera `deploy/dev/` e
  continua barrando o compose de produção.
- **[BUG] `block-secret-dump` barra arquivo de template sem valor** — repo: `kerr`; data: 27/11/2026. Reprodução:
  `mv x.env x.tpl` ou um `.sh` cujo heredoc contém `--env-file` de um arquivo só com a referência `op://…` é barrado
  como "imprime o valor de um arquivo de segredo", e o `mv` nem acontece. Esperado: barrar só leitura/impressão do
  conteúdo (`cat`, `less`, `head`), não `mv` nem a passagem de `--env-file` ao `op run`. Contorno: escrever os
  arquivos pela ferramenta Write.

### Reportados 27/11 (gett)

### Reportados 25/11 (hullb)

### Reportados 26/11 (hullb)

### Reportados 13/11 (tomo)
- **[BUG] `sessionstart-context-digest.sh` roda `python3 -c`** — repo: `tomo`; data: 13/11/2026; reprodução:
  `grep -n python3 .ai/base/guards/sessionstart-context-digest.sh` → linha 30 (`MEM_LINES="$(python3 -c '`), contra a
  regra "Python sempre por `uv`" do boot. Fazer: `command -v uv` + `uv run --no-project --quiet python`, e a revisão
  do diff do catálogo procura `python3 `.
  Corrigido no tomo em `3b13cf2` (também `lib-json.sh`, com `test/hooks-python-uv.test.mjs`): portar no PR.
- **[BUG] `validate-commit.mjs` estoura com TypeError quando o Incident não tem `porque:`** — repo: `tomo`; data:
  13/11/2026; reprodução: commit `fix` com bloco Incident usando `sintoma:` em vez de `erro:`/`porque:` →
  `TypeError: undefined is not an object (evaluating 's.toLowerCase')` em `norm` (linha 85), chamado por
  `requireTrailer` (144). Esperado: mensagem nomeando os campos que faltam. Fazer: `norm(s ?? '')` ou checar
  `b['porque']` antes de comparar.
- **[FEATURE] roteador de leitura e skills obrigatórias** — repo: `tomo`; data: 13/11/2026; pedido do dono: skill
  mestra que diz, por área do sistema, o que ler e qual skill usar, com prova. Pesquisa: `tomo/docs/PESQUISA-ROTEADOR-SKILLS.md`
  (tabela `.ai/routes.toml`, digest lista as rotas, `PreToolUse` Edit/Write confere no transcript e nega, falha
  fechada; PoC de 2 casos antes de generalizar).
### Reportados 13/11 (Tomo, adoção da dev.30)
Detalhe com prova e arquivo:linha em `HuldLabs/tomo` `docs/ADOCAO-TARS.md` (tabela de bugs).
- **[BUG] B2** `git/tag-semver` aponta para `git.md:18-26` (seção Integração); o `doctor` dá OK em vez de DRIFT.
- **[BUG] B4** guards sem descrição em `docs/catalogo.md` (está na linha 2 de cada `.sh`).
- **[BUG] B5** `adopt`/`check` mandam `tars sync` com lock ≠ motor; deveria sugerir `tars sync --upgrade`.
- **[BUG] B6** `self-update` troca o binário dentro da pasta do mise; um `mise install` desfaz calado.
- **[BUG] B7** push após cada commit (`git.md:22`) sem parâmetro para fluxo de PR diário.
- **[BUG] B8** `doctor` lista doutrinas `segtools/*`/`org/*` como PROJETO em todo consumidor.
- **[BUG] B9** HANDOFF do Tars diz Tomo na dev.27; o lock dizia dev.25 (agora dev.30).
- **[GAP] B10** sem gate de testes afetados nem template de CI que chame os gates.

### Reportados 08/11 (kerr)
- **[GUARD] comando longo em primeiro plano** — repo: `kerr`; data: 08/11/2026; reprodução: a regra
  "comando >~10 s vai para segundo plano" (CLAUDE.md, memória do agente) foi descumprida 6 vezes numa
  sessão (commit pela worktree com gates, `npm audit`, `bun add`, `uv lock`, `pytest`, `next build`), e o
  dono teve de cobrar de novo. Fazer: guard `PreToolUse` (Bash) que barra em primeiro plano os padrões
  sabidamente longos (`gates.sh`, `*wt-commit*.sh`, `pytest`, `next build`, `bun|npm (install|add|audit)`,
  `uv (lock|sync)`, `docker build`) quando a chamada não traz `run_in_background`; mensagem nomeia a regra.
- **[BUG] `.venv` compartilhado com worktree vira de versão no gate** — repo: `kerr`; data: 08/11/2026;
  reprodução: worktree de commit liga `.venv` do checkout; o `uv.lock` da worktree difere do instalado;
  `tests/test_mcp_smoke.py` roda `uv run --with "mcp[cli]"`, que sincroniza o `.venv` de todos durante o
  gate → vermelho NOVO falso (3x) e o ambiente do checkout rebaixado (certifi/otel). Fazer: o gate roda com
  `UV_NO_SYNC=1` (ou `--no-sync`) e falha alto se o `.venv` não bate com o lock da árvore commitada.
- [ ] **no-foreign-runtime barra prosa antiga em arquivo tocado** (segtools/kerr, 28/11/2026). Reprodução: editar qualquer linha de `.ai/skills/security-testing/CHANGELOG.md` e commitar; o gate aponta a palavra `php` da 12ª rodada (nome do alvo auditado) e o `uv run pytest` de exemplo em `modules/ci-gates.md`, que já estavam na main. Contorno temporário: marcadores `tars:runtime-ok` nas três linhas (dívida nomeada). Correção esperada: o gate ignorar prosa e blocos de exemplo em `.md` de skill, ou olhar só as linhas do diff.
### Reportado pelo Kerr (03/12/2026)
- **[BUG] `gate_on_index` roda a suíte com `GIT_DIR`/`GIT_INDEX_FILE` do hook** (Kerr, kerr#35, 03/12). Reprodução: um
  teste que faz `git init/add/commit/update-ref` num `tmp_path` passa fora do hook; dentro do pre-commit, o git usa o
  `GIT_DIR` herdado e o teste commita na branch real, troca o índice, move `refs/remotes/origin/main` e grava
  `core.bare=true` na config comum (todos os worktrees param). Contorno local (dívida nomeada):
  `monkeypatch.delenv("GIT_*")` no teste (`kerr tests/test_poc_load_markdown.py`). Correção: o próprio gate limpa
  `GIT_DIR`, `GIT_INDEX_FILE`, `GIT_WORK_TREE`, `GIT_OBJECT_DIRECTORY` e `GIT_COMMON_DIR` antes de chamar a suíte.

### Fila da dev.23 (14/10)
- **[BUG] CHANGELOG com data no título engole seções** (Endurance): `## 0.0.1-dev.2 — 13/10/2026` não é reconhecido como cabeçalho, e o `release-notes` junta a dev.2 e a dev.1 dentro da dev.3, sem avisar (fere a R4). Fazer: aceitar sufixo após a versão **e** falhar alto se uma linha `## ` não for parseável.
- **`release-notes` para imagem/artefato OCI** (Endurance): a verificação diz "binário provado na sua libc" (o endurance troca com `sed`, frágil) e o `--image` diz "binário em /<bin>", que não serve para imagem base. Fazer: `--kind bin|image` (ou `--verify`/`--image-note`) com o texto de cada caso.
- **`tars self-update`**: baixa a Release, confere o sha256, troca o binário e roda o `sync --upgrade`. Atualizar vira um comando, sem `gh` e sem compilar (o Tomo mandou compilar).
- **Teste de upgrade real** no CI: instalar a versão N-1, rodar `sync --upgrade` para N e conferir que os arquivos mudaram. Os bugs da dev.20/21 passaram porque nenhum teste cobria isso.
- **DRIFT `org/*` no consumidor**: as 5 doutrinas `org/*` dependem do catálogo do huldlabs, que não chega ao binário (o Kipp contornou com symlink). Fazer: embutir no catálogo ou marcar como de outro escopo.

Regra do dono (11/10, `.ai/rules/principles.md`): bug do Tars reportado por um consumidor
**entra na próxima release** e o `CHANGELOG` **lista os reportados que fechou**. O consumidor
**reporta aqui** com **repo, data e reprodução** — três campos, nesta ordem. Contorno local só
é temporário e fica registrado como dívida nomeada no consumidor.

- **repo** — de onde veio (`segtools`, `kipp`, `farmega.v2`, …).
- **data** — quando apareceu (AAAA-MM-DD).
- **reprodução** — o comando que falha e a saída literal. Sem isso o item nasce **`a-confirmar`**
  (não vira dívida infinita: um report sem reprodução não bloqueia release, mas também não
  fecha por decreto).

| # | repo | data | reprodução | estado |
|---|---|---|---|---|
| TARS-BUG-29 | Kerr (coord) | 2026-11-04 | **lacuna (método)**  Nada no pré-compactação nem no fechamento prova que o que o dono pediu e o que o agente concluiu saiu da conversa para o repo: o `precompact-persist-state` só barra HANDOFF/BACKLOG/DELIVERED sem commit. No Kerr (03–04/11) o agente deu a pesquisa de modelos como perdida três vezes; estava no repo. Proposta: guard/skill que, antes de compactar e ao fechar o dia, extrai as mensagens do dono da transcrição (`~/.claude/projects/<proj>/<sessão>.jsonl`) e aponta as respostas do agente com números medidos ausentes de bench/docs/BACKLOG/HANDOFF. Protótipo local, temporário (dívida nomeada): `kerr/tools/coord/session_audit.py` (931 mensagens, 2 respostas fora do repo). |
| TARS-BUG-31 | kerr-crawler (coord Kuant) | 2026-11-07 | **`tars secrets exec` e o `git-credential` só respondem numa pasta com `.ai/tars.toml`, e não procuram nas pastas acima.** Reprodução (devcontainer do kerr-crawler): `cd /workspace/.cache/x && tars secrets exec -- true` → `tars secrets: [secrets] source e' OBRIGATORIO (use automation \| owner; nao ha' fallback entre as fontes)`. O mesmo vale para o helper `!tars secrets git-credential` de `/etc/gitconfig` quando o git roda fora do repo, por exemplo um `cargo fetch` de dependência git privada (o cargo busca em `~/.cargo/git`): `fatal: could not read Username`. A mensagem não diz de que pasta o tars leu nem qual arquivo faltou (fere a R4). Proposta: (1) subir até o `.git` mais próximo procurando `.ai/tars.toml`; (2) uma fonte de máquina (`key_scope = "machine"` já existe) para o helper fora de repo; (3) a mensagem nomear a pasta e o arquivo procurados. Contorno local, temporário (dívida nomeada): `kerr-crawler/tools/coord/kuant-fetch.sh` roda o exec na raiz do repo e passa o token por `GIT_CONFIG_*` só no ambiente do processo.  **Caso 2 (maromba, 2026-11-20):** clone de OUTRO repo do ecossistema em `.cache/contrib/<repo>` (para PR upstream). O tars acha o `.ai/tars.toml` DO CLONE (Endurance e Tars têm um, sem `[secrets]`) e falha com a mesma mensagem; o do projeto (`key_scope = "machine"`) nunca é lido. Reprodução: `cd /workspace/.cache/contrib/endurance && git push` com o helper de `/etc/gitconfig`. Consequência para a proposta: (1) sozinha NÃO resolve (o `.git` mais próximo é o do clone); precisa de (2), ou de (1) pulando manifesto sem `[secrets]` até achar um com. Contorno local: `GH_TOKEN="$GITHUB_PAT_DANEEL"` + `credential.helper=!gh auth git-credential`, num script dentro de `tars secrets exec` na raiz. | aberto |
| TARS-BUG-1 | segtools | 2026-10-11 | `node tools/framework/tars-doctrines.mjs` acusa PHANTOM em `fail/erro-nao-se-engole`: a prova escreve o fixture em `/tmp`, mas o gate lê os arquivos **staged** — então a prova nunca dispara e a doutrina passa por PHANTOM | a-confirmar (prova não exercita o gate; fatia irmã) |
| TARS-BUG-6 | seo-brain (coord) | 2026-10-14 | `tars self-update` para a dev.26 troca o binário e termina com "binário trocado, mas o sync --upgrade falhou — rode-o e confira"; o `sync --upgrade` manual em seguida passa ("nada mudou, 28 itens"). Erro interno não guardado | não reproduz na dev.27 (seo-brain, 14/10: sync "nada mudou, 28 itens"); causa não confirmada — a mensagem genérica do self-update segue escondendo o motivo (R4) |
| TEST-FLAKY-1 | coord Tars | 2026-11-01 | a confirmar: `tars-embedded.test.mjs` (doctor do binario, `PHANTOM 0`) falhou 2 vezes em ~7 rodadas da suite inteira e nao reproduziu em 4 rodadas nem em 8 doctor sob carga. Hipotese nao testada: prova da doutrina estoura os 20 s do `spawnSync` com a suite em paralelo. O teste agora imprime a saida do doctor na falha. |
| E8-STACK-DEVCONTAINER | Endurance, Kerr, SEO Brain e Homelab | 2026-11-02 | pedido de funcionalidade: o `tars doctor` confere marcadores de stack contra as features do `.devcontainer/devcontainer.json` (D9 do Endurance). Exemplos: `Cargo.toml` sem a feature `rust`; `rust-toolchain.toml` sem `clippy` com gate de clippy; `package.json` com `playwright` sem a feature ou com versao diferente do lock; `pyproject.toml` sem `python-uv`; `composer.json` sem `php`. Proposta: tabela marcador -> feature no catalogo, com parametro por projeto. Aguarda ordem do dono. |
| H1-SSH-AGENT | Homelab (via Endurance) | 2026-11-02 | pedido de funcionalidade: `tars identity ssh-agent` (ou extensao do `sign-setup --from-cache`) sobe ou reaproveita um ssh-agent com a chave de `[identity].key_cache` e um `known_hosts` declarado, para pyinfra/ssh/rsync alcancarem NUC, lin e ryzentu de dentro do devcontainer. Hoje o homelab usa `op read | ssh-add -` num agente descartavel (`converge-host.sh`) e da' "Host key verification failed". Requisito do Homelab (02/11): a chave de acesso SSH e' separada da de assinatura (`op://secrets/daneel-bot/homelab/auth-ssh-key-private`), com campo proprio em `[identity]`. Aguarda ordem do dono. |
| TARS-BUG-33 | Kerr (coord) | 2026-12-02 | O texto de boot gerado (CLAUDE.md/AGENTS.md do consumidor) cita `.ai/governance/onde-mora-o-conhecimento.md` e outros 6 caminhos `.ai/...` que no consumidor só existem em `.ai/base/...`. Reprodução (kerr, worktree de origin/main): `ls .ai/governance/onde-mora-o-conhecimento.md` → `No such file or directory`; `ls .ai/base/governance/onde-mora-o-conhecimento.md` → existe. O arquivo existe no Tars (main@7b01098e; `git log --all --diff-filter=D` vazio: nunca foi apagado nem renomeado) e o `tars sync` o entrega em `.ai/base/governance/`. Caminhos afetados no CLAUDE.md do kerr: `governance/{onde-mora-o-conhecimento,incidente-vira-prevencao,estado-exige-datadir,versionamento-de-extracao,perdas-por-alvo}.md`, `gates/prod-guard/GATE.md`, `skills/root-cause-debugging/`. Fazer: o adaptador reescreve o prefixo `.ai/` para `.ai/base/` no boot do consumidor (ou o texto fonte usa um token de prefixo) e um teste reprova caminho citado no boot gerado que não exista no consumidor | aberto |
| TARS-BUG-34 | hullb | 2026-11-27 | **TARS-RED-1 não reconhece teste inline de Rust.** `validate-commit.mjs` (`TEST_RE`/`TEST_FILE_RE`, l. 40-42) só aceita arquivo de teste por nome; em Rust o teste mora no mesmo arquivo (`#[cfg(test)] mod tests`), então todo `fix` de crate Rust exige `No-Test`, mesmo quando o commit acrescenta o teste. Reprodução: no hullb, `git commit` de um `🐛 fix(...)` tocando só `worker/src/still_image.rs` com um `#[test]` novo → "fix/bug/hotfix sem TESTE no commit (TARS-RED-1)"; contorno usado: `No-Test:` citando o teste inline (`a45c21b`). Proposta: arquivo `.rs` cujo diff staged acrescenta `#[test]` ou `#[tokio::test]` conta como teste, assim como `tests/` de crate, que já conta. Dívida nomeada no hullb até a release. | aberto |

## Pendências da auditoria de 48 h (03/12/2026)

- [ ] **Doutrina de API e de banco** (`api-standards.md`, `data-standards.md`, §7 normas gerais) — pedido do dono; commit feito na branch `contrib/kerr/api-and-standards-gaps` mas **sem PR**. Importa porque os ADRs dos projetos repetem as regras que deveriam morar aqui. Falta: abrir o PR e retirar a duplicação nos ADRs. (auditoria 48 h, 02/12 19:49–19:58)
- [ ] **Conflito de idioma** — a tabela do `CLAUDE.md` do Tars manda comentário/commit em português, mas decisões de código pedem inglês. Importa porque duas regras divergentes coexistem. Falta: resolver (ver `API-STD-1` no BACKLOG). (auditoria 48 h, 02/12 19:58)
- [ ] **Regras `(select fn())` para RLS e índice parcial para soft-delete** — aceitas nas PoCs (huldlabs `908b8a2`, Tars `d7a4edf`) mas não subiram ao `data-standards.md`. Importa porque regra de banco precisa morar num lugar só. Falta: adicionar ao `data-standards.md`. (auditoria 48 h, 02/12 20:47)
- [ ] **Skill `mapa-produto` genérica e mapas SELD/Trantt** — Tars#80 tem a skill; os mapas de SELD e Trantt não têm item. Importa para o mapa de produto do ecossistema. Falta: mapas de SELD e Trantt. (auditoria 48 h, 02/12 17:02–17:10)
