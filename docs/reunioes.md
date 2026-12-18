# Reuniões e lista de presença

O módulo registra reuniões e a chamada feita pelos gestores. Não altera a presença declarada pelo link do evento, confirmação administrativa da vaga, alocação, capacidade, termos ou autorização do responsável. Não envia mensagens e não cria contas ou cargos.

## Acesso e participantes

| Gestor atual                | Reuniões acessíveis                                                              |
| --------------------------- | -------------------------------------------------------------------------------- |
| Administração               | Todas as organizações.                                                           |
| Organizador                 | Todas as reuniões das próprias organizações.                                     |
| Coordenação geral           | Todas as reuniões dos eventos atribuídos.                                        |
| Coordenação de departamento | Lista de presença dos departamentos atribuídos, inclusive em reuniões conjuntas. |
| Coordenação de equipe       | Somente reuniões das equipes de campistas atribuídas.                            |

Secretaria e Saúde não recebem permissão automática. Cargos explícitos independentes continuam se somando. A autorização é verificada no servidor em cada operação, inclusive nas gravações; o criador perde acesso se deixar de possuir o vínculo necessário. Ser convidado para a reunião não dá acesso à gestão.

Uma reunião pode reunir um ou vários departamentos de servos, uma equipe de campistas ou a coordenação do evento. A chamada de departamentos e equipes começa com os participantes aceitos ou confirmados que estão alocados nos grupos selecionados, incluindo importados sem conta. A Coordenação Geral pode reunir todos ou alguns coordenadores do evento. Reservas de cargo elegíveis podem constar na chamada.

As inscrições avulsas pendentes aparecem desde a criação do convite nas reuniões abertas do departamento ou da equipe indicada. O coordenador pode anotar sua presença enquanto a ficha é preenchida. A inscrição concluída é ligada pelo mesmo convite e a chamada conserva a marcação já registrada.

Uma pessoa com vários cargos aparece uma vez na reunião de coordenadores. Identificadores verificados da conta, pessoa e inscrição são utilizados; nomes iguais não unem pessoas. ANJOS não dá acesso automático às equipes de campistas.

## Utilização

Em **Minha organização → Reuniões**, selecione o evento e use **Criar reunião**. Informe título, data, horário, grupo e, se necessário, observação geral. Data e horário usam **America/Sao_Paulo**, independentemente do fuso do navegador. São permitidas reuniões antes/depois das datas do evento e o registro de encontros já realizados.

Para reunir servos, escolha **Departamentos** e marque os departamentos que participarão. **Selecionar todos** marca os departamentos disponíveis no momento da criação, dentro do alcance do gestor. A chamada de uma reunião conjunta é dividida em seções por departamento. Cada pessoa aparece uma vez.

Em uma reunião aberta, **Editar reunião** permite ajustar título, data, horário e observação geral. O autor precisa continuar com acesso ao grupo. Outro gestor precisa ter acesso ao mesmo escopo e estar em um nível superior ao do autor. A ordem vai de Administração a Organizador, Coordenação Geral do evento e coordenação do grupo. Gestores do mesmo nível continuam podendo consultar a reunião e usar os controles de chamada que seu cargo permite.

Na chamada, marque **Presente**, **Ausente** ou **Não marcada**. Cada marcação é salva imediatamente. As observações gerais e individuais são salvas por ação explícita; a navegação protege texto ainda não salvo. Pesquisa e filtro por presença facilitam a chamada em computador e celular.

Cada coordenador de departamento pode marcar presença e registrar observações individuais nas seções atribuídas a ele. A listagem, os totais e as respostas da API refletem somente os departamentos aos quais ele tem acesso. As ações sobre toda a reunião, como concluir ou atualizar a composição da chamada, exigem acesso a todos os departamentos incluídos. O histórico completo de reuniões conjuntas é restrito a gestores com acesso ao evento inteiro.

**Concluir reunião** torna a reunião somente leitura. Pessoas sem marcação continuam assim; não viram ausentes automaticamente. Gestores atualmente autorizados podem reabrir. Cancelar preserva a lista e o histórico. Não há exclusão definitiva.

### Mudanças de equipe e correções

Enquanto a reunião estiver aberta, a chamada acompanha a alocação atual dos servos e campistas. A tela sincroniza ao abrir, ao retornar e a cada 30 segundos enquanto visível. Dentro de uma reunião conjunta, a troca de departamento move a mesma linha, preservando presença e observações. Entradas, saídas, retornos e trocas são auditados. A atualização automática aguarda a gravação ou o término de uma edição não salva.

Se a pessoa sair dos grupos daquela reunião, a linha é retirada da chamada vigente, com presença e observações preservadas no banco e no histórico. Ao retornar à mesma reunião, a linha anterior é recuperada. A presença de uma reunião não é copiada para outra. Reuniões de coordenadores continuam respeitando a seleção explícita de convidados.

