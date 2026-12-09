# gate: button-native-link

**O que cobra** — nenhum `<Button>` do Base UI renderizado como link sem `nativeButton={false}`. Lê os arquivos
`.jsx`/`.tsx` **staged** e reprova com `arquivo:linha` a tag de abertura `<Button … render={<Link …>}>` ou
`render={<a …>}` que não traz `nativeButton={false}` (a tag é lida inteira, mesmo em várias linhas).

**Por quê** — o botão que vira link não é um `<button>` nativo: sem a prop, o Base UI acusa erro no dev e põe
semântica de botão num link. A correção é uma prop no mesmo `<Button>`.

**Em que hook** — `pre-commit`. **Stacks** — `any` (precisa de `node`). Testes (`*.test.*`, `*.spec.*`) e comentários
não são julgados. **Parâmetros** — `[gates.params.button-native-link]`: `allow` (trechos de caminho isentos).

**Proveniência** — SELD Admin, 08/12/2026: o link "Conferir no produto" do detalhe do produto acusou o erro no dev; a
trava local do agente (`guard-ui-ds`) já barrava o padrão, este gate leva a regra a todo consumidor.
