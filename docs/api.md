# Contratos da API

Prefixo `/api/v1`. As respostas usam JSON e os envios de fotos usam multipart. Erros retornam `error.code` e `error.message`. Quando disponível, `error.fields` inclui detalhes como `formErrors` e `fieldErrors`. Validação usa 422, autenticação 401, falta de permissão 403, recurso fora do escopo 404 e conflito 409.

Ao editar a especificação em `apps/api/src/openapi.ts`, use um esquema cadastrado para descrever a estrutura dos dados e coloque o texto explicativo na descrição. Declare o status de sucesso conforme a rota e omita o conteúdo em respostas vazias, como o 202 da solicitação de cadastro por e-mail. Os testes da API conferem as referências da especificação completa e os contratos de cadastro, avulsas e criação de reuniões.

Histórico do cartaz: `POST /public/site-visits` recebe exclusivamente `event` (`view` ou `registration_click`) e `screen` (`SMALL`, `MEDIUM`, `LARGE`), da origem configurada. Mantém totais diários no servidor, sem dados pessoais. Requer SQL 15 e `SITE_VISIT_TRACKING_ENABLED=true`. Ver [histórico de acessos](historico-acessos-site.md) para limites, comportamento em falhas e consulta restrita dos totais.

Autenticação: `Authorization: Bearer <access_token Supabase>`. Inscrições anônimas: `X-Draft-Token: <token do rascunho>`. Credenciais de rascunho nunca vão na URL. Respostas são `Cache-Control: no-store`.

## Acesso por senha e primeiro acesso

Em `/entrar`, **Criar conta com senha** aparece a partir de um convite individual. `POST /public/accounts` recebe o token desse convite, o e-mail ao qual foi destinado e a senha de 12 a 128 caracteres. O servidor valida o convite, provisiona a conta no Supabase e consome o convite para liberar a função nele indicada. Se a conta já existe, o titular entra com a própria senha para concluir o aceite. A API privada exige uma sessão autenticada por senha, inclusive para abrir o painel.

**Esqueci minha senha** mantém o destino de retorno, envia instruções pelo Supabase e abre `/nova-senha`. Após salvar a senha, a pessoa entra novamente. A sessão de recuperação permite definir a senha no Supabase. O painel do FAC e suas rotas privadas exigem uma nova sessão por senha.

O convite comprova a autorização para os vínculos que ele identifica. O Supabase marca o endereço como confirmado para permitir o login. A aplicação guarda a origem dessa confirmação nos metadados administrativos e usa a prova correspondente ao liberar vínculos. Cargos e fichas já vinculados continuam identificados pelo ID da conta.

Mantenha **Confirm email** ativo no Supabase durante a publicação. O cadastro por convite usa a confirmação administrativa individual e o provedor continua protegendo os cadastros diretos. Antes de retornar a uma versão anterior, preserve a checagem de `fac_email_verification_pending` nas operações de vínculo e concessão. Essa atualização funciona com o esquema de banco atual.

### Convite de cadastro para uma inscrição existente

Em **Inscrições**, administradores e organizadores podem usar **Enviar link de cadastro** em fichas sem conta vinculada. Confirme o e-mail do participante antes de compartilhar o convite. O link pessoal vale por 90 dias. Use **Enviar pelo WhatsApp** quando houver telefone na ficha ou **Copiar link** para compartilhar diretamente com o participante.

O endereço público `/cadastro` permite pedir o convite via WhatsApp. O participante seleciona o contato da organização e envia o pedido. Em **Prefiro receber por e-mail**, pode solicitar o acesso com o e-mail da inscrição. O servidor responde da mesma forma a todos os pedidos válidos e usa o SMTP atual para enviar um link pessoal de 30 minutos quando encontra uma única ficha disponível. Pelo link, o participante confere nome, e-mail, telefone e nascimento e pode criar a conta ou vincular uma conta existente. Fichas sem e-mail ou com e-mails compartilhados podem usar o convite individual da organização.

`POST /organizations/:organizationId/registrations/:registrationId/account-invitation` emite um convite para aquela ficha. O endereço já registrado é sugerido quando disponível. A organização informa o endereço quando a ficha ainda não tem e-mail. A credencial é entregue pelo fragmento de `/cadastro/inscricao/:invitationId` e enviada no corpo das requisições de leitura e vínculo.

