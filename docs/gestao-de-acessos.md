# Gestão de acessos

## Escopos e identidade

A página `/acessos` (também `/admin/acessos` e `/organizacao/:organizationId/acessos`) mostra os vínculos reais da plataforma em árvore. Organização, evento, departamento e equipe são limites de autorização, não cargos globais da conta. A marca textual das telas passa a ser **FAC**; chaves de armazenamento, domínios e identificadores técnicos existentes foram preservados.

| Vínculo                     | Consulta e operação                                                                                          | Gestão de permissões                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| Administrador               | Toda a plataforma, inclusive saúde                                                                           | Administração global, organizações e coordenação      |
| Organizador                 | Suas organizações, inclusive saúde                                                                           | Membros da organização e coordenação dos seus eventos |
| Coordenação geral           | Inscrições, correções cadastrais, decisões, alocações, avisos, autorizações e equipes dos eventos atribuídos | Coordenação de departamento/equipe desses eventos     |
| Coordenação de departamento | Leitura das fichas administrativas dos servos dos departamentos atribuídos e dos próprios dados              | Sem gestão                                            |
| Coordenação de equipe       | Leitura das fichas administrativas dos campistas das equipes atribuídas e dos próprios dados                 | Sem gestão                                            |
| Servo/campista sem cargo    | Somente dados da própria conta/inscrição                                                                     | Sem gestão                                            |

A coordenação geral não altera períodos, configuração da organização, fichas, modelos de mensagem, capacidade geral das campanhas, importações ou vínculos de conta. Pode gerir a capacidade de cada departamento/equipe. Coordenação de ramo não acessa saúde, links pessoais, originais de importação ou evidências privadas de auditoria por causa desse cargo.

Os perfis legados Secretaria e Saúde continuam válidos. Uma autorização de saúde previamente concedida continua restrita aos eventos indicados. As permissões de vínculos simultâneos se somam; revogar um cargo não apaga outro vínculo independente. No modo de preparação, as restrições preexistentes da Secretaria sobre decisões são mantidas.

Na listagem de **Servos**, o checkbox **Coordenador?**, abaixo do departamento, permite atribuir a coordenação desse departamento sem abrir a árvore. Administração, Organizador e Coordenação Geral do evento podem utilizar a ação; os demais perfis apenas consultam o estado. É preciso indicar um departamento e manter a inscrição em situação ativa. A seleção reserva o cargo quando falta conta vinculada; com conta verificada, concede o acesso. Uma reserva continua exigindo ativação explícita depois do vínculo com a conta. Desmarcar revoga somente a coordenação daquele departamento, preservando outros cargos e o histórico. Trocar o departamento não transfere o cargo automaticamente: o vínculo incompatível é suspenso e a nova atribuição exige outra ação explícita. O atalho não altera vagas, decisões ou presença e não envia mensagens.

O administrador é identificado pela flag persistida `Account.platformAdmin`, verificada pelo servidor. Não há promoção por comparação de e-mail. A conta informada, `douglas@fortmetais.com.br`, deve ser conferida antes de qualquer mudança administrativa. Nenhuma conta recebe cargo automaticamente pela atualização.

## Atalhos no evento e nas equipes

O módulo opcional de [Reuniões](reunioes.md) acrescenta criação e chamada para coordenadores de ramo: cada um gerencia somente os próprios departamentos ou equipes. Coordenação Geral acessa reuniões do evento, incluindo as de seus coordenadores. Essa capacidade não libera decisões, saúde ou alteração das fichas dos participantes e depende do SQL 24 e de `MEETINGS_ENABLED=true`.

O botão **Coordenação geral**, no cabeçalho da gestão de inscrições do evento, abre a consulta dos coordenadores e a busca de membros ativos da organização ou servos ativos desse evento. Administração e Organizadores podem atribuir, ativar e remover o cargo; a Coordenação Geral consulta essa lista sem gerenciar cargos equivalentes ao seu. Nenhuma dessas ações concede acesso a outros eventos ou à organização inteira.

Em **Campistas → Equipes e vagas**, cada equipe apresenta **Coordenadores**. A seleção oferece somente inscrições ativas de servos do departamento explicitamente configurado como **ANJOS no mesmo evento**. A configuração de ANJOS continua reservada à Administração/Organizador; nomes parecidos de departamento não são usados como critério. Uma pessoa pode coordenar mais de uma equipe, e uma equipe pode ter mais de um coordenador.

