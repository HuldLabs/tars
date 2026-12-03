---
name: root-cause-debugging
description: >-
  Processo de investigação antes de propor correção — bug, regressão, validação
  que falhou ou comportamento inesperado. Use sempre que algo quebrou e a causa
  ainda não está confirmada; é o passo que antecede o registro da lição.
---
# Investigação de causa raiz

**Não conserte por palpite.** Este é o processo que roda **antes** de a correção ser
proposta e **antes** de a lição ser escrita: a lição é o registro do que a investigação
achou; esta skill é como achar.

A regra (a primeira pergunta é a ORIGEM; origem ≠ causa raiz; causa desconhecida se
declara) vive em `.ai/governance/incidente-vira-prevencao.md`. Aqui está o passo a passo.

## Passo a passo

1. **Defina o esperado** — o que deveria ter acontecido, precisamente.
2. **Defina o real** — o que aconteceu, com a saída de verdade, não uma paráfrase.
3. **Reproduza pelo menor caminho confiável** — tire tudo o que não é necessário para
   disparar a falha antes de continuar.
4. **Estreite a fronteira da falha** — uma variável por vez. Não conserte e investigue ao
   mesmo tempo: cada mudança isola, não resolve.
5. **Ache a causa raiz antes de alargar a correção** — o primeiro lugar plausível não é o
   culpado. Não aplique o patch ali.
6. **Suba um nível: qual é a ORIGEM** — o que fez esse buraco estrutural nascer. Se a
   explicação de "por que ocorreu" e a de "causa raiz" soam iguais, cave mais um nível; se
   "causa raiz" e "origem" soam iguais, cave de novo.
7. **Ande para trás até a primeira invariante violada** — a falha é o ponto onde a violação
   apareceu, não onde nasceu: volte pelo fluxo (estado → passo anterior → entrada) até o
   primeiro ponto em que o invariante já não valia. O fix mora **ali**, não no último lugar
   que quebrou.
   - **Regressão (funcionava, parou de funcionar) → `git bisect`.** Não leia o histórico
     inteiro a olho: `git bisect run <comando de repro>` aponta o commit culpado em
     `log2(n)` passos, e o diff **desse** commit é a evidência, não a hipótese.
8. **Registre as hipóteses descartadas** — cada experimento muda **uma** variável; anote
   cada hipótese com o resultado que a derrubou (campo `hypotheses:` da lição). Hipótese sem
   experimento não foi testada — é palpite, e palpite não entra.
9. **Valide que a correção ataca a origem** — rode de novo a reprodução exata do passo 3
   contra a correção.
10. **Menor guard honesto para o modo de falha corrigido** — um teste quando for essa a
    camada certa; senão, o check mecânico mais próximo (a lição vira verificação).

### Teste que passa sozinho e falha no arquivo: a ORDEM é a variável (B4.7)

`vitest -t "<nome>"` — ou qualquer filtro por nome — **isola** o teste, e por isso esconde a
falha que depende do que rodou antes: estado de módulo, mock registrado noutro `beforeAll`,
índice semeado, `localStorage`, ordem de inscrição. O teste passa com `-t` e reprova na
suíte — e o reflexo é "flaky", que é uma conclusão, não uma observação.

- **A prova é o ARQUIVO inteiro**, nunca o caso isolado: reproduza com
  `vitest run <arquivo>` e depois com a suíte; se só o arquivo (ou só a suíte) reprova, a
  dependência é **posicional** e está entre os vizinhos, não no caso.
- **Ache o vizinho** estreitando por bissecção da ordem: rode o caso depois de metade do
  arquivo, depois um quarto — o ponto onde ele começa a falhar nomeia quem contaminou.
- **Não "conserte" isolando mais** (marcar `.only`, pular o vizinho, reinicializar tudo no
  `beforeEach`): isso apaga o sintoma e deixa a ordem quebrada para quem escrever o próximo
  teste. A correção é no **(re)set de estado compartilhado** — cada teste deixa o mundo como
  encontrou.

## Regras

- **Preserve a evidência enquanto o bug ainda é observável** — capture a saída/estado que
  falha antes que sumam (container que reinicia, log que rotaciona).
- **Falha intermitente: aumente a observabilidade antes da esperteza** — não adicione
  tratamento especulativo para um modo de falha que você não confirmou; some
  log/instrumentação até o gatilho real ficar claro.
- **Causa desconhecida depois da investigação: diga, não chute** — não apresente palpite
  como achado.
- **Refatoração ampla e especulativa não é a primeira resposta a uma falha** — um diff
  largo torna a próxima investigação mais difícil, não mais fácil, se não corrige o problema.
- **Correção de bug concluída sempre ganha guard de recorrência** — se nenhum couber na
  mesma passada, registre o motivo específico e o risco residual, em vez de pular calado.
- **Reconstrua do zero** — pergunta de aceitação: se o ambiente fosse refeito do zero só
  com o segredo inicial, isso volta sozinho? Por qual task/deploy? Se a resposta honesta é
  "só porque eu rodei à mão", a investigação não terminou: conserte a automação, rode a
  automação e confirme o caminho corrigido num alvo limpo.

## Depois da investigação

Se a origem e a correção são achados reais (e não um erro pontual sem causa estrutural),
registre na lição nos campos `error` / `why` / `root cause` / `origin` / `correction` /
`propagation` — o validador de commit exige os campos e reprova o bloco sem `origin`
(`.ai/governance/incidente-vira-prevencao.md` §Os campos da lição).
