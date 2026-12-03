# Padrão de banco de dados (Postgres) do ecossistema

> Mesma régua do `engineering-standards.md` (norma, convenção, enforcement) e do `api-standards.md` (estados
> `adotado`, `adotar agora`, `com consumidor`). Compilado em 02/12/2026 (contrib do kerr) das PoCs medidas do SELD
> (`seld:docs/research/iam-authz-poc/*/RESULTADO.md`: storage-identity, list-cost, gap-rls-fast, group-closure-delta,
> materialized), do padrão de índice do kerr/farmega.v2 (BRIN, parcial, trgm, `CREATE STATISTICS`) e da §2 do
> `engineering-standards.md`, que não se repete aqui. **Regra com número veio de PoC; o número é LAB** e vale como
> ordem de grandeza, não como promessa de produção.

## 1. Como uma regra de banco nasce (método)

| # | Regra | Estado |
|---|---|---|
| M1 | Escolha de tipo, índice, normalização ou forma de consulta se decide **por PoC medida**: carga fixa, rodadas intercaladas antes × depois, ruído medido, `EXPLAIN (ANALYZE, BUFFERS)` no bruto | adotado (metodologia padrão de PoC do SELD) |
| M2 | Mudança de esquema em peça com consumidor traz **tabela antes × depois** no PR; p99 pior que o ruído não entra | adotado (SELD, normalização V4) |
| M3 | O plano é a prova: afirmar "usa o índice" só com o plano gravado | adotar agora |
| M4 | **Controle de troca de máquina** em bench LIVE: a mesma comparação roda com as máquinas trocadas; diferença só é do objeto se a razão não inverter | adotado (kerr `pg19-bench`: SELECT-only −21% inverteu para +18% na troca = máquina) |
| M5 | Bench compara **a mesma imagem** e o mesmo build (JIT, extensões); diferença de build é registrada como ressalva | adotado (kerr `pg19-bench`) |

## 2. Modelagem e normalização

| # | Regra | Fonte medida | Estado |
|---|---|---|---|
| N1 | Normalizar até a 3FN por padrão; **desnormalizar só com número** e com o dono da cópia nomeado (gatilho ou fila que mantém) | gap-rls-fast: ancestrais na própria linha resolveram a recursão da RLS | adotado |
| N2 | **Coluna de poucos valores** (tipo, relação, status): `smallint` com `CHECK` de faixa e tradução de código no adaptador, **sem FK para tabela de registro** na tabela quente | storage-identity: FK triplicou a carga (955 ms); `smallint` sem FK −16% tabela, −22% índices, mesma latência | adotar agora |
| N3 | Id externo `uuid` (v7) como coluna nativa, nunca `text`; `bigint identity` interno | storage-identity V2 aceita; `engineering-standards.md` §2 | adotado |
| N4 | **Banco guarda o "nunca"** (NOT NULL, UNIQUE, CHECK, FK fora da tabela quente) | `engineering-standards.md` §2 | adotado |
| N5 | **Materializar** (pré-computar o derivado) só quando o fan-out da escrita foi medido | materialized: 311.844 eventos por mudança de grupo, 25 min por regra a 1 M, 2× disco → reprovado | adotado |
| N6 | Fecho transitivo (grupos, hierarquia): percurso recursivo com guarda de profundidade e ciclo; fecho por delta só com prova de concorrência | group-closure-delta: delta corrompeu e travou; recursivo aceito | adotado |
| N7 | Nome em inglês `snake_case`, schema como fronteira de módulo, `COMMENT ON` no domínio | `engineering-standards.md` §3 | adotado |

## 3. Consulta e índice

