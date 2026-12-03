---
name: mapa-produto
description: >-
  Mantém o mapa de um produto do ecossistema (matriz de funcionalidades por
  módulo × concorrentes com roadmap, provas LAB/LIVE, dores, diferenciais,
  frases de pitch, produtos) gerado de dados TOML, mais a visão da família no
  repo huldlabs. Use sempre que uma funcionalidade nascer ou mudar de estágio,
  uma PoC fechar com medida, o dono trouxer ideia de produto ou pitch, ou um
  fato de concorrente for conferido. Vale para Kerr, Kerr Crawler, SELD, Trantt
  e qualquer produto novo. A skill se aprimora a cada uso.
---
# Mapa do produto (página HTML + índices gerados)

> **Meta (dono, 21/10; generalizada 02/12/2026):** a página é o mapa de funcionalidades, o roadmap e a base da tabela "nós ×
> concorrentes" de cada produto. Ela nunca fica velha: quem muda uma funcionalidade, um estágio, uma prova ou um documento de
> pitch regenera no MESMO commit. Se você precisou descobrir algo que não estava escrito aqui, complete esta skill (no Tars).

## Onde mora cada peça (dono, 02/12/2026)

| Peça | Onde | Por quê |
|---|---|---|
| Ferramenta (esta skill, `tools/build_map.mjs`, `tools/map_template.html`, testes) | **Tars**, distribuída pelo `tars sync` | uma ferramenta só para todos os produtos (R3) |
| Mapa de cada produto (`docs/mapa/dados/*.toml` + os 3 gerados) | **no repo do próprio produto** | o mapa muda no mesmo commit da funcionalidade/prova |
| Visão da família (catálogo dos produtos, matriz capacidade × consumidor) | **`HuldLabs/huldlabs`** | cruza repos; não tem um dono só |
| Ponteiro | topo do `README.md` e do `AGENTS.md` de cada repo da família | quem chega acha o mapa sem procurar |

## `mapa.toml`: o que é específico de cada produto

Nada no gerador nomeia produto. Cada repo declara em `docs/mapa/dados/mapa.toml`:

| Chave | Obrigatória | O que é |
|---|---|---|
| `produto` | sim | nome do nosso lado nas páginas ("Kerr", "SELD", "Trantt") |
| `atualizado` | não | data mostrada no topo da página |
| `dores` | não | arquivo JSONL de dores do mercado (um relato por linha: `dor_id`, `dor`, `tema`, `severidade`, `fonte_url`, `como_resolvemos`…); sem ele, a página Dores some |
| `dores_relatorio` | não | relatório em prosa das dores, citado nas fontes |
| `checks` | não | `true` liga o catálogo de checks (`docs/port/port.tsv` + `checks/`), com `checks_origem_propria`, `checks_origens`, `checks_busca` e `checks_texto` (com `{total}`, `{externos}`, `{proprios}`, `{vagas}`) |
| `tese_titulo`, `tese_titulo_pagina` | não | título da tese central do pitch no `.md` e na página |

Colunas: em `colunas.toml`, `proprio = true` marca os módulos do nosso produto; as demais são concorrentes. Lacuna numa coluna
própria (`n`) exige o campo `lacuna` na funcionalidade.

## Onde fica cada coisa (dono, 21/10: KISS, SSOT, nada duplicado, à prova de drift)

