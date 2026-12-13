# Padrão de API (HTTP) do ecossistema

> Toda peça é headless: o produto é a **API + o contrato OpenAPI**. Tela, CLI, MCP, worker e agente são
> consumidores do mesmo contrato. Cada regra tem a **norma** (RFC/padrão), a **convenção** (a nossa escolha) e o
> **enforcement** (o gate que reprova). Regra sem gate fica marcada `lacuna` até ganhar um.
>
> Compilado em 02/12/2026 (contrib do kerr) dos ADRs já decididos — `kerr:docs/adr/001-contrato-http-v1-e-openapi.md`,
> `seo-expert:docs/adrs/039-openapi-e-contratos-tipados.md`, `farmega:docs/adrs/003-openapi-and-typed-contracts.md`,
> `thood:docs/adr/001-openapi-unico.md`, `nutrelu:docs/engineering/adr/0004-contrato-http.md`, `hullb:docs/adr/ADR-008`,
> o destilado `hullb:docs/pesquisa/catalogo-rascunhos/api-contrato-openapi-ssot.toml` e a skill
> `fabber-api-contract-conventions` — mais as lacunas achadas na PoC policy-fit do SELD e na leitura do IAM do Google
> Cloud e da Cloudflare. Os ADRs passam a apontar para cá (SSOT); este arquivo não repete os mantras de
> `.ai/rules/principles.md` nem os standards de `engineering-standards.md`.

## Estado de cada regra

- **adotado** — já decidido em ADR de pelo menos um consumidor; vale para todo projeto novo e para a próxima
  mudança de quem ainda não segue.
- **adotar agora** — lacuna sem decisão anterior; vale a partir deste documento.
- **com consumidor** — desenhado, entra quando houver o primeiro consumidor real (YAGNI); antes disso não se
  implementa, mas também não se faz nada que o impeça.

## 1. Contrato

| # | Regra | Norma | Estado | Enforcement |
|---|---|---|---|---|
| C1 | O contrato é o **OpenAPI gerado do código tipado** (FastAPI/Pydantic, ou equivalente da stack), nunca escrito à mão; um contrato por peça, versionado em snapshot no repo | OpenAPI 3.1 | adotado | teste de snapshot (`test_openapi_snapshot_up_to_date`, nutrelu) — a portar como gate |
| C2 | Toda rota tem `operationId` estável, resposta tipada, exemplo, descrição e **todos** os erros que devolve; esquemas separados por intenção (leitura, escrita, erro) | OpenAPI 3.1 | adotado | lint Spectral com regra própria — `lacuna` |
| C3 | **Mudança que quebra cliente falha o CI** (campo removido, tipo mudado, enum fechado) | — | adotar agora | `oasdiff breaking` contra a `main` — `lacuna` |
| C4 | **Sem SDK próprio.** O consumidor gera o seu cliente do OpenAPI (ex.: `openapi-typescript`, `openapi-python-client`); renovação de token, nova tentativa e paginação são das bibliotecas padrão do cliente. SDK escrito à mão só com a regra de dois (dois consumidores repetindo o mesmo wrapper) | — | adotar agora (dono 02/12/2026) | revisão |
| C5 | Documentação navegável (Swagger UI / Redoc) servida a partir do mesmo OpenAPI, nunca um texto paralelo | — | adotado | — |
| C6 | **Teste de contrato:** a resposta real é validada contra o schema (casos gerados do próprio OpenAPI) | — | adotar agora | Schemathesis no CI — `lacuna` |
| C7 | Eventos e webhooks têm contrato próprio em **AsyncAPI**, gerado como o OpenAPI | AsyncAPI 3 | com consumidor | — |

## 2. Forma das rotas

