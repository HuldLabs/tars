# gate: api-contract

**O que cobra** — o contrato de API é versionado e só muda de propósito. Duas perguntas, nesta
ordem:

1. **drift** — roda `command` (imprime o OpenAPI atual) e compara com o `snapshot` commitado. Gerado
   diferente do snapshot reprova pedindo para regravar. Ordem de chave e espaço não contam.
2. **quebra** — entre o snapshot em `HEAD` e o snapshot **staged**: rota ou método removido, campo
   **obrigatório** de resposta removido, ou tipo de campo obrigatório alterado reprova, a menos que
   a mensagem do commit (arquivo em `$1`) traga o trailer `Breaking: <motivo>`. Primeira versão do
   snapshot (sem `HEAD`): só o drift é julgado.

3. **estilo da rota** (`api-standards` R2/R4) — no contrato gerado, verbo como segmento do caminho
   (`/sign-in`, `/two-factor/enable`) ou método próprio (`:ação`) fora do último segmento. Recurso +
   método HTTP, ou `POST /recurso/{id}:acao` (Google AIP-136).

**Em que hook** — `commit-msg` (`commit-msg = ["commit-msg", "api-contract"]`). É o único hook que entrega a mensagem
(`$1`) com o índice ainda preparado; ligado no `pre-commit`, uma quebra nunca pode ser declarada e o gate falha
nomeando a ligação errada (bug achado no SELD em 04/12).

**Stacks** — `any` (precisa de `node`; o `command` é do consumidor).

**Parâmetros** (`[gates.params.api-contract]` no `.ai/tars.toml` do consumidor):

- `snapshot` — caminho do JSON OpenAPI versionado, relativo à raiz do projeto;
- `command` — comando de shell que imprime o OpenAPI atual;
- `route_style` — `warn` (padrão: avisa e passa) ou `block` (reprova); outro valor falha alto;
- `route_exempt` — prefixos fora da regra de estilo (protocolo: `/.well-known`, `/oauth2`).

Sem os dois parâmetros, ou com geração/snapshot ilegível, o gate **falha alto** (nunca pula).

**Proveniência** — doutrina de contrato de API do catálogo (BACKLOG: gate `api-contract`).
