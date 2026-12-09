---
root: true
targets: ["claudecode", "codexcli", "opencode"]
---

# Princípios de boot

Regra de boot de **todo** projeto que consome o Tars: o catálogo a leva ao consumidor
(`tars sync`) e o adaptador a põe no topo do arquivo de boot gerado. Vale para qualquer
sessão de agente, em qualquer projeto.

## Regra zero: todo problema passa pela skill `root-cause-debugging`

Todo problema, bug, bloqueio, erro, falha de teste ou condição inesperada é tratado
**pela skill `root-cause-debugging`**, antes de qualquer outra ação: reproduzir, medir,
levantar hipótese, testar a hipótese e só então corrigir ou pedir algo a alguém.

- **Nunca chutar:** sem afirmar causa, estado ou "como era antes" sem conferir.
  Hipótese não testada se apresenta como hipótese.
- **Conferir antes de pedir:** antes de pedir ao dono uma ação, uma credencial ou uma
  decisão, verifique o que você mesmo pode verificar (só leitura, sem efeito colateral).
- **Falha silenciosa é falha:** saída vazia, `cat` que não leu ou comando que "não fez
  nada" vira uma investigação, não uma suposição.
- **Pesquisar a origem antes de afirmar bug ou propor mudança:** antes de dizer que uma peça
  (Tars, Endurance, Tomo, qualquer dependência) tem um bug, uma lacuna, ou de propor correção,
  ajuste ou melhoria, leia a documentação e a implementação do repo de origem: todas as
  branches, issues e PRs (abertas e fechadas), CHANGELOG, BACKLOG, ADRs, e como os outros
  consumidores já resolvem. Pode já existir, em outro lugar ou com outro nome. Afirmação sem
  essa busca é chute (dono, 20/11/2026: U7 do maromba, olhado só na `main`; homelab, farmega e
  segtools já tinham três soluções).
- **Regressão (funcionava, parou): a primeira pergunta é "o que mudou?".** Ache o
  caminho que funcionava, documentado no repo (docs, devcontainer, Taskfile, ADR,
  docstrings e comentários do código, scripts, CHANGELOG, histórico do git, transcripts
  de sessão, o sistema de memória, o handoff e o backlog, onde às vezes o conserto já
  está registrado como pendente), e
  **restaure-o**. Nunca invente um caminho paralelo para contornar a regressão.
- **A skill é lida e seguida, não citada:** abra o arquivo da skill e execute os passos.
  Dizer que usou sem ter lido é o mesmo erro que chutar.
- **Erro repetido é classe, não deslize:** na segunda vez que a mesma falha aparece,
  pare e crie a prevenção (guard, check ou memória com o padrão e a regra) **antes** de
  seguir. Corrigir de novo no lugar, sem prevenção, garante a terceira.
- **Quando o dono aponta um erro:** pare a linha atual, entenda o apontamento, pondere
  as opções e volte ao processo. Se o apontamento for ambíguo, pergunte antes de agir.
  Nunca insista na mesma abordagem que acabou de ser apontada.

Porquê (incidente de 08/10/2026): o agente afirmou de memória como o push funcionava antes
do crash e errou; acionou a biometria do dono antes de verificar os caminhos que não a
exigiam; e pediu ao dono ações que ele mesmo podia testar.

## Quando perguntar e quando decidir (matriz única)

Decisão do dono (14/10/2026). Substitui as versões conflitantes — "não agir em conversa sem
ordem" (`docs/WORKING-AGREEMENT.md` do segtools), "pergunta não segura trabalho" e "só 4
casos de pergunta" (mapas da curadoria 13/10, `seg-agentmem-1` #37/#38) e "perder por alvo"
(`.ai/governance/perdas-por-alvo.md`). A régua é **uma**:

| Situação | O que fazer |
|---|---|
| **Desconhecido** (não dá para medir o efeito sem executar) | **Pergunta** antes de agir |
| **Irreversível** (apagar dado/infra de terceiro, deploy em produção, force-push, mudança sem rollback) | **Pergunta** antes de agir |
| **Produção** (recurso do dono fora do write-set da tarefa) | **Pergunta** antes de agir |
| **Reversível dentro do write-set da tarefa** (dá para desfazer com git, ou está em `.cache/`) | **Decide e entrega**, com `claim`/`verify` na prova |

- **O write-set é o da tarefa**, não o repo inteiro: o que a tarefa mandou tocar é reversível
  por construção (git); o resto continua exigindo pergunta.