| # | Regra | Norma | Estado |
|---|---|---|---|
| R1 | **Um prefixo e versão maior na URL** (`/api/v1/...`; só a maior, nunca `v1.1`); dentro da v1 só mudança que acrescenta (AIP-180); a v2 convive com a v1 a partir do primeiro consumidor em produção; sem versão por data no cabeçalho | Google AIP-185/180 | adotado (dono 04/12/2026) |
| R2 | **Recurso no caminho, ação no método HTTP** (`POST /api/v1/me/sessions` entra, `DELETE /api/v1/me/sessions/current` sai); recurso no plural, substantivo. Ação que não é criar/ler/alterar/apagar é **método próprio no último segmento** (`POST /api/v1/requests/{id}:approve`); verbo como segmento (`/sign-in`, `/enable`) é proibido. Como Jira (`/rest/auth/1/session`), Google e GitHub; o RPC da AWS é a exceção que não seguimos | Google AIP-121/136 | adotado (dono 04/12/2026) |
| R3 | **Id externo opaco** (`uuid` v7); o `bigint` interno nunca sai na API; slug nunca é identidade | — | adotado (`engineering-standards.md` §2) |
| R4 | **Rota separada por público**, nunca pela página: `/me/...` (a própria pessoa), `/orgs/{orgId}/...` (administração), recursos do produto. A página não dá nome à rota (revoga o "espelhar a página" de 16/09/2026: a mesma API serve tela, CLI, MCP e agente) | — | adotado (dono 04/12/2026) |
| R5 | Rota e campo em inglês; texto para o usuário sai pelo i18n, nunca no payload como frase fixa | — | adotado |
| R7 | **Peça de terceiro atrás da nossa rota por proxy:** a rota nossa reescreve o caminho e repassa o pedido HTTP inteiro ao roteador da peça (ex.: `auth.handler(Request)` do Better Auth), nunca a função interna (`auth.api.*`), que pula limite de tentativas e checagem de origem sem erro (medido no SELD 04/12/2026, `docs/research/camada-api-better-auth-2026-12-04.md`). A tabela de mapeamento mora no código, com teste, e cada rota entra no OpenAPI da peça | — | adotado (dono 04/12/2026) |
| R8 | **Protocolo padrão fica fora da tradução e da versão:** OAuth/OIDC (`authorize`, `token`, `.well-known`, JWKS) com os nomes da norma, descoberto pelo `.well-known`; isento no gate (`route_exempt`) | RFC 6749, 8414, OIDC Discovery | adotado (dono 04/12/2026) |
| R9 | **Um contrato por peça, composto pelos módulos:** cada módulo declara as suas rotas (Kerr `module_registry` tipo `api`; SELD `module.toml` `routes` + `checkRoutes`); rota que nenhum módulo declara não sobe | — | adotado |
| R6 | **Descontinuação anunciada:** rota ou campo que vai sair ganha `Deprecation` e `Sunset` com data, e entra nas notas de upgrade | RFC 9745, RFC 8594 | adotar agora |
| R10 | **Verbos padrão primeiro:** toda ação que cabe em `get`, `list`, `create`, `update`, `delete` usa o verbo padrão; **como** ele se comporta (apagado recuperável, versão) é decidido dentro da API, nunca vira verbo novo. Apagado recuperável = `delete` marca `delete_time`/`purge_time` + `undelete` (`POST …:undelete` ou sub-recurso, R2) | Google AIP-121, AIP-164 | adotar agora (dono 07/12/2026) |
| R11 | **Verbo próprio só quando não cabe no padrão e tem risco ou dono diferente** (aprovar, conceder acesso, agir como outro): nome verbo+substantivo, sem repetir verbo padrão, `POST` se muda estado. Gestão de acesso é verbo próprio (`setAccess`, como `setIamPolicy`), nunca embutido no `update` do recurso | Google AIP-136; Kubernetes `approve`/`bind`/`escalate`/`impersonate` | adotar agora (dono 07/12/2026) |
| R12 | **Permissão = `<produto>.<recurso>.<verbo>`, uma por ação da API, declarada no código/manifesto** (nasce com a rota; deploy). Papel = conjunto de permissões existentes e política = quem recebe o papel onde são **dado** (sem deploy). Rótulo/descrição da permissão é dado (i18n). Ninguém concede permissão que não tem (antiescalada). Cadeia: tela → rota → permissão → papel → política | Google IAM; AWS `serviço:Ação`; Kubernetes RBAC `escalate`; NIST RBAC | adotar agora (dono 07/12/2026) |

## 3. Escrita segura

