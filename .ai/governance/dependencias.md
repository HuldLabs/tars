# Doutrina: dependências

Metodologia do ecossistema para **declarar, fixar e conferir dependência** de qualquer peça (Tars, Kipp,
Tomo, Endurance, Sofon, Pion e os que vierem). Formato do `release.md`. O modelo medido é o mapa do kerr
(`kerr:docs/DEPENDENCIES.md`) e o endurecimento de Actions do homelab
(`homelab:docs/estudos/pipeline-de-imagem.md` §1.1).

## O princípio

- **Toda dependência mora no manifesto do repo; nada roda a partir de outro projeto.** kerr: *"Toda
  dependência está declarada aqui e instalada pelo próprio repo; nada roda a partir de outros projetos"*
  (`kerr:docs/DEPENDENCIES.md`).
- **Uma tabela por tipo, com quem usa.** Cada ecossistema de pacote (o do repo, com o seu manifesto e
  lockfile) e as ferramentas de sistema, cada linha dizendo o módulo que a usa (`kerr:docs/DEPENDENCIES.md`).
  Dependência sem "quem usa" não se sabe se pode sair.
- **Pin exato no que entra no artefato.** kerr: extras com *"pin exato"*, sem instalação avulsa por comando no
  Taskfile (`kerr:docs/DEPENDENCIES.md`, histórico 14/10).
- **Falta de dependência falha alto:** *"ferramenta que precisar de pacote ausente deve avisar e falhar com
  código ≠ 0, nunca seguir calada"* (`kerr:docs/DEPENDENCIES.md`).
- **Action e imagem por SHA ou digest.** homelab: Actions pinadas por SHA de tag ("tudo pinado por SHA de
  tag", `pipeline-de-imagem.md` §1.1); o Tars fixa Actions por *"SHA conferido na API"* (`release.md` §4).
- **Dependência entre peças do ecossistema tem versão declarada.** O Endurance **embute** o Tars: toda
  imagem nova faz o bump da peça embutida e registra a versão (`release.md` §7).

## Papéis

| Quem | Faz |
|---|---|
| **Dono** | decide subir nível de versão de dependência que muda garantia (segurança, breaking) |
| **Coord do repo** | mantém o mapa do repo, fixa, roda a conferência e atualiza com teste |
| **Coord de quem consome** | confere o próprio mapa contra a peça nova por digest (`release.md` §7) |

## Passo a passo

1. **Declare antes de usar:** pacote no manifesto, ferramenta de sistema na linha do mapa, serviço externo
   com como e limites (`kerr:docs/DEPENDENCIES.md` traz as três tabelas).
2. **Fixe:** lockfile versionado, pin exato no que vai ao artefato; Actions por SHA.
3. **Confira a possibilidade antes de liberar recurso:** a memória `conferir-dependencias-antes-de-liberar-recurso`
   do segtools manda ver o que a própria sessão usa de um recurso antes de pedir que outro mexa nele.
4. **Atualize com teste:** subir dependência roda a suíte e os testes do tema; mudança de contrato do
   pacote entra na seção de consumidor do CHANGELOG (`release.md` §1).
5. **Registre a decisão no mapa**, com data, como o kerr faz no histórico do arquivo.

## Quando falha

- **Pacote some do registro ou da rede:** falha alto (exit ≠ 0), sem degradar calado; o mapa diz o que
  faltou.
- **Peça embutida (Endurance × Tars) dessincronizada:** é bug de dependência do consumidor; corrige-se pela
  Release seguinte (`release.md`, "Quando falha").

## A decidir pelo dono

- Ferramenta que varre o interior das dependências (vulnerabilidade, origem do pacote) — não existe no ecossistema hoje.
- Verificação automática (gate) do mapa: hoje o `kerr:docs/DEPENDENCIES.md` é atualizado à mão.

## Quem cobra

- `tars doctor`: dependência declarada no manifesto e ausente reprova.
- Job `upgrade-real` do Tars: a atualização da versão anterior não pode quebrar por dependência
  (`release.md` §4.3).
