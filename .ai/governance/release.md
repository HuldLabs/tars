# Doutrina: o processo de release do ecossistema

Metodologia **única** para publicar versão em qualquer repo da HuldLabs (Tars, Kipp, Tomo,
Endurance, Sofon, Pion e os que vierem). Decisão do dono (14/10/2026). O modelo vivo é o
`.github/workflows/release.yml` do Tars: o que esta doutrina descreve, ele executa.

Como contar a versão e o que vai em cada seção do CHANGELOG está em
`versionamento-de-extracao.md`. Aqui está o caminho da entrega até o consumidor.

## Papéis

| Quem | Faz |
|---|---|
| **Coord do repo** | prepara o PR final, corta a tag, acompanha o CI, confere a Release, avisa os consumidores e corrige o que falhar |
| **Dono** | mergeia o PR final da versão. **O merge é o aval**; não há segunda pergunta |
| **Coord de quem consome** | atualiza (`tars self-update` ou o binário/imagem por digest) e reporta bug ao coord do repo |

O dono não cria tag, não roda workflow e não confere asset.

**Só o PR de corte de versão espera o dono** (decisão de 14/10/2026). Todo outro PR (correção que
entra no `main` com `No-Release`, doc, BACKLOG, HANDOFF) o coord mergeia como Daneel, depois do
CI verde e da prova no corpo do PR.

## Quem decide o nível da versão

Decisão do dono (14/10/2026):

- **A primeira versão de todo repo do ecossistema é `v0.0.1-dev.1`.**
- **`dev.N` → `dev.N+1`: o coord decide.** Cortar a próxima `dev.N` não precisa de aprovação à
  parte; o único aval é o merge do PR final pelo dono.
- **Qualquer mudança de nível é só do dono**, com confirmação **clara e explícita**: sair de
  `-dev` (`0.0.1-dev.N` → `0.0.1`), subir patch, minor ou major (`0.0.2`, `0.1.0`, `1.0.0`) ou
  qualquer outra troca de hierarquia, partindo de qualquer versão.
- **Essa confirmação é uma pergunta única**, feita sozinha e sem outros assuntos junto. Pergunta
  embutida num lote de decisões não vale como aval, e merge de PR também não.
- **Também é do dono:** o modelo de tag, e a escolha entre cortar agora ou esperar para juntar
  mais entregas numa versão só.

O coord propõe ("vale cortar agora" ou "vale esperar o item X"), mas quem decide é o dono.

## Quando propor o corte

Decisão do dono (14/10/2026), depois de três versões no mesmo dia: **versão é lote, não achado.**

- **Por padrão, junta.** A correção entra no `main` com `No-Release` e espera o lote. Um achado
  não vira versão sozinho.
- **Corta já quando é urgente**, pelo que a correção **destrava**: consumidor parado (ex.: a
  dev.26, cujo wiring errado barrava todo uso do Bash), proteção de produção fora do ar, CI de
  consumidor travado. Contorno local razoável tira a urgência: o item espera o lote.
- **Corta o lote quando ele fecha** um conjunto que o consumidor percebe junto (os pedidos de um
  consumidor, uma frente do BACKLOG), não por tempo nem por número de itens.
- **Um aviso por versão.** O coord não avisa os consumidores por correção solta no `main`.

O coord propõe dizendo a regra que vale ("urgente: destrava X" ou "lote fechado: A, B, C"), e o
dono decide.

## O caminho, passo a passo

### 1. PR final da versão

Um PR traz junto, no modelo `templates/PR-RELEASE.tpl.md`:
- o código da entrega;
- a versão nova na **fonte da versão do projeto**: a `version` do `package.json`, ou a do
  `pyproject.toml`, ou o arquivo `VERSION` na raiz (repo sem stack). **Não** o `.ai/VERSION`,
  que é a versão do catálogo do Tars. A fonte e o topo do CHANGELOG têm de bater;
- a seção `## <versão>` no `CHANGELOG.md`, só com a versão no título (sem data nem texto) e com
  as 4 subseções: **O que mudou**, **Por que**, **Arquivos impactados**, **O que o consumidor faz**;
