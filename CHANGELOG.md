# CHANGELOG — Tars

Toda versao `0.0.1-dev.N` traz as 4 subsecoes abaixo (formato parseavel por `tars
upgrade-notes`). O consumidor roda `tars upgrade-notes` depois de um `tars sync` que subiu a
versao: o comando imprime SO' as notas entre a versao do `.ai/tars.lock` e a atual.

## 0.0.1-dev.33

### O que mudou
- **Governança `observabilidade.md`:** como todo sistema emite traço, métrica e log. OpenTelemetry (SDK, OTLP, OTEL
  Collector) com OpenObserve como primeiro destino; sem produto próprio de telemetria. Regras T1–T10: `Resource`,
  instrumentação automática, `traceparent` W3C propagado a fila e job, convenções de mensageria do OTel, `trace_id`
  no log, o que nunca entra em span, preflight do coletor com aviso deduplicado, exportação em lote com teto.
- `api-standards.md` §7 e `engineering-standards.md` (linha Observabilidade) apontam para ela.

### Por que
- Dono 07/12: OpenTelemetry em SELD, Morse e Kerr no mesmo padrão; as regras curtas diziam "adotar" sem dizer como.
  Porta o desenho do tokenhood (`docs/content/platform/observability-stack.md`, `core/observability/telemetry.py`).

### Arquivos impactados
- `.ai/governance/observabilidade.md` (novo), `.ai/governance/api-standards.md`, `.ai/governance/engineering-standards.md`.

### O que o consumidor faz
- `tars sync`; ao instrumentar um serviço, seguir `observabilidade.md` (T1–T10). Nada quebra sem ação.

## 0.0.1-dev.32

### O que mudou
- **Governança `observabilidade.md`:** como todo sistema emite traço, métrica e log. OpenTelemetry (SDK, OTLP, OTEL
  Collector) com OpenObserve como primeiro destino; sem produto próprio de telemetria. Regras T1–T10. `api-standards.md`
  §7 e `engineering-standards.md` (linha Observabilidade) apontam para ela.
- **`api-standards.md` R10–R12:** verbos padrão primeiro (`delete` pode ser apagado recuperável + `undelete`, AIP-164);
  verbo próprio só quando a ação não cabe no padrão e tem risco ou dono diferente (AIP-136, Kubernetes); permissão
  `<produto>.<recurso>.<verbo>` nasce com a rota, papel e política são dado.
- **Gate `api-contract`** exige `x-permission` em cada operação OpenAPI, confere o formato, os verbos declarados
  e a correspondência com o método HTTP. A linha de base guarda a dívida existente por operação.
- **Gate `api-contract`, rodada 3:** snapshot legado inválido em `HEAD` deixa de travar o commit que o conserta (exige
  `Breaking:`); achado estruturado com arquivo ausente aborta `gates baseline` e preserva a base.
- **Gate `api-contract` endurecido (auditoria adversarial de 08/12):** isenção exige o hash exato da operação (lido do
  índice no commit); `Path Item` com `$ref` local é resolvido e estrutura inválida reprova; coleta que falha aborta o
  `baseline` e o `--prune` em vez de virar zero achados; o verbo da permissão confere com a ação da rota e verbo
  próprio exige justificativa de risco ou dono.
- **Boot e `git.md`: PR só para upstream.** No repo do próprio projeto, o commit atômico vai direto na `main`, com push
  na hora; PR só para o repo de outro dono ou peça extraída de que o projeto depende (Tars, Tomo, dependência de
  terceiro), em `contrib/<consumidor>/<slug>`.
- **`git.md`** deixa de afirmar um bloqueio de push na `main` pelo `pre-push`, que nenhum código aplica.
- **Gate `action-idempotent` e premissa "Ações na tela":** acionador de ação feito à mão (handler `async` inline em
  `onClick`/`onSubmit`, `setBusy(true)` e afins, `addEventListener('click'|'submit', async …)`) reprova no staged; o
  caminho é a primitiva única (`<Button onAction>`/`useAction` no React, `tmAction` no núcleo do Tomo 0.0.1-dev.7). Doutrina `ui/acao-idempotente`
  com prova; item novo no `design-review` (primitiva + fluxo de protocolo que aguenta o mesmo pedido duas vezes).

