# Doutrina: hotfix (correção urgente)

Metodologia do ecossistema para **corrigir o que está errado no ar sem esperar o lote da versão**. Formato
do `release.md`. O que se afirma aqui tem base em arquivo citado; o resto é **a decidir pelo dono**.

## O princípio

- **Hotfix é tipo de commit, não caminho paralelo.** `hotfix` é um tipo reconhecido pelo gate de mensagem —
  emoji 🚑, e como `fix|bug` exige teste e o bloco de incidente (`.ai/base/gates/commit-msg/GATE.md`). O
  código passa pelo mesmo teste, o mesmo gate e o mesmo PR.
- **Urgência muda o calendário, não a régua.** O `release.md` diz quando cortar já: *"Corta já quando é
  urgente, pelo que a correção destrava: consumidor parado, proteção de produção fora do ar, CI de consumidor
  travado"*. Urgência se **nomeia** ("destrava X"); não se alega.
- **Correção de segurança sobe na hora** para quem embute o Tars por imagem (`release.md` §7).
- **Origem antes do sintoma.** O hotfix segue `incidente-vira-prevencao.md`: origem, classe, camada mais
  automática e o teste que reprova sem a correção.

## Papéis

| Quem | Faz |
|---|---|
| **Dono** | decide o corte urgente e o merge do PR de Release (`release.md`) |
| **Coord do repo** | reproduz, corrige com o menor diff, conta a urgência pelo que destrava, corta o candidato e a versão |
| **Coord de quem consome** | aplica assim que a versão sai e confirma pelo caminho de verificação do aviso |

## Passo a passo

1. **Reproduza e nomeie o que está travado** (consumidor parado, produção exposta, CI parado). Sem isso, o item
   espera o lote.
2. **Corrija com teste que reprova antes**, no mesmo padrão da casa (`AGENTS.md`, Regra zero e R4).
3. **Corte já:** candidato `-rc.M` só se o caminho do consumidor mudou; senão, PR de corte direto
   (`release.md`, "Quando propor o corte").
4. **Avise o consumidor com o comando de atualização e o que conferir**, e o caminho de rollback (`rollback.md`).
5. **Feche a classe:** o teste, o gate ou o passo do workflow que impede a repetição entra no mesmo PR
   (`incidente-vira-prevencao.md`).

## Quando falha

- **O hotfix não resolve:** volta-se pelo rollback e o problema vira incidente de produção
  (`incidente-em-producao.md`); não se encadeia um segundo hotfix sobre o primeiro sem diagnóstico.
- **O hotfix quebra outro consumidor:** vale o mesmo ciclo — versão seguinte, nunca mover a tag publicada
  (`release.md`, "Quando falha").

## A decidir pelo dono

- Caminho de hotfix direto sobre uma tag de produção (branch `hotfix/*` a partir da tag) — nenhum repo do
  ecossistema usa hoje; todos corrigem no `main` e cortam.
- Quem pode declarar urgência sem o dono.

## Quem cobra

- Gate `commit-msg`: `hotfix` sem teste e sem bloco de incidente reprova (`.ai/base/gates/commit-msg/GATE.md`).
- `release-guard` e `tars doctor` (`release.md` §"Quem cobra").