Ao concluir a reunião, a composição é sincronizada e congelada na mesma transação. Trocas de equipe posteriores não alteram essa chamada nem sua impressão. Reabrir a reunião retoma a sincronização com as alocações vigentes. Reuniões canceladas também permanecem preservadas.

Use **Imprimir lista de presença** na reunião para gerar uma folha A4 com título, data, horário, nomes e espaço para assinaturas. A folha inclui todos os participantes da lista que a conta pode consultar, mesmo quando houver uma pesquisa ou filtro de presença na tela. As seções usam os departamentos ou a equipe da reunião.

O controle legado **Atualizar participantes** continua disponível para conferência explícita. Ele não permite apagar evidências. O grupo e o evento não mudam depois da criação: cancele e crie outra reunião se a classificação estiver errada.

Edições simultâneas usam revisões. Uma revisão desatualizada recebe 409; o sistema não deve informar sucesso nem sobrescrever silenciosamente o outro gestor. A auditoria registra criação, alterações, presenças, atualização da lista e mudanças de situação, com autor/data e valores pertinentes.

## API privada

Prefixo `/api/v1/organizations/:organizationId/events/:eventId`.

| Operação                                           | Contrato                                                                                                                                                                                                             |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /meeting-options`                             | Grupos que o gestor pode administrar.                                                                                                                                                                                |
| `GET /meeting-options/candidates`                  | Participantes elegíveis, com identificação mínima. Aceita `departmentIds` separados por vírgula para uma prévia conjunta.                                                                                            |
| `GET /meetings`                                    | Lista com `q`, `status`, `groupKey`, `from`, `to`, `page`, `pageSize`; autorização antes da contagem e paginação.                                                                                                    |
| `POST /meetings`                                   | `title`, `startsAt` ISO com fuso, `timeZone`, `groupKind`, `departmentIds`/`camperTeamId`, `notes` e `participantKeys` opcional. O campo legado `departmentId` continua disponível para reuniões de um departamento. |
| `GET /meetings/:meetingId`                         | Reunião, participantes, contadores, histórico e capacidades. Com `attendance=summary`, carrega o resumo para a tela.                                                                                                 |
| `POST /meetings/:meetingId/sync`                   | Atualiza a composição de reuniões abertas e retorna a visão autorizada, sem escolha de outros grupos pelo cliente. Aceita `attendance=summary`; encerradas não são modificadas.                                      |
| `GET /meetings/:meetingId/attendees`               | Lista autorizada em `{ items, total, page, pageSize }`. Aceita `q`, `presence`, `departmentId`, `page` e `pageSize`. A interface carrega a chamada em lotes de 50.                                                   |
| `PATCH /meetings/:meetingId`                       | Título, horário e observação geral da reunião aberta com `revision`. Disponível para o autor e gestores de nível superior que tenham acesso ao grupo.                                                                |
| `PATCH /meetings/:meetingId/attendees/:attendeeId` | `revision` e `presence` e/ou `notes`.                                                                                                                                                                                |
| `POST /meetings/:meetingId/roster-preview`         | Prévia das mudanças com a revisão atual.                                                                                                                                                                             |
| `POST /meetings/:meetingId/roster`                 | Seleção explícita `addKeys`, `removeIds` e `revision`.                                                                                                                                                               |
| `POST /meetings/:meetingId/lifecycle`              | `revision`, `action`: `complete`, `reopen` ou `cancel`.                                                                                                                                                              |

Situações da reunião: `OPEN`, `COMPLETED`, `CANCELLED`. Presença: `NOT_MARKED`, `PRESENT`, `ABSENT`. Horários são armazenados como instantes e apresentados em Brasília. Escritas retornam o detalhe atualizado. Ausência de permissão não é resolvida por mudar identificadores na URL.

As respostas não incluem telefone, saúde, tokens, links pessoais ou fichas privadas. As novas capacidades `meeting.read` e `meeting.manage` complementam a autorização existente; operações ainda precisam conferir o departamento/equipe exatos.

No detalhe da reunião, `meeting.departments` identifica as seções visíveis e `attendees[].departmentId` indica a seção histórica de cada pessoa. `capabilities.edit` habilita a marcação de presença e as observações individuais, `capabilities.manageMeeting` habilita ações sobre toda a reunião e `capabilities.editMetadata` indica a permissão de editar os dados gerais. O filtro por departamento usa as seções acessíveis ao gestor.

## Organização da chamada e da impressão

- **Entrada na tela.** [`MeetingDetail`](../apps/web/src/pages/MeetingDetail.tsx) abre o detalhe, organiza os controles e salva as marcações e observações. [`useMeetingAttendance`](../apps/web/src/lib/useMeetingAttendance.ts) concentra pesquisa, filtros e carregamento paginado. [`useMeetingAttendancePrint`](../apps/web/src/lib/useMeetingAttendancePrint.ts) consulta o detalhe completo com o alcance vigente e entrega os grupos à [folha de assinaturas](../apps/web/src/components/MeetingAttendancePrintSheet.tsx).
- **API.** [`meetings.routes.ts`](../apps/api/src/modules/meetings/meetings.routes.ts) encaminha a requisição ao serviço. O serviço valida o filtro e a autorização para a organização, o evento, a reunião e os departamentos antes de chamar [`meetings.attendance.ts`](../apps/api/src/modules/meetings/meetings.attendance.ts). A consulta aplica o escopo antes de calcular o total e os itens da página. O serviço prepara a resposta pública e controla quanto do histórico e dos detalhes do grupo o gestor pode ver.
- **Regras de leitura.** Uma lista vazia de departamentos autorizados produz zero resultados. A impressão reúne toda a chamada vigente no alcance da conta, inclusive os itens ainda fora da página atual. A folha contém nomes e campos de assinatura. Participantes retirados e observações ficam fora do documento. A troca de contexto ou a perda de acesso cancela a impressão em preparação.
- **Testes.** Os [testes da API](../apps/api/tests/meetings.integration.test.ts) cobrem filtros, lotes e escopo. Os [testes da interface](../apps/web/src/pages/Meetings.test.tsx) cobrem carregamento, observações, impressão e bloqueio de acesso. O percurso no navegador usa os mesmos dados fictícios em computador e celular.

## Fotos da reunião

No detalhe da reunião, abra **Fotos da reunião** para consultar a galeria. Nas reuniões conjuntas, a galeria é comum aos departamentos que conseguem abrir a reunião. Em uma reunião aberta, o autor que ainda pode editar os dados gerais e os gestores de nível superior com acesso a toda a reunião podem anexar ou remover fotos, mesmo depois da data marcada. A reunião aceita até 50 fotos em JPEG, PNG ou WebP estático, com até 10 MB por arquivo. A galeria pode ser consultada após concluir ou cancelar a reunião.

As imagens ficam no bucket privado que a aplicação já usa para fotos. A API verifica o acesso antes de emitir uma URL assinada por 120 segundos. A galeria pertence à própria reunião. As fotos dos participantes na chamada continuam vinculadas às fichas individuais. Adições e remoções são registradas na auditoria.

O prefixo dos endpoints é `/api/v1/organizations/:organizationId/events/:eventId/meetings/:meetingId`.

| Operação                  | Contrato                                                                                       |
| ------------------------- | ---------------------------------------------------------------------------------------------- |
| `GET /photos`             | Retorna `{ items, canManage }`. Cada item contém `id` e `createdAt`.                           |
| `POST /photos`            | Recebe um arquivo por solicitação no campo multipart `photo` e responde 201 com o item criado. |
| `GET /photos/:photoId`    | Retorna `{ url }` com o endereço temporário da imagem.                                         |
| `DELETE /photos/:photoId` | Remove a foto e responde 204.                                                                  |

### Implantação da galeria

1. Execute o [SQL 36](../database/manual/36_fotos_reunioes.sql) no Supabase antes de publicar o código. A etapa exige a estrutura existente de reuniões. Instalações geridas pelo Prisma aplicam a migration `202612160001_meeting_photos`.
2. Confirme a existência da tabela `eventos.fotos_reuniao`, o RLS ativo e o bucket privado de fotos. O nome padrão do bucket é `identificacao`. Se a instalação tiver um nome personalizado, use o valor configurado em `SUPABASE_PRIVATE_BUCKET` na consulta abaixo.
3. Publique e valide a galeria com uma conta autorizada. Anexe uma foto, confirme abertura e remoção e confira a restrição de edição após concluir a reunião. A falta do SQL 36 é sinalizada pela galeria com `MEETING_PHOTOS_SETUP_REQUIRED` e não altera a prontidão dos recursos atuais de reuniões.

```sql
SELECT
  to_regclass('eventos.fotos_reuniao') IS NOT NULL AS tabela_existe,
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = to_regclass('eventos.fotos_reuniao') AND relrowsecurity
  ) AS rls_ativo,
  EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'identificacao' AND public IS FALSE
  ) AS bucket_privado;
