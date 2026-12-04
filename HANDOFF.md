# HANDOFF — Tars

> Cursor do coordenador: onde paramos e o que vem. A fila é o `BACKLOG.md`; o entregue, o
> `CHANGELOG.md`. Aqui só o estado vivo e o como-operar.

## Estado

- **Próximo passo:** rodada do candidato `v0.0.1-dev.31-rc.5` quando o Kerr tiver o cofre (dono, 1Password) e o bug
  HANDOFF-CURSOR (BACKLOG) estiver corrigido; duas rodadas limpas liberam o PR de corte, que é do dono (04/12/2026).
- **Rodadas da dev.31 (04/12):** rc.1–rc.4. rc.1/rc.2 inválidas (binário dentro do checkout usou o catálogo de 03/12;
  corrigido em #125). rc.3 achou o teste de gate copiado ao consumidor (#126). rc.4: **SELD limpo** (seld#119, rascunho);
  **Kerr parcial** (kerr#47, rascunho): falta o cofre e o `handoff check`. Artefato do candidato sempre em
  `/tmp/tars-rc-<M>/dist/tars`, fora de qualquer checkout (`release.md`).
- **Entrou hoje:** #123 padrão de rota (`api-standards` R1/R2/R4/R7/R8/R9) e estilo no `api-contract`; #124 lições de
  coordenação vindas do Kerr; #125 e #126 bugs da rodada; #127 dois achados no BACKLOG.
- **Publicada:** dev.30 (01/11/2026).
- **Lote da dev.31:** no `main`, sem tag; o conteúdo e os bugs fechados estão no topo do `CHANGELOG.md`.
- **Aguardam o dono:** a seção "Só do dono" do `BACKLOG.md`.
- **Armadilhas:** worktrees dividem `.git/config`: nenhum teste ou worker roda `git config user.*` fora de repo próprio;
  script no container vai por `docker exec -i ... bash -s < arquivo`; script de entrega para no primeiro erro (`set -e`).

## Coordenação

- **Coord atual:** coord do Tars (desde 14/10/2026, ordem do dono).
- **Coord anterior:** COORD SegTools — consultável por mensagem entre sessões para histórico e
  o porquê de decisões.

## Como operar

- **Devcontainer:** `docker exec -u node segtools-dev bash -lc "cd /projects/tars && …"`. Não
  cruze filesystem (host ↔ container).
- **Worktrees:** `/projects/tars/.worktrees/`. Conferir alteração local e branch antes de apagar
  qualquer uma.
- **Push sem segredo em argv:**
  `git -c credential.helper= -c "credential.helper=!bash /workspace/.devcontainer/git-credential-op.sh" push https://github.com/HuldLabs/tars.git <ref>`
- **Identidade de commit e tag:** `git -c user.name=Daneel -c user.email=daneel@huldlabs`.
- **Commit:** os gates exigem `Lesson`/`Incident` (fix), `No-Lesson`, `No-Release`, `No-Test`
  (≥10 chars) e título ≤72. Nunca `--no-verify`, `stash`, `reset` ou `git add -A`.

## Release

Doutrina inteira em `.ai/governance/release.md`. Resumo do papel do coord:

1. PR final (código + `.ai/VERSION` + `package.json` + seção do CHANGELOG com as 4 subseções e os
   bugs reportados que fecha), no modelo `templates/PR-RELEASE.tpl.md`, título `… — v<versão>`.
2. O merge do dono é o aval. Aí: tag anotada como Daneel sobre o merge, acompanhar o CI,
   conferir a página da Release.
3. **Nível:** o coord só corta `dev.N+1`. Sair de `-dev`, patch/minor/major, modelo de tag e
   cortar-ou-esperar são do dono, com pergunta única e isolada.
4. Tag sem Release pode ser movida ou removida; com Release publicada, nunca.
5. Depois de **toda** Release: avisar todos os coords consumidores (inclusive os offline, quando
   voltarem) com o modelo `templates/AVISO-CONSUMIDORES.tpl.md`.

## Versões e consumidores

As versões publicadas estão nas Releases; a de cada consumidor, no `.ai/tars.lock` dele (a tabela que morava aqui
envelhecia: dizia Tomo na dev.27 com o lock na dev.30).

## Lições que ficam

- Mudança no sync se prova com **upgrade real** (N-1 → N), não só unitário.
- Provar num **clone limpo**, com o embutido gerado: duas Releases quebraram por arquivo gerado que só existia no ensaio.
- Workflow chama script por `bash`/`node`, nunca pelo caminho (bit de execução).
- Erro que se repete vira prevenção na segunda vez.
- Gate escrito por worker: rever contra um caso real (OpenAPI com `$ref`, índice de `git commit <path>`), não contra o
  fixture do próprio worker (03/12: três defeitos passaram nos testes dele).
