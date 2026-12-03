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
| END-SYNC-1 | **`tars sync` liga hooks indevidos no `PreToolUse` do Bash** | fixed | corrigido na dev.26; conferido na dev.27 por seo-brain e Tomo (PreToolUse do Bash só com block-destructive-commands e block-secret-dump) |
| END-SYNC-2 | **`tars sync` não apaga guards removidos de `.ai/base`** | fixed (dev.19, fa4a693; conferido 14/10: teste "sync e' SIMETRICO") | o guard sai da fonte e fica vivo no consumidor; reportado pelo coord Endurance (14/10) |
| END-SYNC-3 | **`.githooks` só é gerado se a pasta existir — e o `init` não avisa** | fixed (dev.19, db15075; conferido 14/10: "declarar gate de hook git BASTA" e "init AVISA") | consumidor novo fica sem hook e não sabe; reportado pelo coord Endurance (14/10) |
| END-CLI-1 | **`tars identity` não existe** — bloqueia a v0.1.0 do Endurance | fixed | `tars identity` existe desde a dev.19 (show/verify/provision/revoke/sign-setup); item vencido, conferido em 14/10 |
| COMMIT-MSG-NO-INCIDENT | **`commit-msg` oferece o escape `No-Incident:` e o recusa sempre** | fixed (branch `contrib/nutrelu/commit-msg-no-incident`) | reportado pelo nutrelu (21/11/2026). Reprodução: `🐛 fix(x): wording` com corpo `No-Incident: wording review, no behavior change.` + `No-Test: ...` → `validate-commit.mjs --validate` sai 1 com "exige o Incident em 4 campos", embora o GATE.md e a própria mensagem aceitem `No-Incident: <motivo>`. Causa: o ramo `kind === 'incident'` nunca lia `temNo`. Correção: sai cedo com `No-Incident` válido e sem bloco; teste em `tools/framework/tars-gates.test.mjs` |
| SYNC-PRE-TOOL | **`tars sync` sobrescreve `hooks.PreToolUse` e derruba hook posto à mão** | fixed (dev.28) | achado 14/10 ao rodar o sync do próprio catálogo: o `prod-guard` está no PreToolUse do `.claude/settings.json` (não é `[tars].guards`), e o sync reescreve o evento só com os guards declarados — o hook do gate some calado. Não é desta fatia (pré-existente no HEAD); reprodução: `tars sync --tars . --project .` → `git diff .claude/settings.json` mostra o prod-guard removido. Correção provável: preservar entradas de PreToolUse cujo comando o sync não gerencia (posse por `OWNED`/caminho). |
| TEST-MUTA-REPO | **A suíte completa (`vitest run`) reescreve o `.claude/settings.json` do próprio repo** | fixed (dev.28) | achado 14/10 no ensaio da dev.27: depois do `vitest run` o PreToolUse perde o `prod-guard` (mesma causa do SYNC-PRE-TOOL); teste não pode mexer na árvore real |
| TARS-SELF-1 | **`tars sync --upgrade` do binário, no repo do Tars, não detecta o modo `self`** | fixed (dev.28) | achado 14/10 ao fazer o Tars receber a dev.27 primeiro: criou `.ai/base/` e `.ai/tars.lock`, tratou o repo como consumidor e tirou o `prod-guard` do PreToolUse (revertido à mão). Enquanto não corrigir, o passo "o repo primeiro" de `release.md` §6 é **só o `self-update`** no Tars |
| BOOT-GIT-METHOD | **O boot não traz o método do git e a matriz lê "push em produção: pergunta"** | fixed (branch `contrib/ai-asset-studio/boot-git-method`) | reportado pelo ai-asset-studio (02/12/2026). Reprodução: o `CLAUDE.md` gerado só cita push na matriz ("push em produção") e no `prod-guard` (`git push --force`); `git.md` e `segredos-e-identidade` §9 (push na hora, como Daneel) não entram no boot. O agente tratou push como ação que pede ordem e acumulou 448 commits locais por três dias. Correção: seção "Git" em `.ai/rules/principles.md` e a matriz passa a dizer "deploy em produção, force-push" |
| POST-COMMIT-PUSH | **O hook `post-commit` que o §9 de `segredos-e-identidade` cita como gate não existe no catálogo** | nao-refinado | reportado pelo ai-asset-studio (02/12/2026). Reprodução: `ls .githooks` em ai-asset-studio, nutrelu e kerr → só `commit-msg`, `pre-commit`, `prepare-commit-msg`. O §9 diz "Gate: Hook `post-commit` (só ator agente)". Contorno no ai-asset-studio (`fcd3f8f`): `.githooks/post-commit` chama `tools/daneel-push.sh` (POP da skill `daneel`). Proposta: o catálogo entrega esse par e o `tars doctor` reprova commit local sem push |
| AVISO-SALTO | **Modelo do aviso: nota de salto** | nao-refinado | mudança no próprio self-update (ex.: token opcional da dev.27) só vale depois de instalada; o aviso precisa de um campo "só neste salto" |
| SEG-SELF | **segtools é tratado como o próprio catálogo no wiring** | fixed (dev.28) | o hook do consumidor aponta sempre para `.ai/base/guards/`; o coord SegTools confirmou (14/10) que as cópias de `.ai/guards/` ficaram para trás e liberou a mudança. Chega lá quando o dono liberar o `sync --upgrade` do segtools (pausado) |
| STOP-WIRING | **O sync não gera o hook de `Stop`** | fixed (main, lote dev.29) | segtools (14/10, dev.28): `stop-unfinished-work` sai do PreToolUse (`FORA_DO_PRETOOL`) mas nenhum ponto o liga no `Stop`; o `Stop` à mão do consumidor fica apontando para `.ai/guards/`. Lote dev.29; contorno no segtools (cópias idênticas à base) |
| GH-ACTIONS-BILLING | **Cobrança de Actions da HuldLabs travada** | blocked | reportado pelo coord Tomo (14/10): o CI do HuldLabs/tomo#24 não inicia. Ação do dono (billing da org); a próxima Release do Tars depende do mesmo Actions |
| GITLEAKS-FP | **Allowlist do gitleaks para `.ai/governance/licoes-plataforma.md:12`** | ready | varredura do histórico inteiro (319 commits, 14/10): 1 achado `private-key`, falso positivo (texto da lição cita o cabeçalho `BEGIN OPENSSH PRIVATE KEY`) |
| WT-CLEAN | **Limpar worktrees antigas** (`rel19` e 12 com alteração: a3, a4, daneel, g2, g3, hook-main, hookexec, k0, licoes, novo-repo, rel2, rel3) | ready | conferir cada uma antes de apagar |
| ADOPT-GHCR | **Secret GHCR por repo no `tars adopt`** | nao-refinado | herdado do coord anterior (14/10) |
| IMG-TRIXIE | **Imagem em trixie** | nao-refinado | herdado do coord anterior (14/10) |
| SUITE-LOCAL | **3 falhas locais de ambiente na suíte** (verdes no CI) | nao-refinado | ai-layer-check (rulesync e `.ai/rules/ambiente.md` sem `root:true`); embutido gerado desatualizado; "sem motor" com `~/.local/bin` no PATH |
| CATALOG-AREAS | **`tars catalog` não avalia `rules`, `memory` nem `contracts`** (gett, 27/11) | ready | ver §Reportados 27/11 (gett). Pronto = o catalog lê as áreas do `AREAS` do `tars-sync.mjs` (SSOT), toda área sai `adotado`/`recusado`/`pendente`, e um teste reprova área do sync ausente do catalog |
| MEM-AGENT-REL | **Fatias `memory/agent/*` sem release** (gett, 27/11) | ready | `e0bfd7ce` fora de toda tag; o consumidor não consegue declarar `docker-exec-crase`, `script-por-tarefa`, `merge-so-corte`. Pronto = saem na próxima versão e o CHANGELOG manda o consumidor avaliá-las |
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
- **[BUG] `gates baseline` grava a linha de sucesso do gate local como dívida** — repo: `seld`; data: 03/12/2026; versão:
  dev.30 e main `b036e467`; reprodução: `tars gates baseline` com `local = ["tools/gates/deps-audit.sh"]`, que sai 0 e
  imprime `deps-audit: ok`; o `.ai/gates-baseline.json` ganha 1 achado desse gate. Esperado: gate com exit 0 não gera achado.
