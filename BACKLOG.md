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
| FABBER-INV | **Invariantes do fabber-ecommerce que o Tars não tem** (levantamento 03/12, `fabber-ecommerce/docs/dev/architecture/architectural-premises.md` e specs; conferido por busca nas `rules/` e `governance/`) | nao-refinado | **Código:** dependência num sentido só (`apps/`→`modules/`→`core/`, INV-ARQ-1); adaptador sem estado (ARQ-4); escrita atômica de arquivo pelo núcleo (ARQ-6); um ponto de entrada por fluxo crítico (ARQ-7); "regra que não é teste é sugestão" (§2); script de automação em Python, shell só para orquestração de SO (INV-LANG-1); calibração "não trazer generalização para variação fora do horizonte" (§7). **Infra:** passo de IaC que afirma estado precisa de teste negativo onde deve falhar (INV-IAC-1, sem gate nem lá); estado ambiente da sessão (ssh-agent, credencial do shell) não é dependência (§2.2); deploy é imagem versionada + troca, nunca `git pull` na VM (INV-ENV-3); host só Docker + uv + op (INV-HOST-1); `op` só no provisionamento, nunca no caminho de execução (INV-SEC-2); `.env` nunca versionado, `ref.env` com `op://` (INV-SEC-3); segredo separado por ambiente (INV-ENV-1); dev/staging `noindex` (INV-ENV-2); remover recurso dinâmico do Pulumi em dois applies (§2.3). **Git/CI:** branch `<tipo>/<slug>` (INV-GIT-3); gate de CI de segurança bloqueante (INV-CI-1); artefato de produção sem fonte, segredo nem source map (INV-CI-2). **Resiliência:** reconciliar operação `RUNNING` órfã ao subir; retry por classe de erro; healthcheck que valida o conteúdo, não só a porta (§6). **Segurança web:** identificador vindo do cliente nunca é autorização sozinho (INV-SEG-9); função `SECURITY DEFINER` confere autorização primeiro (SEG-10); DTO na fronteira servidor→cliente (SEG-3); acesso a dado só por módulo `server-only` (SEG-4/5); Server Action reconfere autenticação (SEG-6); `NEXT_PUBLIC_*` só valor público (SEG-2); preço e total calculados no servidor (SEG-8); flag avaliada no servidor (INV-FLAG-1). Já existem no Tars: zero legado/alias (AP-008), `.cache/` descartável, push direto em `main` bloqueado, SemVer, `git add` explícito. Decidir com o dono o que vira regra e gate |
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