Os endpoints de convite verificam validade, consumo e a ficha autorizada. O participante escolhe uma senha para a conta nova. Ao usar conta existente, entra com senha e conclui o vínculo pelo convite daquela ficha. A operação preserva protocolo, evento, departamento, decisão e respostas. Os links de presença, autorização do responsável e inscrição avulsa continuam com a própria finalidade. O convite de conta libera a ficha selecionada e os acessos já vinculados àquela conta.

Uma liberação administrativa individual pode definir uma senha temporária e marcar `app_metadata.must_change_password=true` no Supabase Auth, preservando os outros metadados. A confirmação administrativa do e-mail, quando autorizada, se limita àquela conta e não altera as configurações globais. A flag só é lida dos metadados administrativos obtidos pelo servidor; dados editáveis do usuário não a substituem.

Enquanto a troca é obrigatória, GET `/me/access` retorna `passwordChangeRequired:true`, conta mínima e `organizations:[]`, sem perfil pessoal ou permissões. Todas as demais rotas autenticadas, inclusive aceite de convite, retornam 403 `PASSWORD_CHANGE_REQUIRED`, exceto POST `/me/first-password`. Esse endpoint recebe exclusivamente `{password}` entre 12 e 128 caracteres, tem limite de solicitações, serializa a troca por conta e revalida a flag no Supabase. Salva a senha e remove a exigência na mesma atualização administrativa, preservando outros metadados. Responde `{passwordChanged:true,signInAgain:true}`. Não envia código, confirmação, convite ou mensagem pelo serviço de e-mail da aplicação.

A troca administrativa de senha revoga as sessões anteriores no Supabase. Além disso, a API verifica `app_metadata.pw_changed_after` contra a emissão do token após validar a sessão no provedor. A interface encerra a sessão local e solicita novo login com a senha pessoal antes de continuar. A operação não cria vínculos com organizações nem aceita convites. Não há migration ou nova variável de ambiente. Teste de interface sem contas ou e-mails reais: `node scripts/browser-password-access-check.mjs` com a aplicação local na porta 5186 (ou `PREVIEW_URL`).

### Liberação individual com senha temporária

Em **Membros e convites → Convites**, somente o administrador global da plataforma vê **Liberar acesso com senha temporária** para convites pendentes válidos. O organizador comum não possui essa ação. A tela identifica o destinatário e exige motivo e confirmação explícita de que a operação dispensa individualmente a confirmação do e-mail, define uma senha temporária, encerra sessões anteriores e exige troca de senha no primeiro acesso.

`POST /admin/organizations/:organizationId/invitations/:invitationId/temporary-access` exige administrador global e recebe `{ reason, acknowledgeEmailBypass: true, requestId }`. O motivo tem pelo menos dez caracteres e `requestId` é um UUID de uma solicitação explícita. O servidor revalida a organização, o convite e seu prazo antes da liberação; não permite utilizar convite aceito, revogado, expirado ou de outra organização. A conta é vinculada ao destinatário do convite, preservando os demais metadados administrativos. A operação é registrada na auditoria, sem registrar senha ou token.

A resposta contém `{ email, temporaryPassword, loginUrl, mustChangePassword: true, emailsSent: false }`, com `Cache-Control: no-store`. As credenciais aparecem somente após a ação confirmada e podem ser copiadas para compartilhamento manual. A interface limpa a senha ao fechar; não salva a senha em URL, armazenamento local ou de sessão. Repetir uma solicitação já processada retorna 409, sem reapresentar a senha anterior nem repetir automaticamente a alteração; uma nova liberação exige uma nova ação explícita. Falha ao copiar mantém a exibição para cópia manual enquanto o resultado está aberto.

Aplicar somente `database/manual/20_auditoria_acesso_temporario.sql` na base gradual: acrescenta `detalhes` JSON opcional à auditoria existente. A migration equivalente é `202611120003_temporary_access_audit`; não há nova variável de ambiente. A auditoria usa ação `TEMPORARY_ACCESS`, `entityId` do convite e ID de solicitação como reserva antes de alterar o Auth. Os detalhes registram motivo, identificador por hash do e-mail e estados `PENDING`, `SUCCESS`, `FAILED` ou `POSSIBLY_APPLIED`, sem senha. Repetição do mesmo `requestId` retorna 409 `TEMPORARY_ACCESS_ALREADY_GRANTED`. Uma reserva `PENDING` ou `POSSIBLY_APPLIED` bloqueia outra liberação para o mesmo e-mail, inclusive por outro convite, com 409 `TEMPORARY_ACCESS_IN_PROGRESS`; também impede a troca pessoal em `/me/first-password` até concluir ou revisar a operação. Isso evita que uma alteração externa atrasada substitua uma senha posterior. Nenhum desses conflitos reexecuta a alteração automaticamente; uma falha ambígua exige revisão técnica do Auth e da auditoria antes de liberar outra operação.

