export interface GrantEligibilityRecord {
  organizationId: string;
  eventId: string;
  accountId: string | null;
  sourceRegistrationId?: string | null;
  campaignId?: string | null;
  role: string;
  status?: string;
  departmentId: string | null;
  camperTeamId: string | null;
  event: {
    organizationId: string;
    angelsDepartmentId?: string | null;
    accessSettings?: { angelsDepartmentId: string | null } | null;
  };
  sourceRegistration: {
    accountId: string | null;
    teamId: string | null;
    status: string;
    campaign: { eventId: string; kind: string };
  } | null;
  department?: { eventId: string } | null;
  camperTeam?: {
    campaignId?: string;
    campaign: { eventId: string; kind?: string };
  } | null;
}

/** Pure eligibility used by both management and the request authorization policy. */
export function grantIneligibilityReason(
  grant: GrantEligibilityRecord,
  requireActiveAccount = true,
): string | null {
  if (grant.event.organizationId !== grant.organizationId)
    return "Evento de outra organização.";
  if (requireActiveAccount && (!grant.accountId || grant.status !== "ACTIVE"))
    return grant.status === "PENDING_ACCOUNT"
      ? "Aguardando conta vinculada e ativação explícita."
      : "Este vínculo não está ativo.";
  const source = grant.sourceRegistration;
  if (grant.sourceRegistrationId && !source)
    return "A inscrição de origem não está disponível.";
  if (source && source.campaign.eventId !== grant.eventId)
    return "A inscrição de origem pertence a outro evento.";
  if (source && grant.accountId && source.accountId !== grant.accountId)
    return "A conta não corresponde mais à inscrição de origem.";
  if (grant.role === "GENERAL_COORDINATOR")
    return grant.departmentId || grant.camperTeamId
      ? "A coordenação geral deve estar vinculada ao evento."
      : null;
  if (
    !source ||
    source.campaign.kind !== "VOLUNTEER" ||
    ["REJECTED", "CANCELLED"].includes(source.status) ||
    !source.teamId
  )
    return "A coordenação exige inscrição ativa de servo com departamento atribuído.";
  if (grant.role === "DEPARTMENT_COORDINATOR") {
    if (
      !grant.departmentId ||
      grant.camperTeamId ||
      grant.department?.eventId !== grant.eventId ||
      source.teamId !== grant.departmentId
    )
      return "O servo precisa pertencer ao departamento atribuído neste evento.";
    return null;
  }
  if (grant.role === "TEAM_COORDINATOR") {
    const angelsDepartmentId =
      grant.event.accessSettings?.angelsDepartmentId ??
      grant.event.angelsDepartmentId ??
      null;
    if (
      !grant.camperTeamId ||
      grant.departmentId ||
      grant.camperTeam?.campaign.eventId !== grant.eventId ||
      (grant.camperTeam?.campaign.kind !== undefined &&
        grant.camperTeam.campaign.kind !== "CAMPER") ||
      (grant.campaignId != null &&
        grant.camperTeam?.campaignId !== grant.campaignId) ||
      !angelsDepartmentId ||
      source.teamId !== angelsDepartmentId
    )
      return "O coordenador de equipe deve ser servo de ANJOS no mesmo evento.";
    return null;
  }
  return "Cargo de coordenação inválido.";
}

export function effectiveGrant(grant: GrantEligibilityRecord) {
  return grantIneligibilityReason(grant) === null;
}
