# PoCs como fonte das regras do Tars

> As regras dos standards do Tars (`engineering-standards.md`, `api-standards.md`, `data-standards.md`) nascem de
> medida (mantra "julgamento por PoC"). Este arquivo **não** lista PoCs: a fonte é o `RESULTADO.md` no repo dono do
> assunto, e o índice consultável é o catálogo `kb.poc` do módulo ITIL do Kerr (dono, 02/12/2026: "a prova mora no
> banco do Kerr"). Padrão da ficha, ciclo e carregador: `kerr:docs/processo-poc.md`.

## Como uma PoC vira regra do Tars

1. A PoC segue `kerr:docs/processo-poc.md` (ficha com Pergunta fechada, Critério de aceite, Veredito, Estado, Data,
   LAB/LIVE, Brutos, NÃO PROVADO, Recomendação / por que não) e entra no `kb.poc` pelo `tools/poc_load.py`.
2. Estado `aceito` ou `reprovado` com efeito fora do repo → regra no standard certo, citando a PoC por
   `repo:caminho` na coluna "fonte". Reprovado também vira regra (o "nunca" medido).
3. `parcial`, `inconclusivo` ou `não validado` não vira regra: vai à lista "não medido" do standard.
4. A regra vai ao Tars por contrib (`contrib.md`); o standard nunca copia o número, aponta a PoC.