### Por que
- Observabilidade: dono 07/12, OpenTelemetry em SELD, Morse e Kerr no mesmo padrão (porta o desenho do tokenhood).
Ordem do dono de 07/12/2026 (Kerr e SELD): o Kerr abriu três PRs (#68–#70) para mudanças do próprio repo e o dono
recusou. A regra "entrega por PR para a `main`" valia para todo repo e conflitava com a ordem.
R10–R12: decisão do dono de 07/12/2026 (Trantt planos), conferida no Google AIP-121/136/164/211 e no RBAC do Kubernetes.
- O Kerr reportou em 07/12/2026 que o gate aceitava verbos genéricos como `seld.member.manage`, que agrupava ações de CRUD.
- A regra do dono de 17/10 (Kerr `docs/frontend/ACTIONS.md`) vivia num consumidor só, sem gate: a varredura de 07/12
  achou 17 acionadores à mão no SELD, 22 no Kerr e 1 no Trantt.

### Arquivos impactados
- `.ai/rules/principles.md` (seção Git do boot), `.ai/governance/git.md`, `AGENTS.md` e `CLAUDE.md` gerados.
- `.ai/governance/api-standards.md` (§2, R10–R12).
- `.ai/gates/api-contract/`, `tools/framework/tars-gates-baseline.mjs` e `tools/framework/tars-gate-api-contract.test.mjs`.
- `.ai/gates/action-idempotent/`, `.ai/doctrines.toml`, `.ai/rules/principles.md`, `.ai/skills/design-review/SKILL.md`.

### O que o consumidor faz
- `tars sync` traz o boot novo. No repo do próprio projeto: commit atômico na `main` e push; PR só para upstream.
- Rota nova segue R10–R12; quem tem verbo próprio que cabe no padrão (ex.: `archive` no lugar de `delete`) ajusta na
  próxima mudança.
- Gere `x-permission` a partir da permissão declarada para cada rota e declare os verbos próprios em
  `[gates.params.api-contract]`, na chave `own_verbs`. Rode `tars gates baseline` para adotar a dívida existente.
- Declarar `action-idempotent` no `pre-commit`, com `primitive = [<arquivo da primitiva>]` em
  `[gates.params.action-idempotent]`, e rodar `tars gates baseline` para adotar o que já existe como dívida.

## 0.0.1-dev.32

### O que mudou
- **`api-standards.md` R10–R12:** verbos padrão primeiro (`delete` pode ser apagado recuperável + `undelete`, AIP-164);
  verbo próprio só quando a ação não cabe no padrão e tem risco ou dono diferente (AIP-136, Kubernetes); permissão
  `<produto>.<recurso>.<verbo>` nasce com a rota, papel e política são dado.
- **Gate `api-contract`:** exige `x-permission` em cada operação OpenAPI, confere formato, verbos declarados e a
  correspondência com o método HTTP; a linha de base guarda a dívida existente por operação.
- **Gate `api-contract` endurecido (auditoria de 08/12):** isenção exige o hash exato da operação; `Path Item` com
  `$ref` local é resolvido; coleta que falha aborta `baseline` e `--prune`; snapshot legado inválido em `HEAD` não
  trava o commit que o conserta.
- **Gate `api-contract` compara tipos união do OpenAPI 3.1 por valor** (`["array","null"]` não reprova mais como
  mudança, tars#132) **e roda no `commit-msg`**, onde o trailer `Breaking:` é legível (tars#134).
- **Gate `action-idempotent` e premissa "Ações na tela":** acionador de ação feito à mão (handler `async` inline em
  `onClick`/`onSubmit`, `setBusy(true)`, `addEventListener('click'|'submit', async …)`) reprova no staged; o caminho é
  a primitiva única (`<Button onAction>`/`useAction`, `tmAction` no núcleo do Tomo). Doutrina `ui/acao-idempotente`;
  item novo no `design-review`.
- **Boot e `git.md`: PR só para upstream.** No repo do próprio projeto, commit atômico direto na `main` com push na hora.
- **Binário: arquivos binários do catálogo (PNG) saem idênticos** (o embed corrompia `shadcn-small.png` e o binário avisava "checkout difere" em todo comando); a suíte não varre mais `.cache/` (rc.1, 08/12).
- **`release`:** a versão anterior pula tags `-rc` (#131). **Skill `db-benchmark`** e pendências no BACKLOG.

### Por que
Bugs reportados que esta versão fecha (repo, data):
- seld (04/12) e trantt (04/12): o gate `api-contract` barrava commit por `[string,null]` igual dos dois lados (tars#132); trailer `Breaking:` sem efeito porque o gate rodava no `pre-commit` (tars#134).
- kerr (07/12): ação de tela feita à mão sem proteção contra clique duplo (origem do `action-idempotent`, tars#141).
- seld (08/12): permissão e verbo de rota sem regra (R10–R12, tars#142–#144).

### Arquivos impactados
- `.ai/gates/api-contract/**`, `.ai/gates/action-idempotent/**`, `.ai/governance/{api-standards,git,release}.md`, `.ai/skills/**`, `.ai/rules/**`
- `tools/framework/**`, `.githooks/**` (regerados pelo `tars sync`)

### O que o consumidor faz
1. `tars self-update` e `tars sync --upgrade`; depois `tars upgrade-notes --from 0.0.1-dev.31` e `tars doctor`.
2. Com `api-contract` no `pre-commit`, mova-o para o `commit-msg`; operação sem `x-permission` entra na base com `tars gates baseline`.
3. Opcional: adote `action-idempotent` e grave a base (`tars gates baseline`); o trailer `Breaking: none; false positive` do bug #132 deixa de ser necessário.

## 0.0.1-dev.31

### O que mudou
- **`no-foreign-runtime`: o escape `tars:runtime-ok` exige motivo.** Marcador sozinho, uma letra ou um nome de
  arquivo não isentam mais; o motivo é prosa (duas palavras de 3+ letras) depois do marcador.
- **`no-foreign-runtime`: bloco `tars:nao-copia` fecha na cerca de fechamento.** Uma cerca de fechamento com info
  string (\`\`\`md) não fechava o bloco isento e deixava o resto do arquivo sem julgamento.
- **`.ai/adoption.lock` e `tars adopt --prove`:** a adoção passa a ter prova por passo (13, todos obrigatórios). O
  `tars check` **reprova** passo sem prova ou com prova vencida; `tars adopt --verify` refaz as sondas na CI.
- **`tars adopt`:** aviso sem motivo escrito reprova; itens novos `cache-fora-do-git`, `boot` e `runtime` (`[runtime]`).
- **`tars catalog`:** avalia as 7 áreas do sync; a recusa guarda o hash da ficha (`--refuse`/`--because`) e volta a pendente.
- **Lock com o hash do catálogo:** avisa quando o número da versão é o mesmo e o conteúdo não.
- **Adiamento medido:** passo impossível em repo novo se adia com `defer`; a máquina confere e o adiamento vence sozinho.
- **Prova vence por parte do manifesto:** editar `[runtime]` não invalida mais `placement`.
- **`commit-msg`:** chaves da lição em **inglês** (`error`, `why`, `root cause`, `origin`, `hypotheses`, `correction`,
  `propagation`); chave em português **reprova** com a troca. Não sugere mais `--no-verify` e não avisa campo presente.
- **Gate local** listado em qualquer hook roda (antes era descartado calado); `lint-swallow` não julga a árvore em merge vazio.
- **RC documentado** (`release.md`), com contrib, no boot, no `adocao.md` e na skill; a tag `-rc` não dispara a Release.
- **Skill `tars-adoption`:** roteiro único de adoção e atualização.
- **Resumo de sessão:** diz onde operar o repo e o estado da prova.
- **Boot:** método do git (commit atômico, push na hora, PR). Governanças `api-standards`, `data-standards`, `poc-referencias`.
- **`gates baseline`** não grava a linha de sucesso de gate local; checkout limpo roda sem gerar o catálogo embutido.
- **vitest do Tars:** os testes que importavam `tars-embedded.mjs` (gerado no build, fora do git) passam a gerá-lo
  antes (`vitest-embed.mjs`); a suíte não depende de build prévio.
- **Chaves do ledger de incidentes em inglês** (`date`, `title`, `what`, `cause`, `fix`, `recurrence`, `source`, `class`,
  `destination`, `workaround`, `environment`, `origin`, `hypotheses`, `propagation`): a forma antiga **reprova**;
  `tars memory migrate` renomeia. `tars incident add` usa `--title --what --cause --fix --source --date`.
- **Decisões do catálogo em inglês:** `.ai/catalog-decisions.json` (`because`, `evidence`, `card`); `tars catalog --migrate`.
- **Commit de agente só como o bot declarado:** com `[identity].git_email`, o hook `commit-msg` recusa outro autor.
- **`api-standards` R1/R2/R4/R7/R8/R9 (dono 04/12):** um prefixo `/api/v1`; recurso + método HTTP, ação como
  `:metodo` no último segmento (AIP-136), verbo no caminho proibido; rota por público (`/me`, `/orgs/{orgId}`), não
  pela página (revoga o "espelhar a página" da skill `fabber-api-contract-conventions`); peça de terceiro atrás de
  proxy, nunca da função interna; protocolo OAuth/OIDC fora da tradução; um contrato por peça composto pelos módulos.
- **Binário: catálogo por conteúdo, não só por versão.** O cache do catálogo embutido passa a ser
  `~/.cache/tars/catalog/<versão>-<hash>`, e um checkout acima do binário só é adotado com os mesmos arquivos (senão
  avisa e usa o embutido). Antes, um candidato reconstruído na mesma versão usava o catálogo de um build antigo, calado
  (achado da rodada dev.31-rc.2, 04/12: a rodada testou o catálogo de 03/12). O `release.md` monta o candidato fora do repo.
- **`sync` não copia o teste de um gate** (`*.test.mjs`) para o consumidor, como o hash do catálogo já não contava:
  copiado, o `docs-adr` julgava o próprio teste e reprovava o commit (rodada dev.31-rc.3 no SELD, 04/12).
- **`api-contract`: estilo da rota.** Verbo como segmento ou `:ação` fora do último segmento avisa
  (`route_style = "warn"`, padrão) ou reprova (`"block"`); `route_exempt` isenta o protocolo.
- **Gates novos (opcionais):** `docs-adr`, `api-contract`, `affected-tests`, `push-after-commit` (hook `post-commit`),
  `read-router` (ponta de agente: nega a edição sem a leitura da área). Guard novo: `foreground-long-command`.
- **`release-guard`:** mudar o nível da versão exige `Level-Approved: <data> <onde>`; `-rc.M` na fonte reprova.
- **Comandos novos:** `tars release prepare`, `tars session audit`, `tars memory migrate`, `tars catalog --migrate`.
- **Guards julgam o comando, não o texto:** compose de dev passa, `grep` do texto passa, `mv`/`--env-file` passam.
- **Hooks mortos:** `core.hooksPath` que não existe deste lado é acusado pelo `check` e pelo resumo de sessão; o `sync`
  grava o caminho relativo. `catalog` e `adopt --prove` nomeiam os itens pendentes.
- **`tars-adoption` é obrigatória:** `tars init` já a declara e o passo `manifest` reprova sem ela.
- **Metodologias:** deploy, rollback, hotfix, incidente em produção, dependências, descontinuar; `TAXONOMY.tpl.md`;
  `templates/ci-gates.yml`; bloco "só neste salto" no aviso.
- **Comentários do motor, gates e guards em inglês.** Teste que confere todo comando `tars` citado nos docs.
- **Gate local em Python:** `[gates].local` aceita arquivo `.py`, executado por `uv run --no-project python`
  (nunca o `python3` do host). Antes, o `tars hooks` recusava com "nao sei executar" (reportado pelo SELD, 03/12).
- **`source-doc`: ponteiro quebrado reprova.** Comentário ou docstring que cita `docs/...` ou `.ai/...` inexistente no
  repo reprova (`dead pointer`). Fica de fora o caminho logo depois do nome de outro projeto (proveniência) e as pastas
  de ferramenta sincronizadas (as que começam com `.`); parâmetros `pointers_skip` e `foreign`.
- **Regra nova em `principles.md`:** o código guarda em uma linha, com o caminho do estudo, a opção oficial ou de
  terceiro que poderia substituir ou melhorar a função, a alternativa descartada e o teste que prova a escolha.

- **`release-guard`: versão aberta.** Enquanto a versão do HEAD não tem tag `v<versão>` (o dono não cortou), mudança
  no motor entra nela com a nota na seção dela no CHANGELOG, sem subir a versão; abrir a próxima é corte e exige
  `Level-Approved`. Sem como conferir a tag (sem remoto, sem rede), vale a regra antiga e a mensagem diz.

### Por que
Bugs reportados que esta versão fecha (repo, data):
- kerr: commits no container sem gate nenhum, por `core.hooksPath` absoluto do host (27/11 e 03/12); `tars:runtime-ok` sem motivo (03/12); `lint-swallow` julga o `TARS_PROJECT`, não a worktree (08/11); guarda de
  produção barra compose de dev e texto de `grep` (27/11); `block-secret-dump` barra template (27/11); comando longo em
  primeiro plano (08/11); caminhos do boot sem `.ai/base` (TARS-BUG-33, 02/12); gate roda a suíte com `GIT_*` (03/12, a
  origem era o `gate_on_index` do kerr, corrigido lá; `affected-tests` e o vitest do Tars também limpam); lacuna de
  método na compactação (TARS-BUG-29, 04/11).
- segtools/kerr: `no-foreign-runtime` barra prosa antiga (28/11). hullb: teste inline de Rust (TARS-BUG-34, 27/11).
- tomo: `python3` no digest (13/11); TypeError do Incident (13/11); B4, B5, B6, B7, B8, B9, B10 e B1 da adoção da dev.30.
- kerr-crawler: `secrets exec` fora da raiz (TARS-BUG-31, 07/11). seo-brain: erro do self-update sem causa (TARS-BUG-6).
- ai-asset-studio: hook `post-commit` citado e inexistente (02/12). seld: as falhas da adoção (03/12), menos o boot longo (BACKLOG, BOOT-CURTO).
- coord Tars: suíte intermitente (TEST-FLAKY-1), vitest sem embutido, cerca de fechamento, gitleaks na lição.
- rodadas do candidato (seld e kerr, 04/12): catálogo embutido identificado só pela versão e checkout de mesma versão adotado (rc.1/rc.2 testaram o catálogo de 03/12); `sync` copiava `*.test.mjs` do catálogo, e o `docs-adr` julgava o próprio teste.
Fechados sem mudança, com a razão medida: TARS-BUG-1 (o doctor dá OK), B2 (`git.md:16` é a regra da tag), `.venv` do kerr
(já usa `UV_NO_SYNC`), CHANGELOG com data (o `release-notes` falha alto), ADOPT-GHCR (a imagem é pública), IMG-TRIXIE (a
imagem só carrega o binário; a base mais antiga prova a glibc mínima).
- Ponteiro no código (dono 04/12): alternativas, estudos e decisões de PoC se perdiam em documento que ninguém lê. Caso medido (SELD, 04/12): um `Proxy` do `oauth.mjs` foi removido sem se saber por que existia, e um estudo mantinha como aberto um defeito já corrigido (trava atômica, PR #69).

### Arquivos impactados
- `.ai/gates/**`, `.ai/guards/**`, `.ai/governance/**`, `.ai/skills/tars-adoption/`, `.ai/memory/`, `templates/**`
- `tools/framework/**`, `.githooks/**` (regerados pelo `tars sync`), `vitest.config.mjs`, `docs/**`
- `.ai/gates/source-doc/gate.mjs`, `.ai/rules/principles.md`, `tools/framework/tars-gate-source-doc.test.mjs`, `.ai/tars.toml`

### O que o consumidor faz
Na ordem, numa worktree própria:
1. `tars self-update` e `tars sync --upgrade` (os hooks do git são regerados).
2. `tars catalog --migrate` e `tars memory migrate`; commite os arquivos renomeados.
3. Declare `"tars-adoption"` em `[tars].skills` e siga a skill até `tars adopt --prove` sair 0; commite
   `.ai/adoption.lock`. Até lá o `tars check` reprova. Passo ainda impossível se adia com `defer`.
4. Recusas antigas sem hash voltam a pendente: releia a ficha e use `tars catalog --refuse`.
5. Bloco de lição com chaves em inglês (a reprovação diz a troca); ajuste modelo, skill ou script que o gere, e todo
   script que chame `tars incident add` ou leia o ledger.
6. Linha com `tars:runtime-ok` sem motivo reprova: escreva o motivo. Gate com `/` listado em hook agora roda: confira.
7. Opcional: `[identity].git_email` para travar a autoria dos commits de agente; os gates novos da lista.
8. `tars doctor` passa a listar os ponteiros quebrados do `source-doc` na árvore: corrija o caminho ou adote como
   dívida com `tars gates baseline`; caminho de outro repo citado sem o nome dele vai para `pointers_skip` ou `foreign`.
9. Mudança no motor com a versão ainda sem tag: a nota vai na seção dessa versão; não suba a versão (o corte é do dono).

## 0.0.1-dev.30

### O que mudou
- **`tars catalog` conta `agent_gates` como adotado**, e o `healthcheck` isenta a cópia do gate
  em `.ai/base/gates/`.
- **`fail-closed` sem dependência do consumidor:** o parser (acorn 8.14.0, MIT) viaja com o gate,
  em `vendor/`, e o `.ts` é julgado no binário pelo transpilador do Bun. Antes o gate quebrava
  todo commit no binário e exigia o vitest do repo.
- **Gates e guards não julgam texto citado:** mensagem de `-m`/`--message`, corpo de heredoc e
  argumentos de `echo`/`printf` são texto. `bash -c "..."` e `printf ... | sh` seguem julgados, e o
  `no-add-all` não lê mais flags de outras linhas. Uma regra só, em `lib-comando.mjs` (gates) e
  `so_comando` (guards).
- **`sync --upgrade` grava `[tars].version` no manifesto**, e o lock guarda de onde veio
  (`tars.de`): o `upgrade-notes` logo depois mostra só o que veio depois da versão anterior.
- **Versão candidata (`X.Y.Z-dev.N-rc.M`)** é aceita e traz as notas da `dev.N`.
- **`gates baseline` julga a árvore inteira**, mesmo com algo staged.
- **Diretório de segredos pelo repo:** sai do remote `origin` ou do checkout principal, não do
  nome da pasta; worktree e container acham o mesmo cache, e o diretório antigo continua valendo.
- **`secrets check` mostra o bot de `[identity]`**; `lint-swallow` pega `let _ =` depois de `{`/`;`.
- **`commit-msg` reconhece `test-*.sh` como teste.**
- **`tars check` no repo do Tars** não reprova mais com "nao copiado".

### Por que
Rodadas de adoção com candidato (rc.1 a rc.3) no Kerr e no Endurance, pedidas pelo dono para
achar os bugs antes do corte, e os relatos sobre a dev.29.

Bugs reportados que esta versão fecha: Kerr (01/11) TARS-BUG-25, 26, 27 e RC1-A a RC2-A;
Endurance (01/11) catalog e agent_gates, healthcheck na cópia, no-add-all multilinha, texto
citado nos gates (rc.1 a rc.3), upgrade-notes com rc e versão do manifesto.

### Arquivos impactados
`.ai/gates/{fail-closed,healthcheck,no-add-all,daneel-acoes,prod-guard,lint-swallow,commit-msg}/`,
`.ai/gates/lib-comando.mjs`, `.ai/guards/{lib-json,block-destructive-commands}.sh`,
`tools/framework/tars-{sync,upgrade,secrets,catalog}.mjs`.

### O que o consumidor faz
- Rode `tars self-update --version 0.0.1-dev.30`; o `[tars].version` do manifesto passa a ser
  gravado sozinho.
- Quem recusou o `fail-closed` por exigir vitest pode reavaliá-lo (`tars catalog`).
- Quem contornava os guards com mensagem em arquivo pode voltar a usar `-m`.
- Segredos: nada a fazer; o diretório antigo continua achado.

## 0.0.1-dev.29

### O que mudou
- **Regeneração sem TTY.** `tars secrets refresh` funciona no binário, e
  `tars identity sign-setup --from-cache [--global]` leva a chave do cache para `key_file`, deriva
  a `.pub` e configura nome, e-mail e helper. `provision` lê o token de `[secrets]` e remove CRLF.
- **`tars catalog`:** lista cada item como adotado, recusado ou pendente. Com
  `docs/avaliar-catalogo.md`, vira passo da adoção e de toda atualização.
- **Erros mostram a causa:** `refresh` e `token set` repassam o stderr do `op`.
- **`check` e `doctor` acusam** `core.hooksPath` desligado (falha) e manifesto em versão diferente
  do lock (aviso).
- **Hook do git** não cai mais em checkout via `$TARS_HOME`: sem binário, falha dizendo o que falta.
- **`TARS_HOME` de outra versão** é ignorado pelo binário, com aviso.
- **O sync gera o hook de `Stop`.**
- **Gates:** `no-add-all` roda em `pre-commit`; `lint-swallow` cobre shell e Rust.
- **Guards:** `block-host-commit` novo; `block-secret-dump` aceita template `.tpl` e `src/secrets/`
  e não cita mais o segtools; o resumo de sessão lê `.ai/context-digest.txt`.
- **Boot e gates de agente:** o `sync` põe as `rules` no topo de `CLAUDE.md` e `AGENTS.md`, e
  `[tars].agent_gates` liga a ponta `PreToolUse`. `fail-closed` passa sem JS staged.
- **Gate `data-layout`** reprova arquivo novo fora de `data/<finalidade>/`.
- **Doutrina:** `dados-do-projeto.md`, versão é lote e commit de agente no host.

### Por que
Relatos de Kerr, Endurance e segtools, e a regeneração automática pedida pelo dono.

Bugs reportados que esta versão fecha: Kerr (01/11) TARS-BUG-7 a 24; Endurance (01/11) versão
divergente, hooks desligados, hook sem `tars` no PATH, falso positivo do `block-secret-dump`,
commit no host e provision em container; segtools (14/10) STOP-WIRING.

### Arquivos impactados
`tools/framework/tars*.mjs`, `.githooks/*`, `.ai/guards/*`, `.ai/gates/lint-swallow`, `docs/*`,
`README.md`.

### O que o consumidor faz
- Rode `tars sync --upgrade`, `tars check`, `tars doctor` e `tars catalog`.
- Garanta `tars` no PATH de todo shell que comita.
- Se o resumo de sessão trazia regras do projeto, passe-as para `.ai/context-digest.txt`.
- Para regenerar sem TTY, declare em `[identity]` `key_cache`, `git_name` e `git_email`.
- Se ligou `.ai/base/gates/...` à mão no `settings.json`, declare em `agent_gates`: o sync agora é dono desse caminho.
- Se `gpg.ssh.allowedSignersFile` já aponta outro caminho, `sign-setup --from-cache` acusa conflito: remova a config antiga ou use `--force`.
- Use ID, não nome, nas refs `op://` do template.
- Declare `block-host-commit` em `[tars].guards` se agentes rodam no host.

## 0.0.1-dev.28

### O que mudou
- **O sync só mexe no hook que ele mesmo gera.** No `.claude/settings.json`, o sync é dono do
  comando `bash "$CLAUDE_PROJECT_DIR/.ai/[base/]guards/..."`. Entrada de outro dono no
  `PreToolUse`, `PreCompact` ou `SessionStart` (o `prod-guard` do Tars, hook posto à mão no
  consumidor) fica. Antes o sync reescrevia o evento inteiro e a derrubava calado. Guard que saiu
  do manifesto continua sumindo, como deve.
- **O binário reconhece o repo do Tars.** Rodado no checkout do catálogo, o `tars sync` do
  binário entra no modo `self` (só wiring e hooks do git). Antes ele comparava o repo com o
  catálogo embutido no cache, tratava o Tars como consumidor e criava `.ai/base/` e
  `.ai/tars.lock`.
- **A base copiada vence a cópia local de `.ai/guards/`.** O consumidor que tinha `.ai/VERSION`
  próprio (segtools) era tratado como o catálogo: o hook citava `.ai/guards/`, cópias locais que
  ninguém atualiza, e não `.ai/base/guards/`. Agora só o checkout do catálogo usa `.ai/guards/`; no
  consumidor o sync aponta sempre para a base.
- **A suíte não escreve mais no repo.** O teste de dogfood compara o `settings.json` com o que o
  sync geraria, em memória; antes rodava o sync de verdade e reescrevia o arquivo.

Bugs que esta versão fecha: SYNC-PRE-TOOL, TARS-SELF-1, TEST-MUTA-REPO (achados do coord na dev.27) e
SEG-SELF (segtools, 14/10: guards de 02/10 sem o fail-closed nem as regras de git).

### Por que
Os três derrubavam o `prod-guard` do Tars, o gate que impede mudança em produção sem a ordem do
dono, e nada acusava.

### Arquivos impactados
`tools/framework/tars-sync.mjs` (+ `tars-sync-posse.test.mjs`), `tools/framework/tars-self.test.mjs`,
`.claude/settings.json`.

### O que o consumidor faz
`tars self-update` e `tars sync --upgrade`. Hook que você pôs à mão no `PreToolUse` e o sync
apagou: ponha de novo — agora ele fica. Se o repo tem `.ai/guards/` com cópias dos guards do
catálogo (segtools): depois do sync o hook aponta para `.ai/base/guards/` e essas cópias ficam
órfãs — confira `git diff .claude/settings.json` e apague-as. Guard próprio do projeto vai pelo
mecanismo de gate local.

## 0.0.1-dev.27

### O que mudou
- **`tars self-update` sem token por padrão.** O repo e a imagem do Tars são públicos: o
  self-update baixa a Release sem token. Se uma requisição falhar (limite de taxa do GitHub,
  repo privado), repete com `GH_TOKEN` > `GITHUB_TOKEN` > `gh auth token`. O "precisa de PAT"
  da dev.24 deixa de valer: o CI do consumidor baixa a Release sem segredo.
- **`tars self-update` concorrente.** O temporário do binário leva o pid do processo. Dois
  self-update no mesmo HOME (container compartilhado entre sessões) não disputam mais o mesmo
  `.tmp`, e os dois rodam o `sync --upgrade`.
- **Doutrina `release`: o repo é o primeiro consumidor.** Depois da Release, o coord roda o
  self-update e o `sync --upgrade` no próprio repo antes de avisar os consumidores (§6 e o
  checklist do `templates/PR-RELEASE.tpl.md`).

Bugs reportados que esta versão fecha:
- segtools (14/10): `tars self-update` falhou com ENOENT no rename de
  `.tars-0.0.1-dev.26.tmp` e não rodou o `sync --upgrade`.

### Por que
Exigir token para baixar de um repo público era atrito sem ganho; e o `segtools-dev` roda várias
sessões no mesmo container, onde dois self-update ao mesmo tempo quebravam um deles.

### Arquivos impactados
`tools/framework/tars-self-update.mjs` (+ `tars-self-update.test.mjs`), `docs/adocao.md`,
`templates/AVISO-CONSUMIDORES.tpl.md`, `.ai/governance/release.md`.

### O que o consumidor faz
`tars self-update` e depois `tars sync --upgrade`. Pode tirar do CI o PAT que só servia para
baixar a Release do Tars.

## 0.0.1-dev.26

### O que mudou
- **Cada guard só no seu evento.** O sync ligava no PreToolUse do Bash todo item declarado em
  `guards`: a lib (`lib-json`), o `ensure_memory_link.py` (rodado com `bash`, saía com
  "import: command not found" e bloqueava **todo** comando) e os guards de outro evento
  (`precompact-persist-state`, `sessionstart-context-digest`, `stop-unfinished-work`), que
  bloqueavam o próprio commit que pediam. Agora só vai para o PreToolUse o guard de ferramenta;
  os da base continuam no PreCompact e no SessionStart, e o `stop-unfinished-work` fica no
  `Stop`, que o projeto mantém.

- **Doutrina `release`: quem decide o nível da versão.** A primeira versão é `v0.0.1-dev.1`. O
  coord corta `dev.N` → `dev.N+1` com o merge do dono como aval; qualquer mudança de nível (sair
  de `-dev`, subir patch, minor ou major) só com confirmação explícita do dono, numa pergunta
  única e fora de lote.

Bugs reportados que esta versão fecha:
- seo-brain (14/10): depois do `sync --upgrade` da dev.25, nenhum comando Bash rodava.

### Por que
O consumidor que declara em `guards` também as peças de apoio dos guards (lib, script Python) e
os guards de outros eventos ficava com o agente travado.

### Arquivos impactados
`tools/framework/tars-sync.mjs` (+ `tars-sync.test.mjs`), `.ai/governance/release.md`. No consumidor: `.claude/settings.json`,
regenerado pelo sync.

### O que o consumidor faz
`tars self-update` e depois `tars sync --upgrade`: o `.claude/settings.json` é regenerado com o
wiring certo. Quem tirou entradas à mão do settings não precisa mais.

## 0.0.1-dev.25

### O que mudou
- **Fonte da versão do projeto, cobrada.** Depois da primeira tag, o `tars doctor` exige uma fonte
  da versão (a `version` do `package.json`, a do `pyproject.toml` ou um `VERSION` na raiz) igual
  ao topo do CHANGELOG. O `.ai/VERSION` não conta: é a versão do catálogo do Tars.
- **`tars release-notes` sem `--version`** lê a versão dessa mesma fonte.
- **Modelo do PR final de versão** (`templates/PR-RELEASE.tpl.md`) e **formato do título**
  (`… — v<versão>`) na doutrina `release`: o dono reconhece qual merge é o aval.

Bugs reportados que esta versão fecha:
- Endurance (14/10): a versão vivia só na tag e no CHANGELOG, e nada acusava; o título e o modelo
  do PR final não estavam escritos.

### Por que
No PR final da `v0.0.1-dev.3` do Endurance, o repo não tinha fonte de versão e nenhum gate notou.

### Arquivos impactados
`tools/framework/tars-release-health.mjs`, `tars-release-notes.mjs`, `.ai/governance/release.md`,
`templates/PR-RELEASE.tpl.md` (novo) (+ testes).

### O que o consumidor faz
`tars self-update`. Repo que já publicou release e não tem fonte da versão: crie `VERSION` na
raiz (ou preencha a `version` do manifesto da stack) com a versão do topo do CHANGELOG. Use o
modelo do PR final nas próximas versões.

## 0.0.1-dev.24

### O que mudou
- **`tars release-notes` serve a qualquer repo.** O título usa o nome do projeto, tirado do
  `--repo` (`HuldLabs/kipp` vira `kipp`) ou do `--bin`; antes, saía sempre "tars". A imagem
  aparece só por digest, que é imutável; a tag mutável saía sem o `v` em repo que usa `v0.0.2`.
- **`--kind image`** para quem publica imagem (base, features): sem "binário em /<bin>", sem
  `COPY --from`, com `docker pull` por digest e a verificação falando da imagem. O padrão
  continua `--kind bin`.

- **Gate `commit-msg`: teste em shell conta como teste.** `*.test.sh`, `*_test.sh` e `*.bats`
  satisfazem o TARS-RED-1 (o `fix` precisa tocar teste), além do diretório `test/`, que já
  contava. A mensagem de erro agora lista exatamente o que o gate aceita.

- **Doutrina `release`: o processo de release do ecossistema.** `.ai/governance/release.md`
  descreve o caminho inteiro e os papéis: o coord prepara o PR final; o merge do dono é o aval;
  o coord corta a tag, acompanha o workflow (provar, upgrade real, Release por último, tags da
  imagem depois), confere a Release e avisa os consumidores; o que fazer quando falha.
- **A imagem só ganha a tag de versão depois da Release.** Antes, o GHCR podia anunciar uma
  versão cuja Release não saiu (dev.23).

Bugs reportados que esta versão fecha:
- Kipp (14/10): título "tars" e tag da imagem sem `v` ao usar o `release-notes` fora do Tars.
- Endurance (14/10): imagem com tag de versão sem Release (`tars:0.0.1-dev.23`).
- Endurance (14/10): a regra de quem corta a tag não estava escrita no Tars.
- Endurance (14/10): o gate recusava `fix` cujo teste era `*.test.sh`.
- Endurance (14/10): texto de verificação e bloco da imagem só serviam para binário (o Endurance
  trocava com `sed`).

### Por que
O Kipp e o Endurance adotaram o `release-notes` no workflow, e as notas saíam com o nome e os
textos do Tars.

### Arquivos impactados
`.ai/governance/release.md` (novo), `versionamento-de-extracao.md`, `docs/adocao.md`,
`tools/framework/tars-release-notes.mjs`, `.ai/gates/commit-msg/validate-commit.mjs`,
`.github/workflows/release.yml` (+ `tars-release-notes.test.mjs`, `tars-gates.test.mjs`,
`tars-workflow-scripts.test.mjs`).

### O que o consumidor faz
`tars self-update` (ou o binário da Release) e, no workflow, troque o `sed` por `--kind image`
quando publicar imagem. Declare `"release"` em `governance` no `.ai/tars.toml` e siga
`.ai/base/governance/release.md` nas suas tags. O repo do Tars é **privado**: o CI do consumidor que baixa a Release
precisa de um PAT com leitura do `HuldLabs/tars`; o `GITHUB_TOKEN` de outro repo não alcança.

## 0.0.1-dev.23

### O que mudou
- **`tars self-update`: atualizar é um comando.** Baixa a Release mais nova (ou
  `--version V`), escolhe o binário da máquina (x86/ARM, glibc/musl), confere o sha256 contra
  o `sha256sums`, troca o próprio executável (rename atômico) e roda `sync --upgrade` no
  projeto atual. Sem `gh` e sem compilar. Sem `--version`, só avança: nunca rebaixa. Se o
  sha256 não bater, nada é trocado. Token do repo privado: `GH_TOKEN` > `GITHUB_TOKEN` >
  `gh auth token`.
- **Teste de upgrade real antes de publicar.** O job `upgrade-real` do `release.yml` instala a
  versão anterior publicada num projeto, atualiza com o binário da tag e confere que os
  arquivos ficaram iguais ao catálogo novo, que a `lib-json.sh` continua lá, que os guards
  bloqueiam sem a lib e que o segundo sync não copia nada. A Release só sai se ele passar.
  O script (`tools/framework/tars-upgrade-real.sh <anterior> <novo>`) também roda local.
- **Sem DRIFT falso das doutrinas `org/*` no consumidor.** O repo da org (huldlabs) não está
  montado ao lado do consumidor; ali essas doutrinas passam a `PROJETO` (descritas, não
  julgadas). Quem as confere é o doctor do próprio Tars. Ninguém precisa de symlink.
- **Saúde das releases no `tars doctor`.** Depois da primeira tag `v*`, o doctor cobra o
  formato do ecossistema (o mesmo da Release do Tars): `CHANGELOG.md` existe; todo `## ` é
  só a versão (data no título juntava seções); a última tag tem a sua seção, com as 4
  subseções; o topo do CHANGELOG não está atrás da última tag. Sem release ainda, nada é
  cobrado. A fonte são as tags do git local, sem rede e sem depender do forge.
- **`tars release-notes` falha alto com cabeçalho fora do formato**, em vez de juntar
  seções sem avisar.

### Por que
Os três bugs do upgrade da dev.20/21 só apareceram no consumidor, e atualizar exigia uma linha
longa que levava a erro (houve quem mandasse compilar). O doctor de todo consumidor reprovava
por 5 DRIFT que ele não tinha como resolver.

### Arquivos impactados
`tools/framework/tars-self-update.mjs` (novo), `tars-release-health.mjs` (novo), `tars.mjs`,
`tars-doctrines.mjs`, `tars-release-notes.mjs`,
`tools/framework/tars-upgrade-real.sh` (novo), `.github/workflows/release.yml`
(+ testes: `tars-self-update.test.mjs`, `tars-doctrines.test.mjs`, `tars.test.mjs`).

### O que o consumidor faz
Esta é a última vez que se baixa à mão: troque o binário pelo da Release e rode
**`tars sync --upgrade`**. Daqui para frente: **`tars self-update`**.
Confira com `tars doctor`: as `org/*` aparecem como PROJETO, não DRIFT.
Repo que já publicou release: o doctor passa a cobrar o CHANGELOG. Título de versão com data
(`## 0.0.1-dev.1 — 13/10/2026`) vira só `## 0.0.1-dev.1`, e a última tag precisa da sua seção.

## 0.0.1-dev.22

### O que mudou
- **O `sync --upgrade` atualiza de verdade.** O sync considerava "em dia" todo item cuja
  base batia com o lock, sem olhar se o catálogo tinha mudado: nenhum arquivo já copiado
  recebia a versão nova. Na dev.21, os guards fail-closed não chegaram a consumidor nenhum.
  O lock agora guarda o hash da origem no catálogo (`origem`), e o item é recopiado quando
  ela muda.

### Por que
O Endurance (14/10) rodou o upgrade dev.20 → dev.21, recebeu "nada mudou, 10 itens já em dia"
e os guards continuaram aprovando sem a lib. O mesmo aconteceu no segtools.

### Arquivos impactados
`tools/framework/tars-sync.mjs` (+ `tars-sync.test.mjs`).

### O que o consumidor faz
Troque o binário e rode **`tars sync --upgrade`**. Na primeira vez, todo item é recopiado, porque o
lock antigo não tem `origem`; depois o sync volta a ser idempotente. Confira:
`grep -c "lib-json.sh ausente" .ai/base/guards/block-secret-dump.sh` tem de dar `1`.

## 0.0.1-dev.21

### O que mudou
- **O sync não apaga mais a lib dos guards.** Na dev.20, o segundo `tars sync` (e o
  `--upgrade`) removia `.ai/base/guards/lib-json.sh` "fora do manifesto"; sem ela,
  `block-secret-dump` e `block-destructive-commands` saíam com rc=0 e **aprovavam tudo**.
  A poda agora usa as mesmas dependências que a cópia traz, e a varredura de `source`
  reconhece `$(dirname "$0")/lib.sh`.
- **Guards que bloqueiam falham fechados.** Sem a `lib-json.sh`, os dois guards bloqueiam
  (exit 2) e dizem o que falta, em vez de aprovar.
- **Gate gitleaks sem o binário reprova.** Antes avisava e deixava o commit passar sem
  varredura de segredo.
- **Sem DRIFT de `gates/linha-de-base` no binário.** A doutrina apontava um arquivo da
  fonte do Tars que não viaja no binário; agora aponta o aplicador do catálogo
  (`.ai/gates/lib-baseline.mjs`).

### Por que
Achados na adoção da dev.20: o Endurance perdeu a lib dos guards no `--upgrade`; o Kipp
commitou sem varredura de segredo porque o gitleaks não estava instalado, e o doctor
reprovava por um DRIFT que o consumidor não tinha como resolver. A regra é uma só: o que
vigia não aprova quando falta a peça que vigia.

### Arquivos impactados
`tools/framework/tars-sync.mjs`, `.ai/guards/block-secret-dump.sh`,
`.ai/guards/block-destructive-commands.sh`, `.ai/gates/gitleaks/gate.mjs`,
`.ai/doctrines.toml` (+ testes: `tars-sync.test.mjs`, `tars-gates.test.mjs`,
`tars-fail-closed.test.mjs`).

### O que o consumidor faz
Troque o binário e rode **`tars sync --upgrade`**, depois `tars upgrade-notes --from <versão antiga>`
e `tars doctor`.
- Quem rodou o `--upgrade` da dev.20: confira `.ai/base/guards/lib-json.sh`. Se sumiu, o
  sync da dev.21 o repõe.
- **Instale o gitleaks** (versão fixa) onde houver commit: sem ele, o pre-commit agora reprova.

## 0.0.1-dev.20

### O que mudou
- **Notas de release automáticas: `tars release-notes`.** Toda tag sai com notas de release
  madura, geradas do `CHANGELOG.md` e dos artefatos: destaques, downloads (arquivo, para quem,
  tamanho, sha256), imagem por digest, instalar, a seção inteira do CHANGELOG, verificação e
  comparação com a tag anterior. Versão com `-` sai como pré-release. O `release.yml` do Tars
  usa o comando e publica a Release **por último**, só depois dos binários e da imagem
  provados. Qualquer repo do ecossistema usa o mesmo comando no seu workflow.
- **`tars sync --upgrade` (correção que bloqueava todo consumidor).** Na dev.19 o `sync`
  recusava, com razão, motor de versão diferente da do lock, mas mandava rodar `tars upgrade`,
  um comando que não existe. Ninguém conseguia atualizar. Agora a recusa aponta o comando real,
  e `tars sync --upgrade` é a troca de versão **declarada**: reescreve `.ai/base` e
  `.ai/tars.lock` para o motor atual e registra `upgrade declarado: Tars X -> Y`.
- `sync` sem `--upgrade` continua recusando a divergência (nada escrito) — o motivo da dev.19
  (sync com o motor errado apagava item da base) segue valendo.
- **`tars upgrade-notes` no binário publicado.** O catálogo embutido não trazia o
  `CHANGELOG.md`, e o comando falhava com "CHANGELOG.md ausente no catalogo". Agora vem junto.
- **Lock em versão que o CHANGELOG não conhece** (esquema antigo, ex.: `1.0.0`): o
  `upgrade-notes` dizia "já em dia" e escondia tudo; agora mostra todas as notas até a atual
  e avisa por quê.

### Por que
Achado pelo seo-brain e pelo Kipp ao atualizar para a dev.19: o lock vinha de `1.0.0`
(esquema de versão antigo), a única saída citada pelo erro não existia e o `upgrade-notes`
do binário não tinha o CHANGELOG.

### Arquivos impactados
`tools/framework/tars-sync.mjs`, `tars.mjs`, `tars-upgrade.mjs`, `tars-embed-catalog.mjs`,
`tars-release-notes.mjs` (+ testes), `.github/workflows/release.yml`, `docs/adocao.md`.

### O que o consumidor faz
Repo que publica release: troque o corpo da Release por
`tars release-notes --version <V> --dist <dir> --image <img@digest> --repo <Org/repo> --run <url> --prev <tag> --out notes.md`
(o `release.yml` do Tars é o exemplo). Sem a seção da versão no CHANGELOG o comando falha — de propósito.

Para sair de qualquer versão anterior (inclusive lock `1.0.0`): troque o binário e rode
**`tars sync --upgrade`**, depois `tars upgrade-notes --from <versão antiga>`, `tars doctor` e
`tars adopt`. Quem já está na versão do motor não muda nada.

## 0.0.1-dev.19

### O que mudou
- **Binário publicado por padrão.** Toda tag `v*` compila `tars-linux-amd64` e
  `tars-linux-arm64` (glibc) e as variantes `-musl` (Alpine), prova cada um rodando na sua
  libc e arquitetura, anexa à Release com `sha256sums` e publica
  `ghcr.io/huldlabs/tars:<versão>` (só o binário, com atestação de procedência). O binário
  **embute o catálogo**: roda sem checkout e sem `TARS_HOME`. Instalação e uso em imagem:
  [`docs/adocao.md`](docs/adocao.md) §1.
- **`tars adopt` (novo).** Roteiro de adoção de repo que já existe, **só leitura**: lista o
  que falta (manifesto, base, hooks, gates locais, linha de base, doutrinas, segredos,
  memória, BACKLOG/HANDOFF) com o comando de cada item e acusa hook escrito à mão fora do
  Tars.
- **Linha de base da adoção: `tars gates baseline [--prune]`.** A dívida de hoje vai para
  `.ai/gates-baseline.json`; o gate reprova só o que é novo, e `--prune` faz a base só
  encolher. Mudou a linha isenta, a isenção cai.
- **Gates julgam só o staged e só o rastreado.** O que o commit leva é o índice, não o
  disco; arquivo fora do git não reprova commit. O `lint-swallow`, sem nada staged, julga a
  árvore rastreada (modo prova do `tars doctor`) e diz isso na saída.
- **Gates novos:** `fail-closed` (ausência de trava reprova, B2.3), `colocacao-arquivo`
  (arquivo por família, B1.1/B1.2), `healthcheck` (`--version` não é healthcheck, B6.1),
  `backup-coverage` (dir de dado fora do backup reprova, B2.6) e `no-foreign-runtime` (o
  `.ai/` copiado não exige runtime que o consumidor não usa, B1.5).
- **`tars secrets init --refs <arquivo>`** monta o bloco `[secrets]`; **`tars secrets
  git-credential`** é o helper do `git`, que entrega o token do cache só aos hosts de
  `git_hosts`.
- **`tars identity sign-setup`** liga a assinatura de commit por SSH (idempotente,
  `--force` para sobrescrever); `identity verify` sem identidade nomeia o comando que o
  **dono** roda.
- **Correções:**
  - `release-guard`: o `No-Release:` é julgado no `commit-msg` e lido também em worktree.
  - `sync`: motor de versão diferente da do lock **recusa** em vez de apagar, e nunca
    remove arquivo que um guard ou gate ainda cita.
  - `sync`: gate que importa uma lib irmã (`../lib-staged.mjs`) traz a lib junto. Antes o
    `lint-swallow` morria no consumidor com `Cannot find module` (achado no ensaio do binário).
  - `doctor`: as doutrinas `org/*` apontam `repo:caminho` relativo, sem caminho absoluto de
    container.
  - guard `block-secret-dump`: julga a **ação** (ler ou imprimir valor), não a palavra
    `secrets` no caminho.
  - `tars curation` pelo CLI volta a funcionar e repassa o `--reviewed`.
  - o caminho do perfil (`profile.toml`) recebe a plataforma injetada; o caso Windows passa
    em qualquer host.
- **Curadoria consolidada (58 itens do plano de 14/10).** Doutrinas e skills novas:
  coordenação de workers (claim/verify/expect, colisão de slot, canal = tracker), banco
  (porta × adapter, jobs duráveis, migração destrutiva em expand-migrate-contract),
  segredos (GH013 é veredito), IaC (túnel, credencial por projeto, runner isolado),
  ambiente (`.cache/`, comando longo, uv) e onde mora cada tipo de conhecimento. Mais as
  lições do Endurance: bit de execução no índice, allowlist de scanner por linha e
  verificação de origem (chave apt e sha256 fixo).
- **Tags `tars` e `sync`** no vocabulário fechado da memória.
- **Guia novo: [`docs/adocao.md`](docs/adocao.md)** — instalar, repo novo, repo existente
  passo a passo, atualizar e tabela de sintomas.

### Por que
A dev.19 fecha a curadoria de 14/10: tudo o que os consumidores (segtools, Endurance,
seo-brain, homelab) aprenderam desde a dev.18 entrou no Tars antes do corte. O binário
publicado tira do consumidor a dependência do checkout montado; a adoção com linha de base
tira o motivo do `--no-verify` em repo antigo. Os bugs do sync e do release-guard foram
reportados pelos consumidores e cada correção tem teste.

### Arquivos impactados
`.github/workflows/release.yml`, `.github/release.Dockerfile`, `tools/framework/tars.mjs`,
`tars-adopt.mjs`, `tars-gates-baseline.mjs`, `tars-embedded-runtime.mjs`,
`tars-embed-catalog.mjs`, `tars-secrets.mjs`, `tars-identity.mjs`, `tars-sync.mjs`,
`tars-doctrines.mjs`, `tars-curation.mjs` (+ testes), `.ai/gates/{lib-staged,lib-baseline}.mjs`,
`.ai/gates/{fail-closed,colocacao-arquivo,healthcheck,backup-coverage,no-foreign-runtime,
release-guard,lint-swallow}/`, `.ai/guards/block-secret-dump.sh`, `.ai/doctrines.toml`,
`.ai/tars.toml`, `.ai/governance/`, `.ai/skills/`, `.ai/memory/tags.toml`,
`.ai/curation.json`, `docs/adocao.md`, `docs/secrets.md`, `docs/curation/`.

### O que o consumidor faz
1. **Troque para o binário publicado** (`docs/adocao.md` §1) e confira `tars --version`.
   Imagem: `COPY --from=ghcr.io/huldlabs/tars:0.0.1-dev.19@sha256:<digest>`.
2. Rode **`tars sync`** e depois **`tars upgrade-notes`**.
3. Repo antigo que reprova dívida velha: **`tars gates baseline`** e comite o
   `.ai/gates-baseline.json`.
4. Rode **`tars adopt`** e siga o que ele apontar.
5. Quem usa `PAT` em arquivo ou URL para o `git`: declare `git_hosts` e troque pelo
   `tars secrets git-credential`.
6. Os gates novos só valem quando declarados no `.ai/tars.toml`. Nada muda no que você não
   declarou.

## 0.0.1-dev.18

### O que mudou
- **`tars identity` (novo comando).** A identidade de automação do PROJETO — quem a
  automação usa para falar com os hosts, de onde vem a chave e quem a autoriza. Fecha o
  bloqueio da `v0.1.0` do Endurance (TARS-BUG-5 / END-CLI-1).
  - `show [--json]` imprime ator, ref do cofre, chave e a impressão **pública** (nunca valor
    de segredo); `verify` é read-only e confere chave (0600) × cofre × `known_hosts` (pinned)
    × autorização no host, **FALHANDO nomeando o que falta**; `provision` e `revoke` são do
    **DONO (TTY)** — fora de TTY recusam. `revoke` apaga a chave local e **nomeia** os hosts a
    limpar (não escreve no host de terceiro sem ordem).
  - A chave do bot vem do **mesmo cofre do `tars secrets`** (ref `op://` em `[identity].bot`);
    o `fingerprintDe` e o `spawnOp` são reusados — nada de lógica própria no consumidor
    (doutrina D3/R5 do Endurance). Desenho em `docs/identity.md`.
- **`tars sync` simétrico (3 bugs reportados pelo coord do Endurance, 14/10).**
  - **A1 (END-SYNC-1/TARS-BUG-2):** guard de conteúdo não vai mais para o `PreToolUse:Bash` —
    o matcher é **declarado** no manifesto (`[hooks.guard] "daneel-acoes" = "Edit|Write"`);
    default segue `Bash|PowerShell` para guard de shell.
  - **A2 (END-SYNC-2/TARS-BUG-3):** o que sai da declaração (ou do catálogo) **sai da base
    copiada** — guard fantasma deixa de ficar vivo. A posse é o lock; arquivo posto à mão
    pelo consumidor fica intacto.
  - **A3 (END-SYNC-3/TARS-BUG-4):** declarar gate de hook git **basta** — o sync cria
    `.githooks/` e liga `core.hooksPath` sozinho; o `init` **avisa** que sem gate o repo
    comita sem gate.
- **A-cap: o orçamento de boot não pode zerar o índice com store cheio.** A guarda cobria o
  store vazio, não o `cap`; agora `cap === 0` com memória cheia **falha alto** nomeando a
  contagem e o teto (foi assim que o `INDEX.md` do segtools perdeu 264 entradas).
- **Regra nova (D-1, decisão do dono 14/10):** matriz única de **quando perguntar e quando
  decidir** — desconhecido/irreversível/produção → pergunta; reversível dentro do write-set →
  decide e entrega. Substitui as versões conflitantes em `.ai/rules/principles.md`.
- **Curadoria (F1/F2):** ponteiros de `endurance`/`lazarus`/`dotfiles` criados no
  `.ai/curation.json`; `docs/CURATION.md` §5 ganha a segunda metade da regra — **conhecimento
  não commitado não avança o ponteiro**.

### Por que
Os três bugs de sync vinham de um mecanismo só (o sync só acrescentava e amarrava tudo ao
Bash); o Endurance travava a `v0.1.0` na ausência do `tars identity`; e o índice zerado era
uma perda silenciosa de conhecimento. Cada correção tem teste no próprio repo (o Tars é o
primeiro consumidor da regra).

### Arquivos impactados
`tools/framework/tars-identity.mjs` (+ teste), `tars-sync.mjs` (+ teste), `ai-memory.mjs`
(+ teste), `tars.mjs`, `.ai/rules/principles.md`, `.ai/curation.json`, `docs/CURATION.md`,
`docs/identity.md`, `BACKLOG.md`.

### O que o consumidor faz
Rodar **`tars sync`** — o sync passa a ser simétrico (remove guard que saiu) e a ligar
`.githooks` sozinho quando você declarar gate de hook git. Declare `[identity]` se quiser o
`tars identity`. Nada muda no que você não declarou. Uma dívida nomeada entra no BACKLOG:
`SYNC-PRE-TOOL` (o sync ainda derruba hook manual do `PreToolUse`; pré-existente no HEAD).

## 0.0.1-dev.17

### O que mudou
- **Curadoria do ecossistema: 10 absorcoes, generalizadas, sem dado de projeto.** O
  conhecimento que vivia espalhado nos repos vizinhos (memoria, licoes, handoffs, estudos)
  sobe ao catalogo. **Nenhuma e' escrita do zero: todas passaram por R1 (procurar a versao que
  ja existia) e sao portadas da origem, com a origem registrada** — ver `docs/CURATION.md` §3.
  - **`senior-research`** (skill **portada do `ai-brain`**, `.ai-brain/skills/senior-research` —
    nao e' nova e nao foi reescrita; o Tars passa a ser a fonte). Pesquisa com sub-perguntas
    antes de buscar, cada afirmacao com **fonte datada**, `nao encontrado` explicito em vez de
    inferir, veredito de uma linha por sub-pergunta com confianca, marcacao DET/LLM/EXT como
    criterio de desenho.
  - **`backup-restore`** (skill portada de `homelab-infra/docs/restaurar-nuc.md` +
    `seo-brain/docs/BACKUP.md`). Um repositorio por contexto; snapshot completo e
    auto-contido; retencao **declarada** com o motivo do horizonte; **restore AO LADO, nunca
    por cima**; **prova de restore agendada** (backup so e' real quando restaura); fonte unica
    do que existe, reconciliada nos dois sentidos.
  - **`ambiente`** (regra de boot nova). **Nunca cruzar sistemas de arquivos**: a ferramenta
    roda do mesmo lado do repo; atravessar (9P/DrvFs) muda o COMPORTAMENTO (watcher que nao
    dispara, symlink quebrado, chmod que nao cola); falhe ALTO em caminho nao-Linux.
  - **`telemetria`** (portada de `homelab-infra/docs/estudos/2026-10-13-telemetria*.md` +
    decisao do dono 14/10). Telemetria e' **capacidade CORE**: hooks antes/depois/falha
    em tudo que o framework registra (rota, job, CLI, evento, acao de modulo) + porta neutra
    `ctx.telemetria` (`evento/medir/span`), **no-op por padrao**. A implementacao (OTel) e'
    **plugin** que assina os hooks; core/modulos/plugins **nunca** importam SDK OTel. Nomes
    `<modulo>.<coisa>` + semconv oficial; **sem segredo/PII** em atributo (allowlist no
    plugin). Dedup/amostragem/alertas no **coletor**, nunca no app; coletor fora nao derruba
    app; liga/desliga por app/modulo/plugin na ficha (desligado = custo ~zero e comportamento
    identico). Criterio de aceite: teste prova "desligado nao emite" e "comportamento
    identico ligado/desligado".
  - **`iac`** (portada de `homelab-infra` README/`decisoes.md`/`gitops-docker.md`; pyinfra+Pulumi
    vem do Fabber). Infra por ficha: a declaracao e' a fonte unica do que existe;
    FQDN nunca IP; apelido de painel e' codigo versionado; a receita **fecha com checagem que
    falha alto** ("rodou" != "provou"); bootstrap (provisionar) separado da reconciliacao
    (convergir); o manual fica escrito como manual.
  - **D18 em `versionamento-de-extracao`**: extraido nasce versionado (`0.0.1-dev.N`); toda
    mudanca VISIVEL no consumidor sobe o `N`; a versao e' a do catalogo, nao a do app.
  - **`agent-coordination`** (extensao): a credencial carrega o **recurso** que autoriza, nao
    so o ator (identidade presa ao projeto A nao escreve no B — BR-IAM-004); e o **revisor de
    cobertura** como papel separado do adversarial (pega o item SEM status, o que o autor
    esqueceu).
  - **`segtools-database`** (extensao): **reconciliar o schema ANTES de portar** — medir o
    delta por OBJETO contra o banco vivo; "o gap e' so o lado X"; migration aplicada nunca se
    reescreve (o delta e' migration NOVA).
- **`tars curation`** (comando novo) + **`docs/CURATION.md`**: a rotina de curadoria por
  **ponteiro** — liga a metodologia que ja' existia (retrospectiva `EVOLUTION` + `tars
  promote` + o mapa origem→destino do `skills-absorvidas`) num fluxo so'. Le' so' o delta
  `<ponteiro>..HEAD` dos **caminhos de conhecimento** dos repos vizinhos; ponteiro em
  `.ai/curation.json` (dado, como o `.ai/tars.lock`); **idempotente** (sem commit novo, nao
  faz nada); `--advance` grava o HEAD lido. O registro origem→destino→situacao e a secao "o
  que NAO entra e por que" vivem em `docs/CURATION.md`.

### Por que
- A fatia 1 (inventario do conhecimento do ecossistema, 13/10) mediu 11 temas: 5 COVERED, 1
  PARTIAL e 5 MISSING. As absorcoes acima fecham os MISSING e o PARTIAL; a rotina fecha o
  buraco que sobrava — o inventario era um retrato que envelhecia.
- Sem a rotina por ponteiro, cada absorcao virava releitura manual de todos os repos. Com o
  ponteiro, a rodada le' so' o que ANDOU.

### Arquivos impactados no consumidor
- `.ai/base/skills/{senior-research,backup-restore,telemetria,iac}/` (portadas; `senior-research`
  veio do `ai-brain`), `.ai/base/skills/agent-coordination/SKILL.md`,
  `.ai/base/skills/segtools-database/SKILL.md`, `.ai/base/rules/ambiente.md` (nova),
  `.ai/base/governance/versionamento-de-extracao.md` — os itens que o consumidor DECLARAR em
  `[tars].skills`/`rules`/`governance` passam a chegar.
- `tools/framework/tars-curation.mjs` e `docs/CURATION.md` sao do CATALOGO (motor + doc), nao
  vao para `.ai/base/`.

### O que o consumidor faz
Rodar **`tars sync`** e declarar o que quiser usar no `.ai/tars.toml`:
`skills = [..., "senior-research", "backup-restore", "telemetria", "iac"]` e
`rules = [..., "ambiente"]`. Depois, **`tars upgrade-notes`** imprime so' estas notas.
Nada muda no comportamento do que o consumidor ja' tem — as skills so' carregam quando
declaradas e a regra `ambiente` so' entra se declarada.
## 0.0.1-dev.16

### O que mudou
- **Doutrina de OPERACAO DE HOST ganha gate real (B1.1/B1.2).** Duas regras que so'
  existiam na cabeca de quem escreve o `compose up` entram no catalogo com prova que REPROVA:
  - **`operacao/layout-srv`** — o dado de um app mora em `/srv/<amb>/<app>/{data,conf}`
    (ambiente `dev|stg|prod`); `/data`, `/mnt/...` e `/srv/prod` sem app REPROVAM. Bind mount
    sempre; volume NOMEADO do Docker esconde o dado dentro do engine.
  - **`operacao/ambiente-e-projeto-compose`** — o ambiente e' o **projeto Compose**
    (`name: <app>-<amb>`); o `profiles:` NAO serve (sobe a stack errada calado) e todo bind
    tem `source:` (sem fonte = volume anonimo).
  O gate `.ai/gates/doutrina-operacao.mjs` julga caminho (`--str`) e nome (`--name`); o
  linter do HOST (`--path /srv`) mora no consumidor. O `esquema` de cada linha e' o que a
  prova literal reproduz.
- **ADRs da org como LINHAS do catalogo (B4.3).** As decisoes transversais da HuldLabs
  deixam de morar so' no repo `huldlabs/adr`: entram 5 linhas no `.ai/doctrines.toml`, com
  fonte e prova por linha — **binario portatil**, **manifesto como dado**, **SGBD do
  ambiente**, **outbox na mesma transacao** e **canal indisponivel degrada**. O gate de
  conformidade de cada uma e' divida nomeada (SEM GATE com motivo), nunca PHANTOM.
- **`acessos/daneel.md` gerado** no repo privado `HuldLabs/huldlabs` pelo mecanismo pronto
  (`tars acessos daneel`) — hosts, orgs, repos e ferramentas; so' nomes, nenhum valor de campo.

### Por que
B1.1/B1.2: o dado do host nao tinha lugar cobrado, entao cada host organizava do seu jeito e o
backup nao achava o arquivo (volume nomeado). B4.3: o proprio ADR-0002 manda a decisao vir para
o Tars; enquanto ela mora so' no `huldlabs`, cada consumidor a redescobre.

### Arquivos impactados no consumidor
- Novos no catalogo: `.ai/gates/doutrina-operacao.mjs` + `GATE-doutrina-operacao.md`; 5 linhas
  `org/*` e 2 `operacao/*` no `.ai/doctrines.toml`. O consumidor declara a MESMA doutrina com a
  propria fonte (`doutrina-operacao.md`) e a propria prova (`--path /srv`).

### O que o consumidor faz
Rode **`tars sync`**. Quem opera host declara as duas doutrinas `operacao/*` no proprio
`.ai/tars.toml` apontando o linter do seu host; `tars doctor` deve sair sem PHANTOM novo.

## 0.0.1-dev.15

### O que mudou
- **O gerador do indice de memoria nunca sobrescreve um indice CHEIO por um `(vazio)`
  calado** (bug A4). Quando a fonte vinha vazia ou ilegivel, `ai-memory.mjs index`
  gravava o `INDEX.md`/`LEDGER-INDEX.md` com `(vazio)` e as linhas ja' commitadas sumiam
  (caso real: 314 linhas, 530455d8). Agora `assertNotClobberingEmpty` RECUSA apagar N
  linhas por um indice vazio, nomeia o arquivo e a contagem, e so' esvazia com `--force`.
- **Nova doutrina `operacao/nada-em-prod-sem-ordem` (B1.4)**: nada em producao
  (`docker compose up/down`, `systemctl restart`, `kubectl apply`, `helm upgrade`, `git
  push --force`) muda sem a ORDEM DIRETA DO DONO. O gate `.ai/gates/prod-guard` barra a
  MUDANCA no `PreToolUse`; a ordem viaja na linha (`TARS_PROD_ORDER=<data/motivo> <cmd>`).
  Leitura (`ps`, `status`, `get`, `curl`) passa livre. Regra tambem no guard de todo
  consumidor (`.ai/guards/block-destructive-commands.sh`) e na regra de boot
  (`.ai/rules/principles.md`).
- **O aceite do worker e' a PROVA reproduzida pelo coordenador** (B3.3): o modelo de prompt
  (`.ai/skills/agent-coordination/worker-prompt-vivo.md`) passa a exigir o teste
  comportamental — nao o atalho `--check` nem assercao de string — e a regra "doc oficial
  citada antes de criar/ajustar receita".

### Por quê
A4: um indice apagado calado custa a memoria inteira do projeto (o boot perde a
operacional). B1.4: um `compose up` sem ordem derruba a stack que o dono administra e o
agente nao sabe reerguer. B3.3: "verde no `--check`" nao prova o comportamento; o aceite
so' vale com a prova que o coordenador reproduz.

### Arquivos impactados no consumidor
- `.ai/guards/block-destructive-commands.sh` e `.ai/rules/principles.md` (via `tars sync`)
  passam a carregar a regra B1.4. O gate `prod-guard` chega ao `PreToolUse` do harness.
- O gerador de indice (`ai-memory.mjs`) recusa clobber vazio: quem rodava `index` sobre uma
  fonte vazia passa a ver erro em vez de perder o indice.

### O que o consumidor faz
Rode **`tars sync`** para receber a regra de boot e o guard atualizados. Se de proposito
precisar esvaziar um indice, use `node ai-memory.mjs index --force`.
## 0.0.1-dev.14

### O que mudou
- **Identidade de automação (Daneel) entra fechada — os 3 furos da curadoria.** A branch
  `feat/daneel-agente` (skill + `tars acessos` + doutrinas) ganha o que faltava para mergear:
  - **As 4 doutrinas `daneel/*` têm gate.** `hermes-perfil-padrao` e `autoedicao-desligada`
    passam a reprovar quando a skill perde a declaração (prova que REPROVA, não `test -f` que
    sempre passa); `stop-conditions` aponta para o gate novo.
  - **`.ai/gates/daneel-acoes/`** cobra as 3 condições de parada que só existiam como prosa:
    **force-push**, **push em repo público** e **escrita no cofre** (`op item edit`, `tars
    secrets set`). `PreToolUse` que bloqueia antes do dano; override só do operador por
    `DANEEL_ALLOW=1`.
  - **`tars acessos check [--out <arquivo>]`** implementa o **drift**: regenera, testa cada
    acesso de verdade e compara com o inventário commitado — divergência sai nomeada e o exit
    vira ≠ 0. A data de geração sai da comparação (ruído).
- **`tars acessos daneel` cobre os hosts reais e o PAT por env.** Hosts por nome E IP da LAN
  (`nuc.czul.net`/10.0.0.220, hermes 10.0.0.200, pve 10.0.0.3); PAT do GitHub por
  `GH_TOKEN`/`GITHUB_TOKEN` (nunca arquivo/URL); SSH pelo helper da Daneel (`DANEEL_SSH` ->
  `nuc.sh`/`daneel-ssh.sh`).
- **Regra nova do dono (11/10): bug do Tars reportado vira release.** Entra em
  `.ai/rules/principles.md` (boot de todo consumidor), no `README.md` (ponteiro) e no
  `BACKLOG.md` novo (seção `## Bugs reportados por consumidores` com repo · data · reprodução).
- **Prompt vivo de worker:** `BLOQUEIO: sem acesso` só vale com o caminho da **Daneel**
  exercitado (comando + saída) — o acesso de automação não é do worker, é do bot.

### Por que
A branch da Daneel declarava as doutrinas `daneel/*` com `gate = "nenhum"` e uma prova `test -f`
que **sempre passa** (nunca reprovava nada) — a dívida estava nomeada no próprio
`.ai/doctrines.toml` ("Fechar quando o guard ganhar as tres regras") sem ninguém escrever o
guard. O inventário era uma foto que envelhecia calada: gerava e ordenava para o diff, mas nunca
comparava. E o "não tenho acesso" de worker virava bloqueio sem teste, contra a ordem do dono
(o acesso de automação é do bot, não do humano atrás do agente).

### Arquivos impactados no consumidor
- `.ai/rules/principles.md` (regra nova) · `.ai/skills/agent-coordination/worker-prompt-vivo.md`
  (regra nova) · as doutrinas e a skill chegadas pelo `tars sync`.
- Novos no catálogo: `.ai/gates/daneel-acoes/`, `BACKLOG.md`.

### O que o consumidor faz
Rodar **`tars sync`** e, se declarou a skill `daneel`, registrar o gate `daneel-acoes` no
`PreToolUse`/matcher `Bash` do harness (o `tars sync` gera o wiring; confira com `tars doctor` —
as 4 doutrinas `daneel/*` devem sair `OK`, não `SEM GATE`). Quem usa `tars acessos daneel` ganha
o `check` de drift e os hosts/PAT novos sem mudar nada.

## 0.0.1-dev.13

### O que mudou
- **Nova governanca `novo-repo`**: o **método único de nascer um repo/app** do ecossistema,
  em 8 passos — criar no GitHub (org certa, privado), README com papel e **origem do nome**,
  `BACKLOG.md` no commit inicial (decisões com fonte, fila com aceite, armadilhas, em
  aberto), `tars init` + `tars sync`, versão `0.0.1-dev.1` + CHANGELOG, ADRs, registro no
  README do `huldlabs` e repo irmão em `~/projects`.
- **Modelos em `templates/`**: `README.tpl.md` e `BACKLOG.tpl.md` (o esqueleto a preencher),
  com `templates/README.md` apontando o molde real (`HuldLabs/morse` `e1acf06`).
- A doutrina declara a **prova** (o `tars doctor` cobra por repo que a executou: README com a
  origem do nome, BACKLOG com as 4 seções, `.ai/tars.toml`, `CHANGELOG` em `0.0.1-dev.1`,
  `docs/adr/*.md`).

### Por quê
Decisões tomadas em conversa se perdem quando o repo nasce só com um README e a próxima
sessão recomeça do zero (`app-novo-nasce-com-backlog`, dono 10/10). O método congela o que
foi decidido no commit inicial, com a fonte de cada decisão, e faz o repo nascer consumidor
do Tars. Primeiro uso: o SELD (`HuldLabs/seld`, 11/10/2026).

### Arquivos impactados no consumidor
- Nenhum arquivo é reescrito no consumidor por esta versão: `governance/novo-repo` só chega a
  quem **declarar** `novo-repo` na lista `governance` do `.ai/tars.toml`. Quem declarar recebe
  `.ai/base/governance/novo-repo.md` no próximo `tars sync`.

### O que o consumidor faz
Nada é obrigatório. Para ter o método ao lado dos outros: adicione `"novo-repo"` à lista
`governance` do `.ai/tars.toml` e rode **`tars sync`**. Os modelos em `templates/` moram no
catálogo (o consumidor os consulta em `$TARS_HOME/templates/`) e não são copiados.

## 0.0.1-dev.12

### O que mudou
- **Os hooks gerados pelo `tars sync` nascem executáveis também no INDICE do git.** O git
  decide se roda um hook pelo modo do arquivo no indice, nao pelo disco. Um consumidor que
  tinha `.githooks/prepare-commit-msg` versionado como `100644` continuava com o hook
  IGNORADO ("was ignored because it's not set as executable") mesmo depois de o sync
  reescrever o conteudo: o `checkout`/clone restaurava o `100644`.
- O gerador agora conserta as duas testemunhas: `chmod 0o755` no disco e
  `git update-index --chmod=+x` no indice, quando o hook ja' esta' rastreado e o modo esta'
  errado. Hook ainda nao rastreado, ou projeto fora de um repo git, ficam como estavam
  (o disco basta) — sem falha.
- A idempotencia deixou de ser cega ao modo: conteudo identico mas bit de execucao errado
  agora e' corrigido em vez de pulado.

### Por quê
O modo do INDICE e' o que o git consulta para executar o hook; alinhar so' o disco deixava o
consumidor com o gate morto calado — exatamente o que a R4 proibe.

### Arquivos impactados no consumidor
- `.githooks/pre-commit`, `.githooks/commit-msg`, `.githooks/prepare-commit-msg` (modo
  corrigido no disco e no indice; conteudo inalterado).

### O que o consumidor faz
Rodar **`tars sync`** num checkout com `.githooks/` rastreado: os hooks passam a `100755` no
indice. Confirme com `git ls-files -s .githooks` (deve mostrar `100755` nas tres linhas).

## 0.0.1-dev.11

### O que mudou
- **O item `contracts/binary-manifest/v1` entra no catalogo** (ADR-0002 D3, D7, D8.3): o
  **JSON Schema draft 2020-12** do manifesto que um binario publica em `GET /manifest` e
  `<bin> manifest --json` — contrato, capacidades, tools de MCP, menu, rotas, configuracoes,
  permissoes, eventos/hooks e `tablePrefix`. A tela e **modelo de pagina** (`layout` +
  `blocks[].kind`), nunca HTML: o schema recusa `html`/`template`. Vem com um
  **teste de conformidade** (`conformance.mjs`, sem dependencia) e o exemplo minimo do Kipp.
- **A area `contracts` no `tars sync`**: o consumidor declara `contracts = ["binary-manifest/v1"]`
  no `.ai/tars.toml` e o item chega em `.ai/base/contracts/binary-manifest/v1`, com sha256 no
  `.ai/tars.lock`.
- **A conformidade de prefixo (D7)** como funcao reutilizavel (`prefix-conformance.mjs`): dado o
  cliente e o prefixo, lista os objetos do schema pelo `pg_catalog` (tabela, indice, sequencia,
  view, matview, tipo, constraint) e reprova qualquer um sem o prefixo.

### Por quê
O ADR-0002 diz que o schema do manifesto e o teste de conformidade moram no catalogo — terreno
neutro que o binario e o hospedeiro ja consomem: nenhum dos dois depende do outro. Faltava o item.

### Arquivos impactados no consumidor
- `.ai/base/contracts/binary-manifest/v1/**` (novo), depois de declarar `contracts` no `.ai/tars.toml`.
- `.ai/tars.lock` (entra a chave `contracts/binary-manifest/v1`).

### O que o consumidor faz
Rodar **`tars sync`** com `contracts = ["binary-manifest/v1"]` no `.ai/tars.toml`. O teste de
conformidade roda na suite do Tars; nada muda para quem nao declara a area.

## 0.0.1-dev.10

### O que mudou
- **O hook `prepare-commit-msg` gerado pelo `tars sync` volta a rodar no consumidor.** Ele
  procurava o motor em `$root/tools/framework/tars.mjs` — a raiz do CONSUMIDOR, que nunca tem
  esse arquivo (o sync copia só `.githooks/` e `.ai/`). Em qualquer consumidor o hook saía com
  **exit 1 e quebrava TODO commit**; no próprio Tars funcionava por acidente (lá o fonte existe).
- Agora o hook resolve o motor como o `.githooks/pre-commit` já fazia:
  `${TARS_HOME:-/projects/tars}` — (1) `$TARS_HOME/dist/tars`, (2) `tars` no PATH,
  (3) `$TARS_HOME/tools/framework/tars.mjs`, (4) `node "$root/tools/framework/tars.mjs"`.
  **Sem fallback calado**: motor ausente sai != 0 nomeando os quatro caminhos procurados.
- `tars hooks` deixou de exigir `TARS_PROJECT`: sem argumento, o cwd do hook **é** o projeto
  quando tem `.ai/tars.toml` (o hook roda com o cwd na raiz do consumidor).

### Por quê
O consumidor recebe do catálogo só o que o `sync` copia. Supor o motor dentro dele contradiz
o contrato: o motor mora no catálogo e o `TARS_HOME` é a variável de contrato que o aponta.

### Arquivos impactados no consumidor
- `.githooks/prepare-commit-msg` (regravado), `.githooks/pre-commit` e `.githooks/commit-msg`
  (mesmo corpo de geração: `$TARS_HOME` com default e a fonte do catálogo).

### O que o consumidor faz
Rodar **`tars sync`** de novo (e `tars upgrade-notes`, se quiser as notas): os hooks são
regravados e os commits voltam a funcionar. Sem a variável `TARS_HOME` valem os defaults, mas
aponte `TARS_HOME` para o catálogo quando ele não estiver em `/projects/tars`.

## 0.0.1-dev.9

### O que mudou
- **`tars secrets`** (`refresh | exec | check`): o cofre do PROJETO deixa de ser reinvenção de
  cada consumidor. O módulo novo (`tars-secrets.mjs`) porta a lógica do `secrets.mjs` do
  segtools e a parametriza pela tabela `[secrets]` do `.ai/tars.toml` — o Tars é o catálogo,
  quem declara é o consumidor.
- **Três camadas com merge campo a campo**: (1) **embutido** no Tars — só estrutura, nomes de
  campo e caminhos **locais** (`~/.config/tars/<projeto>/`); **nenhuma ref `op://` e nenhuma
  identidade** no catálogo. (2) **perfil do usuário**, fora do repo
  (`~/.config/tars/profile.toml`; Windows `%APPDATA%\tars\profile.toml`) — as refs pessoais
  (`age_key_ref`, `bot`, `allowed_signers`). (3) **projeto** (`.ai/tars.toml [secrets]`), que
  sobrescreve o perfil campo a campo. Ref que nenhuma camada declara **falha alta nomeando o
  campo**. O campo da chave age chama-se `age_key_ref` em toda camada (o antigo nome interno
  `cofre` saiu: o mesmo nome nos tres lugares).
- **Ref da chave age por PROJETO (o padrão)**: o perfil declara `age_key_ref_pattern` com o
  placeholder único `{projeto}` (resolvido pelo nome do diretório), e não uma ref fixa por
  máquina — assim cada projeto tem a sua chave. Padrão sem `{projeto}` **falha alto**. Um
  `age_key_ref` pronto (perfil ou projeto) vence o padrão; `bot`/`allowed_signers` são por
  PESSOA e seguem ref pronta. `check` mostra a origem `perfil(padrao)` ou `projeto`.
- `tars secrets check` ganha a linha **`refs`**: a **camada de origem** de cada ref
  (`embutido | perfil | projeto`), nunca o valor.
- `source="automation"` força **`OP_BIOMETRIC_UNLOCK_ENABLED=false`** no env do spawn do `op`
  (não há dono nem leitor biométrico nesse caminho); com `owner` nada é forçado.
- `key_scope` (`project` | `machine`) e `source` (`automation` | `owner`) **obrigatórios**, sem
  fallback entre fontes. `project` exige a ref `age_key_ref`; `machine` proíbe `age_key_ref` e `sops_config`
  versionado — cada violação grita com a lista de valores válidos.
- **Um wrapper único para `op`/`sops`**: toda ref é conferida como `^op://` antes do spawn
  (inválida = erro que **não** ecoa o valor) e o stderr volta **redigido** (valor de segredo
  conhecido vira `***`) — nunca `>/dev/null`.
- `check` reprova o **template** com `op://` fora de `{{ }}` (comentário incluso: o `op run`
  resolve qualquer um) e o template que cita a ref da **chave age** — a chave vem só do manifesto.
- `exec` roda por **argv, sem shell**: `;`/`|`/`$()` são dado, não sintaxe; o filho não herda
  `OP_*`/`SOPS_AGE_KEY` e recebe só `SOPS_AGE_KEY_FILE`.
- **`.ai/governance/segredos-e-identidade.md`** (novo, distribuído pelo `tars sync`): a seção
  **segredos e identidade** com 11 lições, cada uma com a regra, o incidente que a produziu e o
  gate — o dia 08/10 (o `op` ecoando a chave age; a `{{ op://… }}` inerte no `op run`) vira
  régua, não anedota.

**Correções da revisão (S1-fix), ainda dentro de dev.9:**
- `key_scope="project"` **relê a chave a cada `refresh`** (`op read --out-file` para um temporário
  0600 ao lado da chave, promovido por rename só se vier inteiro). O `existsSync` antecipado vale
  só para `machine`: com a chave do cofre, ele manteria o cache cifrado para um recipient que
  já não existe quando a chave roda — falha longe da causa.
- O template passa a ser resolvido por **`op run --env-file=<template>`** com o helper
  `tars-secrets-inject.mjs` (porte do segtools), e não por `op inject`: valor **multilinha**
  (chave de assinatura) sobrevive ao cache, que é JSON — nos dois formatos do `inject` ele
  quebra, um com JSON inválido e o outro truncado em silêncio.
- **`reapResiduo`** (porte do segtools): o `refresh` apaga o texto claro que um refresh **morto**
  deixou em `os.tmpdir()` (o `finally` não roda em `kill -9`/OOM). A decisão é por **PID** — dir
  de processo vivo é preservado; nome sem PID (esquema antigo) não é tocado.
- `check` ganha a linha **`token`** (`source="automation"`): existe, não vazio e modo `0400`/`0600`
  (ACL no win32) — lê o arquivo só para saber se está vazio, nunca o conteúdo.
- A linha **`ambiente`** do `check` acusa só o que aponta para a fonte
  (`OP_SERVICE_ACCOUNT_TOKEN`, `OP_CONNECT_TOKEN`, `OP_CONNECT_HOST`, `OP_SESSION_*`,
  `SOPS_AGE_KEY`); um `OP_*` qualquer do app era ruído.
- **`tars secrets rotate`** (S2): a rotação da chave age. É **do dono** — `source="automation"`
  recusa alto, e `owner` ainda exige ator humano **e** TTY. `key_scope="machine"` apaga a chave
  e o cache locais e refaz; `key_scope="project"` percorre 8 passos **retomáveis** por
  `<dir>/rotate.state` (o estado guarda o passo que ainda falta rodar): plano com `[s/N]` →
  `age-keygen` num `.rotate` ao lado da chave → identidade NOVA no item do cofre pelo
  **template** (`op item get`/`item edit --template`, **nunca por argv**) → confere lendo de
  volta do cofre (recipient tem de ser o novo, senão para **sem tocar nada local**) → recifra
  os versionados (troca o recipient no `.sops.yaml` e `sops updatekeys` em cada arquivo de
  `sops_files`; sem a lista, **falha alto**) → só então troca a chave local e refaz o cache →
  verifica (check ok, cada versionado decifra **só** com a nova, nenhum cita a velha) → fim
  (apaga estado e temporários, imprime o que o dono commita). A chave velha só sai no passo 6.
- **`tars secrets token set`** (S2): lê o token NOVO do **stdin oculto** (sem eco, nunca argv),
  grava `<token_file>.novo` 0600 e só o promove se `op whoami` o aceitar **sozinho** (sem sessão
  do app, biometria `false`) — recusou, o antigo continua e o `.novo` some. A mensagem final manda
  revogar o antigo no 1Password **só depois** de rodar isto em todas as máquinas de automação.
- **`token_expires`** (`AAAA-MM-DD`, perfil ou projeto, mesmas camadas): a linha `token` do
  `check` **falha** quando vencido, **avisa** a menos de 14 dias e diz `sem data` quando o campo
  não existe. Data malformada grita.

**Correções da revisão (S2-fix), ainda dentro de dev.9:**
- `rotate` (escopo `project`) passa a ser **retomável POR PASSO** — morrer logo **depois da ação**
  de qualquer passo (2..7) não deixa mais a rotação presa. O caso que travava era o **passo 6**:
  morte entre o `rename` da chave e o fim do `refresh` deixava o `.rotate` já renomeado, e a
  retomada tentava renomear de novo (**`renameSync` ENOENT**). Agora, sem o `.rotate`, ele confere
  que a chave local **é** a nova e segue para o `refresh`.
- Cada passo pergunta antes de refazer: o `.rotate` que já existe é **reaproveitado** em vez de
  gerar uma chave nova (gerar outra depois de o cofre já citar a primeira não teria volta); o
  cofre que **já tem** a identidade nova não é reescrito (passo 3, e a leitura de volta virou um
  helper que também serve ao passo 4); o versionado **já recifrado** é pulado no passo 5, o que
  deixa um `updatekeys` abortado no meio do lote retomar só pelo que falta.
- **Escrita no cofre atrás de uma interface** (`ESTRATEGIAS_COFRE`, campo `age_key_write`),
  **nunca por argv**: `template` (**default**, o de hoje — JSON do item inteiro com o campo
  trocado), `template_parcial` (só o campo alterado volta ao cofre) e `documento`
  (`op document edit <doc> <arquivo>`, com a ref apontando para um documento). O default só muda
  quando a prova real com o cofre decidir.
- Testes: **morte simulada depois da ação de cada passo 2..7** (`hooks.aposPasso`) e a retomada
  tem de terminar no **mesmo estado final** do caminho feliz — mais as três estratégias com stub.

**Manipulação segura de segredos (S2b) — `tars-secrets-ops.mjs` (novo), ainda dentro de dev.9:**
- **Um parser de endereço só** (`parseEndereco`), e o **tipo** que ele decide é o que o resto do
  módulo consulta: `op://cofre/item/campo`, `file:<caminho>`, `env:<NOME>` e `cache:<NOME>`.
  Endereço malformado **não é ecoado** — o argumento pode ser o segredo no lugar errado.
- `compare <a> <b>`: **tempo constante** (`crypto.timingSafeEqual` sobre os dois lados
  preenchidos até o maior deles; o comprimento entra no veredito **depois** do compare, nunca
  como atalho antes). Imprime só `igual`/`diferente`; exit 0/1.
- `fingerprint <a>`: só **identidade pública** — `age-keygen -y` para uma chave age,
  `ssh-keygen -lf` da pública derivada para uma SSH; qualquer outra coisa recusa com
  `sem identidade publica; use compare` (não existe impressão de senha). Origem no cofre passa
  por `op read --out-file` num tmp 0600 — **nunca stdout**.
- `set <op://...>` é **do dono** (`source=owner`, TTY, ator humano): o valor vem do **stdin
  oculto**, de `--from-file <arq 600>` ou de `--from <endereco>` — **nunca por argv**. A escrita
  reusa a estratégia `age_key_write` da S2 (`template` completo por default) e o comando **relê e
  compara em memória** antes do ok.
- `copy`/`move`: leem, gravam e **confirmam com `compare`**; o `move` só apaga a origem **depois**
  da confirmação — compare falho preserva a origem, que é o único lugar onde o valor existe.
- `rm <a>` com `[s/N]` mostrando só o endereço: cofre **arquiva** (`op item delete --archive`,
  nunca apaga de vez); `file:` apaga; `env:` remove a **linha** persistente do rc/profile
  indicado (`--em <arquivo>`, mostrando `arquivo:linha`) ou `reg delete HKCU\Environment` no
  Windows, com cópia de segurança 0600 ao lado que some no fim.
- **Destino `env:` e `cache:` são RECUSADOS** em copy/move/set, cada um com a saída certa na
  mensagem: ambiente persistente (rc/profile/HKCU/runtime.env) vira segunda fonte de verdade que
  ninguém revoga, e o cache é **derivado** — o caminho é gravar no cofre e rodar `refresh`.
  Os dois valem como **origem**, e `env:` como origem de `rm` e de `scan`.
- `scan [--onde ...]`: procura segredo no ambiente do processo (`AMBIENTE_ACUSADO` + nomes do
  template), em rc/profile, em `HKCU\Environment`, no histórico de shell, nos transcripts de IA
  (`~/.claude/projects/**/*.jsonl`, sessões do opencode — **em streaming**, um `.jsonl` passa de
  100MB), no histórico do git via **`gitleaks git`** (com relatório JSON num tmp 0600: a saída
  verbosa do gitleaks imprime o segredo) e nos templates (`op://` fora do valor inteiro de
  `KEY=`, `{{ }}` em `*_REF`/`*_FILE`). Detecção = `secrets-patterns.mjs` (a MESMA lista do
  pre-commit) + os **valores do cache decifrados uma vez** e comparados em memória. Reporta só
  `arquivo:linha` (ou `local`) + o **id** do padrão; **o trecho achado nunca aparece, nem
  truncado**; exit ≠ 0 quando acha.
- `import <arquivo .env>` é **do dono**: cada `NOME=VALOR` vira **campo** do `--item
  op://cofre/item` (`partesRef` + `criar`, porque ali o campo novo **é** o trabalho), conferido
  um a um com `compare`, e imprime `NOME=op://cofre/item/NOME`. Comentário e linha de **template**
  (`op://`, `{{ }}`) ficam de fora — gravar `op://x/y/z` como valor faria do cofre um eco do
  template. A origem **não é tocada**.
- **Redação no `exec`**: fora de TTY, ou com `--redact`, a saída do filho passa por um **pipe com
  buffer rolante** do tamanho do maior valor, e todo valor do cache com ≥ 8 caracteres vira
  `***`. TTY sem `--redact` herda como sempre. O corte é sobre o **fluxo**, não sobre o pedaço:
  um valor partido entre dois `data` continua inteiro na concatenação do que o dono vê, então o
  redator só emite o que **não começa** um valor — e, quando o valor inteiro está em mãos,
  mascara e **consome** o trecho (senão o buffer ficaria preso nele, crescendo sem emitir).
- **Auditoria**: `<dir>/audit.log` JSONL **0600** com `ts`, `ator`, `comando`, endereços/nomes e
  resultado — **sem valor nem fingerprint** (um fingerprint seria um oráculo de conferência do
  segredo em cima de um arquivo que pode ir para o git por engano).
- `secrets-patterns.mjs` ganha **`findSecretsIds`** (o `id` estável, para máquina) e
  `findSecrets` passa a ser a projeção dele em rótulos: uma varredura, duas projeções — a lista
  de padrões continua sendo uma só para o hook e para o `--doctor`.

**`tars doctor` de segredos (S3), ainda dentro de dev.9:**
- O `doctor` de um projeto que declara `[secrets]` **ou** `[identity]` no `.ai/tars.toml` passa a
  incluir: (1) **tudo do `tars secrets check`** (chave, token, template, recipient, decifra,
  ambiente, refs com a camada de origem, vencimento) — o julgamento continua em **um** lugar
  (R3), o `doctor` só anexa; (2) a **idade do cache**: acima de `cache_max_dias` (default 30, novo
  campo da tabela) é **aviso** "rode `tars secrets refresh`", não falha; (3) o **transporte por
  ator** (lição 7): ator agente com remote `ssh://`/`git@`, ou `SSH_AUTH_SOCK` apontando para o
  agente do 1Password, ou `oauth_token:` em texto no `~/.config/gh/hosts.yml` (WSL/Linux sem
  keyring — só a **presença** da chave é lida, nunca o valor) **reprova**; (4) o **push por ator**
  (lição 9): ator agente com commit local não empurrado (`git rev-list @{u}..HEAD` > 0) ou **sem
  upstream** reprova; ator humano **não** é acusado; (5) um **scan rápido** (só `env` e rc —
  transcripts e git continuam no `scan` explícito). A lição 8 (identidade do bot) fica para dev.10.
- Cada linha reprovada vira uma FALHA nomeada (`segredos/<nome>`) na mesma lista de `faltando` das
  doutrinas — o exit code e o `--json` do `doctor` não precisaram de um caminho novo. Config
  inválida (ex.: `source` ausente com `[secrets]` declarado) vira **linha** de falha, não exceção:
  o `doctor` é onde o erro precisa aparecer.
- `cache_max_dias` entra na tabela `CAMPOS` (merge campo a campo, como `token_expires`).
- Testes: `tars-doctor-secrets.test.mjs` (novo) — um caso **verde** e um **vermelho** por item.

> **Antes do release de dev.9**: o dev.9 não fecha sem esta fatia (S3).

### Daneel — identidade de automação como skill
- **`.ai/skills/daneel/SKILL.md`** (novo): a persona e o contrato do **ator de automação** do
  ecossistema. Fonte única — runtimes (Hermes Agent e outros) **consomem** a skill, nunca
  redefinem a persona. Traz identidade (ela/dela, voz curta, assinatura), missão e o que NUNCA
  faz, a ficha verificável `ação → permitida | proibida | exige aprovação`, condições de parada
  e como "vestir" a Daneel (git identity, leitura de credencial sem imprimir, POPs).
- **`tars acessos daneel [--out <arquivo.md>]`** (novo, `tars-acessos.mjs`): **gera** o inventário
  de acessos — GitHub (API: orgs/repos com pull/push/admin, convites pendentes), 1Password (cofres
  e **nomes** de item/campo, nunca valor), hosts SSH (entra? sudo?) e versões de ferramenta.
  **Read-only** e **barrado por padrão de segredo** (reusa `secrets-patterns.mjs`); falta de
  credencial vira `(indisponivel)`, nunca inventário mentiroso. A skill **aponta** para o
  inventário gerado — nunca lista acesso à mão (mata o drift por construção).

### Por que
Cada projeto consumidor vinha reinventando o próprio cofre (caminho fixo, variável de ambiente,
token no `.env`), e as variantes divergiam nas partes que importam: onde mora a chave, quem pode
abrir o cofre, e o que o filho herda do ambiente. Regra que existe em N lugares não é regra —
é onde o furo mora.

### Arquivos impactados no consumidor
- `tools/framework/tars-secrets.mjs` (novo) e `tars.mjs` (despacho fino do subcomando).
- Nada é criado no consumidor que não declare `[secrets]` no `.ai/tars.toml`: sem a tabela, o
  `lerConfig` recebe `{}` e o comando falha alto nomeando o `source` obrigatório.

### O que o consumidor faz
Põe o `age_key_ref_pattern` no perfil (`~/.config/tars/profile.toml`) uma vez por máquina, declara
`[secrets]` no `.ai/tars.toml` (`source` obrigatório; `key_scope="project"`), roda
`tars secrets refresh` uma vez para gravar a chave e o cache, e usa
`tars secrets exec -- <cmd>` como entrypoint dos processos que precisam dos segredos.
`tars secrets check` julga o estado sem abrir o cofre.

## 0.0.1-dev.8

### O que mudou
- **Paridade Windows** (4ede873): a chave do lock e a geracao dos `.githooks/` normalizam o
  separador. No win32 o `readdirSync` devolve `gates\commit-msg` e um sync **correto** era
  reprovado (e o hook nascia com caminho quebrado).
- **Gate condicional por ator** (7b546a2): `[gates.params.<gate>].when` aceita
  `when = { actor = "agent" }` — o gate roda so' para quem escreve. Predicado desconhecido
  GRITA em vez de devolver `true`/`false`: `when` com nome errado sumiria com o gate, calado.
- `commit-msg` aceita **`lesson = "agent"`** (7b546a2): `Lesson:`/`Incident:` passa a ser
  cobrado so' do **agente**; commit de humano nao paga a licao. Emoji, tipo, sujeito de 72
  chars e a prova de teste vermelho do `fix` continuam valendo para os dois.
- `tars sync` declara **`TARS_ACTOR=agent`** no `env` do `.claude/settings.json` (59f0955):
  o harness diz quem escreve. Um `[env]` do consumidor **nao** rebaixa o ator.
- `block-destructive-commands.sh` **barra `TARS_ACTOR=human`** no comando (ec3c8f8) — o
  agente nao se declara humano para isentar o proprio commit da licao.
- `tars doctor` julga o hook "vivo" pelo **`hookVivo`** (o mesmo do `tars-sync.mjs`):
  bit de execucao no POSIX, `#!` no win32 — onde o NTFS nao guarda bit e o doctor acusava
  `HOOKS MORTOS` com o hook no lugar certo (paridade Windows com o `tars sync`).
- **AVISO — o dogfood do Tars nao acha mais o binario sozinho.** O hook gerado perdeu o
  `$root/dist/tars` (o caminho do clone deixou de ser adivinhado); o hook passa a depender
  do **`TARS_HOME`**, de um **`tars` no `PATH`** ou do **`node`** com o modulo do catalogo.
  Clone do Tars que use o proprio hook: exporte `TARS_HOME` (ou ponha `tars` no PATH) antes
  de commitar, senao o hook nao roda.

### Por que
- Gate que reprova o certo (Windows) ensina a desligar o gate; gate que some calado e' pior
  que gate nenhum.
- A licao obrigatoria existe para forcar o AGENTE a registrar o que aprendeu — quem escreve a
  mao ja' pensa antes de commitar, e cobrar o mesmo bloco do humano so' ensina a inventar
  licao. Sem ator isso viraria politica espalhada dentro de cada gate; com `when`, e' dado.
- Isencao por ator so' vale se o ator nao puder se autodeclarar: o mesmo buraco que o
  `No-Release`/`--no-verify` abrem, fechado na borda em que o ator se declara.

### Arquivos impactados no consumidor
- `.ai/base/guards/block-destructive-commands.sh` (nova regra do ator)
- `.ai/base/gates/commit-msg/` (`GATE.md` + validador: `when` e `lesson`)
- `.claude/settings.json` (novo `env.TARS_ACTOR=agent`, regravado pelo sync)
- `.ai/VERSION`, `CHANGELOG.md`, `tars.lock` (versao do catalogo)

### O que o consumidor faz
Para isentar o commit **humano** da licao, declare:
```toml
[gates.params.commit-msg]
lesson = "agent"
```
```
tars sync           # regrava o settings.json com TARS_ACTOR=agent
tars upgrade-notes  # le as notas entre a versao do lock e a atual
tars doctor         # deve passar; se acusar wiring, e' o conserto que o sync faz
```

## 0.0.1-dev.7

### O que mudou
- `tars sync` gera os hooks do GIT e, em modo `self`, os hooks do PROPRIO catalogo; falha
  alto quando `core.hooksPath` aponta pasta morta (de5ca60) e `tars doctor` acusa hook
  morto e exige os hooks do Tars vivos (cfd3315).
- `tars sync` **nao sobrescreve** hook do consumidor sem a marca de autoria (e170796):
  hook seu sem a marca: o sync RECUSA escrever; adote com `tars sync --adopt` ou declare
  o hook como local.
- `tars sync` **poda a saida gerada orfa** que saiu do manifesto (e979bd6): item removido
  do `.ai/tars.toml` some do disco no proximo sync, sem resto.
- `handoff check` aceita a branch `main` (be074ba).
- O binario roda os gates num **runtime JS de verdade** (2a7d387) e o modulo importado
  pelo binario nao roda o proprio `main` (2d9d70e): `dist/tars sync --check` nao morre mais com ENOENT em `/.ai/`.
- Consumidor que ja' tem `.ai/VERSION` nao vira catalogo por engano (5129820).
- `incident add` registra o incidente e acusa recorrencia (a2f7731); `tars doctor` acusa
  incidente recorrente sem guarda (cd860d1).
- `memory` valida vocabulario fechado de tags, ambiente e classe (7aec978).
- **NOVO: gate `release-guard`** (ccecf5e) — commit que toca o motor do Tars
  (`tools/framework/tars-*.mjs`, `.ai/gates/`, `.ai/guards/`, `.ai/governance/`) tem de
  subir `.ai/VERSION` E trazer entrada no `CHANGELOG.md`, salvo `No-Release: <motivo>`.

### Por que
- O consumidor precisa das notas de upgrade: commit que muda o motor sem subir a versao
  deixa quem consome sem saber o que mudou (o custo que o seo-brain pagou em 07/10).
- Rubrica de hook do consumidor nao pode ser sobrescrita calada pelo sync; e output orfao
  acumula lixo que o manifesto ja' nao declara.
- Gate que roda no runtime errado (ou duas vezes) reprova commit legitimo.

### Arquivos impactados no consumidor
- `.ai/gates/release-guard/` (novo gate) e `.ai/doctrines.toml`
- `.githooks/` (pre-commit do consumidor que ligar o gate)
- `.ai/VERSION`, `CHANGELOG.md`, `tars.lock` (versao do catalogo)
- `.ai/base/gates/`, `.ai/base/guards/`, `.ai/base/governance/` regenerados pelo sync

### O que o consumidor faz
```
tars sync           # se RECUSAR nomeando um hook seu: ele tem gates do projeto. NAO adote;
                    # declare o gate como local. So' `--adopt <hook>` se o hook era copia velha do Tars.
tars upgrade-notes  # le as notas entre a versao do lock e a atual
tars doctor         # deve passar; acusa hook morto e incidente recorrente sem guarda
```

## 0.0.1-dev.6

### O que mudou
- `tars sync` gera os hooks do GIT (`.githooks/pre-commit`, `commit-msg`, `pre-push`)
  chamando `tars hooks <hook>`, quando o consumidor ja' usa hooks proprios
  (`core.hooksPath` declarado ou `.githooks/` existente).
- `tars doctor` FALHA se `core.hooksPath` aponta pasta inexistente, hook ausente ou sem bit
  executavel; e se qualquer hook do `.claude/settings.json` cita um arquivo que nao existe —
  em TODOS os eventos.
- Hook da base (PreCompact/SessionStart) passa a citar o caminho REAL achado por
  `resolveGuardFile` (projeto ou `.ai/base/guards/`), nao mais `.ai/guards/` fixo.
- `lib-*.sh` (biblioteca `source`ada por guard) nunca vira hook.
- `tars --version`; o `tars.lock` grava a versao do catalogo; `tars upgrade-notes` imprime
  as notas entre a versao do lock e a atual.

### Por que
- O consumidor que so' usa a base copiada nao tem `.ai/guards/`: o hook apontava para o
  vazio e o harness rodava `bash: no such file` em toda sessao (seo-brain, 07/10).
- Sem gerar os hooks do git, um commit passava sem gate nenhum; e o doctor nao acusava.
- O agente do seo-brain gastou turnos decifrando o que mudou no Tars — faltavam notas.

### Arquivos impactados no consumidor
- `.githooks/` (novo, quando o consumidor ja' usa hooks proprios)
- `.claude/settings.json` (comandos dos hooks da base passam a citar o caminho real)
- `.ai/tars.lock` (campo `tars.version` passa a gravar a versao do catalogo)

### O que o consumidor faz
```
tars sync          # regera base, settings e os hooks do git
tars upgrade-notes # le as notas entre a versao do lock e a atual
tars doctor        # deve passar; se acusar wiring, e' o conserto que o sync faz
```

## 0.0.1-dev.5

### O que mudou
- `fix:`/`🐛` sem arquivo de TESTE REPROVA (TARS-RED-1), salvo `No-Test: <motivo>`.
- `catch {}` / `except: pass` (erro engolido) vira REPROVA no gate `lint-swallow`.
- A licao ganha o 5o campo `hipoteses` (o que foi testado e descartado) e o `origem` antes
  do sintoma; a classe de incidente que repete 2x vira FALHA no doctor.

### Por que
- Correcao sem teste vermelho regride; erro engolido esconde a causa; licao sem causa raiz
  ensina o sintoma.

### Arquivos impactados no consumidor
- `.ai/base/gates/commit-msg/`, `.ai/base/gates/lint-swallow/`, `.ai/base/governance/`

### O que o consumidor faz
```
tars sync
```

## 0.0.1-dev.4

### O que mudou
- `tars` ganha `memory audit` (cobra a fonte de cada fato), `check-refs` (a decisao citada
  no despacho tem de existir na arvore) e `handoff check` (o cursor do HANDOFF contra o git).

### Por que
- Fato sem fonte e decisao invisivel sao divida que so' aparece quando alguem confia nela.

### Arquivos impactados no consumidor
- `.ai/memory/`, `HANDOFF.md`

### O que o consumidor faz
```
tars sync && tars memory audit && tars handoff check
```

## 0.0.1-dev.3

### O que mudou
- Wiring do harness: `tars sync` gera `.claude/settings.json` com o ambiente NAO INTERATIVO
  (`GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`, `GIT_SSH_COMMAND` com `BatchMode`) e
  omite hook cujo arquivo nao existe.
- `tars hook` local nao roda no `pre-push` (o portao caro).

### Por que
- Comando de agente que abre prompt bloqueia sem TTY ate' o timeout (o `git fetch` de 8 min).

### Arquivos impactados no consumidor
- `.claude/settings.json`

### O que o consumidor faz
```
tars sync
```

## 0.0.1-dev.2

### O que mudou
- `tars doctor`: a doutrina vira DADO (`.ai/doctrines.toml`) com `fonte`/`gate`/`prova`; a
  prova que PASSA denuncia PHANTOM e o doctor sai != 0.
- `tars verify` cobra a claim contra a arvore.

### Por que
- Regra que nao e' teste e' sugestao — o par doutrina->gate so' existia na cabeca de quem
  escreveu o hook.

### Arquivos impactados no consumidor
- `.ai/doctrines.toml` (catalogo), `.ai/tars.toml` `[[doctrine]]` (projeto)

### O que o consumidor faz
```
tars sync && tars doctor
```

## 0.0.1-dev.1

### O que mudou
- `principles.md` vira a regra de boot de todo consumidor (R1-R4 + hooks/idempotencia/
  modularidade/plugabilidade/agnosticidade), levada por `tars sync` e posta no topo do
  arquivo de boot gerado.

### Por que
- Todo projeto que consome o Tars precisa da mesma regua de desenho no boot.

### Arquivos impactados no consumidor
- `.ai/base/rules/principles.md`, `AGENTS.md`/`CLAUDE.md` (gerados)

### O que o consumidor faz
```
tars sync
```
