# HANDOFF — Tars

> Cursor do coordenador: onde paramos e o que vem. A fila é o `BACKLOG.md`; o entregue, o
> `CHANGELOG.md`. Aqui só o estado vivo e o como-operar.

## Estado

- **Próximo passo:** o dono autoriza (ou não) o corte da dev.31. Branch `main`, lote fechado em 03/12/2026.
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