Os atalhos reutilizam as concessões e a auditoria existentes: criar, ativar e revogar exigem ações explícitas. Sem conta vinculada, o cargo fica reservado; vincular a conta posteriormente não o ativa automaticamente. Vínculos suspensos ou revogados são apresentados com seu motivo e revisão para reativação controlada. A ativação exige conta verificada e origem ainda compatível. Os outros cargos, alocações e vagas são preservados.

Uma única consulta carrega as coordenações de todas as equipes do evento, sem requisições individuais por card. A busca e a paginação de candidatos são feitas no servidor, após limitar o evento e os vínculos elegíveis. Os atalhos ficam indisponíveis sem Gestão de acessos habilitada e não alteram as colunas ou os botões da lista/grid de inscritos.

## ANJOS, reservas e ativação

Administração/Organizador seleciona explicitamente qual departamento do evento representa ANJOS. Não há inferência por parte do nome: ANJOS GUARDIÕES continua separado. Coordenar ANJOS não concede acesso aos campistas.

Um coordenador de equipe de campistas precisa ter inscrição ativa de **servo do mesmo evento**, indicada/alocada no departamento ANJOS selecionado. A coordenação da equipe é um segundo vínculo explícito na mesma conta. A inscrição pode estar recebida, em análise, em espera, aceita ou confirmada; conceder um cargo não altera aprovação, vaga, presença ou respostas.

Sem conta vinculada, é possível reservar o cargo em `PENDING_ACCOUNT`. Essa reserva não concede permissão. O vínculo da inscrição com a conta usa o processo existente de comprovação da organização. Depois disso, a ativação é explícita e exige conta existente com e-mail confirmado no Supabase. Não há criação de conta, convite ou mensagem automática.

Mudanças incompatíveis na conta ou no evento da inscrição suspendem o cargo. Para coordenação de departamento/equipe, recusa, cancelamento ou mudança incompatível de departamento também suspendem o acesso. A coordenação geral é um vínculo com o evento e não depende da aprovação ou do departamento da candidatura de origem. Trocar o departamento configurado como ANJOS suspende as coordenações de equipe afetadas. Desativar o vínculo organizacional suspende os cargos dessa conta na organização. Voltar ao valor antigo não reativa o cargo automaticamente.

## Persistência e API

São quatro tabelas novas, com RLS habilitada e acesso direto revogado de `PUBLIC`, `anon` e `authenticated`:

- `organizacoes.concessoes_evento`: sujeito, escopo, cargo, origem, situação e revisão.
- `organizacoes.configuracoes_acesso_evento`: departamento ANJOS por evento.
- `acesso.revisoes_permissoes_conta`: controle de concorrência da administração global.
- `acesso.historico_permissoes`: autor/data/origem e valores anteriores/novos.

Os modelos-base não recebem novos campos escalares. O código anterior continua compatível com o banco ampliado; a funcionalidade nova fica desligada por padrão. Requisições com `SCOPED_ACCESS_ENABLED=true` falham de forma fechada se faltar a estrutura.

Endpoints autenticados sob `/api/v1`:

| Método e caminho                                                                           | Uso                                                                     |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `GET /access-management`                                                                   | Árvore paginada, filtrada pelo escopo antes da paginação                |
| `GET /access-management/subjects/:kind/:subjectId`                                         | Vínculos, permissões e histórico; `kind=ACCOUNT` ou `REGISTRATION`      |
| `GET /organizations/:organizationId/authorization-context`                                 | Capacidades efetivas do usuário no contexto                             |
| `GET /organizations/:organizationId/events/:eventId/coordination-options`                  | Coordenações e candidatos elegíveis por cargo, com busca e paginação    |
| `PUT /organizations/:organizationId/registrations/:registrationId/department-coordination` | Marcar/desmarcar coordenação do departamento atual pela lista de servos |
| `POST /organizations/:organizationId/events/:eventId/access-grants`                        | Criar vínculo ativo ou reserva                                          |
| `PATCH .../access-grants/:grantId`                                                         | Alterar cargo/escopo com `revision`                                     |
| `POST .../access-grants/:grantId/activate`                                                 | Ativar explicitamente com `revision`                                    |
| `POST .../access-grants/:grantId/suspend`                                                  | Suspender com `revision`                                                |
| `DELETE .../access-grants/:grantId`                                                        | Revogar com `revision`; mantém histórico                                |
| `PUT .../access-settings`                                                                  | Configurar ANJOS com `{angelsDepartmentId, revision}`                   |
| `PATCH /admin/accounts/:accountId/platform-access`                                         | Administração global, revisão e confirmação explícita                   |

