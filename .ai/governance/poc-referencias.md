# Referências: PoCs, spikes e benchmarks do ecossistema

> As regras dos standards do Tars (`engineering-standards.md`, `api-standards.md`, `data-standards.md`) nascem de
> medida, não de opinião (mantra "julgamento por PoC"). Este arquivo é o **índice** das PoCs com veredito: onde está,
> o que perguntou e o que decidiu. Regra nova do Tars cita a PoC daqui; PoC nova com veredito que vire regra entra
> aqui pela contrib (`contrib.md`). Os números são da PoC (LAB ou LIVE, como ela diz) e não se repetem: a fonte é o
> `RESULTADO.md` do repo.
>
> Levantado em 02/12/2026 (contrib do kerr) por varredura de `RESULTADO.md`/`BENCHMARKS.md` na `origin/main` de cada
> repo em `~/projects`. Repos sem PoC com veredito não aparecem.

## Como uma PoC vira regra

1. A PoC tem ficha (pergunta fechada, critério falsificável, LAB × LIVE, veredito, "por que não" das alternativas,
   não provado) — metodologia padrão do SELD (`seld:docs/research/iam-authz-poc/*`, retrofit 02/12/2026).
2. Veredito **aceito** com efeito fora do repo → regra no standard certo, com a PoC na coluna "fonte".
3. Veredito **reprovado** também vira regra (o "nunca" medido: ex. materializar sem medir fan-out).
4. **Inconclusivo, parcial ou não validado** não vira regra: vai à lista "não medido" do standard.

## Índice

