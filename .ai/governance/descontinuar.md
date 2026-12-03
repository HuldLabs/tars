# Doutrina: descontinuar

Metodologia do ecossistema para **retirar de circulação** uma peça, um comando, uma regra ou um repo. Formato
do `release.md`. Pouco está medido no ecossistema: o que tem base vem citado; o resto é **a decidir pelo
dono** — este documento marca a lacuna em vez de inventar caminho.

## O princípio

- **Descontinuar passa pela versão, como tudo o mais.** O consumidor percebe a mudança pela Release: a seção
  **"O que o consumidor faz"** do CHANGELOG diz o que parar de usar e o que usar no lugar (`release.md` §1).
  Não existe aviso de descontinuação fora de versão — o coord não avisa por mudança solta (`release.md`,
  "Quando propor o corte").
- **Não se apaga o que o consumidor ainda cita.** O `tars sync` *"recusa e nunca apaga item citado"* e o
  `doctor` acusa DRIFT (`docs/adocao.md` §8). Retirar um item começa por tirar as citações.
- **Apagar é entrega, mas é irreversível fora do write-set:** remoção de dado, repo ou infraestrutura de
  terceiro é pergunta ao dono (`AGENTS.md`, matriz única).
- **Pequenas e estáveis já descontinuaram peças:** o seo-expert foi aposentado porque o seo-brain o absorveu
  (`endurance:docs/ecossistema.md`), e itens sem consumidor ficam nomeados como vazios no mesmo mapa.

## Papéis

| Quem | Faz |
|---|---|
| **Dono** | decide descontinuar uma peça ou repo, e o prazo |
| **Coord do repo** | marca a descontinuação na Release, mantém o compatível até o prazo, avisa os consumidores |
| **Coord de quem consome** | troca o uso antes do prazo e remove o que o mapa aponta |

## Passo a passo

1. **Nomeie o que sai, o substituto e a última versão que traz.** Se não há substituto, diga (ex.: "parar de
   usar; nada no lugar").
2. **Mead a citação:** quem usa (consumidores, skills, docs) — a mesma busca da remoção por `git grep` do
   `AGENTS.md` §5 do repo que aplica a mudança.
3. **Anuncie na Release** em "O que o consumidor faz", com o comando de migração e o prazo.
4. **Mantenha o caminho velho funcionando até o prazo**, avisando no uso (aviso do `tars doctor`, nota no
   aviso aos consumidores — `templates/AVISO-CONSUMIDORES.tpl.md`).
5. **Só então remova**, num PR próprio, com a prova de que ninguém cita mais (`git grep` vazio para o nome
   antigo, como exige o método de renomeação).

## Quando falha

- **Consumidor ainda depende no prazo:** não se apaga por cima; o dono decide prorrogar ou quebrar com aviso
  na versão seguinte.
- **Remoção quebrou a adoção de alguém:** vira release bug; o CHANGELOG lista e o consumidor reporta com
  reprodução (`release.md`, "Quando falha").

## A decidir pelo dono

- Prazo padrão entre aviso e remoção — nenhum repo mediu.
- Se o `tars doctor` deve listar peças descontinuadas ainda citadas (marcador `descontinuado` no catálogo).

## Quem cobra

- `release-guard`: a remoção de superfície sem seção de CHANGELOG reprova.
- `tars doctor` e `tars sync`: DRIFT e recusa de apagar item citado.
