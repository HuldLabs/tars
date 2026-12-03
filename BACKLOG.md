# BACKLOG — Tars

> **Fonte única.** Uma linha por item; detalhe em **link**, nunca parágrafo na célula. Todo
> pedido vira item **na hora** (mesmo cru); só entra na fila quando **ready**. Ao entregar, o
> item sai daqui e vai para o `CHANGELOG` (fato, um lugar).

## Legenda de maturidade
`a-confirmar` → `nao-refinado` → `ready` → `in-progress` → `blocked` → `fixed`

## Fila

| # | item | estado | detalhe |
|---|---|---|---|
| CODE-EN-MSG | **Mensagens técnicas de log e erro em inglês** | ready | os comentários saíram na dev.31; as strings do motor, gates e guards ainda misturam os idiomas. Muda saída que teste e consumidor leem: fatia própria |
| BOOT-CURTO | **Boot menor** | ready | `principles.md` tem 14,5 KB em toda sessão; o `read-router` já exige a leitura por caminho. Falta o dono dizer que regras saem do boot e viram leitura por área |
| API-GATE-EXT | **`api-contract` com Spectral, oasdiff e Schemathesis** | nao-refinado | a dev.31 traz snapshot, quebra de rota, método e campo obrigatório (com `$ref`); não julga requisição, enum nem corpo aninhado |
| MAPAS | **Mapas de produto do SELD e do Trantt** | ready | a skill `mapa-produto` está no catálogo; o mapa é de cada repo |

## Só do dono

| # | item | o que falta |
|---|---|---|
| AUTOR-T | **Commits da dev.31 com autor `t <a@b>` na `main`** (9 do lote; assinados pela chave do Daneel) | um worker trocou o `user.email` da config comum (03/12). Corrigir reescreve a `main` publicada (push forçado); manter custa só a autoria. Prevenção entregue: `[identity].git_email` |
| E8-STACK-DEVCONTAINER | `tars doctor` confere marcadores de stack contra as features do devcontainer (Endurance, Kerr, SEO Brain, Homelab; 02/11) | aprovar a implementação |
| H1-SSH-AGENT | `tars identity ssh-agent` com a chave de `[identity].key_cache` (Homelab, 02/11) | aprovar a implementação |
| PROCEDENCIA | Procedência do código portado: manifesto por repo e checagem dos avisos da origem (kerr, 08/11; SELD ADR-0002 §7.4) | aprovar |
| AVISO-TESTE | Aviso de segurança vira teste gerado por LLM, rodado pelo segtools (kerr, 08/11; SELD ADR-0002 §7.4) | aprovar |
| WT-ANTIGAS | Worktrees `wt-pend` (alteração staged no `no-foreign-runtime`) e `wt-sec` (saída gerada): sem commit fora da `main` | dizer se apaga |

## Bugs reportados por consumidores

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

Nenhum aberto em 03/12/2026.