```

Para voltar à versão anterior, restaure somente o código e preserve o SQL 36, a tabela e as fotos privadas. Uma versão compatível volta a exibir as fotos preservadas.

## Banco, ativação e retorno

Passo a passo para o Supabase atual: [Ativação do SQL 24](../deploy/supabase/ATUALIZACAO_24_REUNIOES.txt).

1. Validar tipos, compilação, testes de interface/API, PostgreSQL descartável e percurso local do navegador antes de publicar.
2. Guardar a referência da versão anterior e as flags atuais. Para esta atualização, a tag `rollback-reunioes-avulsas-20261210` aponta para `826e9016c8b3d88babf0dfad5e4baeadfc5fea5f`, publicada na Hostinger na implantação `01a260de-eec5-7f1a-b0de-a147baa21b95`.
3. Na instalação gradual existente, com os SQLs 24 e 25 aplicados, executar [SQL 26](../database/manual/26_reunioes_multiplos_departamentos.sql) e [SQL 27](../database/manual/27_avulsas_na_chamada.sql) antes de publicar. Para instalações Prisma, aplicar as migrações `202612100001_meeting_departments` e `202612100002_pending_invitations_attendance`.
4. O SQL adiciona vínculos de departamento, índices e proteção de acesso. Nas reuniões existentes de um único departamento, preenche a seção das chamadas antigas a partir do próprio vínculo da reunião.
5. Conferir o banco, publicar e verificar `meetingsReady:true` e `registrationInvitationsReady:true`. Em uma instalação nova, ativar `MEETINGS_ENABLED` depois dessas verificações. Na produção do FAC, a opção já está ativada.

Para voltar à tag acima, desligar `MEETINGS_ENABLED` na Hostinger e confirmar que as reuniões foram desativadas antes de restaurar a implantação anterior ou publicar um commit que reverta esta atualização. Isso impede que a versão antiga exiba a chamada de uma reunião conjunta para quem só coordena um dos departamentos. Manter os SQLs 26 e 27, os vínculos, as presenças e a auditoria no banco. Reativar as reuniões somente em uma versão que reconheça as seções e a presença das pré-inscrições.

## Verificação

- Antes de publicar a sincronização, executar [SQL 30](../database/manual/30_composicao_atual_reunioes_abertas.sql), após 24, 26 e 27. Instalações Prisma usam a migration `202612120001_open_meeting_roster_sync`. O SQL permite trocar o departamento somente em chamadas abertas e valida a alocação atual; não altera participantes durante a aplicação. A conferência é `meetingsReady:true` após a versão nova. Nenhum bucket novo é necessário.
- Testar mudanças entre departamentos de uma reunião conjunta e entre equipes de reuniões distintas, preservando presença, observação e identificadores. Repetir sincronizações simultâneas; sem mudanças, não criar nova revisão nem auditoria. Conferir filtros, totais, impressão e isolamento por coordenador. Concluir sem atualização prévia e mudar a alocação depois: a chamada concluída deve conservar o departamento da conclusão.

- Negativas entre organizações, eventos e grupos; cargos simultâneos; revogação durante uso; reserva sem acesso; Secretaria/Saúde sem cargo adicional.
- Candidatos aceitos/confirmados, importados sem conta, vários cargos da mesma pessoa e nomes iguais de pessoas distintas.
- Chamada, observações, conflitos, falhas, mudança de grupo, atualização explícita, preservação de evidências, conclusão com não marcados, reabertura e cancelamento.
- Nenhum efeito sobre RSVP, inscrição, vagas, termos, responsáveis ou envio de mensagens.
- Computador, 390 e 320 pixels, teclado, foco, rolagem, alteração não salva e datas em navegador com outro fuso.
- `npm run test:database`, `npm run typecheck`, `npm run build` e percurso `node scripts/browser-meetings-check.mjs`, com Vite local e serviços fictícios. O percurso não cria reuniões em produção.
- Safari/iPhone e Android físicos precisam de homologação específica; simulação de viewport não equivale a aparelho real.

### Validação local em 09/12/2026

- PostgreSQL descartável: instalação por migrations, instalação gradual/manual e reaplicação aprovadas; **730 testes da API** passaram, incluindo os novos testes de integridade e operações reais do módulo. Nenhuma base existente foi utilizada.
- Interface: **638 testes em 64 arquivos** aprovados. Verificações de tipos, compilação, dependências e inicialização pelo carregador da Hostinger aprovadas. Permanece o aviso anterior de tamanho do pacote principal, sem falha de compilação.
- Navegador Chromium: criação, chamada, observações, proteção de texto pendente, lista histórica, conclusão/reabertura, cancelamento e conflitos aprovados em 1536, 390 e 320 pixels. O navegador usou fuso de Los Angeles para conferir os horários de Brasília.
- Regressão das coordenações de evento/equipes aprovada nas mesmas três larguras, com serviços fictícios. Lista/grid e botões de inscrições preservados.
- Conferência SQL somente leitura confirmou os modelos Prisma, RLS e ausência de privilégios diretos de PUBLIC/anon/authenticated no banco descartável.
- Capturas fictícias: `.local/screenshots/meetings-*`. Código e SQL preparados localmente; banco de produção e hospedagem não foram alterados.
