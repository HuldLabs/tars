---
name: tars-adoption
description: >-
  Roteiro único para adotar ou atualizar o Tars num repo, com a prova exigida em
  cada passo. Carregar ANTES de rodar `tars init`, `tars adopt` ou `tars sync
  --upgrade`, ao decidir um item do catálogo, quando `tars check` acusar
  "adoption step", e sempre antes de afirmar que um repo adotou o Tars.
---
# Adotar e atualizar o Tars

**Regra de ouro:** adotado é `tars adopt --prove` em 0 e `.ai/adoption.lock` commitado. Nenhuma frase substitui isso.
O `tars check` reprova enquanto um passo obrigatório estiver sem prova ou com prova vencida.

## Antes de tocar em qualquer coisa

1. Descubra **onde operar**: container, usuário e caminho. Declare em `[runtime]` (passo `boot`). Comando fora dali não vale.
2. Leia esta skill inteira, `docs/adocao.md` e `docs/avaliar-catalogo.md`.
3. Confira qual motor responde: `tars --version`. Um checkout depois da tag responde o mesmo número da release; o
   `tars check` avisa quando o conteúdo do catálogo difere do travado.

## Os passos (todos obrigatórios)

| Passo | O que fazer | Como a prova é obtida |
|---|---|---|
| `manifest` | `tars init`, declarar o que o repo usa, inclusive esta skill em `[tars].skills` | manifesto legível, com a skill |
| `catalog` | decidir **cada** item, com a ficha lida **inteira** (e os anexos, se for adotar) | `tars catalog` em 0; a recusa guarda o hash da ficha e volta a pendente se a ficha mudar |
| `base` | `tars sync` | base igual ao lock |
| `own-rules` | comparar as regras do repo com o catálogo | decisão com motivo e arquivo de evidência |
| `git-hooks` | `tars sync` liga os hooks | o `commit-msg` **reprova** uma mensagem errada |
| `placement` | matriz por tipo de arquivo e a taxonomia **deste** repo | o gate **reprova** um caminho sem família; evidência é a taxonomia |
| `baseline` | `tars gates baseline` | arquivo presente |
| `vault` | `[secrets]`, ou nenhuma referência de cofre na árvore | `tars secrets check`, ou a busca sai vazia |
| `identity` | `[identity]`, ou o motivo de não ter | bloco ou decisão com evidência |
| `memory` | índice, `BACKLOG.md`, `HANDOFF.md` | `tars memory audit` e `tars handoff check` em 0 |
| `boot` | `rules`, `[runtime]`, `.cache/` ignorado | marcas, campos e `git check-ignore` |
| `agent-gates` | `agent_gates` | ligados no harness, e o `no-add-all` **bloqueia** `git add -A` |
| `doctrines` | doutrinas do repo | `tars doctor` em 0 |

## Decidir um item do catálogo

- **Adotar** exige dizer que arquivo ou situação deste repo o item atende. Nome de outro produto na skill não decide:
  leia o que é genérico e o que é só daquele produto.
- **Recusar:** `tars catalog --refuse skills/x --because "motivo medido neste repo"`.
- **Definição é de cada repo.** Núcleo, módulo, plugin e adaptador saem da taxonomia do próprio repo, nunca da do vizinho.

Decisões do repo ficam em `.ai/catalog-decisions.json`:

```json
{ "adopt/own-rules": { "because": "comparadas uma a uma", "evidence": "docs/engineering/adocao-tars.md" } }
```

Chaves com `because` e `evidence`: `adopt/own-rules`, `adopt/placement`, `adopt/identity`, `adopt/agent-gates`.
Aviso do `tars adopt` mantido: `adopt/<id>` com `because`.

## Passo que ainda não dá para fazer

Repo novo pode não ter o objeto do passo. Não invente a decisão para passar: adie com `defer` (motivo obrigatório). A
sonda mede se o adiamento vale e ele vence sozinho. `placement` e `own-rules` valem até o primeiro arquivo de produto;
`vault` e `identity` pedem `until` (até 30 dias) e `backlog`. Os outros não se adiam. Exemplos em `docs/adocao.md` §5.
Com passo adiado, diga "adotado, com N adiados", nunca "completo".

## Contribuir e testar candidato (RC)

- Bug ou lacuna numa peça: `.ai/governance/contrib.md`. Nunca cópia divergente no consumidor.
- Aviso de candidato `X.Y.Z-dev.N-rc.M`: `.ai/governance/release.md`, seção "Versão candidata (RC)". Worktree
  descartável, adoção inteira, relato mesmo quando limpo.

## Atualizar

`tars sync --upgrade`, `tars upgrade-notes`, `tars catalog` (o novo aparece pendente), `tars adopt --prove`.

## CI

`tars adopt --verify` roda as sondas de novo. O lock é texto e pode ser forjado; a entrada forjada cai aqui.

## O que a prova não alcança

Ela mostra que o comando rodou e que a decisão foi feita sobre aquele texto; não mostra que o agente entendeu. A revisão
de cobertura é de outro agente: percorre a tabela acima e procura o que falta, não o que foi escrito.

## Erros já cometidos

- Declarar adoção com os hooks desligados (SELD, 11/10 a 03/12/2026).
- Decidir pelo título; recusar skill que servia e adotar skill só da loja de outro produto (SELD, 03/12).
- Medir com o motor do checkout e quebrar com o binário publicado (SELD, 03/12).
- Matriz que só copia a árvore: passa em tudo e não cobra nada (SELD, 03/12).
- Resolver conflito de BACKLOG por id: dois relatos com o mesmo número, um se perde (Tars, 03/12). Confira as linhas
  de cada lado depois do merge.