- **[BUG] checkout depois da tag mantém a mesma versão** — repo: `seld`; data: 03/12/2026; reprodução: motor do checkout
  (`257fb726`, "dev.30") aceita `design-review` e `tars check` sai 0; o binário publicado dev.30 sai 1 com "falta no tars".
  Esperado: o lock distingue o catálogo da tag do da main. Já atinge o nutrelu (4 itens).
- **[BUG] `tars` do checkout limpo quebra sem `tars-embedded.mjs`** — repo: `seld`; data: 03/12/2026; reprodução: worktree
  nova da main, `node tools/framework/tars.mjs --version` → `ERR_MODULE_NOT_FOUND`; contorno: `tars-embed-catalog.mjs` antes.
- **[DOC] INIT-SKILL cita `tars memory tags --check`, que não existe** — repo: `seld`; data: 03/12/2026; o comando responde
  "use `tars memory audit`", exit 1.
- **[GATE] adoção afirmada sem prova** — repo: `seld`; data: 03/12/2026; o commit `17afc5a` (11/10) declarou adoção com os
  hooks desligados. Proposta: entra no INIT-SKILL.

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
- **[BUG] `tars catalog` não avalia `rules`, `memory` nem `contracts`** — repo: `gett`; data: 27/11/2026; versão:
  `0.0.1-dev.30`; reprodução: num consumidor com `memory = []` e sem `contracts`, `tars catalog` sai 0 e lista só
  gates, skills, guards e governance. Esperado: `contracts/binary-manifest/v1`, as fatias de `memory/agent/` e as
  `rules` aparecem como `pendente` até serem adotadas ou recusadas (`docs/avaliar-catalogo.md` diz que o catalog é o
  passo que decide o que declarar). Obtido: o `AREAS` de `tools/framework/tars-catalog.mjs` tem só 4 das 7 áreas do
  `AREAS` de `tars-sync.mjs`, e a adoção terminou sem decidir o contrato nem a memória. Não é regressão. Contorno:
  ler `.ai/contracts/`, `.ai/memory/agent/` e `.ai/rules/` à mão. Correção: o catalog lê as áreas do `AREAS` do sync
  (SSOT), com um teste que reprova área do sync ausente do catalog.
