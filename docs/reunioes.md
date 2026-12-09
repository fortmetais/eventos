# Reuniões e lista de presença

O módulo registra reuniões e a chamada feita pelos gestores. Não altera a presença declarada pelo link do evento, confirmação administrativa da vaga, alocação, capacidade, termos ou autorização do responsável. Não envia mensagens e não cria contas ou cargos.

## Acesso e participantes

| Gestor atual                | Reuniões acessíveis                                   |
| --------------------------- | ----------------------------------------------------- |
| Administração               | Todas as organizações.                                |
| Organizador                 | Todas as reuniões das próprias organizações.          |
| Coordenação geral           | Todas as reuniões dos eventos atribuídos.             |
| Coordenação de departamento | Somente reuniões dos departamentos atribuídos.        |
| Coordenação de equipe       | Somente reuniões das equipes de campistas atribuídas. |

Secretaria e Saúde não recebem permissão automática. Cargos explícitos independentes continuam se somando. A autorização é verificada no servidor em cada operação, inclusive nas gravações; o criador perde acesso se deixar de possuir o vínculo necessário. Ser convidado para a reunião não dá acesso à gestão.

Cada reunião tem um único grupo fixo: departamento, equipe de campistas ou coordenação do evento. A lista de departamento/equipe começa com os participantes aceitos ou confirmados e alocados naquele grupo, inclusive importados sem conta. A coordenação geral pode reunir todos ou alguns coordenadores de departamento/equipe do mesmo evento. Reservas de cargo elegíveis podem constar na chamada, sem adquirir acesso ao sistema.

Uma pessoa com vários cargos aparece uma vez na reunião de coordenadores. Identificadores verificados da conta, pessoa e inscrição são utilizados; nomes iguais não unem pessoas. ANJOS não dá acesso automático às equipes de campistas.

## Utilização

Em **Minha organização → Reuniões**, selecione o evento e use **Criar reunião**. Informe título, data, horário, grupo e, se necessário, observação geral. Data e horário usam **America/Sao_Paulo**, independentemente do fuso do navegador. São permitidas reuniões antes/depois das datas do evento e o registro de encontros já realizados.

Na chamada, marque **Presente**, **Ausente** ou **Não marcada**. Cada marcação é salva imediatamente. As observações gerais e individuais são salvas por ação explícita; a navegação protege texto ainda não salvo. Pesquisa e filtro por presença facilitam a chamada em computador e celular.

**Concluir reunião** torna a reunião somente leitura. Pessoas sem marcação continuam assim; não viram ausentes automaticamente. Gestores atualmente autorizados podem reabrir. Cancelar preserva a lista e o histórico. Não há exclusão definitiva.

### Mudanças de equipe e correções

A lista é uma fotografia histórica. Mudanças de equipe, departamento, situação ou cargo não reescrevem a chamada. Use **Atualizar participantes** para conferir entradas e saídas e aplicar a seleção explicitamente.

Pessoas com marcação ou observação são preservadas mesmo fora do grupo atual. Pessoas sem marcação e sem observação podem ser retiradas da lista vigente, mantendo registro histórico. O grupo e o evento não mudam depois da criação: cancele e crie outra reunião se a classificação estiver errada.

Edições simultâneas usam revisões. Uma revisão desatualizada recebe 409; o sistema não deve informar sucesso nem sobrescrever silenciosamente o outro gestor. A auditoria registra criação, alterações, presenças, atualização da lista e mudanças de situação, com autor/data e valores pertinentes.

## API privada

Prefixo `/api/v1/organizations/:organizationId/events/:eventId`.

| Operação                                           | Contrato                                                                                                                                                                    |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /meeting-options`                             | Grupos que o gestor pode administrar.                                                                                                                                       |
| `GET /meeting-options/candidates`                  | Participantes elegíveis do grupo informado, com identificação mínima.                                                                                                       |
| `GET /meetings`                                    | Lista com `q`, `status`, `groupKey`, `from`, `to`, `page`, `pageSize`; autorização antes da contagem e paginação.                                                           |
| `POST /meetings`                                   | `title`, `startsAt` ISO com fuso, `timeZone`, `groupKind`, `departmentId`/`camperTeamId`, `notes` e `participantKeys` opcional; omitir a seleção inclui todos os elegíveis. |
| `GET /meetings/:meetingId`                         | Reunião, participantes, contadores, histórico e capacidades.                                                                                                                |
| `PATCH /meetings/:meetingId`                       | Metadados/observação geral com `revision`. Não troca evento/grupo.                                                                                                          |
| `PATCH /meetings/:meetingId/attendees/:attendeeId` | `revision` e `presence` e/ou `notes`.                                                                                                                                       |
| `POST /meetings/:meetingId/roster-preview`         | Prévia das mudanças com a revisão atual.                                                                                                                                    |
| `POST /meetings/:meetingId/roster`                 | Seleção explícita `addKeys`, `removeIds` e `revision`.                                                                                                                      |
| `POST /meetings/:meetingId/lifecycle`              | `revision`, `action`: `complete`, `reopen` ou `cancel`.                                                                                                                     |

Situações da reunião: `OPEN`, `COMPLETED`, `CANCELLED`. Presença: `NOT_MARKED`, `PRESENT`, `ABSENT`. Horários são armazenados como instantes e apresentados em Brasília. Escritas retornam o detalhe atualizado. Ausência de permissão não é resolvida por mudar identificadores na URL.

As respostas não incluem telefone, saúde, tokens, links pessoais ou fichas privadas. As novas capacidades `meeting.read` e `meeting.manage` complementam a autorização existente; operações ainda precisam conferir o departamento/equipe exatos.

## Banco, ativação e retorno

Passo a passo para o Supabase atual: [Ativação do SQL 24](../deploy/supabase/ATUALIZACAO_24_REUNIOES.txt).

1. Validar tipos, compilação, testes de interface/API, PostgreSQL descartável e percurso local do navegador antes de publicar.
2. Guardar a referência da versão anterior e as flags atuais. A referência anterior ao módulo é `41336ed0f9430e3d8ec6216b93c658da6b88d63a`. Cópia local: `.local/rollback-reunioes-20261209-41336ed.zip`.
3. Na instalação gradual existente, executar **somente** `database/manual/24_reunioes_presencas.sql` completo, após o SQL 23. Para instalações Prisma, aplicar a nova migration pelo processo existente. Não executar migrations históricas na base manual.
4. O SQL é aditivo: novas tabelas privadas, índices, integridade e RLS, sem transformar respostas antigas em chamadas. Não altera campanhas, cargos ou inscrições.
5. Publicar inicialmente com `MEETINGS_ENABLED=false`. Conferir login, inscrições, página inicial e readiness; as demais flags permanecem preservadas.
6. Depois de conferir o banco, habilitar `MEETINGS_ENABLED=true`, reiniciar e exigir `meetingsReady:true`. Validar gestores de cada escopo antes de uso real.

Para retornar, desligar `MEETINGS_ENABLED` e restaurar o código anterior. **Manter tabelas e auditoria**, sem SQL destrutivo ou remoção de chamadas. A versão anterior continua usando suas estruturas existentes.

## Verificação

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