| # | Regra | Norma | Estado |
|---|---|---|---|
| W1 | **Idempotência:** todo `POST` que cria aceita `Idempotency-Key`; a mesma chave na janela devolve a mesma resposta sem gravar de novo | draft IETF `idempotency-key-header` | com consumidor (desenhado em `hullb:ADR-008`; o primeiro é o SELD: concessão repetida) |
| W2 | **Concorrência otimista, obrigatória:** `GET` devolve `ETag`; `PUT`/`PATCH`/`DELETE` **exigem** `If-Match`: sem ele → `428`, versão velha → `412` (a tela recarrega e mostra o valor novo, nunca sobrescreve). Obrigatório, não opcional como no Google AIP-154 (sem etag o pedido passa): a proteção não pode depender de o cliente lembrar (dono 13/12: "obrigatório, segurança primeiro"). **Exceção, só esta:** encerrar a própria sessão (sair) e tirar a confiança de um aparelho não pedem `If-Match`, porque repetir é seguro e um `412` no sair deixaria a pessoa logada (OWASP Session Management: o sair funciona a qualquer momento, de qualquer página). A rota da exceção declara `x-if-match: exempt` com o motivo | RFC 9110 §13; RFC 6585 §3 (428); OWASP Session Management Cheat Sheet | adotar agora (mecanismo provado na PoC policy-fit rodada 6, L5: coluna de versão; no SELD, `iam.setting_revision` para ajustes) |
| W3 | Operação longa responde `202` com um recurso de operação para consultar o andamento | — | com consumidor |
| W4 | Escrita que muda estado aceita `dry_run` (ou `?validate_only=true`) e percorre o caminho inteiro sem gravar | — | adotado (mantra "Dry-run em escrita") |
| W5 | **Simular antes de aplicar** onde o efeito é difícil de prever (permissão, política, cobrança): a API devolve o diff do efeito | — | adotar agora para IAM (SELD) |

## 4. Leitura

| # | Regra | Norma | Estado |
|---|---|---|---|
| L1 | **Paginação por cursor** (`after` + `limit`, resposta com `next`), um formato só em toda a API; nunca `offset` em lista que cresce | — | adotar agora (o `list_objects` do SELD já é keyset) |
| L2 | Filtro, ordenação e seleção de campos com **uma sintaxe** documentada uma vez | — | adotar agora |
| L3 | **Leitura consistente:** escrita devolve a revisão; leitura aceita "no mínimo esta revisão" (token de consistência) | Zanzibar (zookie) | adotar agora para IAM |
| L4 | Cache HTTP explícito (`Cache-Control`, `ETag`/`304`); decisão de acesso **nunca** em cache do cliente | RFC 9111 | adotar agora |

## 5. Erros

| # | Regra | Norma | Estado |
|---|---|---|---|
| E1 | Todo erro em **Problem Details** (`application/problem+json`) com `type` estável, `title`, `status`, `detail` e o `request_id` | RFC 9457 | adotado |
| E2 | Código HTTP certo: `400` validação, `401` sem credencial, `403` sem permissão, `404` não existe **ou não pode ver** (não vazar existência), `409` conflito, `412` versão velha, `422` regra de negócio, `429` limite, `503` indisponível | RFC 9110 | adotar agora |
| E3 | **Negação acionável:** `403` diz qual permissão falta e, quando o chamador pode ver, quais papéis a cobrem | — | adotar agora para IAM (padrão do Google Cloud) |
| E4 | Erro nunca ecoa segredo, stack, SQL nem dado de outro tenant | — | adotado (`segredos-e-identidade.md`) |

## 6. Segurança

| # | Regra | Norma | Estado |
|---|---|---|---|
| S1 | Autenticação **OAuth 2.1 / OIDC** padrão (endpoint de token e refresh descritos no OpenAPI); nada de esquema próprio | OAuth 2.1, OIDC | adotar agora |
| S2 | **Token com escopo mínimo** e prazo; token de agente/worker vale só para as ferramentas permitidas | RFC 8693 (troca de token) | adotar agora |
| S3 | Autorização **em toda rota**, no servidor, pelo motor de IAM (SELD); a tela só esconde, nunca decide | — | adotado |
| S4 | **Limite de taxa** com `429`, `Retry-After` e os cabeçalhos `RateLimit` | RFC 9110, draft IETF `ratelimit-headers` | com consumidor |
| S5 | Entrada validada por schema na borda; tamanho máximo de corpo e de lista declarado | — | adotado |
| S6 | CORS fechado por padrão; origem permitida em config, nunca `*` com credencial | — | adotar agora |
| S7 | Webhook de saída **assinado** (HMAC com carimbo de tempo, rotação de segredo) | Standard Webhooks | com consumidor |

## 7. Operação e observabilidade

Como emitir traço, métrica e log (pilha, atributos, preflight): `.ai/governance/observabilidade.md`.

