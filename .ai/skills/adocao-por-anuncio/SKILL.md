---
name: adocao-por-anuncio
description: Levar um produto do ecossistema (Trantt, Studio, Kerr, qualquer app novo) a entrar no SELD pela adoção por anúncio — par Ed25519 no banco do produto, anúncio no boot, prova de domínio por DNS TXT _seld.<host> conferida pelo job seld.domain_verify no motor de jobs do Morse, tela "Vínculos de aplicação", adoção pelo root no Admin do SELD e o check de prontidão. Use ao preparar, depurar ou conferir a adoção de qualquer produto, ou quando aparecer "Domínio não respondeu", "Cadastro antigo", chave diferente ou produto que não sai de pendente.
---

# Adoção por anúncio

> Fonte única: o guia do SELD `docs/guia-adocao-por-anuncio.md` (HuldLabs/seld) e o ADR-0005 §3.9. Esta skill só diz
> **quando** ler e **como conferir**; o passo a passo, os endereços e a tabela de problemas e soluções moram no guia.
> O Trantt é o caso de referência (primeiro adotado, 08/12/2026): portar dele, nunca reinventar.

## Quando usar

- Produto novo (ou antigo, vindo de `clients.json`/`products.json`) que precisa entrar no ecossistema.
- Qualquer sintoma da adoção: "Domínio não respondeu", "Chave diferente no domínio", "Cadastro antigo", produto
  parado em "Aguardando adoção", job `seld.domain_verify` com `scope_jobs_required`.

## Passos

1. **Ler o guia inteiro** (`seld/docs/guia-adocao-por-anuncio.md`) e o ADR-0005 §3.9 antes de tocar no produto.
2. **Portar do Trantt** (`trantt`): módulos `application_links` e `seld_key` (par no banco do produto, versão),
   `apps/api/api/seld-declare.mjs` (anúncio idempotente no boot e no "Atualizar leitura", com `check_uri` = página do
   vínculo), tela Administração › Vínculos de aplicação (lista + detalhe com "Onde adotar" e o painel "Verificar o
   domínio no DNS"). **Sem** `/.well-known` público (o Chrome marcou como "Dangerous", dono 08/12).
3. **Criar o TXT** `_seld.<host>` = `seld-key=<impressão>` no DNS do domínio (DNS público = ordem do dono). O job do
   Morse confere sozinho com backoff de 1 min a 1 dia por cerca de uma semana.
4. **Conferir com o check de prontidão** do SELD, que serve de gate (sai 1 em qualquer falha):
   `node apps/id/scripts/check-adoption.mjs https://<origem-do-produto>` (no contêiner do id do SELD).
5. **Adotar** no Admin do SELD › Produtos › detalhe: só com "Domínio confirmado" ou com a impressão digital igual à da
   tela de vínculos do produto. Adotar é do root; o produto nunca tem tela de adotar.

## Regras que não se quebram

- A chave **privada** nunca sai do banco do produto; o JWKS publica só `kty`, `crv`, `x`.
- O nome do registro DNS sai da **origem declarada**; o `check_uri` do anúncio é só navegação, nunca prova.
- Trabalho com retry ou agenda vai como job no **Morse** (motor de jobs do ecossistema), nunca `setInterval` caseiro.
- Nada de variável de ambiente nova para endereço que já existe num registro (origem do produto, URL do Admin).
- Telas pelo DS do produto (linha `ds-checked` no topo do arquivo novo).
