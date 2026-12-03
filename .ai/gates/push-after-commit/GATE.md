# gate: push-after-commit

**O que cobra** — commit de agente vai para o `origin` na hora (`segredos-e-identidade` §9). Commit humano não é
tocado. Durante rebase ou com HEAD destacado não faz nada e diz por quê.

**Em que hook** — `post-commit`. O git ignora o código de saída deste hook: a falha aparece em maiúsculas na saída.

**Stacks** — `any`.

**Parametros** — `command` (lista, opcional): o comando de push do repo; padrão `["git", "push", "-u", "origin", "HEAD"]`.
Repo cujo fluxo é um push por dia não declara este gate.

**Proveniencia** — reportado por ai-asset-studio (02/12/2026, `fcd3f8f`) e tomo (B7, 13/11/2026).
