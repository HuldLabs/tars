# gate: api-contract

**O que cobra** — o contrato de API é versionado e só muda de propósito.

1. **drift** — roda `command` (imprime o OpenAPI atual) e compara com o `snapshot` commitado. Gerado
   diferente do snapshot reprova pedindo para regravar. Ordem de chave e espaço não contam.
   O gate exige um documento OpenAPI 3.0 ou 3.1 com `info` e `paths`. Em 3.1, `components` ou
   `webhooks` permitem omitir `paths`. O gate resolve referências locais de
   `Path Item` antes de enumerar as operações. Referências externas, ausentes, ambíguas ou circulares reprovam.
   A validação completa de schema segue em C2 na [governança](../../governance/api-standards.md).
2. **quebra** — entre o snapshot em `HEAD` e o snapshot **staged**: rota ou método removido, campo
   **obrigatório** de resposta removido, ou tipo de campo obrigatório alterado reprova, a menos que
   a mensagem do commit (arquivo em `$1`) traga o trailer `Breaking: <motivo>`. Primeira versão do
   snapshot, ainda ausente em `HEAD`, passa pelas demais verificações.

3. **estilo da rota** (`api-standards` R2/R4) — no contrato gerado, verbo como segmento do caminho
   (`/sign-in`, `/two-factor/enable`) ou método próprio (`:ação`) fora do último segmento. Recurso +
   método HTTP, ou `POST /recurso/{id}:acao` (Google AIP-136).

4. **Verbos e permissões** (`api-standards` R10–R12) — cada operação de produto declara a própria permissão na
   extensão OpenAPI `x-permission`, como `trantt.plans.approveChange`. O valor é uma string que segue
   `^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*\.[a-z][A-Za-z]*$`. O nome da permissão determina o verbo,
   e o gate confere o método e, quando exigido, o sufixo da rota.

   | Verbo | Método e forma da rota |
   |---|---|
   | `get`, `list` | `GET` |
   | `create` | `POST` |
   | `update` | `PATCH` ou `PUT` |
   | `delete` | `DELETE` |
   | `undelete` | `POST /recurso/{id}:undelete` ou `POST /recurso/{id}/undelete` |
   | Verbo próprio | `POST /recurso/{id}:verbo`, com o verbo exato no último segmento |

   A equipe registra o verbo próprio em `own_verbs` e declara na operação por que a ação tem risco ou
   dono diferente, por exemplo `"x-permission-justification": {"owner": "Change review team"}` ou
   `"x-permission-justification": {"risk": "Cancels fulfillment and triggers a refund"}`.
   O gate exige que o verbo da permissão corresponda à ação na rota e recusa o verbo genérico `manage`.
   Na revisão, a equipe verifica se o risco ou dono é distinto e se um verbo padrão descreve a ação.

   A isenção R8 dispensa estilo e R10–R12 para as rotas de protocolo cobertas por `route_exempt`.
   Essas rotas ainda entram nas verificações de estrutura, drift e mudanças incompatíveis.

**Em que hook** — `commit-msg` (`commit-msg = ["commit-msg", "api-contract"]`). É o único hook que entrega a mensagem
(`$1`) com o índice ainda preparado; ligado no `pre-commit`, uma quebra nunca pode ser declarada e o gate falha
nomeando a ligação errada (bug achado no SELD em 04/12).

**Stacks** — `any` (precisa de `node`; o `command` é do consumidor).

**Parâmetros** (`[gates.params.api-contract]` no `.ai/tars.toml` do consumidor):

- `snapshot` — caminho do JSON OpenAPI versionado, relativo à raiz do projeto;
- `command` — comando de shell que imprime o OpenAPI atual;
- `route_style` — `warn` (padrão: avisa e passa) ou `block` (reprova); outro valor falha alto;
- `route_exempt` — caminhos e subárvores de protocolo (R8), como `/.well-known` e `/oauth2`;
- `own_verbs` — lista de verbos próprios autorizados pelo consumidor, como `["approveChange"]`. O padrão é `[]`.

Sem `snapshot` ou `command`, ou se o gate não conseguir ler o snapshot ou gerar o contrato, ele reprova.

**Adoção e prova** — `tars gates baseline` registra os achados de R10–R12 por método, rota e motivo, com o
hash da operação. A isenção exige um hash válido e igual ao da operação e o mesmo motivo.
Depois de corrigir, rode `tars gates baseline --prune` para remover a isenção. Falha de coleta aborta tanto
a gravação quanto a poda e mantém o arquivo anterior. Sem arquivos preparados no índice, o gate confere
o snapshot rastreado na árvore de trabalho, incluindo drift, estilo e R10–R12 com a linha de base aplicada.
A comparação de quebra com `HEAD` ocorre durante o commit, com o snapshot e a linha de base do índice.

**Proveniência** — doutrina de contrato de API do catálogo (BACKLOG: gate `api-contract`).
