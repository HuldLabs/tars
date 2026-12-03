---
name: digitalocean
description: >-
  How an AI agent operates DigitalOcean autonomously and safely — access
  (personal access token with custom scopes from the vault, never typed), the
  three control surfaces (doctl in a pinned container, the remote MCP Router,
  the REST API), ephemeral test infra with tag + TTL + guaranteed teardown, cost
  guardrails, and the separate planes for Inference (model access keys),
  Functions (per-user keys) and Spaces (S3 keys). Load BEFORE creating, changing
  or destroying any DigitalOcean resource, before running a PoC on droplets, or
  before calling DigitalOcean Inference.
---
# DigitalOcean operada por agente

> **Origem (R1):** documentação oficial lida em 28/11/2026 (links no fim). Existem skills de terceiros
> (skills.sh, ClawHub; uma foi marcada por pedir token num caminho local sem declarar) e a oficial
> `digitalocean-labs/do-app-platform-skills` (só App Platform). Nenhuma cobre o nosso caso — PoC efêmera
> com teardown garantido e segredo pelo cofre —, então esta porta a lógica e não copia nenhuma.
> Primeiro uso: PoC S21 do SELD (transporte do `check` entre hosts), dono 28/11.

**Regra de ouro: tudo que o agente cria tem dono, prazo e prova de que foi apagado.** A DigitalOcean cobra
pelo tempo de vida do recurso; um droplet esquecido é dinheiro saindo calado (falha silenciosa = falha).

## 1. Acesso: o dono cria, o cofre guarda, o agente só lê

- **O agente não cria token, não digita token, não imprime token.** O dono cria no painel
  (**API > Tokens > Generate New Token**), escolhe **Custom Scopes** e uma **expiração**, e guarda no
  1Password. O segredo aparece uma vez só.
- **Escopos mínimos para PoC de droplets** (formato `recurso:ação`; cada escopo = um endpoint; sem o escopo
  a API responde 403): `droplet:create/read/delete`, `ssh_key:create/read/delete`, `tag:create/read`,
  `vpc:read`, `regions:read`, `sizes:read`, `image:read`, `actions:read`, `billing:read` (nomes a conferir
  no seletor do painel: a doc só exemplifica o formato). Nada de
  `api:write` (acesso total) para PoC. Escopo não se edita depois: precisa de outro escopo, outro token.
- **Leitura em runtime:** pelo caminho de segredos do projeto (`scripts/dev/op-run.sh` / `tars secrets`),
  nunca colando o valor no comando. Ex.: `DIGITALOCEAN_ACCESS_TOKEN` injetado só no processo do `doctl`.
- **Expirou → 401.** Diagnóstico antes de pedir: `doctl account get` (só leitura) diz se o token vale.

## 2. As três superfícies (escolha nesta ordem)

| Superfície | Quando | Como |
|---|---|---|
| **`doctl` em container pinado** | padrão: script reproduzível, commitável, com saída `--output json` | `docker run --rm -e DIGITALOCEAN_ACCESS_TOKEN digitalocean/doctl:2.5.0 compute droplet list --output json` |
| **MCP Router remoto** | exploração interativa na sessão (ver o que existe, perguntar à doc) | `claude mcp add --transport http digitalocean --scope user https://mcp.digitalocean.com/mcp` e `/mcp` para entrar por **OAuth** (sem token guardado) |
| **REST API** `https://api.digitalocean.com/v2` | o que o `doctl` não cobre | `Authorization: Bearer $TOKEN` |

- **O que vai para o repo é o script com `doctl`, não a conversa com o MCP.** O MCP ajuda a descobrir; o
  passo que prova e se repete é um comando versionado (skill `iac`: a declaração é a fonte).
- **MCP local** (`npx -y @digitalocean/mcp --services droplets,...` com `DIGITALOCEAN_API_TOKEN`): só se o
  remoto não servir. Pinar a versão do pacote; o token entra por variável, nunca no `mcp.json` versionado.
- **MCP de documentação** `https://docs.mcp.digitalocean.com/mcp` não exige token; o índice para LLM é
  `https://docs.digitalocean.com/llms.txt` e cada página tem versão `.../index.html.md`.
- Servidores por serviço (Droplets, Networking, Spaces, Databases, Kubernetes, Inference etc.) estão na
  tabela de `reference/mcp/configure-mcp`; o Router cobre todos menos Knowledge Bases.

## 3. Recurso efêmero: tag, prazo, teardown

0. **Todo recurso de teste, PoC ou bench nasce no projeto `Sandbox`** da conta (dono 28/11; id
   `d35ac2c7-645d-456a-8862-eccccc085cf5`): `--project-id` na criação. Nada de teste no projeto padrão.
1. **Toda criação leva tags:** `agent-ephemeral`, `poc-<chave>` (ex.: `poc-s21`) e `ttl-<AAAAMMDDHHMM>`
   (hora de morte, UTC). Sem tag, não cria.
2. **O agente só apaga o que tem `agent-ephemeral` e a tag da PoC dele.** Recurso sem essas tags é do dono:
   nunca tocar, nem "limpar".
3. **Teardown por tag, no `trap` do script:** `doctl compute droplet delete --tag-name poc-<chave> --force`
   roda na saída normal, no erro e no Ctrl-C. Depois, **provar**: `doctl compute droplet list --tag-name
   poc-<chave>` vazio. A prova vai no relatório.
4. **Varredura de órfãos** no início e no fim de cada sessão: listar `agent-ephemeral` com `ttl-` vencido,
   apagar e reportar. Um watchdog que só lista e avisa é o mínimo; apagar exige a tag da PoC.
