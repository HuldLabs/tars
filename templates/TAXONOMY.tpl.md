<!--
Modelo de taxonomia POR REPO (passo `tars adopt placement`; `docs/adocao.md` §5).
Copie para `<repo>/docs/TAXONOMY.md`, preencha e cite no arquivo de boot do repo.
A régua das quatro famílias segue `kerr:docs/CORE-MODULE-PLUGIN.md` (portado de
`segtools/docs/MODULE-LIFECYCLE.md`): sem ele não boota → núcleo; desliga sem matar →
módulo; estende um ponto sem tocar o núcleo → plugin; fala com um sistema de fora por uma
porta definida pelo núcleo → adaptador. Quem define a fronteira é ESTE repo, não outro.
-->

# Taxonomia de <repo>

Régua: <uma frase dizendo o produto do repo e o que a fronteira separa>.

| Família | Definição **neste repo** | Pasta(s) | Sinal de que é a família certa |
|---|---|---|---|
| **núcleo** | <o que, sem ele, o deploy não sobe — e que não tem instalar/desinstalar> | <caminho> | <ex.: apagar a pasta e o serviço não inicia> |
| **módulo** | <o que liga e desliga em estado, sem matar o resto> | <caminho> | <ex.: `[modules] x = false` e o produto sobe sem a tela dele> |
| **plugin** | <o que estende um ponto de extensão do núcleo sem editá-lo> | <caminho> | <ex.: host desligado e o plugin não registra> |
| **adaptador** | <o que fala com sistema externo por uma porta definida no núcleo> | <caminho> | <ex.: trocar o provedor sem tocar domínio ou tela> |

## Famílias de raiz deste repo

| Raiz | Família | Por quê |
|---|---|---|
| `<docs/`, `tools/`, ...>` | <família, ou "fora da taxonomia: ferramenta do repo"> | <motivo de uma linha> |

> Raiz inteira numa família é sinal de taxa frouxa: a família é da **peça**, não da árvore
> (`BACKLOG.md` INIT-SKILL, "matriz que só espelhava a árvore").

## Caso negativo (obrigatório)

Uma peça que **parece** de uma família e é de outra, com o porquê:
- `<caminho/peca>`: parece <família A>, é <família B> porque <motivo>.

## Como classificar uma peça nova

1. Ache a unidade (arquivo, tabela, rota, job).
2. Aplique os sinais da tabela na ordem núcleo → módulo → plugin → adaptador.
3. Empate entre duas famílias: registre o caso aqui e pergunte ao dono.
4. A classificação vai na mensagem do commit ou no prompt do worker.