- na seção, a lista dos **bugs reportados por consumidores que a versão fecha**, com repo e data.

**Título do PR final:** `<emoji> <tipo>(<repo>): <resumo> — v<X.Y.Z[-dev.N]>`. A versão no fim do
título é o que diz ao dono que aquele merge é o aval de uma Release.

O CI do PR fica verde antes de pedir o merge.

### 2. Merge do dono

É o aval. O coord não corta tag de versão cujo PR o dono não mergeou.

### 3. Tag

O coord cria a tag `v<versão>` sobre o commit de merge: **anotada**, com a identidade do bot
(Daneel), nunca a pessoal. A tag dispara o workflow de release.

### 4. Workflow de release (a ordem é a regra)

1. **Artefatos compilados e provados onde rodam.** Cada binário roda num container da sua libc
   e arquitetura (glibc e musl; QEMU para arm64) antes de virar asset. Compilar não é provar.
2. **Imagem como candidata.** A imagem sobe só com `candidato-<sha>`. O smoke prova o
   **digest**.
3. **Upgrade real.** A versão anterior publicada é instalada num projeto e atualizada para esta;
   arquivos, guards e idempotência são conferidos (`tools/framework/tars-upgrade-real.sh`).
   Se falhar, nada é publicado.
4. **Release por último.** Só depois de tudo acima: notas geradas por `tars release-notes`
   (nunca escritas à mão; `--kind image` para quem publica imagem), assets com `sha256sums`, e
   pré-release quando a versão tem `-`.
5. **Tags de versão da imagem depois da Release.** O digest provado ganha `X.Y.Z[-dev.N]`
   (e `latest` só em versão estável). Quem lê o registro nunca vê versão sem Release.

Script do repo é chamado por `bash`/`node` no workflow, nunca pelo caminho (o bit de execução
se perde; teste `tars-workflow-scripts.test.mjs`). Actions fixadas por SHA conferido na API.

### 5. Conferência

O coord confere a Release publicada: pré-release ou não, os assets esperados, as notas com a
seção certa, a imagem por digest. "O CI passou" não basta; a prova é a página da Release.

### 6. Aviso aos consumidores

Antes do aviso, o repo é o **primeiro** consumidor da própria versão: o coord roda `<repo>
self-update` (ou o equivalente) onde trabalha e o `sync --upgrade` no próprio repo. O aviso só
sai com isso feito.


O coord manda a cada coord consumidor um texto pronto para colar: a versão e o link, o comando
de atualização, o que conferir depois e o que mudou para ele. O texto **termina sempre** com:
"Em caso de dúvida, bug ou problema, fale com o coord do <repo>." No Tars, o texto sai do
modelo `templates/AVISO-CONSUMIDORES.tpl.md`.

**O campo "só neste salto"** (BACKLOG AVISO-SALTO). Mudança que só vale **depois de instalada** — o caso da
dev.27, cujo token opcional o self-update da versão anterior ainda não aceita — não pode ser contada como se
valesse na versão antiga. O aviso separa dois blocos: a **versão** (o que mudou para você, no CHANGELOG) e o
**salto** (o que só existe na passagem de `<anterior>` para `<versão>`: comando novo, migração, flag que some
depois). Quem não tem nada de salto escreve "nada"; o bloco nunca fica vazio, porque aviso sem esse campo é
tratado como decidido.

### 7. Consumidores atualizam

- Binário: `tars self-update` (ou o asset da Release com `sha256sum -c`). Nunca compilar.
- Imagem: **sempre por digest**; quem embute outra peça (o Endurance embute o Tars) faz o bump
  dela em toda imagem nova, e já na hora quando a Release trouxer correção de segurança.
- Depois: `tars sync --upgrade`, `tars upgrade-notes --from <anterior>` e `tars doctor`.

## Versão candidata (RC): a rodada de adoção antes do corte

O candidato existe porque o teste do repo não é a adoção: na dev.30 a suíte passava e a rodada do rc.1 achou 8 bugs em
consumidores reais. **Toda versão que muda o que o consumidor roda passa por rodada com candidato antes do PR de corte.**