Essa liberação não aceita o convite nem cria o vínculo com a organização: a pessoa entra com a senha temporária, define uma senha pessoal e autentica-se novamente antes de continuar o aceite. O administrador deve compartilhar também o link do convite, disponível na lista; a orientação aparece no resultado e nas instruções copiadas. Também não dispara e-mails. O teste `scripts/browser-temporary-access-check.mjs` usa somente dados e serviços simulados no navegador para verificar computador/celular, confirmação explícita, cópia, limpeza das credenciais, resposta 409 e ausência da ação para organizadores comuns.

Com `TEMPORARY_SITE=true` e `APPLICATION_TEST_ACCESS=true`, o cartaz permanece na raiz e os caminhos `/eventos`, `/inscricao/:campaignId`, `/resposta/:noticeId` e `/autorizacao/:authorizationId` usam React. A API `/api/v1/public/*` é encaminhada para os serviços e preserva validação, períodos, tokens e limites de requisições. A documentação `/api/v1/openapi` continua bloqueada nesse modo. Com `APPLICATION_TEST_ACCESS=false`, o modo temporário isolado continua bloqueando a API de negócio. A liberação está incluída nesta atualização.

## Plataforma e organização

### Reuniões e chamada por grupo

`MEETINGS_ENABLED=true` ativa reuniões privadas por evento, departamento e equipe após o SQL 24. As capacidades `meeting.read` e `meeting.manage` respeitam os vínculos atuais e o grupo específico; Secretaria, Saúde e participantes sem cargo não ganham acesso por constarem na chamada. O módulo preserva a fotografia da lista, registra presença e observações com revisões e auditoria, e permite conclusão/reabertura. Não altera as respostas ao convite ou a situação da inscrição. Contratos, testes e implantação em [Reuniões e lista de presença](reunioes.md).

### Gestão de acessos por escopo

A sessão do FAC dura cinco horas a partir do login com senha. A API valida o prazo em cada requisição autenticada. O GET `/me/access` retorna o horário de expiração em `sessionExpiresAt` e chamadas com a sessão vencida recebem 401 `SESSION_EXPIRED`. A renovação do token de acesso mantém o prazo da sessão. Sessões que já ultrapassaram cinco horas exigem um novo login.

A flag `SCOPED_ACCESS_ENABLED` habilita árvore e cargos de coordenação por evento/departamento/equipe, mantendo os perfis legados. Requer o SQL manual 23 antes da ativação. A autorização é revalidada pelo servidor, incluindo filtros anteriores à paginação e revisão transacional nas escritas. Consulte [Gestão de acessos](gestao-de-acessos.md) para contratos, matriz, migração e retorno. A interface recebe capacidades em `/me/access` e no contexto privado da organização; cargos reservados sem conta não concedem permissão.

`PUT /organizations/:organizationId/registrations/:registrationId/department-coordination` implementa o checkbox **Coordenador?** da lista de servos. Recebe `{enabled:boolean,departmentId:uuid,grantId:uuid|null,revision:number|null}` e retorna o resumo do cargo. Reutiliza concessões/auditoria existentes e só permite Administração, Organizador ou Coordenação Geral do evento. Sem conta vinculada, marcar reserva o cargo; com conta verificada, ativa a coordenação do departamento atual. Desmarcar não afeta cargos gerais, coordenação de equipes ou outros departamentos. Listagem/detalhe acrescentam `departmentCoordination` em lote quando o recurso está habilitado; os campos antigos permanecem iguais. Alteração concorrente de cargo/departamento retorna 409. Não exige outro SQL.

`GET /organizations/:organizationId/events/:eventId/coordination-options` atende aos atalhos de coordenação geral e de equipes de campistas. Aceita `role=GENERAL_COORDINATOR|TEAM_COORDINATOR`, `q`, `page`, `pageSize` e `camperTeamId` opcional somente para equipes. Retorna `CoordinationOptionsResponse` com concessões do alvo, capacidades, configuração explícita de ANJOS e página de candidatos. Para equipes, candidatos são exclusivamente servos ativos do ANJOS configurado no mesmo evento; sem alvo, concessões de todas as equipes são carregadas em lote. Para coordenação geral, a busca combina membros ativos da organização e servos ativos do evento, deduplicando contas antes da busca e paginação. A Coordenação Geral consulta seus pares em modo somente leitura. Escritas reutilizam `access-grants` e `access-settings` e mantêm verificação transacional e auditoria. Não há migração adicional.