| # | Regra | Fonte medida | Estado |
|---|---|---|---|
| Q1 | **Sem `OR` entre colunas indexadas** no filtro quente: vira `LATERAL`/`UNION ALL` por ramo | list-cost: o `OR` descartou 160.279 linhas; v2 com LATERAL, nenhum índice novo | adotado |
| Q2 | **Paginação keyset** (`> after ORDER BY ... LIMIT`), nunca `OFFSET` em lista que cresce (espelha `api-standards.md` L1) | list-cost: página N custaria N × 50 | adotado |
| Q3 | Índice pelo acesso: B-tree composto na ordem do filtro; **BRIN** em data de série; **parcial** (`WHERE is_present`); **trgm** em busca por texto; `CREATE STATISTICS` em colunas correlacionadas | kerr/farmega.v2 migrations | adotado |
| Q4 | Índice novo só com plano que o usa; índice sem uso (`pg_stat_user_indexes`) é lixo | — | adotar agora |
| Q5 | Consulta quente é **preparada**; atenção a plano genérico × custom quando o parâmetro muda a seletividade | gap-rls-fast (preparado × preparado), rodada 7 (plan cache) | adotar agora |
| Q6 | Plano que depende do estimador (tempo varia com o plano, não com o dado) é bug: fixar a forma da consulta | group-closure-delta: 5,3 s pelo plano escolhido, 47 linhas gravadas | adotado |
| Q7 | Tabela com soft-delete: índice **parcial** `(tenant_id, created_at) WHERE deleted_at IS NULL` | huldlabs@`908b8a2` `poc/sql-otimizacao/indice-parcial-softdelete` (2 M linhas, 90,00% apagadas = 1.800.098, tenant com 19.905 ativas, PG 18.7, E=30 intercalado): p50 0,435 → 0,181 ms (razão 0,416), p99 0,475 → 0,237 ms (0,499), índice 63.102.976 → 6.324.224 B (razão 0,100), mesmas 50 linhas (md5 igual); o índice cheio ainda removia 508 linhas pelo filtro | adotado |
| Q8 | `CREATE STATISTICS` só com PoC que mostre **mudança de plano**; corrigir a estimativa sozinho não basta | huldlabs `create-statistics` (2 M): estimativa 0,19× → 0,94×, plano igual (BitmapAnd) | adotado |
| Q9 | **JIT se decide por consulta medida, não por regra geral**: desligue (`set local jit=off` ou no papel) só onde o `EXPLAIN ANALYZE` mostrar `JIT` pesando no tempo | SELD `gap-rls-fast` 8c LIVE: JIT 141,9 de 148,1 ms numa consulta (`jit=off` 4,2 ms). SELD `live-fatia1` LIVE (DO c-4, 02/12): na RLS por fotografia, JIT on × off empata (9,2 × 9,1 ms; 14,1 × 13,8 ms); na lista item a item o JIT **ajuda** (675 × 875 ms) | adotado |

## 4. Segurança por linha (RLS)

| # | Regra | Fonte medida | Estado |
|---|---|---|---|
| S1 | **RLS é cinto, não caminho de leitura de lista:** a política não vira junção no PG 18; a lista usa o filtro compilado no `WHERE` | gap-rls-fast (0 de 22 ataques; política avaliada por linha) | adotado |
| S2 | RLS no `check` e na escrita por id: forma `EXISTS` simples, sem tabela nova | gap-rls-fast v1, 0,79× no check a 100 k | adotado |
| S3 | `WITH CHECK` da cadeia por função `SECURITY DEFINER` de papel sem `BYPASSRLS` | rodada 8 (E5) | adotado |
| S4 | Escrita concorrente na mesma entidade: `pg_advisory_xact_lock(chave)` antes do read-modify-write | rodada 8 (V7: sem trava 149–155 erros; RMW na app 166–168 de 192 perdidas) | adotado |
| S5 | Papel da aplicação sem `BYPASSRLS` e sem dono das tabelas | rodada 7/8 | adotado |
| S6 | Política RLS chama função **sempre** dentro de `(select fn())` (vira InitPlan, uma chamada) + índice composto começando por `tenant_id` | huldlabs@`908b8a2` `poc/sql-otimizacao/rls-indice-tenant` rodada 4 (1 M, E=30, `EXPLAIN` sem TIMING): sem índice, `fn()` por linha 1.720 ms p50 com 1.000.001 chamadas × `(select fn())` 78,6 ms p50 com 1 chamada; com o índice composto `(tenant_id, created_at, id)` começando por `tenant_id`, 0,023 ms p50 (2 chamadas) — aí `fn()` e `(select fn())` empatam | adotado |
| S7 | RLS por lista de recursos permitidos: a lista vem de uma **fotografia materializada indexada por sujeito, com a condição da política**, mantida por gatilho na escrita; nunca `check_access` item a item | SELD `policy-fit` rodada 7 + K: 5.000 projetos p99 647 ms (item a item) × 147 ms (junção) × **7,2 ms** (fotografia); revogação vale na consulta seguinte; escrita +~1 ms | adotado no LAB |
| S8 | **Estado de sessão da RLS (sujeito, IP) só com `set_config(..., true)` dentro da transação** que lê; nunca valor de sessão atrás de pool em modo transação | SELD `live-fatia1` rodada 9 LIVE: PgBouncer em transação, 16 clientes × 30 s: local 0/16 com divergência; sessão 16/16 leram com o sujeito de outro | adotado |