- **[A CONFIRMAR] fatias `memory/agent/*` sem release** — repo: `gett`; data: 27/11/2026: `docker-exec-crase`,
  `script-por-tarefa` e `merge-so-corte` entraram em `e0bfd7ce`, que nenhuma tag contém; o `dev.30` recusa declarar
  (`item declarado que nao existe no Tars`). Saem na próxima release.
- **[BUG] `commit-msg` diz "formato invalido" sem a causa e sugere `--no-verify`** — repo: `gett`, visto antes no
  `tomo`; data: 27/11/2026; versão: main `f0eeca87`. Reprodução: mensagem `✨ feat(ds,site): short subject` mais
  `No-Lesson:` → `node .ai/gates/commit-msg/validate-commit.mjs --validate <arquivo>` imprime "formato invalido"
  sem dizer que a vírgula no escopo é a causa e termina com `escape: git commit --no-verify` (linha 293). Esperado:
  o erro nomeia o pedaço que não casou (escopo, tipo, emoji ou espaço) e nunca sugere `--no-verify`, que o boot
  proíbe. A linha 202 já diz "nunca --no-verify". O sujeito longo já sai certo ("sujeito com N chars (max 72)").

### Reportados 25/11 (hullb)
- **[BUG] gate local listado em `pre-commit` é descartado calado** — repo: `hullb`; data: 25/11/2026; reprodução: no
  `.ai/tars.toml`, `pre-commit = [..., "fail-closed", "tools/gates/ds-guard.sh"]` e `local = []` → `tars hooks
  pre-commit` imprime "6 gate(s) ok" e o gate local não roda. Causa: `planGates` (`tools/framework/tars-hooks.mjs`)
  filtra os itens com `/` da lista do hook (`!g.includes('/')`) e só lê gate local da lista `local`. Fere o README
  ("Gate declarado e ausente é falha ruidosa"). Proposta: item com `/` fora de `local` falha alto, nomeando a lista
  certa (ou passa a rodar). Contorno no hullb: o gate foi para `local = ["tools/gates/ds-guard.sh"]` (`7a2be62`).