### Gestão de inscrições por evento

`GET /organizations/:organizationId/registrations` mantém os filtros existentes e aceita `q` (até 120 caracteres, trecho do nome sem distinção de maiúsculas/acentos), `sort` (`NAME_ASC`, `NAME_DESC`, `RECEIVED_ASC`, `ACCEPTED_FIRST`) e `includeClosed` (`true`/`false`). Pesquisa, ordenação e contagem são aplicadas antes da paginação. Sem os parâmetros novos, a ordenação e a inclusão de encerradas do contrato anterior são preservadas. `RECEIVED_ASC` usa o envio original válido em `importData.source.submittedAt` nas importadas, com fallback para criação na aplicação; não ordena pelo protocolo alfanumérico.

Cada item inclui `decisionSummary={ready,notice}`. O resumo contém somente identificação/tipo do aviso, situação do e-mail, datas de envio/presença, prazo e indicadores `active`/`expired`; nunca contém mensagens, contatos, tokens ou links pessoais. Os dados são carregados em lote por página. Links e mensagens continuam restritos ao endpoint de aviso acessado por organizador.

`PATCH /organizations/:organizationId/registrations/:registrationId/status` permite agora `RECEIVED → APPROVED`, mantém histórico/auditoria e os requisitos da confirmação final. Aceitar/recusar prepara o aviso na transação, sem envio SMTP automático. O envio exige `POST .../decision-notice/email`; abrir o WhatsApp não registra envio, que permanece uma ação explícita em `POST .../decision-notice/whatsapp-sent`.

Para origem `IMPORT`, `CONFIRMED` confirma administrativamente a vaga mesmo quando faltam informações, termos ou autorização de menor. Presença pelo aviso ativo, departamento e capacidade continuam sendo exigidos. A ação não altera pendências, respostas, consentimento nem autorizações. Inscrições nativas mantêm as exigências anteriores. A lista e o detalhe fornecem `pendingInformation` para o aviso de pendências; autorizações faltantes de menores são calculadas a partir da evidência de assinatura, com consulta em lote e compatibilidade com instalações sem o módulo do responsável. A autorização continua obrigatória antes do evento e é sinalizada separadamente da situação administrativa da vaga.

`PUT /organizations/:organizationId/registrations/:registrationId/team` aceita `{teamId: uuid|null}`. `RECEIVED`, `REVIEW` e `WAITLIST` podem indicar departamento sem reserva de capacidade; `APPROVED` e `CONFIRMED` exigem espaço ao alocar/trocar. Aceitar com indicação revalida vagas transacionalmente. Limpar é bloqueado para `CONFIRMED`; recusa/cancelamento removem o vínculo e lista de espera conserva apenas a indicação. Não requer migração adicional.

Criação de versão em POST `/organizations/:organizationId/campaigns/:campaignId/forms` e publicação de servos em POST `/organizations/:organizationId/events/:eventId/volunteer-form` aceitam JSON como antes ou multipart com `data` (JSON da configuração) e `banner` (arquivo opcional). Banner JPEG/PNG/WebP até 10 MB, horizontal 2:1–6:1, sem animação e no máximo 40 milhões de pixels de origem. O arquivo é convertido em WebP e o servidor grava `config.banner={url,bucket,key,width,height}`. Para reaproveitar, envie o objeto já salvo em uma versão do mesmo evento; referências externas/adulteradas são rejeitadas. `banner:null` remove apenas da nova versão. Somente organizadores podem enviar, antes do processamento do arquivo. Em falha de publicação, o upload novo é removido; arquivos de versões anteriores permanecem preservados.

GET `/public/parishes` retorna somente `{ id, name, city, state }` das organizações ativas de tipo `PARISH`, ordenadas por nome. É público e limitado a 120 requisições por minuto. Não retorna contatos, CNPJ, endereço completo, membros nem convites. O campo **Qual paróquia frequenta?** carrega a lista ao focar e filtra no navegador, sem consulta por letra; a inscrição continua salvando uma resposta textual, selecionada ou livre. Não cria organizações e não requer SQL adicional.

