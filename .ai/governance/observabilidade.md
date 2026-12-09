# Observabilidade: OpenTelemetry por padrão, sem produto próprio

Doutrina do ecossistema (dono 07/12/2026). Fonte única de **como** cada sistema emite traço, métrica e log. As
regras curtas de `api-standards.md` (O1, O2, O5) e a linha "Observabilidade" de `engineering-standards.md` apontam
para cá.

## Decisão

- **Não existe produto nosso de telemetria.** O padrão é o OpenTelemetry: SDK de cada linguagem, protocolo OTLP e
  o OTEL Collector. Painel, alerta e armazenamento vêm de peça aberta e trocável (primeiro destino: OpenObserve).
- **O que é nosso:** esta doutrina, um módulo pequeno de configuração por linguagem (Python, Node, Rust) que aplica a
  doutrina, a pilha de dev compartilhada, e as telas Ops do Admin, que leem os dados do produto e linkam para o traço.
- **Referência a portar:** tokenhood (`/home/pablo/projects/tokenhood`, só leitura):
  `docs/content/platform/observability-stack.md`, `core/observability/telemetry.py`, `core/observability/logging.py`,
  `core/plugins/hooks.py`, ADRs 016, 017 e 023 em `docs/architecture/adrs/`.

## Pilha

| Peça | Papel | Por quê |
|---|---|---|
| App (SDK OTel) | emite OTLP (traço e métrica) e log estruturado com `trace_id`/`span_id` | o app não conhece o destino |
| **OTEL Collector** | fronteira neutra: recebe OTLP (4318 HTTP, 4317 gRPC), processa e encaminha | trocar o destino não toca no app |
| **OpenObserve** | primeiro destino de log, métrica, traço e alerta | um lugar só para ler e alertar |
| Vector | coleta log do Docker e de arquivo | log de quem ainda não emite OTLP |
| Dozzle | leitor rápido de log de contêiner | olhar humano imediato |

Em dev, a pilha sobe uma vez na rede compartilhada e é alcançada por nome de contêiner (`otel-collector:4318`). O
estado do coletor e do destino mora em pasta do projeto (`<repo>/var/runtime/...`), nunca em volume nomeado.

## Regras de emissão

| # | Regra |
|---|---|
| T1 | `Resource` obrigatório: `service.name`, `service.namespace`, `service.version`, `deployment.environment.name` |
| T2 | Instrumentação automática do servidor HTTP, do cliente HTTP e do driver do banco antes de qualquer span à mão |
| T3 | `traceparent` (W3C Trace Context) recebido e propagado a toda chamada externa, fila e job; um pedido assíncrono guarda o `trace_id` com o próprio pedido e o retoma em cada etapa |
| T4 | Fila e mensageria seguem as convenções de mensageria do OTel: operação `create`/`send`/`receive`/`process`/`settle`, atributos `messaging.system`, `messaging.destination.name`, `messaging.message.id`, `messaging.message.delivery_count`, `error.type` |
| T5 | Log estruturado JSON com `trace_id` e `span_id` do span corrente; nada de `print` |
| T6 | **Nunca em span, atributo ou log:** segredo, senha, token, código de acesso, conteúdo de e-mail; pessoa por id (`enduser.id`), não por nome |
| T7 | **Preflight do coletor:** sem coletor, o serviço sobe e avisa **uma vez** por endpoint e motivo (aviso deduplicado); nunca falha nem repete o aviso por requisição |
| T8 | Exportação em lote (`BatchSpanProcessor`), com teto de fila e tempo; acima do teto, descarta com contador, nunca trava o serviço |
| T9 | Hook de núcleo (antes, depois, ao falhar) abre span com o nome do evento (`hook.<evento>`) |
| T10 | Métricas RED por rota (taxa, erro, duração) e por fila (profundidade, idade do mais velho, tentativas) |

## Rastreio de negócio

Trilha própria do produto (ex.: `iam.outbox_event` no SELD) nasce no mesmo formato: `trace_id` por pedido, `span_id`
por etapa, nomes de T4. Ela serve à tela Ops e vira span sem retrabalho. Deduplicação sempre: chave única por pedido
(`dedupe_key`) e uma trilha por pedido.

## Telas

As telas Ops do Admin mostram o estado do produto (fila, envio, job) e linkam para o traço no destino pelo
`trace_id`. Gráfico e busca livre de traço ficam no destino (OpenObserve), não em tela nossa.
