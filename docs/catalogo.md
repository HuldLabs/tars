# Catálogo do Tars

Gerado por `tars catalog --md`; não edite à mão.

## gates

| Item | O que é |
|---|---|
| `affected-tests` | só os testes afetados pelo que o commit leva. Lê os caminhos **staged** |
| `api-contract` | o contrato de API é versionado e só muda de propósito. Duas perguntas, nesta |
| `backup-coverage` | backup so' e' real **com prova de restore**, e a cobertura e' **teste |
| `colocacao-arquivo` | o **LOCAL** onde o arquivo nasce, pela **MATRIZ** (`familia -> allowed`): |
| `commit-msg` | a MENSAGEM do commit no padrao `<emoji> <type>(<scope>): <descricao>` (INV-GIT-2), com o |
| `daneel-acoes` | as 3 CONDIÇÕES DE PARADA da Daneel que exigem ordem expressa do dono |
| `data-layout` | nenhum arquivo staged em `var/` nem em `data/` fora de `runtime/`, `dev/`, `poc/` |
| `docs-adr` | no staged: (a) ADR em `docs/adr/` ou `docs/engineering/adr/` com |
| `fail-closed` | a AUSENCIA de trava nao pode virar APROVACAO silenciosa. Le' os arquivos |
| `gitleaks` | nenhum segredo no que vai ser commitado: roda o `gitleaks` (`protect --staged`, ou |
| `healthcheck` | `--version` **nao e' healthcheck**. O gate le' os arquivos de operacao |
| `lint-swallow` | nenhum erro ENGOLIDO no que vai ser commitado. Le' os arquivos **staged** |
| `no-add-all` | nenhum `git add` amplo (`-A`, `--all`, `-u`, `.`), nenhum `git add -f` e nenhum |
| `no-foreign-runtime` | o `.ai/` que o consumidor COPIA nao pode exigir runtime que ele nao usa. Le' os |
| `prod-guard` | nenhum comando que MUDA estado em producao sem a ORDEM DIRETA DO DONO, |
| `push-after-commit` | commit de agente vai para o `origin` na hora (`segredos-e-identidade` §9). Commit humano não é |
| `read-router` | **O que cobra:** editar um arquivo de uma área exige ter **lido inteiros**, neste contexto, os documentos da área, e |
| `release-guard` | um commit que toca o MOTOR do Tars (`tools/framework/tars-*.mjs`, |
| `source-doc` | **O que cobra**: o contrato mínimo de **código como documentação** no que vai ser commitado. Lê os arquivos |

## skills

| Item | O que é |
|---|---|
| `agent-coordination` | How to coordinate ANY delegated worker — a Claude subagent, a peer Claude session, an OpenCode/mimo job, or any other transport. Covers dispatch, write-set isol |
| `app-extraction` | How to extract a live web app into a 100% offline, runnable, locally-served copy in this monorepo — verbatim assets, stubs/mocks, sub-path routing, live→offline |
| `backup-restore` | How to design backup and restore for anything that matters — one repository per context, complete self-contained snapshots, declared retention, restore ALONGSID |
| `code-as-doc` | Código como documentação — nomes descritivos que contam a história, docstrings completas, comentários em bloco que explicam o porquê e fluxo declarativo. Use ao |
| `coleta-hostil` | How to collect data from a source that does not want to be collected — anti-detection browser work, geo/market-anchored requests, session warm-up and persistenc |
| `cspell-curator` | Curadoria do dicionário próprio do cspell — corrigir o texto antes de liberar a palavra, conferir com `cspell trace` se um dicionário importado já cobre, separa |
| `daneel` | Identidade de automação (bot) do ecossistema HuldLabs — persona, missão, contrato verificável de ações e como "vestí-la" numa sessão. Carregar SEMPRE que a ação |
| `design-review` | Checklist de design review e de code review pelos mantras (R1–R4, hooks, idempotência, modularidade, plugabilidade, agnosticidade, consistência declarada, carga |
| `digitalocean` | How an AI agent operates DigitalOcean autonomously and safely — access (personal access token with custom scopes from the vault, never typed), the three control |
| `fabber-api-contract-conventions` | How Fabber names API routes relative to page routes, and the server-driven "front burro" payload contract for any screen a component renders without owning its  |
| `fabber-frontend-architecture-review` | Operational review layer for Fabber's frontend — MUST/SHOULD/MUST-NOT invariants, an anti-pattern catalog, evidence-based-optimization discipline, and a Definit |
| `fabber-frontend-css-ux-patterns` | Modern CSS (container queries, fluid type, dvh units), View Transitions, dark mode/reduced-motion, and official Google-documented checkout/sign-up form UX patte |
| `fabber-frontend-design-system` | Conventions for any Next.js/shadcn/Base UI frontend work in apps/web — component composition, icons, tokens, page templates, when to reuse vs. wrap vs. build. L |
| `fabber-frontend-performance` | Core Web Vitals thresholds and concrete optimization mechanisms (LCP/INP/CLS), JavaScript execution/loading patterns, and responsive image/font optimization for |
| `fabber-frontend-security-headers` | HTTP-header-level security cookbook (CSP, Trusted Types, cookie recipe, CSRF via Fetch Metadata, clickjacking) for Fabber's Next.js/Caddy stack — tactical mecha |
| `fabber-frontend-testing` | Playwright/E2E testing conventions for this store — locator priority, the data-testid naming convention actually decided for this project (not the inherited fb- |
| `fabber-nextjs-rendering-architecture` | Next.js Server/Client Component boundary, caching model (including the opt-in Cache Components feature), streaming/Suspense, and official metadata/JSON-LD APIs  |
| `iac` | How to write infrastructure as a declaration — the ficha/host file is the single source of what exists, each recipe ends with a check that fails LOUD, what is m |
| `iam` | Autenticação e autorização do ecossistema — cadeia de provedores plugável, núcleo próprio × casca de terceiro, um engine de jobs só. Carregar antes de mexer em  |
| `mapa-produto` | Mantém o mapa de um produto do ecossistema (matriz de funcionalidades por módulo × concorrentes com roadmap, provas LAB/LIVE, dores, diferenciais, frases de pit |
| `migrate-radix-to-base` | Migrates React projects and components from Radix UI to Base UI. Use when asked to migrate from radix, move to base-ui, convert radix primitives, or switch a sh |
| `root-cause-debugging` | Processo de investigação antes de propor correção — bug, regressão, validação que falhou ou comportamento inesperado. Use sempre que algo quebrou e a causa aind |
| `security-testing` | >- |
| `segtools-content` | Escrita e revisão de TEXTO de verdade no segtools — rascunho base (clareza, densidade prática, voz), revisão crítica (achar o que soa genérico, polido demais ou |
| `segtools-database` | Regras e filosofia de banco/SGBD do segtools (PostgreSQL-first, camadas bronze→gold, índices, migrations, ETL/ingestão, jobs, roles). Carregar ANTES de mexer em |
| `segtools-frontend` | Regras REAIS do frontend do segtools (DS atômico, Base UI/shadcn, page models, render burro, config única, registry, tema seg-v1). Carregar ANTES de codar/edita |
| `segtools-sdd` | Pacote SDD (Spec-Driven Delivery) do segtools — templates de DESCRIÇÃO de issue por tipo/intenção (tema, iniciativa, épico, história, tarefa, bug, spike, subtar |
| `segtools-writing` | Metodologia de ESCRITA do canal de coordenação (módulo projects) — como escrever título, descrição e comentário de issue, com os templates de comentário por tip |
| `senior-research` | Runs a disciplined, adversarial research pass — web search, source triage, cross-verification, explicit citation — instead of a single-shot search-and-summarize |
| `shadcn` | Manages shadcn components and projects — adding, searching, fixing, debugging, styling, and composing UI, including chat interfaces. Provides project context, c |
| `tars-adoption` | Roteiro único para adotar ou atualizar o Tars num repo, com a prova exigida em cada passo. Carregar ANTES de rodar `tars init`, `tars adopt` ou `tars sync --upg |
| `telemetria` | How telemetry works in the framework — it is a CORE capability exposed as hooks (before/after/failure) and a neutral port ctx.telemetria (evento/medir/span) tha |

## guards

| Item | O que é |
|---|---|
| `block-destructive-commands` | PreToolUse — bloqueia comandos DESTRUTIVOS (volumes Docker, reset/clean). |
| `block-host-commit` | PreToolUse - barra operacao git de AGENTE fora do container que pode ASSINAR ou abrir SSH. |
| `block-secret-dump` | PreToolUse — bloqueia comandos que DESPEJAM segredos (sops/age, .env, env, docker). |
| `ensure-memory-link` | Hook SessionStart e `task ai:setup`. |
| `foreground-long-command` | PreToolUse - bars a known long command in the foreground (rule "comando longo vai para segundo plano"). |
| `precompact-persist-state` | PreCompact (matcher. |
| `sessionstart-context-digest` | SessionStart (matcher. |
| `stop-unfinished-work` | Stop — ADAPTADO do Fabber. |

## governance

| Item | O que é |
|---|---|
| `EVOLUTION` | > Companion to `security-testing/SKILL.md` + `RUNBOOK.md` and `app-extraction/SKILL.md`. |
| `api-standards` | > Toda peça é headless: o produto é a **API + o contrato OpenAPI**. Tela, CLI, MCP, worker e agente são |
| `colocacao-de-arquivo` | O lugar errado de um arquivo não é estilo: é o defeito que **só aparece depois**. O |
| `contrib` | Regra do dono (20/11/2026, nutrelu; 02/12/2026, ai-asset-studio): quando falta algo ou há um bug numa peça do |
| `dados-do-projeto` | Dado perene mora em `data/`, separado por finalidade: `runtime/`, `dev/`, `poc/`, `bench/`. |
| `data-standards` | > Mesma régua do `engineering-standards.md` (norma, convenção, enforcement) e do `api-standards.md` (estados |
| `dependencias` | Metodologia do ecossistema para **declarar, fixar e conferir dependência** de qualquer peça (Tars, Kipp, |
| `deploy` | Metodologia do ecossistema para **pôr uma versão no ar**. Formato do `release.md`. O modelo medido é o |
| `descontinuar` | Metodologia do ecossistema para **retirar de circulação** uma peça, um comando, uma regra ou um repo. Formato |
| `engineering-standards` | > Regra sem comando que a prove é intenção. Cada padrão daqui tem três camadas: **especificação** (a norma |
| `estado-exige-datadir` | Servico com estado (banco, fila, cache persistente, indice) **nao sobe** quando o volume |
| `git` | Fonte: hook do segtools (`.githooks/pre-push`) e a conversa do dono de 07/10. |
| `hotfix` | Metodologia do ecossistema para **corrigir o que está errado no ar sem esperar o lote da versão**. Formato |
| `incidente-em-producao` | Metodologia do ecossistema para **quando produção está errada agora**. O incidente é tratado pela skill |
| `incidente-vira-prevencao` | Toda falha de agente é uma **classe**, não um episódio. Corrigir a ocorrência sem |
| `licoes-plataforma` | Pitfalls that are not a bug of any one project: they come from the platform and come back in every |
| `novo-repo` | Todo repo/app novo do ecossistema **nasce por este método** — não por improviso. É a |
| `onde-mora-a-documentacao` | Complementa `onde-mora-o-conhecimento.md` (memória, cursor, fila e incidente). Aquela diz onde mora o **estado do |
| `onde-mora-o-conhecimento` | A fronteira entre **memória durável**, **cursor de sessão** e **fila** não estava escrita em |
| `perdas-por-alvo` | Fonte: `.ai/` (ADR-019 rev. 2). O `rulesync` traduz para cada ferramenta; nem todo |
| `poc-referencias` | > As regras dos standards do Tars (`engineering-standards.md`, `api-standards.md`, `data-standards.md`) nascem de |
| `release` | Metodologia **única** para publicar versão em qualquer repo da HuldLabs (Tars, Kipp, Tomo, |
| `rollback` | Metodologia do ecossistema para **desfazer uma mudança que já está no ar**. Mesmo formato do |
| `segredos-e-identidade` | Cada item abaixo nasce de um incidente real (08/10/2026, o dia em que o `op` ecoou a |
| `skills-README` | Local canônico dos bundles **genéricos**, reutilizados em qualquer auditoria de segurança ou |
| `source-of-truth` | A camada de IA tem **4 camadas** (ADR-019 rev. 2). Este arquivo é a **camada 1 |
| `versionamento-de-extracao` | Toda peca que sai do core e vira independente — **Tars, Tomo, Sofon, Pion, Kipp, Lazarus, |

## rules

| Item | O que é |
|---|---|
| `ambiente` | targets: ["claudecode", "codexcli", "opencode"] |
| `principles` | targets: ["claudecode", "codexcli", "opencode"] |

## memory

| Item | O que é |
|---|---|
| `docker-exec-crase` | Crase e $ dentro de docker exec ... bash -c "..." sao expandidos antes do comando; usar script em arquivo |
| `merge-so-corte` | Só o PR de corte de versão espera o merge do dono; o resto o coord mergeia como Daneel |
| `script-por-tarefa` | Script e mensagem de commit temporarios tem nome por tarefa; nunca reusar .s.sh/.m |

## contracts

| Item | O que é |
|---|---|
| `binary-manifest/v1` | Ficha do item `contracts/binary-manifest/v1` do catalogo. Diz **o que** e o manifesto, **quem** |