| Método e caminho                                                  | Permissão                                                  |
| ----------------------------------------------------------------- | ---------------------------------------------------------- |
| GET `/config`                                                     | Público; somente URL e chave pública do Auth               |
| GET `/me/access`                                                  | Conta; suas organizações ativas                            |
| GET/POST `/admin/organizations`                                   | Administrador global                                       |
| PUT `/admin/organizations/:organizationId`                        | Administrador global; dados e estado ativo                 |
| PUT `/organizations/:organizationId`                              | Organizador ativo da própria organização; dados e logotipo |
| GET `/organizations/:organizationId/members`                      | Organizador ou administrador global                        |
| POST `/organizations/:organizationId/invitations`                 | Organizador ou administrador global                        |
| DELETE `/organizations/:organizationId/invitations/:invitationId` | Revogação                                                  |
| PATCH `/organizations/:organizationId/members/:memberId`          | Função, suspensão e eventos de saúde                       |
| POST `/invitations/:token/accept`                                 | Conta com e-mail confirmado correspondente                 |

Organização: `name`, `kind` (PARISH/COMMUNITY/ORGANIZATION), `city`, `state` (UF), `contact`. A atualização administrativa em `/admin/organizations/:organizationId` também exige `active`. A atualização pelo organizador em `/organizations/:organizationId` rejeita esse campo e preserva o estado ativo. Dados complementares opcionais: `cnpj`, `legalName` (razão social), `tradeName` (nome fantasia), `postalCode` (CEP), `street` (logradouro), `number`, `complement` e `neighborhood` (bairro). CNPJ numérico ou alfanumérico é validado pelos dígitos verificadores e salvo sem pontuação; CEP é salvo com oito dígitos. Campos opcionais vazios são salvos como `null`; campos omitidos na edição são preservados.

Em **Minha Organização → Visão geral → Informações da organização → Editar informações**, organizadores ativos editam a ficha e o logotipo. O vínculo é verificado antes do upload e novamente na transação que salva os dados. Secretaria, Saúde, membros suspensos e organizadores de outra organização não podem editar. Atualizações são registradas na auditoria com a ação `ORGANIZATION_UPDATED`. Após salvar, a interface atualiza os dados da organização no acesso e na barra lateral.

Para cadastrar ou editar com logotipo, envie `multipart/form-data`: `data` contém o JSON acima e `logo` contém um arquivo JPEG, PNG ou WebP estático de até 10 MB. Sem arquivo, JSON continua aceito. A interface usa envio de arquivo; `logoUrl` permanece na resposta e no contrato legado HTTPS. As imagens são convertidas para WebP, com até 800 × 800 pixels, sem corte, mantendo proporção e transparência, no armazenamento público de artes separado das fotos privadas. Cadastro e logotipo são confirmados juntos: falha de envio não grava os novos dados; falha de gravação remove a nova imagem; a substituição só remove a imagem anterior após salvar. Edição sem arquivo mantém o logotipo existente. Bucket/chave internos não podem ser enviados pelo cliente.

Para bases existentes, aplique `database/manual/10_ficha_organizacao.sql` antes de executar a versão com esses campos. O script é aditivo e repetível. A migração equivalente está em `202610100001_organization_details`; não é necessário recriar organizações.

Convite: `email`, `functionId` de uma função ativa desta organização. Retorna prazo, link de uso único e `delivery` (sent/manual). Falha de SMTP mantém o convite disponível para compartilhamento manual pela tela autorizada. Prazo: sete dias. O contrato legado aceita `role` (ORGANIZER/SECRETARY/HEALTH) no lugar de `functionId` e o resolve para uma função ativa do mesmo perfil; enviar os dois é recusado.

Em **Membros e convites → Convites**, o botão **Copiar link do convite** recupera o mesmo link fornecido ao envio por e-mail. `GET .../members` informa `invitationLinksReady` e `invitations[].canCopyLink`, sem retornar links ou hashes. `POST /organizations/:organizationId/invitations/:invitationId/link`, com `{}` ou `{ regenerate: false }`, devolve `{ link, expiresAt, regenerated: false }` somente ao organizador ativo ou administrador global, com auditoria `INVITATION_LINK_ACCESSED` e `Cache-Control: no-store`.

Novos convites usam um token derivado com HMAC e propósito exclusivo a partir do ID, organização, destinatário e prazo, usando o segredo existente `REGISTRATION_LINK_SECRET`. O banco mantém apenas o hash. Não há nova coluna, migration ou chave de configuração. Sem esse segredo, a criação de convites permanece disponível com token aleatório; a cópia fica indisponível e a API retorna 503 `INVITATION_LINK_SETUP_REQUIRED`. Mudanças desse segredo afetam a recuperação dos links, mas os hashes dos convites continuam sendo verificados normalmente no aceite.

