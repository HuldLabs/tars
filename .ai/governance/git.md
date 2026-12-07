# Git — como trabalhamos

Fonte: hook do segtools (`.githooks/pre-push`) e a conversa do dono de 07/10.
Vale por padrão em todo projeto que consome o Tars.

## Branch

- Nome: `<tipo>/<slug>` — os tipos válidos são os do hook do segtools
  (`feat`, `fix`, `docs`, `refactor`, `chore`, `perf`, `test`, `build`, `ci`,
  `security`, `hotfix`, `deps`, `i18n`, `init`, `release`, `style`, `revert`,
  `wip`); regex `^[a-z]+/[a-z0-9][a-z0-9._-]+$`.
- A branch de **coordenação** (a que junta fatias) **não** leva key de issue: ela
  não é uma entrega, é o trilho onde as entregas se somam.
- Branch de **entrega de issue** leva a key (`feat/seg-123-...`).
- No repo do próprio projeto, o commit atômico vai direto na `main`; branch é para upstream (§Integração).
- Tag `vX.Y.Z[-pre]` (semver; `0.0.1-dev.N` e `-rc.M` na extração, `.ai/governance/release.md`).

## Commit atômico

- **Um assunto por commit:** uma mudança que se descreve num sujeito só, sem "e". Refatoração, regra nova,
  tradução e config de ferramenta são commits separados, mesmo quando nascem na mesma sessão.
- **Pathspec explícito:** `git add -- <caminhos>`. Nunca `git add -A`, `git add .` nem `git add -u` (o gate
  `no-add-all` barra o primeiro; os outros dois são a mesma classe: entra o que ninguém revisou).
- **Commit a cada passo verde:** testes e gates passam a cada commit, e o push vem logo depois (§Integração).
- Caso de 20/11/2026 (consumidor maromba): um `refactor` juntou ruff, docstrings, tradução de comentários,
  cspell e BACKLOG, com `add -u`. Isso é impossível de reverter por partes e esconde de quem revisa o que mudou.

## Integração

- **PR só para upstream (dono 07/12/2026):** no repo do próprio projeto a entrega é o commit
  atômico direto na `main`, com push na hora; PR só para o repo de outro dono ou peça extraída
  de que o projeto depende (Tars, Tomo, dependência de terceiro), em `contrib/<consumidor>/<slug>`.
  Caso de 07/12 (Kerr #68–#70): três PRs abertos para o próprio repo, recusados pelo dono.
- **Apagar ao mesclar** — ligado no GitHub (`delete_branch_on_merge`, grátis em
  repo privado). Branch já incorporada não se mantém: nem local, nem remota.
- **Push para o `origin` após cada commit.** Lição da queda de luz de 07/10:
  trabalho só na máquina não está entregue.

## Fechamento de trabalho

- Rodar `tars git prune` — apaga as branches locais já incorporadas na atual e na
  `main` (e, com `--remote`, também as do `origin`). Sempre imprime o que apaga;
  `--dry-run` só mostra; idempotente.
- O `task ops:clean` do segtools chama esse passo (local, sem `--remote`).

## Lição: `No-Lesson:` explícito, nunca silêncio

Todo commit que fecha trabalho declara o que ele **ensinou** — em trailer, no corpo da
mensagem. A ausência não é o silêncio neutro que parece: quem lê depois não distingue
"não havia nada a registrar" de "ninguém olhou". O trailer torna a decisão **visível e
falsificável**.

- **Com lição:** o corpo traz `Lesson: <o que se aprendeu e vale de novo>` (ou a entrada
  do ledger/`No-Lesson` se a lição virou item de backlog, apontando o id).
- **Sem lição:** o corpo traz **`No-Lesson: <por quê>`** — a justificativa é obrigatória,
  e é o que a torna uma decisão em vez de um esquecimento (mesma forma do `No-Release:`
  do gate `release-guard`).
- **O que não vale como `No-Lesson`:** "nada a registrar" sem motivo, e qualquer coisa
  que apenas repita o diff. O trailer diz por que **aquela** mudança não produz regra:
  é mecânica, repete uma lição já registrada (cite o id), ou o fato já está coberto por
  outra fonte.

Origem (R1): `coleta-eco` 2.9.

## O bit de execução mora no índice, não no disco

Script, hook e teste que o CI executa precisam do modo `100755` **no índice do git**. Com
`core.filemode=false` (padrão em montagem Windows/WSL e ligado de propósito por imagens de
dev), o `chmod +x` local some no commit: no disco o arquivo roda, no runner morre com
`Permission denied` (exit 126). O mesmo buraco desligou os hooks de uma worktree inteira.

- Ao criar script executável: `git update-index --chmod=+x <arquivo>` e conferir com
  `git ls-files -s <arquivo>` (tem de mostrar `100755`).
- Hook que não roda por falta do bit é commit **inválido**: a saída `hook was ignored because
  it's not set as executable` para tudo, não é aviso.

Origem (R1): Endurance `063cd08` (9 jobs de CI vermelhos, 13/10); Fabber, incidente de
20/09 (`docs/dev/prompts/LESSONS-LEARNED.md` #70: 57 execuções vermelhas e ~1.800 minutos de
Actions queimados).

## Proibido

- `git branch -D` (perde trabalho calado; a poda usa `-d`, que barra o não
  incorporado), `reset`, `stash`, `git add -A/./-u/-f` e `--no-verify`.

## Commit de agente no host

Agente comita dentro do container. O guard `block-host-commit` barra, para agente no host, toda operação git que pode assinar
ou abrir SSH (`commit`, `tag`, `merge`, `rebase`, `cherry-pick`, `revert`, `am`, `stash`, `pull`,
`push`, `fetch`, `clone`...); leitura e operação local que não assina seguem livres. No host, essas
operações usariam a assinatura e o SSH do dono. Bypass só com aprovação explícita do dono,
numa pergunta específica, feita sozinha e nunca em lote, válida para um único comando. Quem o humano
comita no host não passa por este guard.
