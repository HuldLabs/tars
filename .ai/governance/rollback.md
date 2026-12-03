# Doutrina: voltar atrás (rollback)

Metodologia do ecossistema para **desfazer uma mudança que já está no ar**. Mesmo formato do
`release.md` (papéis, passo a passo, quando falha, quem cobra). O que cada passo registra nasce do que o
ecossistema já faz; o que não tem base medida fica marcado **a decidir pelo dono**.

## O princípio

- **Voltar é re-deployar o que já foi gravado; nunca reconstruir.** No homelab, rollback é
  *"re-deploy de um digest antigo **já gravado** — `workflow_dispatch` com `ref`. Nunca rebuild"*
  (`homelab:docs/estudos/pipeline-de-imagem.md` §1.6), e *"Promote/rollback = aplicar o digest da `vX.Y.Z` … nunca
  re-buildar, nunca 'voltar a tag'"* (`homelab:docs/decisoes.md` D4).
- **A versão anterior continua endereçável.** Toda Release do Tars sai com `sha256sums` e tag anotada
  (`release.md` §4); o consumidor volta pelo asset anterior com `sha256sum -c`.
- **Rollback de produção é ordem do dono.** `rollback` está na lista de comandos que só mudam com
  `TARS_PROD_ORDER` (`AGENTS.md`, "Nada em produção muda sem a ordem direta do dono").

## Papéis

| Quem | Faz |
|---|---|
| **Dono** | dá a `TARS_PROD_ORDER` do rollback em produção e decide se a mudança destrutiva acompanha (dados) |
| **Coord do repo** | identifica o artefato anterior (versão/digest já publicado), roda o rollback, confere e registra o incidente |
| **Coord de quem consome** | volta o próprio repo pelo caminho normal (`docs/adocao.md` §4, "Voltar uma versão") e relata |

## Passo a passo

1. **Fixe o alvo antes de mexer.** Escreva a versão ou o digest para o qual vai voltar: tag de Release
   (Tars) ou `repo@sha256:…` (imagem). Digest sem registro no `sha256sums` ou na Release não é alvo.
2. **Código e config juntos.** No Tars o rollback é do binário **e** de `.ai/base` + `.ai/tars.lock`:
   reinstale o binário anterior, rode `tars sync --upgrade`, confira com `tars check`
   (`docs/adocao.md` §4). `git revert` do commit da atualização é o caminho equivalente e leva o lock.
3. **Imagem: por digest.** Quem embute outra peça (Endurance embute o Tars) volta o digest inteiro,
   não só o da peça interna (`release.md` §7).
4. **Banco:** migração aplicada é reversível só com plano próprio. O padrão do ecossistema é um caminho
   que deixa o estado antigo **intacto** até a confirmação (homelab: Mongo antigo intocado durante a migração,
   `homelab:docs/decisoes.md`). Rollback de dado apagado é restauração de backup, não rollback de versão.
5. **Confira e registre.** O mesmo `tars doctor` / smoke da entrega original; o que falhou vira incidente
   (`README.md` de `governance` → `incidente-vira-prevencao.md`).

## Quando falha

- **O alvo anterior também está quebrado:** não se desce mais; corrige-se para frente (hotfix, `hotfix.md`)
  e o rollback vira a versão N-1 do hotfix.
- **Rollback parcial aplicou metade:** pare, aplique o mesmo procedimento na peça que faltou até o alvo
  fechar; nunca "terminar de subir" o que se estava voltando.
- **Release já publicada:** a tag não se move (`release.md`, "Quando falha"); voltar é aplicar a tag anterior.

## A decidir pelo dono

- Tempo máximo tolerado no ar com a versão ruim antes de rolar (SLO de rollback) — nenhum repo do
  ecossistema mediu.
- Se `tars doctor` deve ganhar um check de "versão anterior disponível" para o consumidor.

## Quem cobra

- `prod-guard`: barra rollback em produção sem `TARS_PROD_ORDER` (`AGENTS.md`).
- `release-guard` e `tars doctor`: garantem que a versão anterior tem Release, assets e
  `sha256sums` — sem isso não há alvo de rollback.