Para convites antigos com token aleatório, a obtenção retorna 409 `INVITATION_LINK_UNAVAILABLE`; o painel oferece **Gerar link para copiar** com confirmação de que o anterior deixará de funcionar. Só após essa confirmação envia `{ regenerate: true }`: o hash é substituído na mesma transação, mantendo ID, organização, destinatário, função e prazo, sem enviar e-mail nem criar outro convite. A ação é auditada como `INVITATION_LINK_REGENERATED`; chamadas concorrentes/repetidas devolvem o mesmo link já disponível, sem girá-lo novamente. É necessário compartilhar esse novo link com a pessoa. Convites aceitos, revogados ou expirados retornam 410 e não podem ser recuperados ou renovados por essa ação. A pessoa continua precisando entrar com o e-mail correspondente para aceitar. Se o navegador bloquear a área de transferência, a tela permite exibir o link explicitamente para cópia manual.

Membro: `functionId`, `active`, `healthEventIds`. O perfil efetivo `role` vem da função selecionada. O contrato legado aceita `role` no lugar do ID. O último organizador ativo não pode ser suspenso ou rebaixado. Eventos de autorização precisam pertencer à organização. Listas e acesso incluem `functionId` e `function` (nome, perfil e disponibilidade), preservando `role` para autorização.

## Funções por organização

GET/POST `/organizations/:organizationId/functions` lista/cadastra funções. PUT `.../functions/:functionId` atualiza e DELETE inativa, sem exclusão física. Somente organizador ativo da organização ou administrador global pode gerenciar o catálogo. Cadastro e edição recebem `name`, `description` opcional, `role` (perfil ORGANIZER/SECRETARY/HEALTH) e `active` (padrão true). Nomes são normalizados por espaços e Unicode e não se repetem na mesma organização.

Alterar o perfil atualiza, na mesma transação, todos os membros vinculados (inclusive suspensos) e os convites pendentes ainda válidos. Convites aceitos, revogados e expirados mantêm o perfil histórico. Ao mudar o perfil, as autorizações individuais de saúde são limpas e devem ser concedidas explicitamente por evento. Uma função inativa não pode receber novos vínculos ou convites; os membros existentes continuam com seu acesso, o vínculo atual pode ser mantido ao editar o membro e os convites válidos anteriores continuam aceitando. O aceite usa o perfil atual da função.

A alteração de função, o convite, o aceite, a revogação e a edição de membro compartilham o bloqueio da organização e revalidam o acesso de gestão na transação. Isso protege o último organizador e a consistência do perfil em operações simultâneas. GET `.../members` também retorna `functions` para os seletores. GET `.../functions` inclui contagens de membros e convites pendentes válidos.

Em bases graduais, aplique `database/manual/11_funcoes_organizacao.sql` antes desta versão. A atualização é aditiva e repetível, cria Organizador, Secretaria e Saúde por organização e associa os vínculos e convites antigos sem mudar seus perfis, suspensão ou autorizações. Novas organizações recebem esses padrões automaticamente. A migração equivalente é `202610100002_organization_functions`. A versão local foi preparada; produção e Hostinger aguardam solicitação do usuário.

## Eventos e fichas

Os detalhes públicos aceitam UUID ou `slug` em `/public/events/:eventId`. Edições incluem `slug` opcional e `mobileImageUrl`. Cadastro e edição aceitam multipart `data` e arquivos `artwork` (computador) e `mobileArtwork` (celular), ou o JSON anterior sem arquivos. `removeMobileArtwork:true` remove somente o banner do celular; não pode acompanhar um novo arquivo de celular. No fluxo gradual, `slug` fica dentro de `event` e a opção de remoção na raiz. Consulte [banners e endereço do evento](banners-e-endereco-evento.md) para regras e atualização aditiva do banco.