## 5. Agnosticidade e adaptadores

| # | Regra | Estado |
|---|---|---|
| A1 | O domínio fala com uma **porta** (`Protocol`); o SQL mora no adaptador por engine (Ports & Adapters, `engineering-standards.md` §2) | adotado |
| A2 | Tradução código ↔ rótulo (N2) é do adaptador, em **um** lugar (SSOT); registro de tipos divergente entre produtor e cópia **recusa com erro explícito** | adotado (critério da normalização V4 do SELD) |
| A3 | Postgres é o padrão; outra engine **ou versão maior** só com PoC (kerr `pg19-bench`: carga com FK 0,53–0,72× do tempo no PG 19, extensões do Kerr passam) e com a mesma suíte de contrato da porta | adotado |
| A4 | Fila, outbox, agendamento e workflow no próprio Postgres (`SKIP LOCKED`, DBOS) antes de nova infraestrutura | adotado |

## 6. Operação

| # | Regra | Estado |
|---|---|---|
| O1 | Migração só para frente, expandir → migrar → contrair; idempotente (`principles.md`) | adotar agora (`engineering-standards.md` §7) |
| O2 | `pg_dump` com `pipefail` e conferência do arquivo antes de migrar; restauração testada | adotado (lição kerr "backup antes de migração") |
| O3 | Serviço com estado não sobe sobre datadir vazio | adotado (`estado-exige-datadir.md`) |
| O4 | `pg_stat_statements` ligado; consulta acima do orçamento vira item | adotar agora |
| O5 | Teto de memória em todo script de carga (`MemoryMax`) e banco de teste na rede do agente | adotado (`ambiente.md`) |
| O6 | Carga em massa de estrutura derivada (fecho, fotografia) é **em lote**: insere a base e reconstrói o derivado uma vez; nunca a escrita unitária em laço | adotado (SELD `write-tuple-lote`: `write_tuple` de `parent` cresce 3,2 → 10,5 ms por chamada a cada mil irmãos; lote de 76 mil em 11 s) |
| O7 | `fillfactor` < 100 não é padrão: só em tabela de UPDATE frequente de coluna não indexada, e com PoC no regime com VACUUM | adotado (huldlabs `fillfactor-hot`, 200 mil: HOT 25% × 0,1%, mas a tabela cresce 0,88×) |

## 7. Não medido (não vira regra até ter PoC)

- **Particionamento** (por tenant ou por tempo): nenhuma PoC do ecossistema mediu. Gatilho para medir: tabela acima de
  ~100 M linhas ou retenção por tempo (apagar partição em vez de `DELETE`).
- `autovacuum` por tabela; `fillfactor` no regime estável com VACUUM (O7 mediu só o lote sem VACUUM).
- Pool (PgBouncer em transação) × GUC de sessão: a e4-subject mostrou `pg_session_jwt` recusando 46,1% com pool —
  qualquer estado de sessão precisa de PoC com pool.
- RLS com filtro no `WHERE` e política ligadas juntas na lista (gap-rls-fast, rodada 2 interrompida).

## 8. De onde cada regra vem

| Base | Regras |
|---|---|
| **R1 · Já existe? Portar** | Q3 (padrão farmega.v2), A4 (fila no Postgres, DBOS) |
| **R2 · KISS** | N2 (sem tabela de registro), N5/N6 (não materializar sem número), Q1 (nenhum índice novo), A4 |
| **R3 · SSOT** | A2 (tradução em um lugar), N1 (dono da cópia nomeado) |
| **R4 · Falha rápida e alta** | N4, A2 (recusa explícita), M2 (p99 pior não entra) |
| **Idempotência** | O1 |
| **Agnosticidade / Modularidade** | A1–A3, N7 (schema como fronteira) |
| **Isolamento** | S1–S5 |
| **Julgamento por PoC** | M1–M5 e toda coluna "Fonte medida"; índice das PoCs em `poc-referencias.md` |
