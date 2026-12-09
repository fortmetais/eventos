import type {
  AccessManagementResponse,
  DepartmentCoordinationSummary,
  CoordinationOptionsResponse,
  CoordinationCandidate,
  AccessSubjectResponse,
  CoordinationRole,
  GrantStatus,
  ManagedGrant,
  ManagedParticipant,
} from "../../../api/src/modules/access-management/access-management.types";

export type {
  AccessManagementResponse,
  DepartmentCoordinationSummary,
  CoordinationOptionsResponse,
  CoordinationCandidate,
  AccessSubjectResponse,
  CoordinationRole,
  GrantStatus,
  ManagedGrant,
  ManagedParticipant,
};

export const coordinationRoleLabels: Record<CoordinationRole, string> = {
  GENERAL_COORDINATOR: "Coordenação geral",
  DEPARTMENT_COORDINATOR: "Coordenação de departamento",
  TEAM_COORDINATOR: "Coordenação de equipe",
};
export const grantStatusLabels: Record<GrantStatus, string> = {
  PENDING_ACCOUNT: "Aguardando conta",
  ACTIVE: "Ativo",
  SUSPENDED: "Suspenso",
  REVOKED: "Revogado",
};
export type AccessSubject = { kind: "ACCOUNT" | "REGISTRATION"; id: string };
export interface AccessTreeNode {
  id: string;
  label: string;
  description?: string;
  icon:
    "platform" | "organization" | "event" | "department" | "team" | "person";
  subject?: AccessSubject;
  status?: GrantStatus;
  children?: AccessTreeNode[];
}

export function subjectKey(subject: AccessSubject) {
  return `${subject.kind}:${subject.id}`;
}
export function parseSubject(value: string | null): AccessSubject | null {
  const match = value?.match(/^(ACCOUNT|REGISTRATION):([^:]+)$/);
  return match
    ? { kind: match[1] as AccessSubject["kind"], id: match[2] }
    : null;
}
export function participantSubject(
  participant: ManagedParticipant,
): AccessSubject {
  return participant.accountId
    ? { kind: "ACCOUNT", id: participant.accountId }
    : { kind: "REGISTRATION", id: participant.id };
}
function participantNode(
  participant: ManagedParticipant,
  prefix: string,
): AccessTreeNode {
  return {
    id: `${prefix}:participant:${participant.id}`,
    label: participant.name,
    description: `${participant.kind === "VOLUNTEER" ? "Servo" : "Campista"} · ${participant.protocol}${participant.accountId ? "" : " · sem conta vinculada"}`,
    icon: "person",
    subject: participantSubject(participant),
  };
}
function grantNode(grant: ManagedGrant, prefix: string): AccessTreeNode {
  return {
    id: `${prefix}:grant:${grant.id}`,
    label: grant.name,
    description: coordinationRoleLabels[grant.role],
    icon: "person",
    subject: grant.accountId
      ? { kind: "ACCOUNT", id: grant.accountId }
      : grant.sourceRegistrationId
        ? { kind: "REGISTRATION", id: grant.sourceRegistrationId }
        : undefined,
    status: grant.effective
      ? grant.status
      : grant.status === "ACTIVE"
        ? "SUSPENDED"
        : grant.status,
  };
}

function personSearchKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
}

function populatedBranches(nodes: AccessTreeNode[]): AccessTreeNode[] {
  return nodes.flatMap((node) => {
    if (!node.children) return node.subject ? [node] : [];
    const children = populatedBranches(node.children);
    return children.length ? [{ ...node, children }] : [];
  });
}

/** Branch membership never creates privileges; all permissions come from the API.
 * The participant page is already filtered by the server (including e-mail or
 * protocol fields omitted from this DTO); the other person collections are not. */