### Reportados 26/11 (hullb)
- **[BUG] aviso falso de `origem`/`hipoteses` quando a lição tem trailer de 1 linha E o bloco completo** — repo:
  `hullb`; data: 26/11/2026; reprodução: mensagem `feat` com `Lesson: <frase>` seguida do bloco com os 7 campos (commits
  `f79db7e`, `1313c42` do hullb) → `tars hooks commit-msg` (0.0.1-dev.28) imprime "AVISA — falta 'origem'" e "falta
  'hipoteses'"; a mesma mensagem com `Lesson:` vazio → 0 aviso. Causa: em `requireTrailer`
  (`.ai/gates/commit-msg/validate-commit.mjs`), `if (tr[kind] || temNo) { avisoOrigem(); avisoHipoteses(); return; }`
  vem antes de `if (temBloco)` e não confere o bloco. Proposta: testar `temBloco` primeiro (o bloco vale mesmo com
  frase no trailer) e só avisar no legado se `faltaOrigem(b)`/`faltaHipoteses(b)`. Contorno no hullb: escrever
  `Lesson:` sem texto quando houver bloco.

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
- **[BUG] B1 gate local não roda no `pre-push`** — `tars-hooks.mjs:60-66` descarta item com `/` fora de
  `pre-commit`/`local`; nenhum gate do catálogo barra push na `main`, mas o `doctor` aprova as doutrinas
  `git/branch-name`/`git/tag-semver` com `onde="pre-push"` (PHANTOM disfarçado). O Tomo escreveu
  `.githooks/pre-push` à mão. Fazer: aceitar gate local no `pre-push` ou gate `protected-branch` no catálogo.
