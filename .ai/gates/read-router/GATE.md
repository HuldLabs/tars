# gate: read-router

**O que cobra:** editar um arquivo de uma área exige ter **lido inteiros**, neste contexto, os documentos da área, e
usado as skills dela. Depois de uma compactação a leitura é exigida de novo, porque o texto saiu do contexto.

**Em que hook:** `PreToolUse` (`Edit|Write|MultiEdit|NotebookEdit`), por `agent_gates`. Sem `.ai/routes.json`, não faz nada.

**Parâmetros:** `.ai/routes.json` do projeto:

```json
{ "routes": [{ "area": "frontend", "paths": ["apps/web/**"], "read": ["docs/ds/README.md"], "skills": [], "enforce": "block" }] }
```

`enforce: "suggest"` avisa sem barrar. Comece por `suggest`, meça os avisos e só então passe a `block`.

**O que não prova:** que o agente entendeu. Edição por shell (`sed`, redireção) não passa por aqui.

**Adaptador:** o transcript é o do Claude Code; formato ilegível **barra** com a causa (falha fechada).

**Proveniência:** pedido do dono pelo Tomo (13/11/2026), `tomo/docs/PESQUISA-ROTEADOR-SKILLS.md`.
