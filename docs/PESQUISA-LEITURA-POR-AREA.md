# Leitura obrigatória por área (pendente)

Estado em 03/12/2026: **adiado pelo dono**, por ser demorado e complexo; o foco volta ao SELD, que destrava Kerr, Hullb
e Asset Studio. Item da fila: `BOOT-CURTO` no `BACKLOG.md`. Nada aqui está implementado além do gate `read-router`.

## Problema
O boot do Kerr tem 46 KB (medido em 03/12): 17 KB de `CLAUDE.md`, 5 KB de regras globais e 24 KB de índice de memória.
Regra que só vale para uma área gasta contexto em toda sessão. Tirá-la do boot sem cobrar a leitura a deixa sem efeito.

## O que existe
O gate `read-router` (`.ai/gates/read-router/GATE.md`) liga área, caminhos, documentos e skills por `.ai/routes.json` e
confere no transcript, desde a última compactação, se cada documento foi lido inteiro antes da edição.
Nos consumidores conferidos em 03/12, nenhum declara o gate nem tem `.ai/routes.json`; ele sai na dev.31, ainda sem corte.

## O que falta para falar em garantia
1. Edição por shell (`sed`, script) não passa pelo gate. Hipótese: conferir no commit os arquivos alterados. Exige PoC:
   o commit precisa achar o transcript da sessão.
2. Só o transcript do Claude Code é lido. Não verificado: se o worker DeepSeek passa pelo gate.
3. Caminho fora do mapa não exige nada: falta o check de caminho sem área e de documento sem área.
4. Regra sem arquivo (forma de responder, produção) não tem edição que a acione: fica no boot ou em guard de comando.
5. Ler não é entender: o que puder virar teste vira gate.

## Divisão proposta do boot
| Fica | Vira leitura por área |
|---|---|
| Regra zero, quando perguntar, idioma, sem bajulação | Detalhes de Windows × Linux (fica o resumo) |
| Segredos e produção | Versionamento e extração de peças |
| Mantras, em uma linha cada | Banco e estado, reporte de bug do Tars |

O índice de memória é o maior pedaço e é limpeza separada.

## Ordem proposta
Consumidor na dev.31; fechar 1 a 3; mapa do Kerr em `suggest`; medir avisos falsos; `block`; só então cortar o boot.
