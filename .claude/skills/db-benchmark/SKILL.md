---
name: db-benchmark
description: >-
  Método para medir desempenho de banco (Postgres) e comparar duas versões (main
  × branch, antes × depois) com números reproduzíveis — harness versionado, PG
  descartável, rodadas alternadas, percentis e perfil por instrução dentro de
  plpgsql. Use antes de afirmar que algo ficou mais rápido ou mais lento, ao
  decidir por PoC/bench, ao investigar query ou função lenta, e sempre que um
  número de desempenho vai entrar em RESULTADO, ADR, docstring ou PR.
---
# Bench de banco

**Número sem harness versionado não é fato.** Se o script, a carga e a saída bruta não estão
no git, o número não pode ser reproduzido nem refutado e não entra em RESULTADO, ADR, docstring
nem PR. Quando a causa de uma diferença ainda não foi medida, o relatório diz que ela é
**desconhecida**.

Esta skill é o *como medir*. A regra de investigação (hipótese, uma variável por vez) é a
`root-cause-debugging`; o orçamento e o `pg_stat_statements` como padrão de projeto estão em
`.ai/governance/data-standards.md` (O4–O6).

## Passo a passo

1. **Escreva a pergunta e a hipótese antes de rodar.**
   - Exemplo de pergunta: "o `check_access` da branch X custa mais que o da main, na carga Y?".
   - A hipótese diz o que a refuta.
   - Escreva também o critério de decisão, por exemplo "aceitável se p99 ≤ 1,2× da main".
2. **Versione o harness desde a primeira rodada.**
   - Ele mora em `docs/research/<poc>/`, ao lado do `RESULTADO.md`:
     - `run.sh`;
     - SQL de carga, de gate e de explain;
     - saída `result-<data>.txt`.
   - Nada fica só no `/tmp` ou no `.cache/`, que são descartáveis.
3. **Monte o ambiente: PG descartável, sozinho na máquina.**
   - `docker run --rm` com a mesma imagem de produção (ex.: `serp-pg:18-…`), na rede do agente e
     acessado pelo nome do container, nunca por porta publicada.
   - Teto de memória no processo (`systemd-run --user --scope -p MemoryMax=4G`).
   - Nenhuma suíte, build ou outro bench rodando ao mesmo tempo. Antes de medir, confira com
     `ps` ou `docker stats` e registre o que viu.
   - O resultado registra a máquina, a CPU, a versão do PG, as extensões instaladas (extensões
     interferem na medida) e toda configuração fora do padrão.
4. **Carga igual nas duas variantes.**
   - Mesmo esquema, mesmo dado, mesma semente.
   - Variante A e variante B são o código aplicado a partir da main e da branch (por
     `git worktree`), cada uma num banco novo.
   - Um **gate** de corretude roda antes de medir: o resultado lógico tem que ser idêntico nas
     duas, ou a comparação não vale.
5. **Meça.**
   - Faça aquecimento (descartado) e então **N ≥ 5 rodadas alternando A e B** (ABABAB), não
     todas de A seguidas de todas de B: deriva de cache e de térmica se confunde com efeito.
   - Guarde o tempo de **cada chamada** (bruto), não só o total.
   - Reporte p50, p95, p99, IQR e coeficiente de variação por variante; a média sozinha não basta.
   - CV > 10% entre rodadas = ambiente ruidoso: o número não serve, descubra a origem do ruído.
   - A latência sob carga sai de taxa controlada (`pgbench -R`, ou laço aberto). O laço fechado
     esconde a cauda: os pedidos que piorariam o p99 nunca são enviados.
   - O `pgbench` só dá média e desvio. Para percentil, use `-l` e processe o log.
6. **Ache a causa, não só a diferença.** `EXPLAIN` sozinho **não** entra em função plpgsql: só
   mostra a chamada externa. Para dentro da função:
   - `pg_stat_statements` com `pg_stat_statements.track = all`: tempo e chamadas **por
     instrução interna**. Faça `pg_stat_statements_reset()` antes de cada variante.
   - `auto_explain` com `log_min_duration = 0`, `log_analyze`, `log_buffers`, `log_wal` e
     `log_nested_statements = on`: o plano real de cada instrução aninhada, no log do servidor.
     O `log_analyze` pesa; use-o só na rodada de perfil, nunca na de tempo.
   - `plprofiler`, quando precisar de tempo por **linha** da função. Confira se ele suporta a
     versão do PG antes de depender dele.
   - `EXPLAIN (ANALYZE, BUFFERS)` para SQL solto.
   - `pg_stat_user_tables` e `pg_stat_user_indexes` (seq_scan × idx_scan) antes e depois.
   - Tabela temporária ou recém-carregada sem estatística engana o planejador: veja a estimativa
     × o real no plano e rode `analyze` explícito quando preciso.
7. **Refute antes de aceitar.**
   - Cada correção candidata entra como variante nova, medida da mesma forma.
   - As tentativas refutadas ficam no RESULTADO com o motivo.
8. **Escreva o RESULTADO.**
   - Uma tabela por instrução (antes × depois), marcada LAB ou LIVE, com a máquina.
   - O que não foi medido vai numa seção **NÃO PROVADO**.
   - O commit do harness e da saída bruta acompanha o RESULTADO.
   - A docstring do código decidido resume os números e aponta para o RESULTADO (regra "decisão
     mora no código").

## Armadilhas já vividas

- **Harness não versionado:** SELD P6c, 12/2026. O 3,8× medido não pôde ser reproduzido; a
  decisão voltou para medição.
- **Perfil por instrução achou a causa que o EXPLAIN não via:** SELD `write-tuple-lote`. Uma
  temp table sem estatística foi estimada em 880 linhas e tinha 1; uma junção hash rodava sobre
  todo o fecho a cada chamada. Exemplo de harness completo:
  `docs/research/iam-authz-poc/write-tuple-lote/run.sh` no SELD.
- **Debug × release:** no Kerr Crawler, o binário debug dá ~0,1 pág/s por CPU. Meça sempre com
  o artefato de produção.

## Referências

- postgres.ai, "How to benchmark": a máquina só para o bench, 4–5 rodadas, entrada e saída
  documentadas por completo.
  <https://postgres.ai/docs/postgres-howtos/performance-optimization/benchmarks/how-to-benchmark>
- Brendan Gregg, *Systems Performance*, 2ª ed., capítulo de benchmarking.
- PlanetScale, "On benchmarking": CV, IQR e histograma em vez de barra de erro; o laço fechado
  esconde a cauda. <https://planetscale.com/blog/on-benchmarking>
- Documentação do `pgbench` (PG 18) e wiki do pgbench: rodadas ≥ 1 min, `-R`, `-l`.
- `pg_stat_statements` e `auto_explain`: documentação oficial do PostgreSQL.
- plprofiler: <https://github.com/bigsql/plprofiler>
