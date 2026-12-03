# Doutrina: incidente em produção

Metodologia do ecossistema para **quando produção está errada agora**. O incidente é tratado pela skill
`root-cause-debugging` (`AGENTS.md`, Regra zero) e fecha em `incidente-vira-prevencao.md`; este documento dá a
ordem de quem faz o quê **durante** o incidente. Formato do `release.md`.

## O princípio

- **Primeiro parar a sangria, depois investigar.** O que devolve saúde rápido é o rollback (`rollback.md`) ou
  o hotfix (`hotfix.md`), não a correção bonita.
- **Nada muda em produção sem a ordem do dono**, inclusive no incidente (`AGENTS.md`, "Nada em produção muda
  sem a ordem direta do dono"). A leitura (`ps`, `status`, `curl`, logs) é livre e vem antes.
- **Preserve a evidência enquanto o bug é observável** (`incidente-vira-prevencao.md`): saída real, plano,
  log, horário — antes do restart que apaga o estado.
- **Sem origem confirmada, o registro diz `origem: desconhecida após <o que foi tentado>`** — o campo honesto
  vale mais que o palpite (`incidente-vira-prevencao.md`).

## Papéis

| Quem | Faz |
|---|---|
| **Dono** | dá a ordem da ação em produção (rollback, restart, restore) e decide o que fica parado |
| **Coord do repo** | observa, reproduz, propõe a ação com o comando exato, registra a linha do tempo |
| **Coord de quem consome** | confirma o sintoma no próprio repo, aplica o rollback/hotfix e avisa os demais |

## Passo a passo

1. **Declare o incidente** com início (hora), sintoma observado e o que o usuário vê. Fatos com saída, não
   impressão.
2. **Narrow, em só leitura:** `ps`, logs, `curl` no endpoint, `EXPLAIN` quando for banco. Registre cada saída.
3. **Proponha a ação de contenção** com o comando exato e o motivo (voltar digest X, reiniciar serviço Y) e
   espere a ordem do dono para executá-la.
4. **Execute e confirme** com o mesmo sinal do passo 1 (o sintoma sumiu?).
5. **Depois do ar:** abra o registro em `incidente-vira-prevencao.md` — origem, classe, camada que a impede,
   teste que reprova. O bug de uma peça (Tars, Endurance…) reportado ao dono do repo vai ao `BACKLOG`
   dele com repo, data e reprodução (`AGENTS.md`).
6. **Aviso aos consumidores** só quando a correção sair em versão (`release.md` §6).

## Quando falha

- **A contenção não funciona:** volte ao passo 2 com uma variável a menos; não acumule ações de produção sem
  saída que prove o efeito.
- **A causa é dado, não código:** rollback de versão não devolve dado. Restauração é backup/restore
  (`homelab:docs/restaurar-nuc.md` é o procedimento medido do NUC); ordem do dono, sem exceção.

## Exemplo do ecossistema

`homelab:docs/decisoes.md` — "Incidente: commits da automação assinados com a chave do dono (09/10/2026)":
o que aconteceu, por que é problema, decisão do dono (não reescrever o histórico), correção e a regra que
vale daí em diante. É o esqueleto do registro pós-incidente.

## A decidir pelo dono

- Quem é o plantão e o tempo de resposta por serviço — nenhum repo do ecossistema definiu.
- Canal do incidente (onde a linha do tempo vive durante o episódio).

## Quem cobra

- `prod-guard`: nenhuma ação em produção sem `TARS_PROD_ORDER` (`AGENTS.md`).
- `tars doctor`: a doutrina do incidente é citada pelo caminho; referência quebrada reprova o doctor.