| Repo | PoC | Pergunta | Veredito (resumo) | Regra no Tars |
|---|---|---|---|---|
| gett | `poc/wreq-probe/RESULTADO.md` | PoC wreq × curl_cffi × Chrome 158 real (24/11/2026) | com os perfis publicados hoje, o `wreq` imita o Chrome 158 **pior** que o `curl_cffi` na camada que | — |
| kerr | `docs/research/iam-authz-poc/diff/RESULTADO.md` | PoC D — teste por diferença: cópia do `iam` no Kerr × SELD (29/11/2026) | **Aceito no LAB**: 0 divergência nas 5 sementes | — |
| kerr | `docs/research/iam-authz-poc/offline/RESULTADO.md` | PoC C — SELD fora do ar: a cópia do `iam` no Kerr decide no prazo, nega depois (29/11/2… | **Aceito no LAB**: nega 4,0–4,8 s depois da queda com prazo 5 s; custo do portão dentro do ruído; escrita leva 12 s para falhar | — |
| kerr | `docs/research/iam-authz-poc/replica/RESULTADO.md` | PoC S21d — a cópia local do `iam` no Kerr em escala e sob falha do relay (28–29/11/2026) | **Leitura aceita** (check 0,2–0,24 ms c1 até 1 M); **revogação reprovada antes** (evento perdido = 200/200 nunca negou), **aceita depois** da correção (0/200) | — |
| kerr | `docs/research/iam-authz-poc/tamper/RESULTADO.md` | PoC E — evento adulterado, repetido e fora de ordem no relay (29/11/2026) | **Aceito no LAB**: antes 5 de 8 ataques mudavam acesso; depois 0/400 | api S7 |
| kerr | `docs/research/iam-authz-poc/transport/RESULTADO.md` | PoC S21 — transporte e lugar do `check` com o SELD em outro host (28/11/2026) | **JSON = gRPC** (LAB e LIVE); Cedar local ~60× mais rápido em c1; entre regiões o fio domina (~76 ms) | api C4 (JSON basta) |
| kerr | `docs/research/pg19-bench/RESULTADO.md` | PG 18 × PG 19: pgbench, FKs, NOT IN, extensões — LIVE (DigitalOcean), 02/12/2026 | FK em lote 0,53–0,72× no PG 19 nas duas atribuições; SELECT-only e ADD FK sem direção estável (máquina) | data M4, M5 |
| kerr-crawler | `poc/crawl/RESULTADO.md` | PoC de crawl — Rust × Python × coletor atual do seo-brain (20/10/2026) | **Rust aceito**: 100/100, mesmo tempo de crawl (limitado pelo site), extração 3× mais rápida, ~1/5 da memória | — |
| kerr-crawler | `poc/enginepilot/RESULTADO.md` | PoC enginepilot — P3: os checks portados × o SF num crawl real (22/10) | **Aceito para a extração** (título 647/647); `over/below-x-pixels` e `outside-head` **não medidos**; gabarito F3 desalinhado neste crawl | — |
| kerr-crawler | `poc/factmodel/RESULTADO.md` | kerr-poc-factmodel — o modelo de fatos por ENTIDADE (KER-poc-fatos-entidades, 22/10) | **Aceito no LAB**: imagem sem alt 10.000/10.000; divergências são defeito do escalar (~4.318 pseudofatos de alvo); custo +31 MB por 1.000 páginas | — |
| kerr-crawler | `poc/history/RESULTADO.md` | KER-poc-historico — a condição com histórico (`was` / `changed` / `ref.x`) | **Aceito no LAB**: cabe na AST (com o operando `ratio`); casamento por URL ~35 s para 68 mil; lacuna "página que sumiu" declarada | — |
| kerr-crawler | `poc/htmlcompress/RESULTADO.md` | PoC 3 — htmlcompress: como guardar o HTML do crawl | **Aceito no LAB**: página de referência por modelo = 31× com leitura < 1 ms; janela agrupada 48× para arquivo frio | — |
| kerr-crawler | `poc/htmlstore/RESULTADO.md` | PoC htmlstore — HTML com zstd (LAB, 21/10/2026) | **Aceito no LAB**: nível 3 + dicionário de 1 MB por site (~95 KB/página, 835 MB/s); pacote + índice vence | — |
| kerr-crawler | `poc/jobs/RESULTADO.md` | PoC F2b — fila durável do motor: resultado INCONCLUSIVO (22/10) | **INCONCLUSIVO**: defeito do harness contaminou A; B com amostra pequena; C não rodado | — |
| kerr-crawler | `poc/layout/RESULTADO.md` | A × B — a estrutura de pastas decidida por dado | **Empate no medido**; o dono decidiu **B** (22/10) pela régua de arquitetura | — |
| kerr-crawler | `poc/linkgraph/RESULTADO.md` | PoC linkgraph — grafo de links do CR no formato BV (webgraph) × SQLite (21/10/2026) | **Aceito para tamanho**: ~150× menor (0,25–0,28 bit/link); **tempos não valem** (máquina disputada) | — |
| kerr-crawler | `poc/linkposition/RESULTADO.md` | PoC linkposition — posição e repetição do link (LAB sobre LIVE) | **Parcial**: causa do erro de escopo achada (hash incluía texto único); custo medido; regra final pendente | — |
| kerr-crawler | `poc/livecrawl/RESULTADO.md` | PoC livecrawl — primeiro crawl real do CR em degraus (LIVE, 21/10/2026) | **Aceito em LIVE**; nenhum corte por limite no CR | — |
| kerr-crawler | `poc/pagefacts/RESULTADO.md` | PoC pagefacts — fatos da página + impressão digital (LAB) | **MinHash 128 × 8 bits aceito** (mesma precisão do u32 com ¼ do disco); 1 bit e SimHash descartados | — |
| kerr-crawler | `poc/pagemodels/RESULTADO.md` | PoC pagemodels — detecção automática de modelos de página no CR (21/10/2026) | **Não validado**: modelos gerados, validação do dono pendente | — |
| kerr-crawler | `poc/registry/RESULTADO.md` | Registro de módulos em Rust — quatro braços (PoC de LAB) | **Medido**; o dono decidiu **D** (22/10): `build.rs` do Preon + hash do manifesto. C caiu (`linkme` sem wasm), B caiu (`inventory` esvazia o registro em silêncio) | — |
| kerr-crawler | `poc/render/RESULTADO.md` | PoC render rápido e SSR × CSR (03–04/11) | **Chrome headless-shell 1 × 8 abas aceito** (44 s/100 URLs); Lightpanda 34 s mas sem escala nem 2º site | — |
| kerr-crawler | `poc/sfgabarito/RESULTADO.md` | PoC sfgabarito — o resultado dos filtros do SF por URL (F3 do loop de port) | **Aceito para os filtros de página** nos 3 crawls; 25 filtros pós-crawl dependem do "Crawl Analysis" | — |
| kerr-crawler | `poc/sfimport/RESULTADO.md` | PoC sfimport — ler crawl `.dbseospider` do Screaming Frog e gravar no formato do Kerr | **Aceito para as páginas**; lacunas no grafo de links | — |
| kerr-crawler | `poc/storage/RESULTADO.md` | PoC de armazenamento do Kerr — SQLite WAL com a frontier no mesmo banco (20/10/2026) | **Aceito no LAB**: > 60× o ritmo real até 100 mil, ~20× a 1 M; fjall/DataFusion/shards desnecessários para o porte | — |
| kerr-crawler | `poc/uigrid/RESULTADO.md` | P-UI2 — qual grade aguenta 1 milhão de linhas | **TanStack aceito para a v1** pelo degrau de 10 mil; **1 M encerrado sem tabela** | — |
| kerr-crawler | `poc/urlkey/RESULTADO.md` | PoC urlkey — chave exata + escopo com paridade SF (LAB) | **Aceito contra a especificação**; paridade com o SF real `[M]` não medida | — |
| seld | `docs/research/iam-authz-poc/e4-subject/RESULTADO.md` | E4: sujeito que a app não consegue reescrever (PoC, 02/12/2026) | **Veredito curto.** | — |
| seld | `docs/research/iam-authz-poc/gap-clock/RESULTADO.md` | Furo 2 — `now()` congelado em transação longa (LAB) | **Aceito no LAB**: 100/100 → 0/100 nos 4 caminhos, custo dentro de ±0,01 ms p50; gate acha 8 pontos no motor | data (now() em transação longa) — a portar |
| seld | `docs/research/iam-authz-poc/gap-deploy/RESULTADO.md` | PoC LAB: furo 3, deploy N→N+1 do modelo (filtro velho × fato novo) | **Aceito no LAB para duas fases**: 0/0; trava por nome tem brecha (32 indevidos); custo = janela de ~2,1 s | — |
| seld | `docs/research/iam-authz-poc/gap-depth/RESULTADO.md` | PoC LAB: profundidade do fecho de grupos (furo 4) e teto na escrita | **Teto aceito** (recusas provadas, custo no ruído); **furo 4 real reprovado**: aninhamento a 1 M leva 5 s a 4,5 min (plano do `_refresh_groups`) → levado à `group-clos… | data N6, Q6 |
| seld | `docs/research/iam-authz-poc/gap-relay/RESULTADO.md` | PoC LIVE: relay HTTP com 3 consumidores (furos 6 e 7) | **Aceito em LIVE**; abertos: consumidor parado segura o modelo novo de todos (política é decisão do dono), alarme leva 8–10 s, ordem só com escritor único | — |
| seld | `docs/research/iam-authz-poc/gap-revoke/RESULTADO.md` | PoC LIVE: furo 1, revogação ainda não puxada pelo consumidor (A × B × C × D) | **Aceito em LIVE para B, C e D** (0 de 454.144 sondas após o "feito" no B); A vaza sem teto; B/C/D pagam com indisponibilidade na queda do SELD | — |
| seld | `docs/research/iam-authz-poc/gap-rls/RESULTADO.md` | Furo 5 — RLS real gerada do filtro compilado (LAB) | **Segurança aceita no LAB; custo reprovado** (até 9,5×/12× no list a 100 k: função SECURITY DEFINER opaca) → levado à `gap-rls-fast` | data S1, S2 |
| seld | `docs/research/iam-authz-poc/group-closure-delta/RESULTADO.md` | PoC group-closure-delta: fecho de grupos por delta (path_count) × refresh atual (29/11/… | **A reprovado** (corrompe o fecho e trava); **B reprovado** (612 MB, trava de tenant); **C e D aceitos**; list ~40 ms em todas → levado à `list-cost` | data N6, Q6 |
| seld | `docs/research/iam-authz-poc/list-cost/RESULTADO.md` | PoC list-cost: por que o list de 50 custa ~40 ms no 1M, e a correção (29/11/2026) | **Aceito em 1 e 8 clientes; reprovado em 32** (16–17 ms, saturação de CPU com cliente na mesma máquina). Causa provada por EXPLAIN (OR anula o índice) | data Q1, Q2; api L1 |
| seld | `docs/research/iam-authz-poc/materialized-live/RESULTADO.md` | PoC LIVE: materializado (C) × motor na cópia (D), SELD e consumidor em máquinas separadas | **Veredito do LAB confirmado**: C vaza sem limite na falha (≥ 62 s) e custa 21 min por mudança de regra; D vaza só até `max_age` | data N5 |
| seld | `docs/research/iam-authz-poc/materialized/RESULTADO.md` | PoC — IAM materializado (C) × motor na cópia (D) (29/11/2026) | **C reprovado**: fan-out 311.844 eventos por mudança de grupo, mudança de regra de 25 min a 1 M, 2× disco; ganha só latência de leitura em c1 | data N5 |
| seld | `docs/research/iam-authz-poc/p1-p2-live/RESULTADO.md` | PoC LIVE: P1 (fecho achatado) + P2 (filtro compilado) × D (motor na cópia) | **Aceito em LIVE com ressalvas**: 0/0 nas propriedades; P ~9× menor e ~13× mais rápido na carga; fan-out Θ(G²) e revisão mínima por tenant exigida | — |
| seld | `docs/research/iam-authz-poc/storage-identity/RESULTADO.md` | PoC storage-identity: tipo da coluna nas tuplas (texto × uuid × normalizado), 02/12/2026 | **uuid (V2) aceito**; V3 com FK reprovado (carga 3× pelas FKs); V2 × V4 decide só por tamanho | data N2, N3 |

## Mapas de adoção (o que foi portado de onde)

- `kerr:docs/BENCHMARKS.md` e `thood:docs/BENCHMARKS.md` — benchmarks de mercado e o que cada repo portou (R1).

## Lacunas deste índice

- PoCs de repos com `RESULTADO.md` fora da `main` (branches de PoC abertas) não entraram; a varredura repete na
  próxima contrib.
- PoCs sem a linha `Veredito` padrão (ex.: `seld:e4-subject`, `seld:gap-rls-fast`) estão listadas, mas o resumo
  precisa ser lido no arquivo.