| Peça | Caminho | Papel |
|---|---|---|
| **Fonte da verdade** (dados com relação) | `docs/mapa/dados/*.toml` | colunas, grupos, funcionalidades (cobertura, dores, estágio, nota), **provas** (número, condição, fonte), **frases** de pitch (texto, hoje, quando promove, cuidado), **fatos** de concorrente (fonte, confiança, lacuna/tem/vence), textos fixos, dores fora do escopo, páginas |
| Dores do mercado | o arquivo de `mapa.toml` › `dores` (Kerr Crawler: `docs/research/sf-dores/insights.jsonl`) | fonte das dores; as funcionalidades citam os `dor_id` |
| Texto em prosa | `docs/pitch/narrativa.md`, `docs/produtos.md`, `docs/diferenciais.md`, `docs/pitch/benchmarks-e-dores.md` | prosa fica em `.md`; a página só renderiza |
| Gerador + validação | `.ai/skills/mapa-produto/tools/build_map.mjs` (do Tars; só Node, sem dependência) | lê, valida ids e relações (falha alto), gera |
| Visual | `.ai/skills/mapa-produto/tools/map_template.html` (do Tars) | tokens, uma cor por significado |
| **Gerados (nunca editar)** | `docs/mapa-funcionalidades.html`, `docs/FUNCIONALIDADES.md`, `docs/pitch/benchmarks-e-dores.md`, `.cache/mapa.sqlite` (fora do git, para SQL livre) | |
| Publicação | a URL do artefato de cada produto fica no README dele (Kerr Crawler: https://claude.ai/artifact/9uWUpKr1bZVqQt1HQJUZtn) | |

**Regra de onde cada coisa mora:** dado que se relaciona com outro (funcionalidade, dor, cobertura de concorrente, frase de pitch,
número-âncora) é **dado** (TOML/JSONL, com id). Texto corrido para ler (narrativa, explicação de produto, ADR) é **prosa** (`.md`).
Tabela dentro de `.md` que repete dado é drift esperando acontecer: migre para os dados e gere a tabela.

## Chegou um dado novo: onde entra e o que rever (dono, 21/10: "quando adicionamos um dado novo, onde ele deve ser atualizado?")

Regra: **cada fato entra em UM lugar** (a coluna "Editar"); tudo o que o mostra é gerado. A coluna "Rever" são as relações que o
mesmo fato pode ter mudado: olhe cada uma no mesmo commit. O gerador cobra o que dá para cobrar (contradição = falha; situação
duvidosa = aviso até alguém registrar `revisado = "<data>: <motivo>"` no registro).

| Chegou | Editar (fonte única) | Rever no mesmo commit | O gerador cobra |
|---|---|---|---|
| **Medida de PoC/bancada** (LAB ou LIVE) | `provas.toml` (+ o `bench/` da PoC e o `RESULTADO.md`) | estágio da funcionalidade ligada (sobe para `med`?) · frases com essa prova (o "hoje" melhora? a condição de promoção foi cumprida?) · fatos do concorrente que ela rebate · BACKLOG › NÃO PROVADO (sai de lá?) | `med` sem prova = falha · prova medida em funcionalidade ainda planejada/ideia = aviso · frase com tudo provado = aviso |
| **Funcionalidade nova** (ideia do dono, pesquisa, concorrente) | `funcionalidades.toml` (id estável, grupo, estágio, cobertura de TODAS as colunas, dores, nota com fonte) | dores que ela resolve (a lacuna fecha?) · frases que ela sustenta · diferencial (só se os dois concorrentes não têm) · BACKLOG (item com aceite) · `docs/produtos.md` se mudar a definição de um produto | id repetido, coluna faltando, dor inexistente = falha · estrela com concorrente "tem" = falha |
| **Mudança de estágio** (começou, decidiu, descartou) | `funcionalidades.toml` › `estagio` (descartado: nota com o motivo medido) | provas (o `med` exige uma) · frases que dependem dela · dores (a cobertura muda) · BACKLOG | `med` sem prova = falha |
| **Fato de concorrente** (doc oficial, decompilado, banco local, trial, relato) | `fatos.toml` (fonte, confiança, tipo) **e** a célula do concorrente em `funcionalidades.toml` | diferencial das funcionalidades ligadas (cai se ele "tem") · dores ligadas · frases que comparam | lacuna × célula "tem" = falha · tem/vence × célula "não" = falha |
| **Dor nova** (relato, review, Reddit) | `docs/research/sf-dores/insights.jsonl` (um relato por linha; `dor_id` estável) | funcionalidade que a resolve (senão vira **Lacuna** na página) · ranking das dores · frases | dor citada que não existe = falha; dor sem funcionalidade = Lacuna visível |
| **Frase de pitch** | `frases.toml` (texto final, hoje, quando promove, cuidado, funcionalidades, provas) | a prova que sustenta o "hoje" · `docs/pitch/narrativa.md` se for frase de abertura | funcionalidade/prova inexistente = falha |
| **Produto ou módulo novo** | `produtos.toml` (+ `colunas.toml` se entra na matriz) | a cobertura de TODAS as funcionalidades na coluna nova · planos em `docs/produtos.md` | coluna própria sem produto = falha |
| **Diferencial novo (estrela)** | `funcionalidades.toml` › `diferencial` | a frase de pitch dele (senão aparece em "Lacunas de pitch") · a prova que sustenta | estrela com concorrente "tem" = falha |
| **Check novo** (portado do SF ou próprio) | um arquivo `checks/<área>/<id>.check.kerr` (YAML 1.2: `type: check`, id agnóstico `<aba>.<filtro>`, `origin_tool` sf/kerr — com `aba`/`rotulo` do SF quando portado —, `visibility`, estágio, funcionalidade, cobertura de todas as colunas, referências) | a funcionalidade da área (o selo "N checks · M portados" muda sozinho) · referência oficial · aviso se check de SEO sem referência | pasta ≠ área, nome × conteúdo (tipo do nome ≠ `type`), área ou funcionalidade inexistente = falha |
| **Referência** (Google, web.dev, padrão, artigo) | `referencias.toml` (título, URL, tipo, caminho na base do seo-brain) | ligar em `referencias = [...]` da funcionalidade e dos checks | referência citada que não existe = falha |
| **Texto em prosa** (narrativa, produto, decisão) | o `.md` (`narrativa.md`, `produtos.md`, `diferenciais.md`) | se a prosa repete um dado, troque por ponteiro para os dados | — |
| **Página nova na sidebar** | `paginas.toml` | — | arquivo inexistente = falha |

## Passo a passo

1. **Edite a fonte certa:** funcionalidade, estágio, célula, dor ligada ou frase de pitch → `docs/mapa/dados/*.toml` (id estável;
   nunca renomear um id, só o `nome`). Prosa → o `.md`. Página nova na sidebar → `paginas.toml`.
2. **Regras de conteúdo:**
   - `estagio`: `med` provado — **a página mostra "Provado em LIVE" ou "Provado em LAB" sozinha**, pela prova medida mais forte
     (campo `ambiente` da prova: `LIVE`, `LAB sobre LIVE` ou `LAB`); nunca escrever LIVE/LAB no estágio · `poc` em andamento · `des`/`pend` planejado · `prop` ideia ·
     `drop` descartado (nota com o **motivo medido**). Nada do Kerr é "pronto" até existir como produto.
   - `cobertura`: `y` tem · `p` parcial · `n` **não tem = lacuna** (faria sentido e falta) · `q` a conferir · `-` **não se aplica**
     (não é o papel daquele produto; ex.: o Worker só busca e grava). Nas colunas próprias, `n` só com o campo `lacuna_kerr`
     explicando a lacuna (o gerador falha sem ele); o normal ali é `-`. **Concorrente só leva `y`/`n`/`p` com
     fonte na nota** (`[P]` público, `[D]` decompilado, `[M]` medido/visto); sem fonte é `q`.
   - `diferencial = true` só quando ganhamos dos dois concorrentes nessa linha.
   - `dores`: ids do `insights.jsonl`. Dor sem funcionalidade vira **Lacuna** na página; para sair, ligue uma funcionalidade ou
     ponha em `dores-fora-do-escopo.toml` com o motivo.
3. **Gere e confira, da raiz do repo (Node 22.5+, por causa do `node:sqlite` do banco de consulta):**
   ```bash
   node .ai/skills/mapa-produto/tools/build_map.mjs && node .ai/skills/mapa-produto/tools/build_map.mjs --check
   ```
   `--check` falha se o HTML ou o índice não forem exatamente o que os dados geram (a trava anti-drift).
   Depois, da raiz do repo: `node .ai/skills/mapa-produto/tools/test_own_cells.mjs` (nenhuma coluna própria diz "Tem" sem prova) e `node .ai/skills/mapa-produto/tools/check_page_js.mjs` (o JavaScript da página compila; um erro de sintaxe deixaria a página sem filtros, calada).
4. **Publique na MESMA URL** (Artifact `publish` com o `file_path` da página nesta sessão, ou `url` de outra sessão depois de `read`).
5. **Commit e push pelo devcontainer**, com os dados, o gerador e os gerados juntos.

**Ligações (padrão em todas as páginas, dono 21/10):** toda relação aparece nos dois sentidos como selo clicável. Funcionalidade →
dores, provas, frases; dor → funcionalidades (com o estágio, levando à linha `#f-<id>` da matriz) e "Ver fontes" (cada relato com o
link exato). A cobertura de uma dor é o estágio mais avançado das funcionalidades ligadas (nunca só "existe funcionalidade").

**Páginas geradas com ligações (nenhuma página do site é texto morto):** Funcionalidades (matriz), Dores do mercado,
Diferenciais e pitch (cada diferencial × provas × frases, com as **lacunas de pitch**: diferencial ou funcionalidade provada sem
frase), Dores e provas (provas, frases, dor → concorrente → prova, fatos). Os selos usam `data-goto="pagina#ancora"` para abrir a
linha exata (`#f-<id>` funcionalidade, `#p-<id>` prova, `#fr-<id>` frase, `#fa-<id>` fato, `#dor-<id>` dor). Prosa (`.md`) só
para texto corrido: narrativa, regras, decisões.

**Produtos:** `produtos.toml`, cada um com a coluna da matriz e o `escopo` (rótulo que as funcionalidades exclusivas dele usam); a
página Produtos é em abas: Visão geral (tabela + o que é comum a todos) e uma aba por produto (o que é exclusivo dele, dores,
provas, frases, botão que abre a matriz filtrada pela coluna). `escopo` de funcionalidade = `comum` ou o de um produto, senão falha; a tabela de produtos é gerada no topo da página Produtos. Toda
coluna própria precisa de produto (o gerador falha sem ele: foi assim que faltaram Desktop, Server e Worker).

**Matriz (colunas):** Funcionalidade (nome + estrela) · Análise · Dores · Provas · Referências · Implementação no produto ·
módulos do produto · concorrentes. Cada tipo de ligação tem coluna própria (dono, 21/10); nada de selo amontoado sob o nome.
**Pitch NÃO entra na matriz** (dono, 21/10: "não pedi"): fica só em Diferenciais e pitch. Não acrescentar coluna, filtro nem
busca que o dono não pediu.

**Coluna própria = o que EXISTE (dono, 21/10):** a célula do Kerr é derivada do status: "Tem"/"Parcial" só com prova (LAB ou
LIVE); no escopo mas sem prova = **"Previsto · <status>"** (anel verde vazio). Concorrente continua "tem" = fato verificado. Os
checks não se repetem na matriz de funcionalidades: lá só o consolidado por área (caixa "Checks"); o detalhe fica na página Checks.

**Checks:** a aba Checks lê `checks/<área>/*.check.kerr` (YAML 1.2, o mesmo documento que o motor vai ler, pelo mesmo leitor
`tools/checks/kerr_yaml.py`, sobre ruamel.yaml); a origem vai em campo (`origin_tool`), a pasta é sempre o assunto. Resumo por área × concorrente e
tabela com as colunas da matriz. Port de um check do SF = escrever a descrição nossa + teste e subir o estágio no próprio arquivo.

**Componentes:** todo dropdown é o combobox com busca (`.combo` em volta de um `<select>`, que continua sendo a fonte do
valor); não existe `<select>` nu na página.

**Uma cor, um significado (dono, 21/10) — tabela fixa, vale para TODAS as páginas do site:**

| Cor | Significa | Onde | Nunca usar para |
|---|---|---|---|
| verde cheio / verde claro / azul / violeta / cinza / vermelho riscado | status de implementação no Kerr (provado em LIVE · provado em LAB · em andamento · planejado · ideia · descartado) | chip de status, ícone dos selos de funcionalidade, cobertura das dores | estado de pitch, cobertura de concorrente |
| semáforo verde / amarelo / vermelho (forma cheia, meia, vazia) | cobertura de uma célula (tem · parcial · não tem = lacuna) | células da matriz | qualquer outra coisa |
| cinza só borda | não se aplica | células da matriz | — |
| vermelho (alerta) | lacuna: dor sem funcionalidade, diferencial sem frase | caixas "Lacunas", chip "Lacuna"/"Sem frase" | — |
| dourado + estrela | diferencial | estrela da linha, contador | — |
| verde-azulado + alerta | dor do mercado | selos de dor | — |
| neutro (tinta) | selos de funcionalidade, prova (régua tracejada), pitch (megafone), estado do pitch (borda sólida = pronta, tracejada = aguarda) | — | — |
| laranja (marca) | fundo das colunas próprias, foco | tom das colunas, contorno de foco | selos, chips, estados |

Regra de CSS: selo e chip **sempre** declaram a própria cor com seletor que vence o link da prosa (`.doc a.<selo>`).

**Cores e ícones:** estágio = verde/azul/violeta/cinza/vermelho com ícone; cobertura = semáforo (verde tem, amarelo parcial,
vermelho não) com forma (cheio, meio, vazio); estrela dourada = diferencial (só a estrela na linha, explicada na legenda); dor =
alerta verde-azulado; prova = régua tracejada; pitch = megafone neutro.

## Armadilhas já vistas

- Marcador do modelo sem substituir (`{{NAV}}`, `{{SECTIONS}}`…) → página quebrada sem erro. Por isso o `grep` do passo 3.
- Link relativo do Markdown para outro arquivo do repo não abre na página publicada (não há repo lá); o texto do link fica,
  o destino não. Para referência de arquivo, preferir `código` ao link.
- O cargo/uv/python do host não é o caminho: tudo no devcontainer.
- Cabeçalho da matriz: **a página rola, a tabela não** (dono, 21/10: "só o cabeçalho flutuante, não rolagem interna"; largura toda
  da tela). `position: sticky` dentro de uma caixa com `overflow` prende na caixa, então a caixa só ganha `overflow-x: auto` em
  tela estreita (< 1180 px), onde o cabeçalho deixa de flutuar. Nunca `max-height` com rolagem interna.
- Dores: cada funcionalidade liga dores por `PAINS_OF_FEATURE` (ids de `docs/research/sf-dores/insights.jsonl`); o gerador falha
  alto se o nome da funcionalidade ou o id da dor não existe. Dor sem funcionalidade vira **Lacuna** na página de dores; para
  tirar de lá, ou liga uma funcionalidade, ou põe em `OUT_OF_SCOPE_PAINS` com o motivo.
- Mudar células em lote por script: a nota da tupla às vezes está na linha seguinte ao `dict(...)`. Localize o `dict(...)` e a
  nota com um padrão que atravesse linhas (`,\s*"…"\),`), nunca "até o fim da linha". Sempre regenere e confira a contagem.

## Aprendizados (acrescente aqui)

- 02/12/2026: a skill saiu do Kerr Crawler para o Tars. O gerador lê o específico de `mapa.toml`; `kerr` → `proprio` nas colunas, `lacuna_kerr` → `lacuna`, `como_o_kerr_resolve` → `como_resolvemos` nas dores. Prova da extração: o mapa do Kerr Crawler regenerado pelo gerador novo passou no `--check`, nas 575 linhas do teste de colunas e no JS; o diff só tinha o aviso de processo, "SF" por extenso e o rodapé. Os aprendizados abaixo, até 29/10, são do Kerr Crawler.

- 21/10: checks do SF refeitos a partir do inventário de filtros do decompilado (440 arquivos: 433 filtros distintos + 7 famílias de vagas; 1.173 = 433 + 700 vagas + 36 visões + 4 repetidas);
  a funcionalidade do check é derivada da área (campo só quando foge da regra).
- 21/10: aba Checks (323 arquivos: 321 issue checks do SF catalogados, 2 próprios), referências como dado e selo, uma coluna por
  tipo de ligação na matriz, hero a 1280 px.
- 21/10: varredura da sessão e das listas oficiais do SF e do Sitebulb: 17 funcionalidades e 11 fatos novos; produtos viraram
  dados (faltavam 3 módulos); Diferenciais virou "Diferenciais e pitch" (39 lacunas de pitch); Dores e provas virou HTML ligado.
- 21/10: o Índice saiu da sidebar (repetia a matriz). O `docs/FUNCIONALIDADES.md` continua sendo gerado, para o repositório e
  para agentes (grep, diff de PR); no site, a matriz basta.
- 21/10: regras de consistência no gerador (contradição falha, situação duvidosa avisa até ter `revisado`). Na primeira rodada
  acharam 3 contradições reais (estrela na exportação, "lacuna" de comparação que o SF tem, preço ligado à licença) e 1 frase
  velha (o crawl LIVE de 10 mil já tinha acontecido).
- 21/10: provas, frases e fatos saíram das tabelas dos .md para os dados; `benchmarks-e-dores.md` passou a ser gerado e o
  `diferenciais.md` ficou só com prosa de decisão.
- 21/10: criada; a matriz tinha a coluna "Escopo", retirada a pedido do dono por redundância.
- 21/10: conferência dos concorrentes: 11 das 23 células "a conferir" fechadas (fontes oficiais do Sitebulb: pausa/retomada,
  staging, extração, MCP; pedidos abertos de CLI e API; SF pelo estudo [D]). As 12 que sobram são do formato interno do Sitebulb
  (grafo, HTML, recrawl, backup, robots, formato): sem fonte pública, conferir no trial de 14 dias (sem cartão).
- 21/10: o caminho mais rápido para conferir o Sitebulb **não é a interface** (lenta, travou > 30 s): o banco local do trial em
  `C:\ProgramData\SitebulbData\<conta>\<auditoria>\data.sb` (SQLite). Copie `data.sb*` para o scratchpad e leia o esquema
  (`sqlite_master` + `pragma table_info`); nunca abra o original. Só comportamento, nada copiado; nota com
  `[M: esquema do banco local do Sitebulb <versão>, trial, <data>]`. Assim o mapa chegou a 0 células a conferir.
- 21/10 (tarde): sessão de detecção de modelos: 10 funcionalidades novas (fila justa, sementes de sitemap, cobertura por família,
  perfil da família, eixos por corroboração, padrão do modelo, cluster de canonical, posição do link, trilha de linkagem, status
  de confiança) e 6 checks próprios (`checks/kerr/sitemaps` e `checks/kerr/on-page`), todos `prop`, sem prova (nota com `[M: …]`).
  A versão publicada estava 47 KB atrás do repo: comparar o artifact com o `HEAD` antes de republicar mostra se há conteúdo alheio.
  `git commit` no host falha na assinatura (1Password); commitar pelo devcontainer.
- 21/10: os 3 arquivos gerados (`.html`, `FUNCIONALIDADES.md`, `benchmarks-e-dores.md`) trazem no topo o aviso "não editar à mão" com o processo de 5 passos;
  o texto mora em `GENERATION_NOTICE` no `build_map.mjs` (uma fonte). Mudou o processo: mude lá e regenere.
- 22/10: o gerador passou a ler YAML `checks/<área>/<id>.check.kerr` (o TOML por ferramenta saiu); a origem é campo
  `origin_tool` e a pasta é a área, então a regra de pasta do mapa virou "pasta = área". O mapa só mudou onde o texto da fonte
  mudava: comparar o diff dos gerados (`--check`) prova que a troca de formato não mexeu em número nenhum.
- 21/10 (noite): 7 funcionalidades da sessão de checks e produto (check como documento, checks do cliente/agência, fatos personalizados,
  editor visual e avançado, banco normalizado com prova LAB sobre LIVE da lojadji, plano de controle das regras, Kerr Cloud) e a
  prova `banco-normalizado-lojadji`. Fonte de prova sempre dentro do repo (`docs/…`, `poc/…`), nunca `var/` (fora do git).
- 23/10 (Q-21): as rodadas 16 a 19 entraram sem tocar no `port.tsv`: o gerador já lê `poc/enginepilot/rounds/r*-*.json`, mas o
  caminho até a página era invisível — a rodada só virava "Provado em LAB" no check e o número não aparecia em lugar nenhum.
  Agora a aba Checks tem a tabela "Onde cada área foi medida" (última rodada, LAB × LIVE, iguais de medidos, relatório) e, por
  área, "calibrados · portados sem calibração · não calibrados". Três famílias novas (content, mobile, structured_data) ficaram
  com funcionalidade própria (`checks-de-conteudo`, `checks-de-mobile`, `checks-de-dados-estruturados`, todas `med`) e provas
  próprias em `provas.toml`, com o LIVE dito separadamente: content tem LAB + LIVE (647/647 valores, 6/6 filtros), mobile tem só
  LAB (link alternativo 0 = 0 é prova fraca), dados estruturados só LAB (nenhum crawl com extração). A tipologia de cada check
  (calibrado × portado sem calibração × não calibrado) é derivada do JSON da rodada + `checks/` + `port.tsv`, nunca digitada.
- 23/10: área do mapa ≠ pasta do registro. `desempenho/mobile` virou a área `mobile` na página (os checks são `desempenho.*`);
  o ponteiro `MOVED_AREAS` no `build_map.mjs` faz a linha da tabela de calibração sem renomear nada no `port.tsv`. A assinatura
  pega a rodada pela área do relatório, então rodada de `desempenho` continua calibrando as linhas `desempenho.*`.
- 23/10: prova de dimensão nova (área que ganhou família) → uma prova por família com a frase de condição dizendo onde: "LAB: site
  de teste …" e "LAB sobre LIVE: comparação offline com o crawl real" (o `ambiente` é o mais forte; o detalhe vai no `valor`).
  A prova antiga `calibracao-site-de-teste` (6 rodadas, 53/54) continua valendo para as rodadas 1 a 15 e só se atualiza com os
  números delas; as rodadas 16 a 19 ganharam as suas (`calibracao-conteudo`, `-mobile`, `-dados-estruturados`, `-regressao-19`).
- 29/10: o gerador quebrava (`KeyError: 'equal'`) na rodada r29 (Lighthouse), que usa `same`/`pages`/`differences` em vez de `equal`; `_item_equal()` agora deriva
  o "igual" dos dois formatos (r29: todas as páginas iguais, nada não medido, nenhuma diferença). Rodada nova com formato novo = ensinar o gerador no mesmo commit.
  A interface web foi para `poc` (tela no servidor real, abas pelo veredito, suíte ao vivo 7/7); o < 200 ms (p95) segue sem medida, então não sobe para `med`.