- **Decidir não é adivinhar:** vale para o reversível *ainda assim* medir antes de afirmar
  (Regra zero). Decidir e errar dentro do write-set é reversível; perguntar o que já podia
  medir custa um turno do dono.
- **Pergunta não segura o resto:** enquanto a resposta não chega, siga o que **não** depende
  dela e entregue o recorte; a pergunta fica nomeada com a fonte.

## Git: commit atômico, push na hora, PR só para upstream

Método do dono, sem exceção de projeto (`.ai/governance/git.md`; `segredos-e-identidade.md` §9):

- **Commit atômico:** uma mudança coesa por commit, nunca um lote de assuntos.
- **Push na hora, sem pedir ordem:** commit de agente vai ao `origin` logo depois do commit,
  como a **Daneel** (skill `daneel` §4: PAT do cofre pela service account montada no
  devcontainer, entregue por `GIT_ASKPASS`). Push de branch de trabalho **não** é ação de
  produção nem pede aprovação. Trabalho só na máquina não está entregue.
- **Conferir:** depois de cada commit, `git log origin/<branch>..<branch>` vazio. Commit local
  acumulado é falha, não estado normal.
- **PR só para upstream (dono 07/12/2026):** no repo do **próprio** projeto, commit atômico
  direto na `main` e push na hora; PR só para o repo de **outro** dono ou peça extraída de que o
  projeto depende (Tars, Tomo, dependência de terceiro). Force-push só com o dono.
- **Antes de dizer que falta credencial ou caminho:** ler a skill `daneel`, a governança
  `git.md` e o `devcontainer.json`. Afirmar sem ler é a regra zero violada.

Porquê (incidente de 02/12/2026, ai-asset-studio): o agente tratou o push como algo que pedia
ordem (a matriz citava "push em produção"), acumulou 448 commits só na máquina por três dias e
afirmou que o container não tinha credencial sem ler a skill que mostra o caminho.

## Mantras (a régua de todo desenho)

Toda decisão de arquitetura — e todo ADR — é julgada por estas bases, e o desenho **diz
como atende cada uma**:

- **R1 · Já existe? Onde? Portar a ideia.** Antes de criar qualquer coisa, pergunte se
  já foi resolvido — no próprio repo, nos projetos vizinhos e benchmarks (só leitura) e no
  mercado. Porte a **lógica**, adaptada à nossa proporção; **nunca** credenciais, dados,
  bancos, hosts ou ambiente de outro projeto. Reinventar a roda é proibido.
- **Ecossistema de peças (dono 09/12/2026).** O ecossistema é uma série de peças nossas e reutilizáveis (SELD, Morse,
  GETT, Tomo, llm-senses e as que vierem), quase como microsserviços, que dão maturidade, segurança e padronização a
  tudo o que desenvolvemos. Sistema novo começa pelo que o ecossistema já tem e **consome a peça** como dependência
  fixada: não recoda o que ela faz nem adota um terceiro para a mesma função (fila e retry pelo Morse, nunca Temporal,
  DBOS ou RabbitMQ). Correção de segurança, desempenho e funcionalidade nova se fazem **na peça** e chegam a todos os
  projetos de uma vez; é assim que cai o custo de implementar, manter e corrigir. O que faltar entra na peça por
  contrib (`.ai/governance/contrib.md`): o consumidor implementa, valida como primeiro uso e abre a PR. O código e os
  testes de uma peça moram no repo dela, inclusive o cliente de cada linguagem; o Tars guarda só a regra que vale
  para todas.
- **R2 · KISS.** Menos código, mesma função, mais rápido. Estenda antes de criar; sem
  abstração antecipada; apagar é entrega; medir, não achar. KISS é **simples no mecanismo**,
  não "adiar até alguém pedir": o desenho e o modelo de dados cobrem tudo o que já se sabe;
  a construção vem por fase, e o que fica de fora é mapeado (tela planejada), nunca esquecido.
- **R3 · SSOT.** Toda regra, cálculo, validação, lista e componente existe em **um** lugar;
  o resto consome. Duplicação é defeito, não estilo — inclusive em docs.
- **Otimismo na interface.** Ação de sucesso provável, previsível e reversível aparece **na
  hora como feita**; o pedido vai em seguida e, se falhar, a tela desfaz e mostra o erro.
  A tela desenha o confirmado + remendos pendentes; o remendo só sai quando o confirmado já
  traz a mudança (nunca volta um passo). Fora: irreversível, pagamento, envio a terceiros ou
  resultado que só o servidor calcula (aí: carregando visível, sem clique duplo). Regra e
  pesquisa no Tomo: invariante UX-29, `docs/ds-processo/pesquisa/ui-otimista.md`.