A listagem aceita `organizationId`, `eventId`, `q`, `page` e `pageSize` (máximo 100). Não retorna saúde, tokens ou links pessoais. As escritas revalidam a autoridade dentro da transação, após bloquear a organização; alteração concorrente da revisão retorna 409. O último administrador e o último organizador ativo são protegidos.

O atalho recebe `{enabled, departmentId, grantId, revision}`; vínculo e revisão são ambos `null` quando ainda não existe cargo. Retorna `DepartmentCoordinationSummary={ready,canManage,checked,status,grantId,revision,departmentId}`. O departamento é revalidado contra a inscrição dentro da transação e uma tela desatualizada recebe 409 antes de qualquer concessão. Os resumos são carregados em lote na listagem e no detalhe, sem consultas por linha. A interface não exibe o atalho para campistas ou instalações com Gestão de acessos desabilitada. Não há tabela, coluna ou migração adicional além do SQL 23.

`coordination-options` aceita `role=GENERAL_COORDINATOR|TEAM_COORDINATOR`, `q`, `page`, `pageSize` e, para equipes, `camperTeamId` opcional. Sem equipe específica, retorna em lote as coordenações das equipes de campistas do evento. A resposta `CoordinationOptionsResponse` contém as permissões de gestão/configuração, ANJOS/revisão, departamentos, concessões e `candidatesPage`. A consulta não retorna respostas, saúde ou links pessoais. As escritas seguem nos endpoints de `access-grants` e `access-settings`, com revalidação transacional e revisão concorrente. Não há nova migração.

As telas usam capacidades enviadas pelo servidor, sem simular um vínculo de Organizador para coordenadores. Todas as operações de recursos continuam autorizadas no servidor; modificar uma URL não amplia o escopo. Revogação tem efeito nas próximas requisições. Uma URL de foto já emitida pode permanecer válida pelo prazo curto existente, de até 120 segundos.

## Implantação e retorno

1. Guardar o commit/tag anterior, as flags atuais e contagens de contas, membros, inscrições e equipes. Não registrar credenciais na documentação.
2. Em base Supabase instalada manualmente, executar **somente** `database/manual/23_gestao_acessos_hierarquicos.sql`, após a etapa 22. Não executar migrations antigas nessa base. Em instalação nova, usar a migration `202612080001_scoped_access` pelo processo Prisma existente.
3. Confirmar as quatro tabelas, índices, gatilhos, RLS e ausência de concessões automáticas. `npm run db:check` é somente leitura e indica a estrutura pendente.
4. Publicar o código com `SCOPED_ACCESS_ENABLED=false`. Conferir `/api/v1/health`, `/api/v1/readiness`, login e operações legadas, preservando as outras flags e a página inicial.
5. Habilitar `SCOPED_ACCESS_ENABLED=true` e reiniciar. Exigir `scopedAccessReady:true` no readiness. Conferir acesso de Administração/Organizador e depois atribuir cargos somente por ação explícita na interface.
6. Validar uma conta de teste em cada escopo, as negativas entre eventos e a revogação. O roteiro abaixo deve ser registrado antes de encerrar a implantação.

Para retornar: desligar a flag, voltar ao commit anterior e verificar os perfis legados. **Manter as quatro tabelas e o histórico**; não executar exclusão ou reversão de dados. Cargos novos ficam sem efeito até retomar uma versão compatível e habilitar a flag. A migração não modifica campanhas, alocações, aceites, respostas ou contas existentes.

Referência anterior desta implementação: `01133232b295095142ff45b35b4405c6b35cf3f0`. Cópia local do código anterior: `.local/gestao-acessos-before-0113323.zip`. A definição de uma tag de publicação pertence à implantação, depois de conferir o commit efetivamente publicado.

## Roteiro de validação

- Administração: árvore global, concessão/revogação explícita e proteção do último administrador.
- Organizador: somente suas organizações; alteração de par e proteção do último organizador.
- Coordenação geral: evento atribuído, operação e capacidade individual; nega outro evento, importação, fichas, períodos, modelos e promoção de coordenador geral.
- Departamento: paginação, pesquisa, contagem, ficha e foto restritas ao ramo; nega alteração, saúde e links pessoais.
- ANJOS/equipe: uma identidade com duas relações; somente campistas das equipes atribuídas e a própria inscrição; coordenador de ANJOS não herda todas as equipes.
- Reserva: não concede acesso, não cria conta nem envia mensagem; ativação exige vínculo comprovado e conta verificada.
- Mudança de origem/ANJOS, desativação, revogação, requisição repetida e revisão concorrente; histórico transacional sem tokens ou respostas de saúde.
- Perfis legados, saúde independente, múltiplos vínculos, isolamento por URL/IDs, flag desligada e estrutura indisponível.
- Computador/celular: recolher árvore, pesquisar, selecionar pessoa, voltar sem perder contexto, foco, Escape, fechamento de edição pendente e ausência de rolagem horizontal. Preservar a lista/grid de inscrições e o WhatsApp.
- Checkbox na listagem de servos: marcar com conta verificada concede somente o departamento atual; sem conta reserva o cargo e exige ativação posterior. Desmarcar preserva os outros cargos e registra a revogação. Sem departamento, sem permissão ou na campanha de campistas, a ação não fica disponível.
- Dois gestores ou troca de departamento durante o salvamento: rejeitar revisão desatualizada, atualizar a linha e não indicar sucesso. Conta vinculada depois da reserva não ativa o acesso automaticamente.