| # | Regra | Norma | Estado |
|---|---|---|---|
| O1 | `request_id` em toda resposta e em todo erro, e no log | — | adotado |
| O2 | **Rastreio distribuído:** `traceparent` recebido e propagado a banco, fila e chamada externa | W3C Trace Context, OpenTelemetry | adotar agora |
| O3 | Health: `/health/live` (processo) e `/health/ready` (dependências) | — | adotado (gate `healthcheck`) |
| O4 | **Auditoria:** toda escrita e toda decisão de acesso geram evento com quem, o quê, de onde e o `decision_id` | — | adotar agora |
| O5 | Métricas RED por rota (taxa, erro, duração) | OpenTelemetry | adotar agora |
| O6 | SLO declarado por peça (latência p99 e erro) antes de ir para produção | — | com consumidor |

## 8. Prioridade para a próxima fatia de cada peça

O mínimo para uma API nova ou para a próxima mudança de contrato: **C1, C2, C3, C4, R1, R3, W2, L1, E1, E2, O1, O2**.
O resto entra quando o estado diz.

## Lacunas de enforcement (abertas)

O gate `api-contract` cobra o snapshot do OpenAPI (C1), mudança que quebra sem `Breaking:` (C3, parcial),
estilo da rota (R2/R4) e a declaração de verbos e permissões por operação (R10–R12). A ficha do gate descreve
as verificações e a configuração em [GATE.md](../gates/api-contract/GATE.md). Seguimos com lacunas para
Spectral (C2), `oasdiff` completo (C3), Schemathesis (C6) e a recusa no registro de permissões pelo SELD.

## 9. De onde cada regra vem (filosofias, standards e normas)

A API não tem doutrina própria: ela é a aplicação, na borda HTTP, dos mantras de `.ai/rules/principles.md` e dos
standards de `engineering-standards.md`. Regra de API que não se liga a uma linha abaixo é suspeita de invenção.

| Base (onde mora) | Como aparece na API |
|---|---|
| **R1 · Já existe? Portar** (principles) | Norma pronta antes de convenção nossa: RFC 9457, 9110, 9111, 8594, 9745, OAuth 2.1, W3C Trace Context, AsyncAPI, Standard Webhooks (C7, E1, L4, R6, S1, O2, S7) |
| **R2 · KISS** (principles) | Um formato de paginação, um de filtro, um de erro (L1, L2, E1); sem SDK (C4); `com consumidor` em vez de construir antes (W1, W3, S4) |
| **R3 · SSOT** (principles) | O código tipado gera o OpenAPI, que gera doc, cliente e teste (C1, C5, C6); este arquivo é a fonte e os ADRs apontam |
| **R4 · Falha rápida e alta** (principles) | Validação por schema na borda (S5); erro tipado com `type` estável (E1); quebra de contrato reprova o CI (C3); versão velha → `412` (W2) |
| **Idempotência** (principles) | `Idempotency-Key` (W1); `PUT` e `DELETE` idempotentes por semântica HTTP (RFC 9110 §9.2.2) |
| **Hooks em tudo** (principles) | Webhooks e eventos com contrato (C7, S7); auditoria por evento (O4) |
| **Modularidade / Plugabilidade** (principles) | Módulo declara rotas, permissões (`produto/módulo/funcionalidade.ação`) e papéis no próprio OpenAPI e no SELD, sem editar o núcleo |
| **Agnosticidade** (principles) | Contrato HTTP + OpenAPI é a única dependência do consumidor; nenhum cliente conhece banco, fila ou linguagem do servidor (C4) |
| **Consistência declarada** (principles) | Token de consistência na leitura (L3); revisão devolvida na escrita |
| **Isolamento** (principles) | `404` para o que o chamador não pode ver (E2); erro sem dado de outro tenant (E4) |
| **Código como documentação** (engineering §1) | `operationId`, descrição, exemplo e erros no próprio código, que gera o OpenAPI (C2) |
| **YAGNI / Regra de dois** (engineering §1) | Estado `com consumidor`; SDK só com dois consumidores (C4) |
| **Tudo configurável** (engineering §1) | CORS, limites, janela de idempotência e prazo de token em config com padrão nomeado (S4, S6, W1) |
| **Formatos abertos** (engineering §1) | Toda a coluna "Norma" deste arquivo |
| **Zero legado** (engineering §1) | Descontinuação com data e saída (R6); nada de alias eterno de rota |
| **Dry-run em escrita** (engineering §1) | `dry_run` / `validate_only` e simulação (W4, W5) |
| **Regra de arquitetura é teste** (engineering §1) | Snapshot, Spectral, `oasdiff` e Schemathesis (C1, C2, C3, C6) |
| **Ports & Adapters / Camadas** (engineering §2) | Rota em `apps` sem regra de negócio; o handler chama o caso de uso do `core` |
| **Identidade `bigint` + `uuid` v7** (engineering §2) | Id externo opaco (R3) |
| **Outbox / fila no Postgres** (engineering §2) | Webhook e operação longa saem pela outbox (W3, S7) |
| **Banco guarda o "nunca"** (engineering §2) | Conflito de UNIQUE vira `409`, CHECK vira `422` — nunca `500` (E2) |
| **PEP 484/526/544/557** (engineering §3, Python) | Tipos e modelos Pydantic são a fonte do schema; `Protocol` para a porta |
| **PEP 257 + ruff `D`** (engineering §3) | Docstring do handler vira a descrição da operação no OpenAPI |
| **Idioma** (CLAUDE.md, engineering §4) | Rota e campo em inglês; texto para gente pelo i18n (R5) |
| **Segredos e identidade** (`segredos-e-identidade.md`) | Erro e log nunca ecoam segredo (E4); token com escopo (S2) |
| **Nada em produção sem ordem** (`prod-guard`) | Escrita em produção pela API de operação também exige a ordem registrada na auditoria (O4) |
| **Incidente vira prevenção** (`incidente-vira-prevencao.md`) | Toda regra `lacuna` aqui é candidata a gate (seção de lacunas) |