| Método e caminho                                                                  | Uso                                                  |
| --------------------------------------------------------------------------------- | ---------------------------------------------------- |
| GET `/public/events?q=&city=&organizationId=&page=&pageSize=`                     | Vitrine de edições publicadas até o último dia do evento, inclusive com inscrições fechadas |
| GET `/public/events/:eventId`                                                     | Detalhes publicados                                  |
| GET `/public/campaigns/:campaignId`                                               | Campanha e ficha publicada mais recente              |
| GET/POST `/organizations/:organizationId/events`                                  | Listar / cadastrar edição                            |
| PUT `/organizations/:organizationId/events/:eventId`                              | Editar dados; datas preservadas quando há inscrições |
| PATCH `/organizations/:organizationId/events/:eventId/status`                     | DRAFT/PUBLISHED/CANCELLED/COMPLETED                  |
| PUT `/organizations/:organizationId/events/:eventId/campaigns`                    | Criar/atualizar campanha por tipo                    |
| POST `/organizations/:organizationId/campaigns/:campaignId/forms`                 | Criar versão em rascunho                             |
| POST `/organizations/:organizationId/campaigns/:campaignId/forms/:formId/publish` | Publicar versão                                      |

Edição: `typeName`, `name`, `description`, `imageUrl` HTTPS opcional, `location`, `city`, `startsAt`, `endsAt`. Datas do evento: `YYYY-MM-DD`.

No modo gradual (`EVENTS_ENABLED=false`), o organizador edita o evento publicado por PUT `/organizations/:organizationId/event-setups/:eventId/details`, com JSON `{ event }` ou multipart `data` e `artwork` opcional. A rota preserva estado, períodos, departamentos, fichas e candidatos; não aceita esses campos no corpo. A imagem é otimizada pelas mesmas regras do cadastro e mantida quando não há arquivo novo. Datas do evento ficam protegidas quando há inscrições, com verificação e bloqueio das campanhas na transação. GET `/organizations/:organizationId/event-setups` inclui `hasRegistrations` para a interface apresentar essa restrição. O formulário completo de preparação continua limitado a eventos DRAFT.

Campanha: `kind` (CAMPER/VOLUNTEER), `opensAt`, `closesAt` (ISO com offset), `paused`, `capacity`, `allowWaitlist`. Campistas exigem capacidade positiva. Intervalo inclui abertura e exclui encerramento. Datas são armazenadas como instantes; a interface mostra America/Sao_Paulo.

Ficha: `askCpf`, `askAddress`, `askShirt`, `terms`, `questions`. Pergunta: `id`, `label`, `type` (text/number/date/boolean/single/multiple), `required`, `options`. IDs e opções precisam ser únicos. Até 30 perguntas. Base de foto, saúde, emergência e responsável não pode ser removida.

## Inscrição pública

1. POST `/public/campaigns/:campaignId/drafts` retorna `id`, `token`, `expiresAt`.
2. GET `/public/drafts/:draftId` retoma pelo header de credencial. Retorna ficha da versão original, `payload` e `health` separados.
3. PUT `/public/drafts/:draftId` salva `{ payload, health }`.
4. POST `/public/drafts/:draftId/photo`: multipart com `photo` e `crop` JSON opcional (`left`, `top`, `size` normalizados). Retorna ID do arquivo e URL temporária.
5. GET `/public/drafts/:draftId/photos/:assetId` reemite URL somente para o arquivo do rascunho.
6. POST `/public/drafts/:draftId/submit` valida e retorna `id`, `protocol`, `status`. Reenvio retorna a mesma inscrição.

`payload`: identificação, telefone, nascimento, e-mail opcional, CPF/endereço/camiseta habilitados, `photoAssetId`, emergência, responsável, disponibilidade/preferência para servo, termos, autorização de imagem e `answers` por ID de pergunta.

`health`: pares `hasAllergies/allergies`, `hasMedication/medication`, `hasDiet/diet`, `hasCondition/condition`, `hasNeeds/needs`. Flags são obrigatórias no envio; detalhes são obrigatórios quando Sim.

O navegador guarda somente a credencial do rascunho. Token expira em 14 dias. Depois do envio, o GET retorna a confirmação, sem repetir saúde. `DUPLICATE_REGISTRATION` não revela IDs nem dados do registro anterior. Não existe consulta pública por CPF, telefone ou protocolo.

## Organização e análise

