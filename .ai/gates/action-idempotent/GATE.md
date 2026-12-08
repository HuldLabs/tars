# gate: action-idempotent

**O que cobra** — nenhum acionador de ação feito à mão no que vai ser commitado. Lê os arquivos **staged** e
reprova com `arquivo:linha`:

- JSX — handler assíncrono inline no evento nativo: `onClick={async …}`, `onSubmit={async …}` (`onAction={async …}`
  é a prop da própria primitiva, o uso certo);
- JSX e JS — estado de processamento ligado à mão: `setBusy(true)`, `setPending(true)`, `setLoading(true)`,
  `setSaving(true)`, `setSubmitting(true)`, `setRunning(true)`, `setSending(true)`;
- JS puro — `addEventListener('click' | 'submit', async …)`.

O caminho certo é a primitiva única de ação (React `<Button onAction>`/`useAction`; HTML puro `tmAction()` do Tomo): ela
ignora o segundo disparo, põe `disabled` + `aria-busy`, mostra o processando e nunca cala o erro. Regra:
`.ai/rules/principles.md`, "Ações na tela".

**Em que hook** — `pre-commit`.

**Stacks** — `any` (precisa de `node` no PATH). Arquivos de teste (`*.test.*`, `*.spec.*`) não são julgados.

**Parâmetros** — em `[gates.params.action-idempotent]`: `primitive` (trechos de caminho dos arquivos da primitiva,
isentos, ex.: `["components/action-button.tsx"]`) e `allow` (outros isentos, ex.: `["vendor/"]`).

**Limite** — heurística por linha: um handler síncrono que chama uma função assíncrona em outro lugar escapa. A prova
de comportamento é a varredura do PR: duplo clique em cada acionador com a API atrasada, cobrando **um** pedido, e
`aria-busy` durante a espera (molde: Kerr `apps/web/.sweep.tmp.mjs`, que hoje cobre os vazios).

**Proveniência** — regra do dono de 17/10/2026 (Kerr `docs/frontend/ACTIONS.md`, primitiva `ActionButton`/`useAction`)
e varredura de 07/12/2026: quatro páginas do SELD `id` (`choose-account`, `login`, `set-password`, `unlock-account`)
tinham listener assíncrono sem trava, fora da primitiva que o Admin do mesmo repo já usa.