- **[BUG] B2** `git/tag-semver` aponta para `git.md:18-26` (seção Integração); o `doctor` dá OK em vez de DRIFT.
- **[BUG] B3** `tars catalog` não lista `rules` nem fatias de `memory`.
- **[BUG] B4** guards sem descrição em `docs/catalogo.md` (está na linha 2 de cada `.sh`).
- **[BUG] B5** `adopt`/`check` mandam `tars sync` com lock ≠ motor; deveria sugerir `tars sync --upgrade`.
- **[BUG] B6** `self-update` troca o binário dentro da pasta do mise; um `mise install` desfaz calado.
- **[BUG] B7** push após cada commit (`git.md:22`) sem parâmetro para fluxo de PR diário.
- **[BUG] B8** `doctor` lista doutrinas `segtools/*`/`org/*` como PROJETO em todo consumidor.
- **[BUG] B9** HANDOFF do Tars diz Tomo na dev.27; o lock dizia dev.25 (agora dev.30).
- **[GAP] B10** sem gate de testes afetados nem template de CI que chame os gates.
- **[BUG] B11** `doctor` reprova a tag `v0.0.1-dev.6-rc.5` por não ter seção no CHANGELOG, mas o ADR-0004 do
  consumidor recusa seção por candidato (o próprio Tars faz rc por tag). Fazer: tag `-rc.N` não exige seção.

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
| TARS-BUG-30 | seo-brain (coord) | 2026-11-04 | **lacuna (gate local no commit-msg)**  `tars-hooks.mjs` `planGates` (l. 60-66) só aceita gate local (item com `/`) no `pre-commit`; no `commit-msg` ele é filtrado, e o `pre-commit` roda antes de a mensagem existir. Reprodução: `[gates] commit-msg = ["commit-msg", "tools/read_gate.py"]` no `.ai/tars.toml` do seo-brain → o gate local não roda. Caso de uso: exigir `Read: <docs>` na mensagem de commit que cria tela/módulo/rota/migração (dono, 04/11). Proposta: `commit-msg` aceitar item com `/` e passar o caminho do arquivo da mensagem, como o `commit-msg` do catálogo. | aberto |
| TARS-BUG-31 | kerr-crawler (coord Kuant) | 2026-11-07 | **`tars secrets exec` e o `git-credential` só respondem numa pasta com `.ai/tars.toml`, e não procuram nas pastas acima.** Reprodução (devcontainer do kerr-crawler): `cd /workspace/.cache/x && tars secrets exec -- true` → `tars secrets: [secrets] source e' OBRIGATORIO (use automation \| owner; nao ha' fallback entre as fontes)`. O mesmo vale para o helper `!tars secrets git-credential` de `/etc/gitconfig` quando o git roda fora do repo, por exemplo um `cargo fetch` de dependência git privada (o cargo busca em `~/.cargo/git`): `fatal: could not read Username`. A mensagem não diz de que pasta o tars leu nem qual arquivo faltou (fere a R4). Proposta: (1) subir até o `.git` mais próximo procurando `.ai/tars.toml`; (2) uma fonte de máquina (`key_scope = "machine"` já existe) para o helper fora de repo; (3) a mensagem nomear a pasta e o arquivo procurados. Contorno local, temporário (dívida nomeada): `kerr-crawler/tools/coord/kuant-fetch.sh` roda o exec na raiz do repo e passa o token por `GIT_CONFIG_*` só no ambiente do processo.  **Caso 2 (maromba, 2026-11-20):** clone de OUTRO repo do ecossistema em `.cache/contrib/<repo>` (para PR upstream). O tars acha o `.ai/tars.toml` DO CLONE (Endurance e Tars têm um, sem `[secrets]`) e falha com a mesma mensagem; o do projeto (`key_scope = "machine"`) nunca é lido. Reprodução: `cd /workspace/.cache/contrib/endurance && git push` com o helper de `/etc/gitconfig`. Consequência para a proposta: (1) sozinha NÃO resolve (o `.git` mais próximo é o do clone); precisa de (2), ou de (1) pulando manifesto sem `[secrets]` até achar um com. Contorno local: `GH_TOKEN="$GITHUB_PAT_DANEEL"` + `credential.helper=!gh auth git-credential`, num script dentro de `tars secrets exec` na raiz. | aberto |
| TARS-BUG-32 | Kerr (coord) | 2026-12-02 | `lint-swallow` trata commit de **merge** cuja resolução é igual ao HEAD (nada staged) como MODO PROVA e julga a árvore rastreada inteira, reprovando por erros antigos que o merge não toca (`.ai/base/gates/lint-swallow/gate.mjs:51`, `staged.length === 0`). Reprodução (Kerr, devcontainer): na `security/huldlabs-audit-2026-11-28` (c4df73c8), `git merge --no-ff origin/docs/ai-visibility-bench`, resolver os 3 conflitos com `git checkout --ours` e `git add`, `git commit --no-edit` → `gate lint-swallow: nada staged — julgando a ARVORE RASTREADA (modo prova)` e `FALHOU (exit 1)` listando ~28 arquivos fora do merge (`core/ingest.py:40`, `lazz/core/api/src/lib.rs:289`...). Fazer: no hook de commit (há `MERGE_HEAD`), julgar o diff contra os pais e passar quando vazio; modo prova só quando invocado como prova. Contorno no Kerr: o merge não foi feito (conteúdo idêntico por `git cherry`) | aberto |
| TARS-BUG-1 | segtools | 2026-10-11 | `node tools/framework/tars-doctrines.mjs` acusa PHANTOM em `fail/erro-nao-se-engole`: a prova escreve o fixture em `/tmp`, mas o gate lê os arquivos **staged** — então a prova nunca dispara e a doutrina passa por PHANTOM | a-confirmar (prova não exercita o gate; fatia irmã) |
| TARS-BUG-2 | Endurance (coord) | 2026-10-14 | `tars sync` grava hook de catálogo no `PreToolUse` do **Bash** do consumidor — o hook só deveria valer para as ferramentas que o catálogo declara. Reprodução: consumidor novo + `tars sync` → `hooks.jsonc` do consumidor lista o hook em `PreToolUse:Bash` | fixed = END-SYNC-1 (dev.26) |
| TARS-BUG-3 | Endurance (coord) | 2026-10-14 | `tars sync` **não remove** do consumidor um guard que saiu de `.ai/base` (só acrescenta) — o consumidor fica com guard fantasma que o catálogo não tem mais | fixed = END-SYNC-2 (dev.19) |
| TARS-BUG-4 | Endurance (coord) | 2026-10-14 | `.githooks/` só é gerado quando a pasta **já existe** no consumidor, e o `tars init` **não avisa** — consumidor novo fica sem hook de commit/push silenciosamente | fixed = END-SYNC-3 (dev.19) |
| TARS-BUG-6 | seo-brain (coord) | 2026-10-14 | `tars self-update` para a dev.26 troca o binário e termina com "binário trocado, mas o sync --upgrade falhou — rode-o e confira"; o `sync --upgrade` manual em seguida passa ("nada mudou, 28 itens"). Erro interno não guardado | não reproduz na dev.27 (seo-brain, 14/10: sync "nada mudou, 28 itens"); causa não confirmada — a mensagem genérica do self-update segue escondendo o motivo (R4) |
| TARS-BUG-5 | Endurance (coord) | 2026-10-14 | `tars identity` **não existe** — subcomando necessário para a v0.1.0 do Endurance; `tars --help` não lista nada equivalente | fixed = END-CLI-1 (dev.19) |
| TARS-BUG-7 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `lint-swallow` cobre só JS/TS/Python: não julga Rust nem shell, e erro engolido em shell (`grep \|\| true` num `git commit`) escondeu reprovação de gate no Kerr. Reprodução: `git commit ... \| grep -E erro \|\| true` passa no gate. |
| TARS-BUG-8 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `sessionstart-context-digest` traz texto fixo do segtools (skills, cache sops, `task check`, linhas 17–22) em todo consumidor. Reprodução: abrir sessão no Kerr; precisa ser configurável por projeto. |
| TARS-BUG-9 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `principles`/`ambiente` não chegam ao boot do consumidor: o README diz que o adaptador os põe no topo do arquivo de boot gerado, mas `tars sync` não gera nem atualiza `AGENTS.md`/`CLAUDE.md`; `docs/adocao.md` não cita o passo. Reprodução: `tars sync` no Kerr com `rules` declaradas; o boot não muda. |
| TARS-BUG-10 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `fail-closed` depende de `node_modules/vitest` e reprova todo commit em consumidor sem Node/vitest; contraria "binário único" (`colocacao-de-arquivo` §5). A confirmar por execução. |
| TARS-BUG-11 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  Ponta `PreToolUse` de `no-add-all`, `daneel-acoes` e `prod-guard`: a ficha diz registrar no harness, mas o `settings.json` é gerado e não editável; falta documentar como o consumidor liga. A confirmar. |
| TARS-BUG-12 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `stop-unfinished-work` declarado em `guards` não vai ao `Stop`: o CHANGELOG diz que o projeto mantém, e `settings.json` é gerado. `tars adopt` não acusa. Reprodução: `tars sync` com o guard declarado; sem hook `Stop`. |
| TARS-BUG-13 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `tars identity verify` falha em consumidor que assina pelo devcontainer sem `[identity]`, e `docs/adocao.md` trata o passo como obrigatório para repo onde a automação comita; nenhum consumidor conhecido declara o bloco. Definir o caminho. |
| TARS-BUG-14 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  Com `TARS_HOME` apontando para checkout antigo, o binário dev.28 reporta `--version` do checkout (dev.7) e `check` acusa itens falsos; `docs/adocao.md` diz que o binário dispensa `TARS_HOME`. Reprodução: `TARS_HOME=<checkout dev.7> tars --version`. |
| TARS-BUG-15 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `docs/adocao.md` usa `V=0.0.1-dev.19` no exemplo de instalação, e o guia não cobre devcontainer compartilhado sem `tars`. |
| TARS-BUG-16 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `no-add-all` em `[gates].pre-commit` quebra o commit: "nao sei executar .ai/base/gates/no-add-all (esperado pasta com gate.mjs...)". A pasta traz `no-add-all.mjs`/`.sh`; `tars sync` e `check` aceitam. Reprodução: declarar o gate e commitar. |
| TARS-BUG-17 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `governance/licoes-plataforma.md` linha 12 cita cabeçalho de chave privada e o `gitleaks` do catálogo reprova o commit de quem adota. Reprodução: declarar a governança, `tars sync`, commitar. |
| TARS-BUG-18 | Kerr (dono) | 2026-11-01 | **fixed (lote dev.29): doutrina e aviso no check**  Doutrina nova: dado perene do projeto mora em `data/`, separado por finalidade (`runtime/`, `dev/`, `poc/`, `bench/`); `var/` não é convenção e `.cache/` segue o único descartável. Falta escrever a doutrina, um gate/`tars doctor` que verifique e replicar nos consumidores (morse, brand, kipp e kerr usavam `var/`; segtools usa `/var/worker-runs/`). Referência: migração do Kerr em 01/11. |
| TARS-BUG-19 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `tars identity provision` não lê o token de `[secrets]`: `botDeCofre` roda `op read` só com `process.env` (`tars-identity.mjs:156,268,300`), sem `envDoCofre`; `tars secrets token set` não o alcança e, em devcontainer sem conta no `op`, falha com "o cofre nao devolveu a chave". Reprodução: base Endurance dev.5, `[identity]` declarado, `tars identity provision`. |
| TARS-BUG-24 | Kerr (dono) | 2026-11-01 | **fixed (lote dev.29)**  Regeneração automática após o único passo do dono (`tars secrets token set`): `refresh` tem de funcionar no binário sem TTY (BUG-23); a chave de assinatura tem de sair do cache para `key_file` sem `provision` por TTY, normalizando CRLF (ex.: `identity sign-setup --from-cache`, decisão do dono, 01/11: o token semeado pelo dono é o aval; revisar a regra "automação nunca se auto-provisiona"). `sign-setup` escreve no escopo global do container, com nome, e-mail, `allowed_signers` e helper de git. |
| TARS-BUG-25 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.30, #53)** dev.29: `tars catalog` lista `gates/prod-guard`, `daneel-acoes` e `no-add-all` como **pendente** com eles declarados em `[tars].agent_gates`, copiados para `.ai/base/gates/`, no lock e ligados no `PreToolUse` do `settings.json`. O catalog sai 1 para sempre, e o "terminou quando" de `docs/avaliar-catalogo.md` não fecha. Reprodução: declarar `agent_gates = ["prod-guard", "daneel-acoes", "no-add-all"]`, `tars sync`, `tars catalog`. Esperado: adotado. |
| TARS-BUG-26 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.30, #54)** dev.29: o `lint-swallow` do catálogo reprova o `fail-closed` do próprio catálogo (`.ai/base/gates/fail-closed/gate.mjs:61`, `catch` vazio). Consumidor que adota os dois não consegue comitar o `.ai/base` sem linha de base. Reprodução: `pre-commit = ["lint-swallow", "fail-closed"]`, `tars sync`, commit do `.ai/base`. Contorno: `tars gates baseline`. |
| TARS-BUG-27 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.30, #54)** dev.29: o gate `fail-closed` quebra no binário em todo commit: `SyntaxError: Export named 'stripTypeScriptTypes' not found in module 'node:module'` (Bun v1.4.2 embutido). Reprovação permanente, não julgamento. Reprodução: `pre-commit = ["fail-closed"]`, `tars hooks pre-commit` com algo staged. Contorno: o Kerr recusou o gate. |
| TARS-BUG-28 | Homelab (via Endurance) | 2026-11-02 | fixed: `tars secrets exec -- uv run python converge.py nuc --recipe repos_mirror --dry` em pipe imprimiu o corpo de uma chave com `\\n` literais. A mascara so' casava o valor literal; agora cobre as formas derivadas, e `--only A,B` limita o que o filho recebe. Quem imprimiu no Homelab segue a confirmar; a chave exposta deve ser rotacionada pelo dono. |
| TEST-FLAKY-1 | coord Tars | 2026-11-01 | a confirmar: `tars-embedded.test.mjs` (doctor do binario, `PHANTOM 0`) falhou 2 vezes em ~7 rodadas da suite inteira e nao reproduziu em 4 rodadas nem em 8 doctor sob carga. Hipotese nao testada: prova da doutrina estoura os 20 s do `spawnSync` com a suite em paralelo. O teste agora imprime a saida do doctor na falha. |
| E8-STACK-DEVCONTAINER | Endurance, Kerr, SEO Brain e Homelab | 2026-11-02 | pedido de funcionalidade: o `tars doctor` confere marcadores de stack contra as features do `.devcontainer/devcontainer.json` (D9 do Endurance). Exemplos: `Cargo.toml` sem a feature `rust`; `rust-toolchain.toml` sem `clippy` com gate de clippy; `package.json` com `playwright` sem a feature ou com versao diferente do lock; `pyproject.toml` sem `python-uv`; `composer.json` sem `php`. Proposta: tabela marcador -> feature no catalogo, com parametro por projeto. Aguarda ordem do dono. |
| H1-SSH-AGENT | Homelab (via Endurance) | 2026-11-02 | pedido de funcionalidade: `tars identity ssh-agent` (ou extensao do `sign-setup --from-cache`) sobe ou reaproveita um ssh-agent com a chave de `[identity].key_cache` e um `known_hosts` declarado, para pyinfra/ssh/rsync alcancarem NUC, lin e ryzentu de dentro do devcontainer. Hoje o homelab usa `op read | ssh-add -` num agente descartavel (`converge-host.sh`) e da' "Host key verification failed". Requisito do Homelab (02/11): a chave de acesso SSH e' separada da de assinatura (`op://secrets/daneel-bot/homelab/auth-ssh-key-private`), com campo proprio em `[identity]`. Aguarda ordem do dono. |
| TARS-BUG-23 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `tars secrets refresh` falha sempre no binário compilado dev.28 e passa pelo motor Node da mesma tag com o mesmo template: indício de que `INJECT` (`tars-secrets.mjs:51`) não resolve no binário. A mensagem culpa o 1Password. Reprodução: binário Release, `[secrets]` válido, `op run` ok; `refresh` falha. Também: `op run` com o item por nome falhou 3/4 ("could not find item"), e por ID passou 6/6. |
| TARS-BUG-22 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `tars secrets token set` e `refresh` escondem o stderr do `op`: "op whoami recusou" era `mkdir ~/.config/op: permission denied`, e "referencia nao resolveu" não nomeia a referência nem o erro. Devem repassar a causa, sem valor. |
| TARS-BUG-21 | Kerr (dono) | 2026-11-01 | **fixed (lote dev.29)**  `block-secret-dump` barra comando que cita template de referências (`*.tpl`), que por contrato só tem `op://`, sem valor: deve distinguir template de refs de arquivo de segredo. |
| TARS-BUG-20 | Kerr (coord) | 2026-11-01 | **fixed (lote dev.29)**  `tars identity provision` grava a chave com CRLF (como vem do cofre) e sem normalizar: `ssh-keygen -y` falha com `error in libcrypto` e `sign-setup` aponta para `.pub` inexistente, sem falhar alto. `verify` acusa só "cofre indisponivel?". Sem campo no `sign-setup` para `user.name`/`user.email`, e ele escreve `user.signingkey` no `.git/config`, que o bind compartilha com host e outros containers. |
| TARS-BUG-33 | Kerr (coord) | 2026-12-02 | O texto de boot gerado (CLAUDE.md/AGENTS.md do consumidor) cita `.ai/governance/onde-mora-o-conhecimento.md` e outros 6 caminhos `.ai/...` que no consumidor só existem em `.ai/base/...`. Reprodução (kerr, worktree de origin/main): `ls .ai/governance/onde-mora-o-conhecimento.md` → `No such file or directory`; `ls .ai/base/governance/onde-mora-o-conhecimento.md` → existe. O arquivo existe no Tars (main@7b01098e; `git log --all --diff-filter=D` vazio: nunca foi apagado nem renomeado) e o `tars sync` o entrega em `.ai/base/governance/`. Caminhos afetados no CLAUDE.md do kerr: `governance/{onde-mora-o-conhecimento,incidente-vira-prevencao,estado-exige-datadir,versionamento-de-extracao,perdas-por-alvo}.md`, `gates/prod-guard/GATE.md`, `skills/root-cause-debugging/`. Fazer: o adaptador reescreve o prefixo `.ai/` para `.ai/base/` no boot do consumidor (ou o texto fonte usa um token de prefixo) e um teste reprova caminho citado no boot gerado que não exista no consumidor | aberto |
| TARS-BUG-34 | hullb | 2026-11-27 | **TARS-RED-1 não reconhece teste inline de Rust.** `validate-commit.mjs` (`TEST_RE`/`TEST_FILE_RE`, l. 40-42) só aceita arquivo de teste por nome; em Rust o teste mora no mesmo arquivo (`#[cfg(test)] mod tests`), então todo `fix` de crate Rust exige `No-Test`, mesmo quando o commit acrescenta o teste. Reprodução: no hullb, `git commit` de um `🐛 fix(...)` tocando só `worker/src/still_image.rs` com um `#[test]` novo → "fix/bug/hotfix sem TESTE no commit (TARS-RED-1)"; contorno usado: `No-Test:` citando o teste inline (`a45c21b`). Proposta: arquivo `.rs` cujo diff staged acrescenta `#[test]` ou `#[tokio::test]` conta como teste, assim como `tests/` de crate, que já conta. Dívida nomeada no hullb até a release. | aberto |