| Pergunta | Resposta |
|---|---|
| Quem corta | o coord do repo (o agente). O candidato não espera o dono; o **PR de corte** espera |
| Nome | `X.Y.Z-dev.N-rc.M`, com M a partir de 1 |
| O que muda no repo | nada: fonte da versão e CHANGELOG já são os da `dev.N` em preparo |
| Marca | tag anotada `vX.Y.Z-dev.N-rc.M` sobre um commit do `main`. O workflow de release **ignora** `v*-rc.*`: não cria Release, imagem nem `latest` |
| Congelamento do dono | vale para o candidato também, quando o dono disser |

**Passo a passo do coord**

1. Lote fechado no `main`, suíte verde, seção da `dev.N` escrita no CHANGELOG.
2. Corte a tag do candidato e construa o artefato daquele commit. No Tars, num checkout limpo da tag:
   `node tools/framework/tars-embed-catalog.mjs && bun build --compile tools/framework/tars.mjs --outfile /tmp/tars-rc-<M>/tars`
   (**fora de qualquer checkout**: dentro de um, o binário compara o catálogo do checkout com o seu e avisa se diferem).
   Confira que `--version` responde a `dev.N` e anote **tag, commit e sha256**.
3. O próprio repo adota primeiro; depois escolha **pelo menos dois consumidores diferentes** (stack ou runtime).
4. Avise os coords com: tag, commit, sha256, caminho do artefato, o que mudou e como voltar.
5. Cada defeito volta com repo, data, comando, saída e exit code. Corrige-se no `main`, com teste que reprova antes, e
   sai `rc.M+1`. A correção cobre a **classe**, não só o exemplo relatado.
6. **Duas rodadas seguidas limpas** liberam o PR de corte. Ele lista os bugs da rodada que a versão fecha.
7. Depois do corte, as tags `-rc` podem ser apagadas; a da versão, nunca.

**Passo a passo do consumidor**

1. Worktree própria e descartável. Nunca o checkout em uso, nunca produção, e sem trocar o binário do PATH: rode pelo
   caminho (`<artefato>/tars ...`), depois de conferir o sha256.
2. Faça a adoção **inteira**: `sync --upgrade`, `upgrade-notes`, `catalog`, `adopt --prove`, `check`, `doctor`, um commit
   bom e um ruim pelos hooks, e os comandos que o repo usa no dia a dia.
3. Relate tudo, inclusive "limpo", com a saída. Silêncio não conta como rodada.
4. Não mergeie o candidato no `main` do consumidor, salvo ordem do dono. Apague a worktree ao fim.

Peça sem tag pública segue o mesmo ciclo com artefato local: o Endurance usa `endurance/base:dev.N-rc.M-local`.
O Tomo registra o dele no ADR-0004.

## Quando falha

- **Falhou antes de publicar a Release:** a correção vai num PR novo e o ciclo volta ao passo 2.
  A tag **sem Release publicada** pode ser removida ou movida, porque ninguém a consumiu.
- **Release já publicada:** a tag **nunca se move**. A correção vira a versão seguinte.
- **Bug achado por consumidor:** ele reporta com repo, data e reprodução; o bug entra na
  próxima versão, e o CHANGELOG dela diz que o fechou.
- **Erro repetido é classe:** na segunda ocorrência, a correção vem com a prevenção (teste,
  gate ou passo do workflow), como o teste dos scripts chamados por `bash`.

## Quem cobra

- `release-guard` (pre-commit): mudança no que o consumidor vê sem subir a versão e sem
  CHANGELOG reprova.
- `tars doctor`, **depois da primeira tag `v*`**: CHANGELOG presente, cabeçalho só com a
  versão, seção da última tag com as 4 subseções, topo não atrás da última tag, e a fonte da
  versão do projeto existindo e igual ao topo do CHANGELOG. Sem release
  ainda, nada é cobrado.
- `tars release-notes`: cabeçalho fora do formato falha alto.
- O job `upgrade-real`: bloqueia a Release se a atualização da versão anterior quebrar.
