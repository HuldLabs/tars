# Contribuição do consumidor às peças do ecossistema (Tars, Endurance, Tomo, SELD)

Regra do dono (20/11/2026, nutrelu; 02/12/2026, ai-asset-studio): quando falta algo ou há um bug numa peça do
ecossistema, **o consumidor resolve do lado dele seguindo a lógica, as regras, o processo e o workflow do repo de
origem**, valida primeiro como consumidor e só então a mudança vira **PR no repo dono do código**, para entrar na
próxima release. Nunca se cria uma cópia divergente no consumidor.

Porto de `nutrelu/docs/engineering/upstream.md` (onde o método nasceu e ficou preso: nenhum outro consumidor o
recebia pelo `tars sync`).

## 1. O passo a passo

1. **Reproduzir e medir** pela skill `root-cause-debugging`. Confirme que o defeito é da peça e não do seu uso.
2. **Procurar no repo de origem e nos consumidores** antes de afirmar o defeito ou propor a mudança: docs,
   implementação, **todas** as branches, issues e PRs (abertas e fechadas), CHANGELOG, BACKLOG, HANDOFF, ADRs, e como
   os projetos vizinhos já resolvem. Se já está registrado, junte o seu caso e não abra outro.
3. **Ler o processo do repo de origem** antes de tocar em qualquer coisa (tabela do §2) e seguir o que ele manda:
   skill, ficha, gates, escopo permitido, formato de commit e de CHANGELOG.
4. **Primeiro consumidor valida.** Quem achou implementa e prova no próprio repo (o contorno local declarado do §1.6),
   com o mesmo texto ou código que vai para a peça. A peça recebe o que já rodou num consumidor real.
5. **Corrigir numa branch do repo de origem**, num clone próprio em `.cache/contrib/<repo>` do consumidor, dentro do
   devcontainer: branch `contrib/<consumidor>/<slug>`, commit atômico pela identidade **Daneel** e push na hora (POP
   da skill `daneel` §4: PAT do cofre pela service account montada, entregue por `GIT_ASKPASS`; `/dev/shm` é noexec,
   o helper mora em `.cache/`). Nunca na cópia de trabalho do coordenador daquele repo, que pode estar em outra
   branch, nem no `vendor/` ou no `.ai/base/` do consumidor.
6. **Consumir a correção até a release:** contorno declarado no consumidor, com prazo e item no `BACKLOG.md` dele
   (seção Upstream) dizendo em qual release sai. Pacote, quando houver, gerado **do commit da branch** e fixado com
   procedência (repo, branch, commit, sha256). Arquivo gerado pelo `tars sync` editado à mão é contorno também: o
   próximo sync o apaga se a peça não tiver o mesmo texto.
7. **Relatar e abrir a PR quando o dono decidir que é hora:** item no `BACKLOG.md` do repo dono com **repo, data e
   reprodução** (doutrina "Bug do Tars é reportado e corrigido na próxima release"); PR com o template do repo
   preenchido inteiro quando existir, evidência e a entrada proposta no CHANGELOG.
8. **Avisar o coordenador** do repo por `SendMessage` quando houver sessão de coordenador (`ListAgents`).
9. **Quando a release sai:** trocar o contorno pela versão lançada, ler as notas do intervalo (`tars upgrade-notes`),
   seguir "O que o consumidor faz" e remover o contorno e o item do BACKLOG do consumidor.

## 2. Onde está o processo de cada peça

| Peça | Processo (ler antes) | Branch e PR |
|---|---|---|
| **Tars** | este arquivo; `release.md` (só o PR de corte de versão espera o dono); `versionamento-de-extracao.md` | `contrib/<consumidor>/<slug>`; item no `BACKLOG.md` do Tars |
| **Tomo** | `CONTRIBUTING.md`; `.github/pull_request_template.md`; `.github/ISSUE_TEMPLATE/consumidor.md`; `docs/consumo.md`; peça nova: ADR-0002 + skill `tomo-peca` | `contrib/<consumidor>/<slug>`; título `<consumidor>: <mudança>`; rótulo `contrib:<consumidor>`; o consumidor toca só `core/catalog/**`, `core/css/pieces/**`, `tokens/themes/**`, `registry/data/**` e `docs/**` |
| **Endurance** | README (`Como o projeto sobe a base e as features`), `docs/adocao.md` | sem processo escrito: a lacuna se propõe ao próprio Endurance |
| **SELD** | `docs/plano-consumo.md`; pedido pela sessão de coordenação quando houver | pelo coordenador; mudança de chave ou acesso exige o ok do dono |

## 2.1 Validar antes da versão: o candidato (RC)

O conserto aceito entra no lote e sai em **candidato** (`X.Y.Z-dev.N-rc.M`) antes do corte. Quem contribuiu é consumidor
natural da rodada: adota o candidato, confirma que o contorno pode sair e relata, inclusive quando está limpo. O passo a
passo dos dois lados está em `release.md`, seção "Versão candidata (RC)".

## 3. O que não se faz

- Editar o `vendor/` ou o `.ai/base/` do consumidor, ou "consertar por cima" sem item no BACKLOG.
- Corrigir no clone em que o coordenador do repo trabalha, ou commitar de agente no host.
- Deixar a branch de contrib só na máquina: commit sem push não é entrega.
- Abrir a PR sem evidência ou sem a entrada de CHANGELOG.
- Tratar o contorno como permanente: ele sai na release que o resolve.
