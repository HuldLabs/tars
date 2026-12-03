# gate: docs-adr

**O que cobra** — no staged: (a) ADR em `docs/adr/` ou `docs/engineering/adr/` com
`Status: aceito` sem a seção `## Confirmação` reprova (a ADR é intenção; a confirmação é o
teste/gate que prova a decisão no código); (b) código staged fora de `docs/` que importa um
caminho `docs/engineering/spikes/` reprova (o código da spike nunca é copiado nem importado
pelo produto). Citação em comentário não conta como import.

**Em que hook** — `pre-commit` (julga o índice; sem git, **falha** em vez de pular).

**Stacks** — `any` (precisa de `git` e `node` no PATH).

**Parametros** — nenhum.

**Proveniencia** — BACKLOG `DOC-GATES` (a) e (b); doutrina `onde-mora-a-documentacao`
(nutrelu, 21/11/2026).
