# gate: affected-tests

**O que cobra** — só os testes afetados pelo que o commit leva. Lê os caminhos **staged**
(`git diff --cached --name-only`) e, para cada um, acha o primeiro glob do `map` que o casa; roda
o comando desse glob **uma vez**. Caminho que nenhum glob casa usa o `default`; sem `default`, o
gate **falha alto** nomeando o caminho — teste que não roda calado é o verde falso que o gate evita.

Glob ancorado na raiz do projeto, com as regras do `.gitignore` que importam: glob sem `/` casa em
qualquer profundidade, `*` para no `/`, `**` atravessa. `!` não é aceito numa chave do `map`.

O ambiente do comando filho sai **sem `GIT_*`**: o git exporta `GIT_DIR`/`GIT_INDEX_FILE` para os
hooks, e um `git` filho leria o índice do hook em vez do repositório.

**Em que hook** — `pre-commit`.

**Stacks** — `any` (precisa de `node` e `git`; o comando é do consumidor).

**Parâmetros** (`[gates.params.affected-tests]` no `.ai/tars.toml` do consumidor):

```toml
[gates.params.affected-tests]
default = "npm test"
[gates.params.affected-tests.map]
"src/**" = "npx vitest run tests/unit"
"migrations/**" = "task db:test"
```

**Proveniência** — doutrina de testes do catálogo (BACKLOG: gate `affected-tests`).
