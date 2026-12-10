type Operation = {
  method: string;
  path: string;
  summary: string;
  security?: "account" | "draft" | "both";
  body?: string;
  query?: string[];
  requiredQuery?: string[];
  multipart?: boolean;
  multipartSchema?: Record<string, unknown>;
  response?: string;
  createdResponse?: string;
  download?: string[];
  errors?: Record<string, string>;
};
const paymentReceiptsPath =
  "/organizations/{organizationId}/registrations/{registrationId}/payment-receipts";
const paymentReceiptContentTypes = [
  "application/pdf",
  "image/jpeg",
  "image/png",
];
const paymentReceiptSetupError =
  "Estrutura de comprovantes ou armazenamento privado indisponível.";
const operations: Operation[] = [
  { method: "get", path: "/health", summary: "Verificar processo" },
  { method: "get", path: "/readiness", summary: "Verificar banco" },
  { method: "get", path: "/config", summary: "Configuração pública do Auth" },
  {
    method: "post",
    path: "/public/accounts",
    summary: "Criar conta com o convite individual da organização",
    body: "invitationToken, email do convite e password de 12 a 128 caracteres",
    response:
      "201 com e-mail e organização ao provisionar nova conta. Contas existentes seguem pelo login e aceite.",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/campaigns/{campaignId}/registration-invitations",
    security: "account",
    summary: "Listar pré-inscrições avulsas sem respostas privadas ou tokens",
    query: ["page", "pageSize", "q"],
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/registrations/{registrationId}/account-invitation",
    security: "account",
    summary:
      "Gerar link pessoal de 90 dias para cadastrar ou vincular conta à inscrição",
    body: "email opcional quando a ficha contém um endereço válido",
  },
  {
    method: "post",
    path: "/public/registration-account-signup/request",
    summary: "Solicitar por e-mail o cadastro ou vínculo de uma inscrição",
    body: "email",
    response: "202 sem dados de inscrição ou indicação de correspondência",
  },
  {
    method: "post",
    path: "/public/registration-account-invitations/{invitationId}/read",
    summary: "Consultar destinatário do convite de cadastro",
    body: "token pessoal do fragmento do link",
  },
  {
    method: "post",
    path: "/public/registration-account-invitations/{invitationId}/signup",
    summary:
      "Cadastrar uma conta pelo convite e vinculá-la à inscrição autorizada",
    body: "token pessoal e password de 12 a 128 caracteres",
  },
  {
    method: "post",
    path: "/me/registration-account-invitations/{invitationId}/accept",
    security: "account",
    summary: "Vincular a inscrição do convite à conta autenticada",
    body: "token pessoal do fragmento do link",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/campaigns/{campaignId}/registration-invitations",
    security: "account",
    summary: "Criar pré-inscrição avulsa com nome e destino, sem reservar vaga",
    body: "name, teamId e phone opcional; somente administrador/organizador",
  },
  {
    method: "patch",
    path: "/organizations/{organizationId}/campaigns/{campaignId}/registration-invitations/{invitationId}",
    security: "account",
    summary: "Alterar o destino antes da conclusão com controle de revisão",
    body: "teamId e revision",
  },
  ...["renew", "revoke", "share"].map((action) => ({
    method: "post",
    path: `/organizations/{organizationId}/campaigns/{campaignId}/registration-invitations/{invitationId}/${action}`,
    security: "account" as const,
    summary:
      action === "share"
        ? "Obter link pessoal e mensagem, sem enviar"
        : action === "renew"
          ? "Renovar link por 15 dias e invalidar o anterior"
          : "Revogar link e credencial de preenchimento",
    body: action === "share" ? undefined : "revision",
  })),
  {
    method: "post",
    path: "/public/registration-invitations/{invitationId}/open",
    summary: "Abrir ou retomar ficha por convite individual, sem exigir conta",
    body: "token pessoal recebido no fragmento do link; não utilizar token de presença ou de responsável",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/events/{eventId}/meeting-options",
    security: "account",
    summary: "Grupos de reuniões autorizados para o gestor atual",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/events/{eventId}/meeting-options/candidates",
    security: "account",
    summary:
      "Participantes elegíveis dos departamentos ou do grupo selecionado",
    query: ["groupKind", "departmentId", "departmentIds", "camperTeamId"],
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/events/{eventId}/meetings",
    security: "account",
    summary: "Listar reuniões no escopo antes de pesquisar, contar e paginar",
    query: ["q", "status", "groupKey", "from", "to", "page", "pageSize"],
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/events/{eventId}/meetings",
    security: "account",
    summary:
      "Criar reunião e lista histórica de participantes na mesma transação",
    body: "Para reuniões de departamento, aceita departmentIds como lista de IDs ou departmentId para um único departamento.",
    query: ["attendance"],
  },
  ...["get", "patch"].map((method) => ({
    method,
    path: "/organizations/{organizationId}/events/{eventId}/meetings/{meetingId}",
    security: "account" as const,
    summary:
      method === "get"
        ? "Consultar a reunião. Use attendance=summary para obter totais autorizados, totais por departamento e participantes retirados sem carregar a chamada completa. A consulta completa pode ser usada para impressão."
        : "Editar dados da reunião aberta pelo autor ou por um gestor de nível superior no mesmo escopo",
    query: ["attendance"],
  })),
  {
    method: "get",
    path: "/organizations/{organizationId}/events/{eventId}/meetings/{meetingId}/attendees",
    security: "account",
    summary:
      "Listar participantes ativos dentro do alcance autorizado. A pesquisa, presença e departamento são aplicados antes da paginação de 50 por padrão. Use departmentId=unassigned para participantes sem departamento identificado.",
    query: ["page", "pageSize", "q", "presence", "departmentId"],
    response: "MeetingAttendancePage",
  },
  {
    method: "patch",
    path: "/organizations/{organizationId}/events/{eventId}/meetings/{meetingId}/attendees/{attendeeId}",
    security: "account",
    summary:
      "Marcar presença ou salvar observação individual no departamento autorizado. Com attendance=summary, o retorno traz totais da chamada e apenas o participante atualizado.",
    query: ["attendance"],
  },
  ...["lifecycle", "roster-preview", "roster"].map((action) => ({
    method: "post",
    path: `/organizations/{organizationId}/events/{eventId}/meetings/{meetingId}/${action}`,
    security: "account" as const,
    query: action === "roster-preview" ? undefined : ["attendance"],
    summary:
      action === "lifecycle"
        ? "Concluir, reabrir ou cancelar sem apagar a chamada"
        : action === "roster-preview"
          ? "Conferir entradas e saídas sem alterar a lista"
          : "Aplicar atualização explícita da lista preservando evidências",
  })),
  {
    method: "put",
    path: "/organizations/{organizationId}/registrations/{registrationId}/department-coordination",
    security: "account",
    summary:
      "Marcar ou desmarcar coordenação do departamento atual com revisão; somente gestores do evento",
  },
  {
    method: "get",
    path: "/access-management",
    security: "account",
    summary:
      "Consultar árvore de acessos dentro do alcance do gestor. Use includeRegistrations=false para omitir a página de inscritos e manter os vínculos explícitos e acessos de gestão. O padrão inclui os inscritos.",
    query: [
      "organizationId",
      "eventId",
      "eventReference",
      "q",
      "includeRegistrations",
      "page",
      "pageSize",
    ],
  },
  {
    method: "get",
    path: "/access-management/subjects/{kind}/{subjectId}",
    security: "account",
    summary:
      "Consultar vínculos, capacidades e histórico de ACCOUNT ou REGISTRATION",
    query: ["organizationId", "eventId", "eventReference"],
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/authorization-context",
    security: "account",
    summary: "Consultar capacidades efetivas do usuário na organização",
  },
  {
    method: "get",
    path: "/organizations/resolve/{reference}",
    security: "account",
    summary:
      "Resolver UUID, endereço atual ou endereço antigo de uma organização visível para a conta. Retorna 404 fora do alcance.",
    response: "OrganizationAddress",
  },
  {
    method: "put",
    path: "/organizations/{organizationId}/url",
    security: "account",
    summary:
      "Alterar o endereço da organização com conferência do valor esperado, preservando todos os endereços anteriores.",
    body: "OrganizationAddressUpdate",
    response: "OrganizationAddress",
    errors: {
      "409": "Endereço já reservado ou valor esperado desatualizado.",
      "503": "Atualização 29 do banco pendente.",
    },
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/events/{eventId}/coordination-options",
    security: "account",
    summary:
      "Consultar coordenações e candidatos elegíveis do evento; equipes usam somente servos de ANJOS",
    query: ["role", "camperTeamId", "q", "page", "pageSize"],
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/events/{eventId}/access-grants",
    security: "account",
    summary: "Criar cargo explícito ou reserva sem conta; não envia convite",
  },
  ...["patch", "delete"].map((method) => ({
    method,
    path: "/organizations/{organizationId}/events/{eventId}/access-grants/{grantId}",
    security: "account" as const,
    summary:
      method === "patch"
        ? "Alterar cargo/escopo com revisão concorrente"
        : "Revogar cargo com revisão, preservando histórico",
  })),
  ...["activate", "suspend"].map((action) => ({
    method: "post",
    path: `/organizations/{organizationId}/events/{eventId}/access-grants/{grantId}/${action}`,
    security: "account" as const,
    summary:
      action === "activate"
        ? "Ativar cargo após verificar conta e origem; exige revisão"
        : "Suspender cargo; exige revisão",
  })),
  {
    method: "put",
    path: "/organizations/{organizationId}/events/{eventId}/access-settings",
    security: "account",
    summary:
      "Configurar departamento ANJOS com revisão; somente administração/organizador",
  },
  {
    method: "patch",
    path: "/admin/accounts/{accountId}/platform-access",
    security: "account",
    summary: "Alterar administração global com revisão e confirmação explícita",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/participant-imports",
    summary:
      "Disponibilidade e lotes de cadastros anteriores; somente organizador",
    security: "account",
  },
  ...["inspect", "preview"].map((action) => ({
    method: "post",
    path: `/organizations/{organizationId}/participant-imports/${action}`,
    summary:
      action === "inspect"
        ? "Inspecionar abas e cabeçalhos CSV/XLSX"
        : "Preparar prévia privada e idempotente da importação",
    security: "account" as const,
    multipart: true,
  })),
  {
    method: "get",
    path: "/organizations/{organizationId}/participant-imports/{importId}",
    summary: "Consultar revisão paginada de um lote",
    security: "account",
    query: ["page", "pageSize"],
  },
  {
    method: "put",
    path: "/organizations/{organizationId}/participant-imports/{importId}/rows/{rowId}",
    summary:
      "Corrigir ou descartar uma linha; atualização de cadastro exige escolha explícita",
    security: "account",
    body: "ImportRowRevision",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/participant-imports/{importId}/confirm",
    summary:
      "Confirmar lote histórico ou linhas selecionadas de candidaturas; não cria aceites",
    security: "account",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/participant-imports/event",
    summary: "Salvar CSV/XLSX para campanha de servos e versão publicada",
    security: "account",
    multipart: true,
  },
  {
    method: "put",
    path: "/organizations/{organizationId}/participant-imports/{importId}/settings",
    summary:
      "Salvar associações, equivalências e etapa com revisão concorrente",
    security: "account",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/participant-imports/{importId}/cancel",
    summary: "Cancelar lote ainda não incorporado com revisão concorrente",
    security: "account",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/previous-participants",
    summary: "Buscar cadastros anteriores da organização",
    security: "account",
    query: ["search", "page", "pageSize"],
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/participant-imports/{importId}/review",
    summary:
      "Conferir explicitamente linhas sem conflitos com revisão concorrente",
    security: "account",
  },
  {
    method: "patch",
    path: "/organizations/{organizationId}/registrations/{registrationId}/corrections",
    summary:
      "Corrigir dados de ficha nativa ou importada; somente organizador, com justificativa, revisão concorrente e auditoria. Não altera saúde, aceites, decisão ou vaga. E-mail altera somente contato.",
    security: "account",
    body: "RegistrationCorrection",
  },
  {
    method: "patch",
    path: "/organizations/{organizationId}/registrations/{registrationId}/imported-data",
    summary:
      "Compatibilidade para correção auditada de ficha importada; novo fluxo em /corrections",
    security: "account",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/previous-participants/{profileId}",
    summary: "Consultar respostas completas e origens; somente organizador",
    security: "account",
  },
  {
    method: "post",
    path: "/public/drafts/{draftId}/prefill",
    summary:
      "Sugerir exclusivamente cidade, sexo e camiseta após comparar nome, nascimento e celular",
    security: "draft",
    body: "PrefillIdentity",
    response: "PrefillResult",
  },
  {
    method: "get",
    path: "/public/parishes",
    summary:
      "Listar nome e cidade/UF das paróquias ativas para sugestões na ficha",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/registrations/{registrationId}/decision-notice",
    summary: "Aviso de aceite ou recusa e confirmação de presença",
    security: "account",
  },
  ...["email", "whatsapp-sent", "renew"].map((action) => ({
    method: "post",
    path: `/organizations/{organizationId}/registrations/{registrationId}/decision-notice/${action}`,
    summary:
      action === "email"
        ? "Enviar aviso por e-mail"
        : action === "renew"
          ? "Renovar link do candidato"
          : "Registrar declaração de envio pelo WhatsApp",
    security: "account" as const,
  })),
  {
    method: "post",
    path: "/public/decision-responses/{noticeId}/view",
    summary:
      "Consultar aviso com a credencial recebida, sem confirmar presença",
    body: "ResponseCredential",
  },
  {
    method: "post",
    path: "/public/decision-responses/{noticeId}",
    summary:
      "Registrar a resposta e retornar registrationStatus após verificar a confirmação automática",
    body: "ResponseCredential",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/events/{eventId}/volunteer-form",
    summary: "Modelo e última versão da ficha de intenção para servos",
    security: "account",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/events/{eventId}/camper-form",
    summary: "Modelo completo e última versão da ficha de campistas",
    security: "account",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/events/{eventId}/camper-form",
    summary:
      "Publicar nova versão da ficha de campistas e disponibilizar o evento",
    security: "account",
    body: "Form",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/events/{eventId}/volunteer-form",
    summary:
      "Publicar nova versão da ficha de servos e disponibilizar o evento",
    security: "account",
    body: "Form",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/event-setups",
    summary: "Listar eventos da etapa gradual",
    security: "account",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/event-setups",
    summary: "Criar evento e períodos de servos e campistas, com arte opcional",
    security: "account",
    multipart: true,
  },
  {
    method: "put",
    path: "/organizations/{organizationId}/event-setups/{eventId}",
    summary: "Editar evento em preparação e seus dois períodos",
    security: "account",
    multipart: true,
  },
  {
    method: "put",
    path: "/organizations/{organizationId}/event-setups/{eventId}/details",
    summary:
      "Editar dados e arte de evento publicado, preservando inscrições e fichas",
    security: "account",
    multipart: true,
  },
  {
    method: "get",
    path: "/me/access",
    summary: "Conta, vínculos ativos e prazo da sessão em sessionExpiresAt",
    security: "account",
  },
  {
    method: "get",
    path: "/admin/organizations",
    summary: "Listar organizações como administrador",
    security: "account",
    query: ["page", "pageSize"],
  },
  {
    method: "post",
    path: "/admin/organizations",
    summary: "Cadastrar organização como administrador",
    security: "account",
    body: "Organization",
  },
  {
    method: "put",
    path: "/admin/organizations/{organizationId}",
    summary: "Atualizar organização e estado ativo",
    security: "account",
    body: "OrganizationUpdate",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/members",
    summary: "Listar membros e convites",
    security: "account",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/functions",
    summary: "Listar funções e vínculos da organização",
    security: "account",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/functions",
    summary: "Cadastrar função com perfil de acesso",
    security: "account",
    body: "OrganizationFunction",
  },
  {
    method: "put",
    path: "/organizations/{organizationId}/functions/{functionId}",
    summary:
      "Atualizar função e propagar perfil aos vínculos e convites válidos",
    security: "account",
    body: "OrganizationFunction",
  },
  {
    method: "delete",
    path: "/organizations/{organizationId}/functions/{functionId}",
    summary: "Inativar função preservando membros e convites",
    security: "account",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/invitations",
    summary: "Convidar membro",
    security: "account",
    body: "Invitation",
  },
  {
    method: "delete",
    path: "/organizations/{organizationId}/invitations/{invitationId}",
    summary: "Revogar convite",
    security: "account",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/invitations/{invitationId}/link",
    summary:
      "Obter link do convite ou gerar substituto explicitamente para convite antigo",
    security: "account",
    body: "InvitationLinkRequest",
  },
  {
    method: "patch",
    path: "/organizations/{organizationId}/members/{memberId}",
    summary: "Atualizar permissões de membro",
    security: "account",
    body: "Membership",
  },
  {
    method: "post",
    path: "/invitations/{token}/accept",
    summary: "Aceitar convite correspondente ao e-mail verificado",
    security: "account",
  },
  {
    method: "get",
    path: "/public/events",
    summary: "Listar eventos com campanhas abertas",
    query: ["q", "city", "organizationId", "page", "pageSize"],
  },
  {
    method: "get",
    path: "/public/events/{eventId}",
    summary: "Consultar evento publicado",
  },
  {
    method: "get",
    path: "/public/campaigns/{campaignId}",
    summary: "Consultar campanha e ficha publicada",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/events",
    summary: "Listar edições da organização",
    security: "account",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/events",
    summary: "Cadastrar edição",
    security: "account",
    body: "Event",
  },
  {
    method: "put",
    path: "/organizations/{organizationId}/events/{eventId}",
    summary: "Editar edição",
    security: "account",
    body: "Event",
  },
  {
    method: "patch",
    path: "/organizations/{organizationId}/events/{eventId}/status",
    summary: "Publicar, cancelar ou realizar edição",
    security: "account",
    body: "EventStatus",
  },
  {
    method: "put",
    path: "/organizations/{organizationId}/events/{eventId}/campaigns",
    summary: "Configurar campanha independente",
    security: "account",
    body: "Campaign",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/campaigns/{campaignId}/forms",
    summary: "Criar versão de ficha",
    security: "account",
    body: "Form",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/campaigns/{campaignId}/forms/{formId}/publish",
    summary: "Publicar ficha imutável",
    security: "account",
  },
  {
    method: "post",
    path: "/public/campaigns/{campaignId}/drafts",
    summary: "Iniciar rascunho sem conta",
  },
  {
    method: "get",
    path: "/public/drafts/{draftId}",
    summary: "Retomar rascunho pela credencial",
    security: "draft",
  },
  {
    method: "put",
    path: "/public/drafts/{draftId}",
    summary: "Salvar rascunho e saúde separada",
    security: "draft",
    body: "DraftUpdate",
  },
  {
    method: "post",
    path: "/public/drafts/{draftId}/submit",
    summary: "Enviar ficha de forma idempotente",
    security: "draft",
  },
  {
    method: "post",
    path: "/public/drafts/{draftId}/photo",
    summary: "Guardar foto privada otimizada",
    security: "draft",
    multipart: true,
  },
  {
    method: "get",
    path: "/public/drafts/{draftId}/photos/{assetId}",
    summary: "Consultar foto do próprio rascunho",
    security: "draft",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/registrations",
    summary: "Listar fichas sem saúde",
    security: "account",
    query: [
      "eventId",
      "campaignId",
      "status",
      "origin",
      "completeness",
      "includePendingInvitations",
      "page",
      "pageSize",
    ],
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/events/{eventId}/registration-summary",
    summary:
      "Resumo privado de fichas do evento e campanhas permitidas; totais por estado e resposta VOU distintos, incluindo recusadas/canceladas e histórico vencido. Mesma permissão de leitura da listagem de inscrições.",
    security: "account",
    response: "EventRegistrationSummary",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/events/{eventId}/registration-corrections",
    summary:
      "Listar edições auditadas de fichas agrupadas por campanha, da mais recente à mais antiga. As datas inicial e final incluem o dia inteiro no horário de Brasília. Acesso administrativo, organizador ou coordenador geral do evento.",
    security: "account",
    query: ["campaignId", "q", "from", "to", "registrationId", "cursor"],
    requiredQuery: ["campaignId"],
    response: "RegistrationCorrectionFeed",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/events/{eventId}/registration-corrections/{auditId}",
    summary:
      "Consultar valores anteriores e novos dos campos autorizados de uma edição da ficha na campanha selecionada.",
    security: "account",
    query: ["campaignId"],
    requiredQuery: ["campaignId"],
    response: "RegistrationCorrectionDetail",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/registrations/{registrationId}",
    summary: "Consultar ficha e histórico sem saúde",
    security: "account",
  },
  {
    method: "get",
    path: paymentReceiptsPath,
    summary:
      "Listar metadados dos comprovantes privados da inscrição. Acesso de administrador ou organizador da organização.",
    security: "account",
    response: "RegistrationPaymentReceipts",
    errors: { "503": paymentReceiptSetupError },
  },
  {
    method: "post",
    path: paymentReceiptsPath,
    summary:
      "Anexar um comprovante. Repetir o mesmo arquivo com o mesmo identificador de envio reutiliza o comprovante.",
    security: "account",
    multipart: true,
    multipartSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        file: {
          type: "string",
          format: "binary",
          description: "Um arquivo PDF, JPEG ou PNG de até 10 MB.",
        },
        requestId: {
          type: "string",
          format: "uuid",
          description:
            "Identificador estável da tentativa de enviar este arquivo.",
        },
      },
      required: ["file", "requestId"],
    },
    response: "RegistrationPaymentReceipt",
    createdResponse: "RegistrationPaymentReceipt",
    errors: {
      "409":
        "Identificador já utilizado com outro arquivo ou comprovante removido.",
      "413": "Arquivo excede o limite de 10 MB.",
      "503": paymentReceiptSetupError,
    },
  },
  {
    method: "get",
    path: `${paymentReceiptsPath}/{receiptId}/download`,
    summary:
      "Baixar um comprovante privado como anexo autenticado, sem cache ou link público.",
    security: "account",
    download: paymentReceiptContentTypes,
    errors: { "503": paymentReceiptSetupError },
  },
  {
    method: "delete",
    path: `${paymentReceiptsPath}/{receiptId}`,
    summary:
      "Retirar o acesso ao comprovante. A resposta indica se a exclusão física do arquivo precisa ser repetida.",
    security: "account",
    response: "RegistrationPaymentReceiptRemoval",
    errors: { "503": paymentReceiptSetupError },
  },
  {
    method: "patch",
    path: "/organizations/{organizationId}/registrations/{registrationId}/status",
    summary: "Analisar e confirmar com controle de capacidade",
    security: "account",
    body: "Decision",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/events/{eventId}/teams",
    summary: "Criar departamento da edição com vagas",
    security: "account",
    body: "Team",
  },
  {
    method: "put",
    path: "/organizations/{organizationId}/events/{eventId}/teams/{teamId}",
    summary: "Alterar vagas do departamento sem reduzir abaixo dos alocados",
    security: "account",
    body: "DepartmentCapacity",
  },
  {
    method: "put",
    path: "/organizations/{organizationId}/registrations/{registrationId}/team",
    summary: "Alocar servo aprovado",
    security: "account",
    body: "Assignment",
  },
  {
    method: "post",
    path: "/organizations/{organizationId}/registrations/{registrationId}/link",
    summary: "Vincular individualmente após comprovação",
    security: "account",
    body: "ManualLink",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/events/{eventId}/health",
    summary: "Listar participantes do evento autorizado para saúde",
    security: "account",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/registrations/{registrationId}/health",
    summary: "Consultar saúde com escopo e auditoria",
    security: "account",
  },
  {
    method: "get",
    path: "/organizations/{organizationId}/registrations/{registrationId}/photo",
    summary: "Consultar foto da organização",
    security: "account",
  },
  {
    method: "get",
    path: "/me/profile",
    summary: "Consultar perfil próprio",
    security: "account",
  },
  {
    method: "put",
    path: "/me/profile",
    summary: "Atualizar perfil sem alterar fichas históricas",
    security: "account",
    body: "Profile",
  },
  {
    method: "get",
    path: "/me/registrations",
    summary: "Consultar somente inscrições vinculadas",
    security: "account",
  },
  {
    method: "post",
    path: "/me/drafts/{draftId}/claim",
    summary: "Vincular com credencial e e-mail verificado",
    security: "both",
  },
  {
    method: "post",
    path: "/me/photo",
    summary: "Guardar foto independente do perfil",
    security: "account",
    multipart: true,
  },
  {
    method: "get",
    path: "/me/photos/{assetId}",
    summary: "Consultar foto própria",
    security: "account",
  },
  {
    method: "get",
    path: "/me/registrations/{registrationId}/photo",
    summary: "Consultar foto da inscrição própria",
    security: "account",
  },
];
const string = { type: "string" };
const uuid = { type: "string", format: "uuid" };
const boolean = { type: "boolean" };
const object = (
  properties: Record<string, unknown>,
  required: string[] = [],
) => ({ type: "object", additionalProperties: false, properties, required });
const organization = {
  name: string,
  kind: { enum: ["PARISH", "COMMUNITY", "ORGANIZATION"] },
  city: string,
  state: string,
  contact: string,
  cnpj: {
    ...string,
    nullable: true,
    description:
      "CNPJ numérico ou alfanumérico, com dígitos verificadores válidos.",
  },
  legalName: { ...string, nullable: true },
  tradeName: { ...string, nullable: true },
  postalCode: { ...string, nullable: true },
  street: { ...string, nullable: true },
  number: { ...string, nullable: true },
  complement: { ...string, nullable: true },
  neighborhood: { ...string, nullable: true },
  logoUrl: { type: "string", format: "uri", nullable: true },
};
const schemas = {
  OrganizationAddress: object(
    { id: uuid, slug: { ...string, nullable: true } },
    ["id", "slug"],
  ),
  OrganizationAddressUpdate: object(
    {
      slug: {
        ...string,
        minLength: 3,
        maxLength: 80,
        pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$",
      },
      expectedSlug: {
        ...string,
        nullable: true,
        description:
          "Endereço exibido ao abrir a edição ou nulo se ainda não houver um.",
      },
    },
    ["slug", "expectedSlug"],
  ),
  MeetingAttendancePage: object(
    {
      items: {
        type: "array",
        maxItems: 100,
        items: object(
          {
            id: uuid,
            identityKey: string,
            name: string,
            protocol: { ...string, nullable: true },
            groupLabel: { ...string, nullable: true },
            departmentId: { ...uuid, nullable: true },
            presence: { ...string, enum: ["NOT_MARKED", "PRESENT", "ABSENT"] },
            notes: string,
            revision: { type: "integer", minimum: 0 },
            markedAt: { ...string, format: "date-time", nullable: true },
            excludedAt: { ...string, format: "date-time", nullable: true },
            outsideGroup: boolean,
            invitationPending: boolean,
          },
          [
            "id",
            "identityKey",
            "name",
            "protocol",
            "groupLabel",
            "departmentId",
            "presence",
            "notes",
            "revision",
            "markedAt",
            "excludedAt",
            "outsideGroup",
          ],
        ),
      },
      page: { type: "integer", minimum: 1 },
      pageSize: { type: "integer", minimum: 1, maximum: 100 },
      total: { type: "integer", minimum: 0 },
    },
    ["items", "page", "pageSize", "total"],
  ),
  RegistrationPaymentReceipt: object(
    {
      id: uuid,
      name: string,
      contentType: { ...string, enum: paymentReceiptContentTypes },
      size: { type: "integer", minimum: 1, maximum: 10 * 1024 * 1024 },
      createdAt: { ...string, format: "date-time" },
      authorName: string,
    },
    ["id", "name", "contentType", "size", "createdAt", "authorName"],
  ),
  RegistrationPaymentReceipts: object(
    {
      items: {
        type: "array",
        items: { $ref: "#/components/schemas/RegistrationPaymentReceipt" },
      },
    },
    ["items"],
  ),
  RegistrationPaymentReceiptRemoval: object(
    { removed: { ...boolean, enum: [true] }, cleanupPending: boolean },
    ["removed", "cleanupPending"],
  ),
  RegistrationCorrectionFeed: object(
    {
      items: {
        type: "array",
        maxItems: 20,
        items: object(
          {
            id: uuid,
            registrationId: uuid,
            participantName: string,
            protocol: string,
            actorName: string,
            createdAt: { ...string, format: "date-time" },
            fields: { type: "array", items: string },
          },
          [
            "id",
            "registrationId",
            "participantName",
            "protocol",
            "actorName",
            "createdAt",
            "fields",
          ],
        ),
      },
      nextCursor: { ...string, nullable: true },
    },
    ["items", "nextCursor"],
  ),
  RegistrationCorrectionDetail: object(
    {
      id: uuid,
      changes: {
        type: "array",
        items: object(
          {
            field: string,
            label: string,
            before: {
              $ref: "#/components/schemas/RegistrationCorrectionValue",
            },
            after: { $ref: "#/components/schemas/RegistrationCorrectionValue" },
          },
          ["field", "label", "before", "after"],
        ),
      },
    },
    ["id", "changes"],
  ),
  RegistrationCorrectionValue: {
    oneOf: [
      { ...string, nullable: true },
      boolean,
      { type: "number" },
      { type: "array", items: string },
    ],
  },
  EventRegistrationSummary: object(
    {
      eventId: uuid,
      generatedAt: { ...string, format: "date-time" },
      presenceAvailable: boolean,
      departmentsAvailable: boolean,
      departments: {
        type: "array",
        items: { $ref: "#/components/schemas/EventDepartmentOccupancy" },
      },
      totals: { $ref: "#/components/schemas/EventRegistrationMetrics" },
      campaigns: {
        type: "array",
        items: object(
          {
            id: uuid,
            kind: { enum: ["VOLUNTEER", "CAMPER"] },
            total: { type: "integer", minimum: 0 },
            byStatus: { $ref: "#/components/schemas/RegistrationStatusCounts" },
            candidateGoing: { type: "integer", minimum: 0, nullable: true },
          },
          ["id", "kind", "total", "byStatus", "candidateGoing"],
        ),
      },
    },
    [
      "eventId",
      "generatedAt",
      "presenceAvailable",
      "totals",
      "campaigns",
      "departmentsAvailable",
      "departments",
    ],
  ),
  EventDepartmentOccupancy: object(
    {
      id: uuid,
      name: string,
      capacity: {
        type: "integer",
        minimum: 0,
        nullable: true,
        description:
          "Capacidade compartilhada do evento; null indica falta de configuração.",
      },
      occupied: {
        type: "integer",
        minimum: 0,
        description:
          "Alocações APPROVED ou CONFIRMED em todas as campanhas, inclusive campanhas ausentes do mapa por liberação.",
      },
      available: {
        type: "integer",
        minimum: 0,
        nullable: true,
        description:
          "max(0, capacity - occupied); null quando a capacidade não foi configurada.",
      },
      occupiedByCampaign: {
        type: "object",
        additionalProperties: { type: "integer", minimum: 0 },
        description:
          "Somente os identificadores das campanhas permitidas ao resumo.",
      },
    },
    ["id", "name", "capacity", "occupied", "available", "occupiedByCampaign"],
  ),
  EventRegistrationMetrics: object(
    {
      total: { type: "integer", minimum: 0 },
      byStatus: { $ref: "#/components/schemas/RegistrationStatusCounts" },
      candidateGoing: {
        type: "integer",
        minimum: 0,
        nullable: true,
        description:
          "Quantidade de respostas VOU vigentes; null se a infraestrutura de avisos não está instalada. Independente de CONFIRMED administrativo.",
      },
    },
    ["total", "byStatus", "candidateGoing"],
  ),
  RegistrationStatusCounts: object(
    Object.fromEntries(
      [
        "RECEIVED",
        "REVIEW",
        "APPROVED",
        "CONFIRMED",
        "WAITLIST",
        "REJECTED",
        "CANCELLED",
      ].map((status) => [status, { type: "integer", minimum: 0 }]),
    ),
    [
      "RECEIVED",
      "REVIEW",
      "APPROVED",
      "CONFIRMED",
      "WAITLIST",
      "REJECTED",
      "CANCELLED",
    ],
  ),
  RegistrationCorrection: object(
    {
      updatedAt: {
        ...string,
        format: "date-time",
        description: "Versão atual da ficha; divergências retornam 409.",
      },
      reason: { ...string, minLength: 3, maxLength: 1000 },
      overrides: {
        type: "object",
        minProperties: 1,
        maxProperties: 100,
        description:
          "Campos básicos permitidos ou question:<id> visível da versão original. Somente campos alterados; null limpa opcionais. email corrige apenas snapshot.contactEmail; não altera e-mail original, conta ou comprovação. Saúde, aceites, foto, vaga e identificadores não são editáveis.",
        additionalProperties: {
          nullable: true,
          oneOf: [
            string,
            { type: "number" },
            boolean,
            { type: "array", items: string },
          ],
        },
      },
    },
    ["updatedAt", "overrides", "reason"],
  ),
  PrefillIdentity: object(
    {
      name: { ...string, maxLength: 150 },
      birthDate: { ...string, format: "date" },
      phone: { ...string, maxLength: 30 },
    },
    ["name", "birthDate", "phone"],
  ),
  PrefillResult: object(
    {
      payload: object({
        shirt: string,
        answers: object({ cidade: string, sexo: string }),
      }),
    },
    ["payload"],
  ),
  ImportRowRevision: object(
    {
      values: object(
        Object.fromEntries(
          ["name", "birthDate", "phone", "city", "sex", "shirt"].map((key) => [
            key,
            string,
          ]),
        ),
        ["name", "birthDate", "phone", "city", "sex", "shirt"],
      ),
      decision: {
        type: "string",
        enum: ["KEEP", "DISCARD", "REPLACE", "PENDING"],
      },
      replaceId: { ...uuid, nullable: true },
    },
    ["values", "decision"],
  ),
  Organization: object(organization, [
    "name",
    "kind",
    "city",
    "state",
    "contact",
  ]),
  OrganizationUpdate: object({ ...organization, active: boolean }, [
    "name",
    "kind",
    "city",
    "state",
    "contact",
    "active",
  ]),
  OrganizationFunction: object(
    {
      name: { type: "string", minLength: 2, maxLength: 80 },
      description: { type: "string", nullable: true, maxLength: 500 },
      role: { enum: ["ORGANIZER", "SECRETARY", "HEALTH"] },
      active: boolean,
    },
    ["name", "role"],
  ),
  Invitation: {
    oneOf: [
      object({ email: { type: "string", format: "email" }, functionId: uuid }, [
        "email",
        "functionId",
      ]),
      object(
        {
          email: { type: "string", format: "email" },
          role: { enum: ["ORGANIZER", "SECRETARY", "HEALTH"] },
        },
        ["email", "role"],
      ),
    ],
  },
  InvitationLinkRequest: object({
    regenerate: { type: "boolean", default: false },
  }),
  Membership: {
    oneOf: [
      object(
        {
          functionId: uuid,
          active: boolean,
          healthEventIds: { type: "array", items: uuid },
        },
        ["functionId", "active"],
      ),
      object(
        {
          role: { enum: ["ORGANIZER", "SECRETARY", "HEALTH"] },
          active: boolean,
          healthEventIds: { type: "array", items: uuid },
        },
        ["role", "active"],
      ),
    ],
  },
  Event: object(
    {
      typeName: string,
      name: string,
      description: string,
      imageUrl: { ...string, format: "uri", nullable: true },
      location: string,
      city: string,
      startsAt: { ...string, format: "date" },
      endsAt: { ...string, format: "date" },
    },
    [
      "typeName",
      "name",
      "description",
      "location",
      "city",
      "startsAt",
      "endsAt",
    ],
  ),
  EventStatus: object(
    { status: { enum: ["DRAFT", "PUBLISHED", "CANCELLED", "COMPLETED"] } },
    ["status"],
  ),
  Campaign: object(
    {
      kind: { enum: ["CAMPER", "VOLUNTEER"] },
      opensAt: { ...string, format: "date-time" },
      closesAt: { ...string, format: "date-time" },
      paused: boolean,
      capacity: { type: "integer", minimum: 1, nullable: true },
      allowWaitlist: boolean,
    },
    ["kind", "opensAt", "closesAt"],
  ),
  Question: object(
    {
      id: string,
      label: string,
      type: {
        enum: ["text", "number", "date", "boolean", "single", "multiple"],
      },
      required: boolean,
      options: { type: "array", items: string },
      hint: string,
      maxSelections: { type: "integer", minimum: 1, maximum: 30 },
      exclusiveOption: string,
      mustBeTrue: boolean,
    },
    ["id", "label", "type", "required"],
  ),
  ResponseCredential: object(
    {
      token: {
        type: "string",
        pattern: "^[A-Za-z0-9_-]{43}$",
        description: "Credencial pessoal recebida no fragmento do link.",
      },
    },
    ["token"],
  ),
  Form: object(
    {
      askCpf: boolean,
      askAddress: boolean,
      askShirt: boolean,
      terms: string,
      banner: {
        ...object(
          {
            url: { type: "string", format: "uri" },
            bucket: string,
            key: string,
            width: { type: "integer", maximum: 1600 },
            height: { type: "integer", maximum: 800 },
          },
          ["url", "bucket", "key", "width", "height"],
        ),
        nullable: true,
        description:
          "Gerado pelo upload; para reaproveitar, use o objeto de uma versão do mesmo evento. null remove da nova versão.",
      },
      volunteer: object(
        {
          template: { enum: ["VOLUNTEER_INTENTION_V1"] },
          description: string,
          requirements: string,
          training: string,
        },
        ["template", "requirements", "training"],
      ),
      camper: object(
        {
          template: { enum: ["CAMPER_REGISTRATION_V1"] },
          description: string,
          requirements: string,
          arrivalInstructions: string,
        },
        ["template", "requirements", "arrivalInstructions"],
      ),
      layout: object(
        {
          version: { enum: [1] },
          kind: { enum: ["CAMPER", "VOLUNTEER"] },
          steps: {
            type: "array",
            minItems: 5,
            maxItems: 5,
            items: object(
              {
                step: {
                  enum: ["identification", "photo", "about", "care", "review"],
                },
                fields: {
                  type: "array",
                  items: object({ key: string, hidden: boolean }, [
                    "key",
                    "hidden",
                  ]),
                },
              },
              ["step", "fields"],
            ),
          },
        },
        ["version", "kind", "steps"],
      ),
      questions: {
        type: "array",
        maxItems: 30,
        items: { $ref: "#/components/schemas/Question" },
      },
    },
    ["askCpf", "askAddress", "askShirt", "terms", "questions"],
  ),
  Payload: object(
    Object.fromEntries(
      [
        "name",
        "birthDate",
        "phone",
        "email",
        "cpf",
        "address",
        "shirt",
        "photoAssetId",
        "emergencyName",
        "emergencyPhone",
        "emergencyAlternativePhone",
        "emergencyRelationship",
        "guardianName",
        "guardianPhone",
        "guardianEmail",
        "guardianRelationship",
        "availability",
        "preferredTeamId",
      ]
        .map((key) => [key, string])
        .concat([
          ["guardianAuthorization", boolean],
          ["termsAccepted", boolean],
          ["imageAuthorized", boolean],
          ["answers", { type: "object" }],
        ]),
    ),
  ),
  Health: object({
    hasAllergies: boolean,
    allergies: string,
    hasMedication: boolean,
    medication: string,
    hasDiet: boolean,
    diet: string,
    hasCondition: boolean,
    condition: string,
    hasNeeds: boolean,
    needs: string,
  }),
  DraftUpdate: object(
    {
      payload: { $ref: "#/components/schemas/Payload" },
      health: { $ref: "#/components/schemas/Health" },
    },
    ["payload", "health"],
  ),
  Decision: object(
    {
      status: {
        enum: [
          "RECEIVED",
          "REVIEW",
          "APPROVED",
          "CONFIRMED",
          "WAITLIST",
          "REJECTED",
          "CANCELLED",
        ],
      },
      reason: { ...string, minLength: 3 },
    },
    ["status", "reason"],
  ),
  Team: object(
    {
      name: string,
      capacity: { type: "integer", minimum: 0, maximum: 100000 },
    },
    ["name", "capacity"],
  ),
  DepartmentCapacity: object(
    { capacity: { type: "integer", minimum: 0, maximum: 100000 } },
    ["capacity"],
  ),
  Assignment: object({ teamId: uuid }, ["teamId"]),
  ManualLink: object(
    {
      email: { ...string, format: "email" },
      reason: { ...string, minLength: 10 },
    },
    ["email", "reason"],
  ),
  Profile: object(
    {
      name: string,
      phone: string,
      birthDate: { ...string, format: "date" },
      city: string,
      photoAssetId: uuid,
    },
    ["name"],
  ),
  Error: object(
    {
      error: object(
        { code: string, message: string, fields: { type: "object" } },
        ["code", "message"],
      ),
    },
    ["error"],
  ),
};
const paths: Record<string, Record<string, unknown>> = {};
function jsonResponse(schema: string | undefined) {
  return schema
    ? {
        content: {
          "application/json": {
            schema: { $ref: `#/components/schemas/${schema}` },
          },
        },
      }
    : {};
}
for (const operation of operations) {
  const parameters = [
    ...Array.from(operation.path.matchAll(/\{([^}]+)\}/g), (match) => ({
      name: match[1],
      in: "path",
      required: true,
      schema: ["token", "reference"].includes(match[1]) ? string : uuid,
    })),
    ...(operation.query ?? []).map((name) => ({
      name,
      in: "query",
      ...(operation.requiredQuery?.includes(name) ? { required: true } : {}),
      schema: ["page", "pageSize"].includes(name)
        ? { type: "integer", minimum: 1 }
        : string,
    })),
  ];
  const security =
    operation.security === "both"
      ? [{ BearerAuth: [], DraftToken: [] }]
      : operation.security === "account"
        ? [{ BearerAuth: [] }]
        : operation.security === "draft"
          ? [{ DraftToken: [] }]
          : [];
  const requestBody = operation.body
    ? {
        required: true,
        content: {
          "application/json": {
            schema: { $ref: `#/components/schemas/${operation.body}` },
          },
          ...(operation.body === "Organization" ||
          operation.body === "OrganizationUpdate" ||
          operation.body === "Form"
            ? {
                "multipart/form-data": {
                  schema: object(
                    {
                      data: {
                        ...string,
                        description:
                          operation.body === "Form"
                            ? "JSON da configuração da ficha; o banner é opcional e enviado como arquivo separado."
                            : `JSON conforme ${operation.body}; não enviar URL do logotipo ao substituir por arquivo.`,
                      },
                      [operation.body === "Form" ? "banner" : "logo"]: {
                        type: "string",
                        format: "binary",
                        description:
                          "JPEG, PNG ou WebP estático, até 10 MB; opcional.",
                      },
                    },
                    ["data"],
                  ),
                },
              }
            : {}),
        },
      }
    : operation.multipart
      ? {
          required: true,
          content: {
            "multipart/form-data": {
              schema:
                operation.multipartSchema ??
                object(
                  operation.path.includes("/participant-imports/")
                    ? {
                        file: {
                          type: "string",
                          format: "binary",
                          description: "XLSX até 10 MB e 5.000 respostas.",
                        },
                        ...(operation.path.endsWith("/preview")
                          ? {
                              sheet: string,
                              mapping: {
                                ...string,
                                description:
                                  "JSON com índices de colunas começando em zero; name, birthDate e phone obrigatórios; city, sex e shirt podem ser null.",
                              },
                            }
                          : {}),
                      }
                    : operation.path.includes("event-setups")
                      ? {
                          data: {
                            ...string,
                            description: operation.path.endsWith("/details")
                              ? "JSON com apenas event. Não altera períodos, departamentos, fichas ou estado. Datas são preservadas quando há inscrições."
                              : "JSON com event, departments e campaigns (servos e campistas).",
                          },
                          artwork: { type: "string", format: "binary" },
                        }
                      : {
                          photo: { type: "string", format: "binary" },
                          crop: string,
                        },
                  operation.path.includes("/participant-imports/")
                    ? operation.path.endsWith("/preview")
                      ? ["file", "sheet", "mapping"]
                      : ["file"]
                    : operation.path.includes("event-setups")
                      ? ["data"]
                      : ["photo"],
                ),
            },
          },
        }
      : undefined;
  paths[operation.path] ??= {};
  paths[operation.path][operation.method] = {
    summary: operation.summary,
    parameters,
    security,
    ...(requestBody ? { requestBody } : {}),
    responses: {
      "200": {
        description: "Operação concluída",
        ...(operation.download
          ? {
              headers: {
                "Content-Disposition": {
                  schema: string,
                  description:
                    "Anexo com nome de arquivo apresentado na ficha.",
                },
                "Cache-Control": { schema: { ...string, enum: ["no-store"] } },
              },
              content: Object.fromEntries(
                operation.download.map((mime) => [
                  mime,
                  { schema: { ...string, format: "binary" } },
                ]),
              ),
            }
          : jsonResponse(operation.response)),
      },
      ...(operation.method === "post"
        ? {
            "201": {
              description: "Recurso criado",
              ...jsonResponse(operation.createdResponse),
            },
          }
        : {}),
      "401": { description: "Credencial inválida" },
      "403": { description: "Sem permissão" },
      "404": { description: "Recurso indisponível neste escopo" },
      "409": { description: "Conflito de estado ou capacidade" },
      "422": {
        description: "Dados inválidos",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/Error" },
          },
        },
      },
      ...Object.fromEntries(
        Object.entries(operation.errors ?? {}).map(([status, description]) => [
          status,
          { description, ...jsonResponse("Error") },
        ]),
      ),
    },
  };
}
export const openapi = {
  openapi: "3.0.3",
  info: {
    title: "FAC — API de eventos",
    version: "0.1.0",
    description:
      "Conta global, organizações isoladas e inscrições sem conta obrigatória. Contratos detalhados em docs/api.md.",
  },
  servers: [{ url: "/api/v1" }],
  paths,
  components: {
    securitySchemes: {
      BearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "Supabase JWT",
      },
      DraftToken: { type: "apiKey", in: "header", name: "X-Draft-Token" },
    },
    schemas,
  },
};
