Tars v<versão> publicada: https://github.com/HuldLabs/tars/releases/tag/v<versão>
O repo e a imagem do Tars são públicos: atualizar não precisa de token nem de PAT
(se esbarrar no limite de taxa do GitHub, o self-update tenta de novo com GH_TOKEN ou `gh auth token`).

Só neste salto (de <versão anterior> para <versão>):
- <mudança que vale por uma versão e some do caminho depois — ex.: um comando novo que o self-update da
  versão antiga não conhece, um passo de migração, uma flag que existe só até a dev.N+1>
- <se não houver nada: "nada: este salto não muda o caminho de atualização">
Este bloco é sobre o SALTO, não sobre a versão: quem já está em <versão> e lê o aviso depois não repete o passo.

Como atualizar (nunca compile o Tars):
1. tars self-update
   (Se o seu tars for anterior à dev.23 e não tiver o comando, baixe uma vez à mão:
   V=<versão>; cd /tmp && curl -fsSLO https://github.com/HuldLabs/tars/releases/download/v$V/tars-linux-amd64 && curl -fsSLO https://github.com/HuldLabs/tars/releases/download/v$V/sha256sums && sha256sum -c --ignore-missing sha256sums && install -m 0755 tars-linux-amd64 ~/.local/bin/tars
   Use tars-linux-arm64 em ARM e os -musl em Alpine.)
2. No repo: tars sync --upgrade
3. tars upgrade-notes --from <sua versão anterior>
4. tars doctor (tem de sair sem PHANTOM e sem DRIFT)

Conferir:
- tars --version mostra <versão>;
- <checagem própria desta versão, tirada do CHANGELOG — ex. dev.26: grep -c "lib-json.sh ausente" .ai/base/guards/block-secret-dump.sh dá 1>;
- no .claude/settings.json, o PreToolUse do Bash tem só block-destructive-commands e block-secret-dump.
Imagem (para quem embute o Tars, como o Endurance): ghcr.io/huldlabs/tars@<digest da Release>, sempre por digest.

O que mudou para você: <resumo da seção "O que o consumidor faz" do CHANGELOG da versão>

Em caso de dúvida, bug ou problema, fale com o coord do Tars.