## 10. Código como documentação na API (o OpenAPI é o coração)

A skill `code-as-doc` vale inteira para a borda HTTP, porque o OpenAPI **é gerado do código**: o que falta no
código falta no contrato, e o contrato é o que todo consumidor (tela, CLI, MCP, agente, cliente gerado) lê.

| # | Regra | Onde no código vira o quê no OpenAPI |
|---|---|---|
| D1 | Toda rota tem docstring completa (PEP 257, Google): o que faz, regra de negócio, permissão exigida, efeitos | docstring do handler → `summary` (1ª linha) + `description` |
| D2 | Todo campo de modelo tem `Field(description=..., examples=[...])`; nome conta a história (`expires_at`, nunca `exp`) | → `schema.properties.*.description/examples` |
| D3 | Todo erro que a rota devolve está declarado com o seu `type` (E1) e o motivo | `responses={...}` → `responses` |
| D4 | `operationId` = nome da função (inglês, verbo + recurso: `list_policies`), estável | → `operationId`, e o nome do método no cliente gerado |
| D5 | Enum com descrição por valor; nada de número mágico no contrato | `Enum` com docstring → `enum` + descrição |
| D6 | Tag por módulo, com descrição do módulo vinda da docstring do router | → `tags` |
| D7 | Rota descontinuada marcada no código (`deprecated=True` + data em R6) | → `deprecated: true` |
| D8 | Exemplo de requisição e resposta real em toda rota de escrita | → `examples`; também alimenta o Schemathesis (C6) |

Enforcement: gate `source-doc` (docstring no código) + regra Spectral (C2) que reprova operação, parâmetro ou
campo sem `description` — a mesma regra, nas duas pontas. Proposta no gate `api-contract`.

## 11. Idioma (decisão do dono, 02/12/2026)

**Tudo que é sistema é em inglês:** rota, campo, `operationId`, tag, `summary`, `description`, exemplo, `title` e
`type` do erro, nome de permissão, log, docstring, comentário de código, mensagem de commit e PR. **Português só no
que o dono e o usuário final leem:** ADR, BACKLOG, HANDOFF, pesquisa, docs de decisão, e o texto de tela vindo do
i18n. O `detail` de erro que chega ao usuário final sai traduzido pelo i18n do consumidor a partir do `type`
estável, nunca escrito em português no servidor.

> Conflito aberto: a tabela de idioma do `CLAUDE.md`/`principles` do Tars ainda põe comentário de código e mensagem de
> commit em português. A regra do dono de 20–21/11/2026 (global) e esta seção dizem inglês. Ajustar a tabela é o
> próximo passo desta contrib (item `API-STD-1`).
