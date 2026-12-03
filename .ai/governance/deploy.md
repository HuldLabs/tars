# Doutrina: deploy

Metodologia do ecossistema para **pôr uma versão no ar**. Formato do `release.md`. O modelo medido é o
homelab (`homelab:docs/estudos/pipeline-de-imagem.md`, `homelab:docs/decisoes.md` D4); o que os repos ainda
não têm fica **a decidir pelo dono**.

## O princípio

- **Build e deploy são separados.** Staging constrói e publica `:<sha>`; produção **nunca constrói**: resolve a
  imagem já publicada e sobe aquele digest (`pipeline-de-imagem.md` §1.2). O Tars segue a mesma lógica pela
  Release (`release.md` §4): o asset provado é o que se instala.
- **Deploy sempre por identidade imutável** — `repo@sha256:…` ou tag de Release + `sha256sum -c`. `:latest`
  nunca é deployado (`decisoes.md` D4). A tag `:vX.Y.Z` é apelido do mesmo digest, não artefato novo.
- **Promoção, não build, entre ambientes.** Homelab: `main` → `stg` → `prod` são branches-pointer; o merge
  `stg → prod` é gatilho e trilha de auditoria (`pipeline-de-imagem.md` §1.6).
- **Nada em produção muda sem a ordem do dono** (`AGENTS.md`).
- **Destrutivo é declarado e manual.** Opções que apagam (`destroy_data`, `drop_database`, limpeza de registry)
  são input explícito, padrão `false`, rechecadas por policy e com frase digitada (`pipeline-de-imagem.md` §1.6).

## Papéis

| Quem | Faz |
|---|---|
| **Dono** | dá o `TARS_PROD_ORDER` do deploy em produção; faz o merge que promove (homelab: `stg → prod`) |
| **Coord do repo** | corta a versão, confere a Release, avisa os consumidores (`release.md` §5–6) |
| **Coord de quem consome** | aplica no consumidor pelo caminho documentado (`tars self-update`, digest da imagem) |

## Passo a passo

1. **Artefato provado antes do deploy.** Release publicada e conferida (`release.md` §5), ou imagem de
   staging construída pelo commit. Compilar não é provar: o artefato roda onde vai rodar.
2. **Staging primeiro, quando existe.** O Tars usa o candidato `-rc.M` (`release.md`, "Versão candidata") como
   round de adoção — é o equivalente ao `stg` antes de `prod`.
3. **Produção por digest/Release, com a ordem do dono.** Registre o digest e a origem (tag, commit) no mesmo
   lugar onde o deploy foi pedido.
4. **Conferir depois do deploy** com o mesmo smoke da entrega; o consumidor roda `tars doctor` (ou o
   equivalente) e `tars check`.
5. **Avisar os consumidores** só depois de a versão nova estar confirmada no ar (`release.md` §6: o repo é o
   primeiro consumidor da própria versão).

## Quando falha

- **Deploy não sobe:** não se tenta de novo com outro artefato. O alvo continua o digest anterior; a falha é
  incidente (`incidente-em-producao.md`) e o conserto entra por hotfix (`hotfix.md`).
- **Versão nova no ar com defeito:** rollback (`rollback.md`), não correção em produção.
- **Consumidor encontrou bug:** reporta com reprodução; entra na próxima Release (`release.md`, "Quando falha").

## A decidir pelo dono

- Quais repos do ecossistema têm staging além do round `-rc` (hoje só o Tars e o homelab têm caminho medido).
- Janela de horário e aprovação em duas pessoas para deploy em produção — não decidido em nenhum repo.

## Quem cobra

- `prod-guard`: barra a mudança em produção sem `TARS_PROD_ORDER` (`AGENTS.md`).
- `release-guard` e `tars doctor`: a entrega não sai sem Release coerente (`release.md` §"Quem cobra").