Automação: `npm run test:database`, `npm run typecheck`, `npm run build`, `node scripts/check-hostinger-startup.mjs` e `node scripts/browser-access-management-check.mjs` com Vite local e APIs fictícias. A suíte do banco cria um PostgreSQL isolado, valida instalação e reaplicação do SQL e executa testes de API/interface. As capturas ficam em `.local/screenshots/access-*`. Aparelhos físicos continuam exigindo homologação própria.

O atalho de coordenação também é validado por `node scripts/browser-department-coordination-check.mjs`, com Vite em `http://127.0.0.1:5174` (ou `PREVIEW_URL` local), Chromium e APIs fictícias. O percurso confere lista/cards em computador, 390 e 320 pixels, concessão, reserva, revogação, conflito, troca de contexto e ausência da opção em campistas. As imagens ficam em `.local/screenshots/department-coordinator-*`.

### Execução local em 08/12/2026

- PostgreSQL descartável: instalação Prisma, instalação gradual/manual e reaplicação do SQL 23 aprovadas; nenhuma base existente foi utilizada.
- API: 50 arquivos, **667 testes aprovados**, incluindo permissões combinadas Secretaria/Coordenação, recursos por ramo, reservas, ativação, gatilhos, concorrência e perfis legados.
- Interface: 61 arquivos, **580 testes aprovados**, preservando os percursos de inscrições.
- Navegador: **6 percursos aprovados** (Administração, Organizador e Coordenação Geral, cada um em 1440 e 390 pixels), com APIs e pessoas fictícias. Incluem recolhimento, vínculos simultâneos, reserva, revogação, conflito ANJOS, pesquisa, foco, Escape e ausência de rolagem horizontal.
- Verificação de tipos, compilação, segurança das versões instaladas e inicialização pelo carregador da Hostinger aprovadas. A compilação mantém um aviso de tamanho do pacote principal, sem impedir o build.
- Safari/iPhone e Android físicos não foram utilizados nesta rodada. Não houve concessão de acessos, execução do SQL em produção ou publicação nesta validação local.

### Checkbox de departamento — execução local em 09/12/2026

- Banco descartável e API: **697 testes aprovados em 53 arquivos**; instalação e reaplicação das estruturas aprovadas. Nenhuma base existente utilizada.
- Interface: **596 testes aprovados em 61 arquivos**, incluindo **73 testes da listagem de inscrições**.
- Chromium com APIs fictícias: lista e cards no computador, 390 e 320 pixels aprovados. Concessão, reserva, revogação, conflito de revisão, proteção de contexto e isolamento da campanha de campistas conferidos.
- Alinhamento na lista do computador: bordas superiores de Departamento, Decisão e botões com diferença máxima de 1 pixel, inclusive quando há reserva pendente. Cards e celular preservados.
- Verificação de tipos e compilação aprovadas. Permanece o aviso já existente de pacote principal acima de 500 kB. Não há nova migração e esta validação não publica nem concede cargos reais.
- Safari/iPhone e Android físicos permanecem pendentes de homologação.

### Atalhos de coordenação geral/equipes — execução local em 09/12/2026

- Novo banco descartável: **705 testes da API** e **623 testes da interface** aprovados, com isolamento entre organizações/eventos, ANJOS explícito, pesquisa e paginação, múltiplos vínculos, reservas e revisões.
- Editor: **24 testes**; gestão de inscrições: **76 testes**. Tipos, compilação e inicialização da Hostinger aprovados.
- Chromium local com dados fictícios: 1536, 390 e 320 pixels, 19 capturas inspecionadas. Foco/Escape, fechamento durante gravação, busca, conflito 409, consulta de Geral e lista/cards conferidos.
- Sem nova migração, mensagens automáticas, concessões reais nos testes ou alteração das campanhas públicas. Aparelhos físicos permanecem pendentes.