## Pendências da auditoria de 48 h (03/12/2026)

- [ ] **Doutrina de API e de banco** (`api-standards.md`, `data-standards.md`, §7 normas gerais) — pedido do dono; commit feito na branch `contrib/kerr/api-and-standards-gaps` mas **sem PR**. Importa porque os ADRs dos projetos repetem as regras que deveriam morar aqui. Falta: abrir o PR e retirar a duplicação nos ADRs. (auditoria 48 h, 02/12 19:49–19:58)
- [ ] **Conflito de idioma** — a tabela do `CLAUDE.md` do Tars manda comentário/commit em português, mas decisões de código pedem inglês. Importa porque duas regras divergentes coexistem. Falta: resolver (ver `API-STD-1` no BACKLOG). (auditoria 48 h, 02/12 19:58)
- [ ] **Regras `(select fn())` para RLS e índice parcial para soft-delete** — aceitas nas PoCs (huldlabs `908b8a2`, Tars `d7a4edf`) mas não subiram ao `data-standards.md`. Importa porque regra de banco precisa morar num lugar só. Falta: adicionar ao `data-standards.md`. (auditoria 48 h, 02/12 20:47)
- [ ] **Skill `mapa-produto` genérica e mapas SELD/Trantt** — Tars#80 tem a skill; os mapas de SELD e Trantt não têm item. Importa para o mapa de produto do ecossistema. Falta: mapas de SELD e Trantt. (auditoria 48 h, 02/12 17:02–17:10)