5. **Chave SSH da PoC também é efêmera:** gerada no `.cache/`, registrada com a tag, apagada no teardown.
6. **Menor tamanho que responde a pergunta** (`sizes:read` para conferir o preço por hora antes); mesma
   região e VPC quando a pergunta é "rede entre hosts"; outra região só quando a pergunta é distância.

## 4. Custo: medir antes, conferir depois

- Antes: `doctl compute size list` (preço/hora do tamanho) × nº de máquinas × duração prevista → estimativa
  no relatório. Depois: `doctl balance get` / `doctl billing-history list` e o tempo real de vida.
- **Gasto é ação com dinheiro:** criar recurso pago exige autorização do dono **para aquela finalidade**
  (ex.: "droplets para PoC", 28/11). Fora dela (banco gerenciado, Kubernetes, GPU, tamanho grande), pergunta
  antes com o custo estimado. Nunca mexer em método de pagamento, plano ou limite da conta.
- Alerta de cobrança (painel **Billing > Alerts**) é do dono; recomendar quando não existir.

## 5. Os outros planos têm chave própria

- **Inference** (`https://inference.do-ai.run/v1`, compatível com OpenAI: `/chat/completions`,
  `/responses`, `/embeddings`, `/models`; e `/messages` no formato Anthropic): **model access key**, criada
  só no painel, escopo por modelo e por router e VPC fixos na criação; regenerar invalida a antiga **na hora**
  (sem janela). Tem limite de gasto por chave (preview). Ferramentas do lado do servidor (`web_search`,
  `web_fetch`, `knowledge_base_retrieval`, `mcp`) vão no array `tools`. No ecossistema a IA passa pelo
  **thood** (gateway): a DO entra como provedor atrás dele, não chamada direto pelos apps.
- **Agentes da DO**: `agent_access_key` por agente, URL com `?agent=true`. Knowledge Bases e RAG Playground
  ficam no painel; o MCP de KB é `https://kbaas.do-ai.run/v1/mcp`.
- **Functions**: chave por usuário (`dof_v1_`), revogada quando a pessoa sai do time;
  `doctl serverless key create --name <n> --expiration 7d` exige `function:admin`.
- **Spaces** (S3): par de chaves próprio do Spaces, endpoint `https://<região>.digitaloceanspaces.com`;
  cliente S3 comum. Chave de Spaces ≠ token da API.

## 6. Receita: PoC entre dois hosts (S21)

```bash
# lado Linux; TOKEN só no ambiente do processo
P=poc-s21; TTL=ttl-$(date -u -d '+2 hours' +%Y%m%d%H%M)
D="docker run --rm -e DIGITALOCEAN_ACCESS_TOKEN -v $PWD/.cache/$P:/k digitalocean/doctl:2.5.0"
trap '$D compute droplet delete --tag-name $P --force; $D compute ssh-key delete "$KEYID" --force' EXIT
ssh-keygen -q -t ed25519 -N '' -f .cache/$P/id
KEYID=$($D compute ssh-key import $P --public-key-file /k/id.pub --format ID --no-header)
for n in srv cli; do
  $D compute droplet create $P-$n --region nyc3 --size s-2vcpu-4gb --image ubuntu-24-04-x64 \
    --ssh-keys "$KEYID" --tag-names "agent-ephemeral,$P,$TTL" --enable-private-networking --wait
done
# medir: o serviço no srv, o cliente no cli pelo IP PRIVADO (mesma VPC) e depois pelo público;
# repetir com o cli em outra região para a distância real.
$D compute droplet list --tag-name $P   # deve sair vazio depois do trap: colar a prova no RESULTADO
```

Conferir tamanho, imagem e região com `size list`, `image list-distribution` e `region list` antes. Versão: a
mais nova com 2 semanas ou mais (2.5.0, de 13/11, em 28/11).

## 7. Armadilhas medidas (28/11)

- `scripts/dev/op-run.sh` faz `cd` para a raiz do projeto: passe o script por **caminho absoluto**.
- `docker run -v` dentro do devcontainer fala com o daemon do **host**: o volume usa o caminho do host
  (`/home/pablo/projects/...`), não o do container (`/projects/...`).
- `tar -C <dir> ... *.py`: o glob expande na pasta atual, não no `-C`; use `(cd <dir> && tar ...)`.
- `cloud-init` instala pacotes por 1–3 min depois do droplet "active": espere `cloud-init status --wait`.
- O teardown no `trap` salvou as rodadas que falharam: as duas primeiras morreram antes de medir e a lista
  ficou vazia em ~3 min de vida.

## 8. O que nunca

- Token em arquivo versionado, em log, em `mcp.json` commitado ou na URL.
- Apagar ou alterar recurso sem as tags da própria PoC; "limpar a conta".
- Deixar a sessão acabar com recurso vivo sem `ttl-` e sem relatório dizendo onde está.
- Mudar faturamento, time, membros, DNS de domínio de produção ou firewall de recurso que não é da PoC.

## Fontes
- MCP: `docs.digitalocean.com/reference/mcp/` (configure-mcp, use-local-mcp), repo `digitalocean-labs/mcp-digitalocean`.
- Token e escopos: `docs.digitalocean.com/reference/api/create-personal-access-token/`.
- Inference: `products/inference/reference/api/serverless-inference/`, `how-to/manage-model-access-keys/`,
  `how-to/use-server-side-tools/`, `how-to/use-agent-platform/`, `getting-started/use-rag-playground/`.
- Functions: blog "functions-user-specific-access-keys".