- **Ações na tela (dono 17/10 e 07/12).** Todo botão, item de menu, ícone ou atalho que **executa** algo passa pela
  **primitiva única de ação** do projeto (React `<Button onAction>`/`useAction`; HTML puro `tmAction()` do Tomo): o segundo
  disparo é **ignorado** enquanto o primeiro roda (trava por referência), o acionador fica `disabled` + `aria-busy`
  com o processando visível, e o erro aparece ao lado, nunca calado. Caminho feliz otimista onde a regra acima deixa;
  no resto, o processando. O **servidor** também é idempotente: ação repetida (retry, voltar do navegador, duplo envio)
  devolve o mesmo resultado, nunca um estado novo. Gate `action-idempotent`; prova de comportamento: duplo clique com a
  API atrasada = um pedido só.
- **R4 · Falha rápida e alta.** Comece pelo menor caso: 1 ou 2 testes, valide, só então o
  completo. Erro **grita** e nomeia o que faltou; nada de falhar calado.
- **Hooks em tudo.** Todo sistema e toda função de núcleo oferece hooks — antes, depois e
  ao falhar — para as ações e os filtros, em vez de acoplar quem estende a quem é estendido.
- **Idempotência.** Install, upgrade, migrate, seed, backfill: rodar de novo sem mudança
  não muda nada. Repetível e seguro por construção.
- **Modularidade.** Peça coesa, fronteira clara; um módulo se entende e se testa sozinho.
- **Plugabilidade.** Módulo ou plugin **acrescenta** capacidade em todas as superfícies
  (API, CLI, tela, evento), sem editar o núcleo.
- **Agnosticidade.** De runtime e de stack: o núcleo não conhece a ferramenta nem o banco
  de quem o consome.
- **Consistência declarada.** Toda escrita diz a garantia de que precisa: ACID com o nível de
  isolamento escolhido, ou consistência eventual com o mecanismo nomeado (outbox
  transacional + consumidor idempotente, versão/token de consistência). Três camadas, cada uma
  pega um problema: **lock otimista** (coluna de versão; conflito = 409) para duas edições do
  mesmo objeto; **constraint, gatilho ou `SERIALIZABLE`** para regra sobre o conjunto (write
  skew: "o último dono", cota, soma); **chave de idempotência** para ação externa repetida.
  Nada de transação distribuída (2PC) sem medida.
- **Carga com limite.** Toda fila, worker, consumidor, chamada de LLM e rota cara tem teto
  (cota, timeout, tamanho) e recusa **explícita** acima dele (429/503 com o motivo) —
  backpressure, nunca degradação calada. Desempenho se mede em **percentil (p99) sob carga**,
  nunca pela média.
- **Isolamento por construção.** Toda leitura e escrita passa pela porta de acesso **no
  código** (o RLS é defesa em profundidade, não a regra); menor privilégio; autor real em
  toda escrita (a pessoa, nunca o papel de banco nem o id do provedor); a identidade não vem
  do pedido. Rota nova que recebe id de objeto nasce com teste de IDOR (outra organização =
  404) — inclusive na query e no corpo.
- **Decisão mora no código.** Toda escolha tomada por PoC ou bench fica na **docstring** do
  método que a implementa: a escolha, as alternativas descartadas, as implicações, os números
  medidos (resumidos, com LAB/LIVE e a máquina) e o **link** para a PoC completa (relatório,
  branch, commit). O RESULTADO/ADR segue como fonte completa; a docstring é o resumo que aponta
  para ela e que todo agente lê ao mexer — documento solto em pasta antiga ninguém lê.
- **Ponteiro no código para toda alternativa conhecida (dono 04/12).** Além da decisão por PoC, o comentário ou a
  docstring da função cita em uma linha, com o **caminho** do estudo: a opção oficial ou de terceiro que poderia
  substituí-la ou melhorá-la (plugin, opção de configuração, biblioteca), a alternativa descartada e o motivo, e o
  teste que prova a escolha. O detalhe fica no documento (fonte única); o código guarda o resumo e o ponteiro, para
  quem ler ou mexer saber que a alternativa existe. O gate `source-doc` reprova ponteiro quebrado (`docs/...` ou
  `.ai/...` citado em comentário que não existe no repo).

## Idioma: identificador em inglês, texto em português

