# gate: api-contract

**O que cobra** — o contrato de API é versionado e só muda de propósito. Duas perguntas, nesta
ordem:

1. **drift** — roda `command` (imprime o OpenAPI atual) e compara com o `snapshot` commitado. Gerado
   diferente do snapshot reprova pedindo para regravar. Ordem de chave e espaço não contam.
2. **quebra** — entre o snapshot em `HEAD` e o snapshot **staged**: rota ou método removido, campo
   **obrigatório** de resposta removido, ou tipo de campo obrigatório alterado reprova, a menos que
   a mensagem do commit (arquivo em `$1`) traga o trailer `Breaking: <motivo>`. Primeira versão do
   snapshot (sem `HEAD`): só o drift é julgado.

**Em que hook** — `pre-commit`.

**Stacks** — `any` (precisa de `node`; o `command` é do consumidor).

**Parâmetros** (`[gates.params.api-contract]` no `.ai/tars.toml` do consumidor):

- `snapshot` — caminho do JSON OpenAPI versionado, relativo à raiz do projeto;
- `command` — comando de shell que imprime o OpenAPI atual.

Sem os dois parâmetros, ou com geração/snapshot ilegível, o gate **falha alto** (nunca pula).

**Proveniência** — doutrina de contrato de API do catálogo (BACKLOG: gate `api-contract`).