- GET `/organizations/:organizationId/registrations?eventId=&campaignId=&status=&page=&pageSize=`.
- GET `/organizations/:organizationId/registrations/:registrationId` — ficha comum e histórico, sem saúde.
- PATCH `.../:registrationId/status` — `status` e `reason` obrigatório.
- POST `/organizations/:organizationId/events/:eventId/teams` — `name` e `capacity`; organizador.
- PUT `/organizations/:organizationId/events/:eventId/teams/:teamId` — `capacity`; organizador, respeitando vagas ocupadas.
- DELETE `/organizations/:organizationId/events/:eventId/teams/:teamId` — organizador ativo da própria organização; exclui departamento e vagas sem participantes vinculados e sem preferência em fichas publicadas. Bloqueia eventos concluídos/cancelados e registra `DEPARTMENT_DELETED`; retorna `{ deleted: true }`.
- PUT `.../registrations/:registrationId/team` — `teamId`; somente servo aprovado/confirmado, equipe da mesma edição.
- GET `.../registrations/:registrationId/photo` — foto com autorização da organização.
- GET `/organizations/:organizationId/events/:eventId/health` — lista mínima para equipe autorizada.
- GET `.../registrations/:registrationId/health` — informações médicas, autorização explícita por evento e auditoria.
- POST `.../registrations/:registrationId/link` — organizador; `email` da conta verificada existente e `reason` com pelo menos dez caracteres, após comprovação.

Fluxo principal: RECEIVED → REVIEW → APPROVED → CONFIRMED; também é permitido aceitar diretamente de RECEIVED. REVIEW/APPROVED podem ir para WAITLIST quando habilitada. Para corrigir uma decisão, REVIEW pode voltar para RECEIVED, e APPROVED/CONFIRMED/WAITLIST/REJECTED/CANCELLED podem voltar para RECEIVED ou REVIEW. Não há retorno para o próprio estado. Eventos cancelados/concluídos não permitem reabertura. Voltar libera a vaga, preservando o departamento existente apenas como indicação sem reserva; vínculos já apagados pela recusa/cancelamento não são restaurados. Todos os avisos anteriores de aceite/recusa são revogados e o histórico permanece. Reaprovar gera outro convite e exige nova resposta de presença, sem envio automático.

As listagens paginadas retornam `{ items, total, page, pageSize }`. Padrão: 20; máximo: 100. Listagens não exportam saúde. Não há exclusão definitiva de eventos com inscrições.

## Ordem e visibilidade das fichas

Os endpoints existentes de criação e publicação de ficha aceitam `FormConfig.layout` opcional no JSON da versão. Não há endpoint separado de ordenação nem nova tabela/coluna. Estrutura: `{ version: 1, kind: "VOLUNTEER" | "CAMPER", steps: [{ step, fields: [{ key, hidden }] }] }`.

As cinco etapas são `identification`, `photo`, `about`, `care` e `review`. Cada campo consta exatamente uma vez na sua etapa original, inclusive quando oculto. Chaves básicas usam `base:` (por exemplo `base:name` e `base:photoAssetId`); perguntas adicionais usam `question:<id>`; saúde usa `health:<flag>`, incluindo a descrição condicional no mesmo item. O catálogo compartilhado fica em `apps/form-layout`.

A API rejeita campos desconhecidos, repetidos, ausentes, transferências entre etapas, tipo de campanha incompatível e ocultação de nome, telefone, nascimento, termos ou responsável. CPF/endereço/camiseta derivam sua visibilidade do layout; `askCpf`, `askAddress` e `askShirt` são sincronizados ao salvar. A publicação de servos conserva departamentos, capacidades, identificadores e regras originais das perguntas, mesmo ocultas.

Rascunhos e envios usam a versão vinculada originalmente. Nas versões com layout, dados de campos ocultos são descartados antes da persistência e não são exigidos; foto oculta também impede upload nesse rascunho. Saúde omitida permanece ausente (`Não perguntado` na consulta). O consentimento de imagem continua falso se não houve autorização explícita. O termo independente do responsável pode completar emergência, medicamentos e alergias e preserva esses dados na consulta de saúde. Fichas sem layout conservam o percurso anterior.

## Perfil pessoal

- GET/PUT `/me/profile` — nome, telefone, nascimento, cidade e foto próprios; não permite alterar papéis ou e-mail verificado.
- GET `/me/registrations` — somente vínculos dessa conta, sem saúde.
- POST `/me/drafts/:draftId/claim` — token do rascunho e conta autenticada com e-mail correspondente.
- POST `/me/photo` — foto de perfil independente.
- GET `/me/photos/:assetId` e `/me/registrations/:registrationId/photo` — arquivo próprio, URL temporária.

## Monitoramento

GET `/health`: processo. GET `/readiness`: conexão com banco, sem expor configurações privadas. Cadastro, autenticação e armazenamento retornam erro claro quando a infraestrutura necessária ainda não foi configurada. Testes injetam serviços externos somente dentro da suíte.