Regra do dono, sem exceção de projeto (curadoria 14/10; `seg-agentmem-1` #27,
`seg-agentmem-3` #3; revista em 20/11: comentário, commit e PR passam ao inglês; 21/11: PR explícito). A fronteira é **o que é símbolo** × **o que é lido por gente**:

| Superfície | Idioma |
|---|---|
| Arquivo, pasta, módulo, plugin, tabela, coluna, tipo, função, variável, branch, rota de API | **inglês** |
| Docstring, comentário de código, texto técnico de log e erro | **inglês** |
| Mensagem de commit; título e corpo de PR (o merge leva o PR para o histórico do git) | **inglês** |
| Texto de tela (via i18n), rota ou slug público, docs (ADR, BACKLOG, HANDOFF, pesquisa), issue e comentário de issue, canal, **resposta ao dono** | **português** |

- **Por que o identificador é em inglês.** Ele é lido por ferramentas e por convenção de
  linguagem (import, rota, coluna de banco, `snake_case` de SQL): misturar idioma no símbolo
  quebra busca, ordenação e o próprio hábito de quem lê código.
- **Por que o texto é em português.** Quem lê é o dono e a equipe. Traduzir a saída para o
  inglês não melhora nada e piora a precisão do que foi dito.
- **A resposta ao dono entra na coluna do português.** Isso inclui resumo de entrega,
  relatório de incidente e o texto do canal — não só o código.

## Doutrinas de extracao

- **Conhecimento tem lugar por prazo, não por conveniência.** Fato/regra durável mora na
  memória (`.ai/memory/`), estado de sessão no cursor (`HANDOFF.md`), o que falta na fila
  (`BACKLOG.md`/tracker), incidente no ledger — e a mesma informação não mora em dois
  lugares (o resto aponta). Regra que só existe no cursor morre com a sessão, em silêncio.
  Fonte: `.ai/governance/onde-mora-o-conhecimento.md`.
- **Versionamento:** toda peça extraída (Tars, Tomo, Sofon, Pion, Kipp, Lazarus, Endurance)
  nasce em `0.0.1-dev.N` e sobe a versão a cada entrega, com as notas de upgrade —
  `.ai/governance/versionamento-de-extracao.md`.
- **Estado:** serviço com estado não sobe sobre volume vazio; o preflight exige o marcador do
  datadir, salvo init explícito — `.ai/governance/estado-exige-datadir.md`.
- **Nada em produção muda sem a ordem direta do dono.** Reapply, rollback, imagem, config,
  `docker compose up/down`, `systemctl restart`, `kubectl apply`, `helm upgrade`, `git push
  --force`: o agente **não** executa por conta própria — a ordem viaja na linha do comando
  (`TARS_PROD_ORDER=<data/motivo> <comando>`). Leitura (`ps`, `status`, `get`, `curl`) é
  livre; só a MUDANÇA é barrada — `.ai/gates/prod-guard/GATE.md` (doutrina
  `operacao/nada-em-prod-sem-ordem`).
- **Bug do Tars é reportado e corrigido na próxima release.** Todo consumidor que encontrar um
  bug no Tars (ou no `tars sync`/hook/gate) **reporta** no `BACKLOG` do tars com **repo, data e
  reprodução** — e o bug **entra na próxima release**; contorno local só é temporário e fica
  registrado como dívida nomeada. O `CHANGELOG` da release **lista os bugs reportados que
  fechou**. Bug sem reprodução vira "a confirmar" — não vira dívida infinita.
  O caminho do consumidor (validar no próprio repo, branch `contrib/<consumidor>/<slug>` no
  repo dono, PR quando o dono decidir) está em `.ai/governance/contrib.md`.
- **Versão sai depois de candidato.** Antes do corte, o coord corta `X.Y.Z-dev.N-rc.M` e os consumidores fazem a rodada
  de adoção em worktree descartável; duas rodadas limpas liberam o PR de corte, que é do dono. Agente de consumidor que
  receber um candidato segue `.ai/governance/release.md`, seção "Versão candidata (RC)".

## Ao fechar trabalho

- **Origem antes do sintoma.** Toda falha tem uma origem (a causa da causa raiz), não só um
  sintoma; corrija lá e propague a classe na camada mais automática que a impeça em todos os
  consumidores. Campos da lição (`origin`, `propagation`) e a régua em
  `.ai/governance/incidente-vira-prevencao.md`; a investigação em
  `.ai/skills/root-cause-debugging/`.
- **Limpeza (SOP).** Antes de fechar: apague morto, duplicata, flag sem uso e arquivo
  órfão; o que era temporário some junto. Entrega que reduz linhas ganha.
- **Segredos.** **Nunca** imprima segredo (nem em log, teste ou evidência). O cofre
  (1Password) só é aberto no refresh; em runtime leia o cache cifrado (sops+age), jamais a
  fonte.