export function accessTree(
  data: AccessManagementResponse,
  query = "",
): AccessTreeNode[] {
  const needle = personSearchKey(query);
  const matchesPerson = (person: { name: string; email?: string | null }) =>
    !needle ||
    personSearchKey(`${person.name} ${person.email ?? ""}`).includes(needle);
  const grants = data.grants.filter(matchesPerson);
  const roots: AccessTreeNode[] = [];
  if (data.capabilities.canManagePlatform) {
    roots.push({
      id: "platform-administrators",
      label: "Administração",
      icon: "platform",
      children: data.administrators.filter(matchesPerson).map((account) => ({
        id: `administrator:${account.id}`,
        label: account.name,
        description: "Administrador da plataforma",
        icon: "person",
        subject: { kind: "ACCOUNT", id: account.id },
      })),
    });
  }
  for (const organization of data.organizations) {
    const children: AccessTreeNode[] = [];
    const members = data.members.filter(
      (member) =>
        member.organizationId === organization.id && matchesPerson(member),
    );
    if (members.length)
      children.push({
        id: `organization-members:${organization.id}`,
        label: "Responsáveis da organização",
        icon: "person",
        children: members.map((member) => ({
          id: `member:${member.id}`,
          label: member.name,
          description: `${member.functionName ?? { ORGANIZER: "Organizador", SECRETARY: "Secretaria", HEALTH: "Saúde" }[member.role]}${member.active ? "" : " · perfil inativo"}`,
          icon: "person",
          subject: { kind: "ACCOUNT", id: member.accountId },
        })),
      });
    for (const event of data.events.filter(
      (item) => item.organizationId === organization.id,
    )) {
      const eventGrants = grants.filter((grant) => grant.eventId === event.id);
      const participants = data.participants.filter(
        (participant) => participant.eventId === event.id,
      );
      const eventChildren: AccessTreeNode[] = eventGrants
        .filter((grant) => grant.role === "GENERAL_COORDINATOR")
        .map((grant) => grantNode(grant, event.id));
      const departments = data.departments
        .filter((department) => department.eventId === event.id)
        .map((department): AccessTreeNode => ({
          id: `department:${department.id}`,
          label: department.name,
          icon: "department",
          children: [
            ...eventGrants
              .filter((grant) => grant.departmentId === department.id)
              .map((grant) => grantNode(grant, department.id)),
            ...participants
              .filter(
                (participant) =>
                  participant.kind === "VOLUNTEER" &&
                  participant.departmentId === department.id,
              )
              .map((participant) =>
                participantNode(participant, department.id),
              ),
          ],
        }));
      if (departments.length)
        eventChildren.push({
          id: `departments:${event.id}`,
          label: "Departamentos · Servos",
          icon: "department",
          children: departments,
        });
      const teams = data.camperTeams
        .filter((team) => team.eventId === event.id)
        .map((team): AccessTreeNode => ({
          id: `camper-team:${team.id}`,
          label: team.name,
          icon: "team",
          children: [
            ...eventGrants
              .filter((grant) => grant.camperTeamId === team.id)
              .map((grant) => grantNode(grant, team.id)),
            ...participants
              .filter(
                (participant) =>
                  participant.kind === "CAMPER" &&
                  participant.camperTeamId === team.id,
              )
              .map((participant) => participantNode(participant, team.id)),
          ],
        }));
      if (teams.length)
        eventChildren.push({
          id: `camper-teams:${event.id}`,
          label: "Equipes · Campistas",
          icon: "team",
          children: teams,
        });
      const unassigned = participants.filter((participant) =>
        participant.kind === "VOLUNTEER"
          ? !participant.departmentId
          : !participant.camperTeamId,
      );
      if (unassigned.length)
        eventChildren.push({
          id: `unassigned:${event.id}`,
          label: "Sem departamento ou equipe",
          icon: "person",
          children: unassigned.map((participant) =>
            participantNode(participant, event.id),
          ),
        });
      children.push({
        id: `event:${event.id}`,
        label: event.name,
        icon: "event",
        children: eventChildren,
      });
    }
    roots.push({
      id: `organization:${organization.id}`,
      label: organization.name,
      icon: "organization",
      description: organization.active ? undefined : "Organização inativa",
      children,
    });
  }
  return needle ? populatedBranches(roots) : roots;
}

export function accessBranches(nodes: AccessTreeNode[]): string[] {
  return nodes.flatMap((node) =>
    node.children?.length ? [node.id, ...accessBranches(node.children)] : [],
  );
}
