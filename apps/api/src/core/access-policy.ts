import { Prisma, type Membership, type PrismaClient } from "@prisma/client";
import { assert, AppError } from "./errors.js";
import { organizationSlugs } from "./organization-addresses.js";
import { effectiveGrant } from "../modules/access-management/access-grant-eligibility.js";

export const scopedActions = [
  "event.read",
  "event.configure",
  "form.manage",
  "registration.read",
  "registration.decide",
  "registration.correct",
  "registration.contactEmail.edit",
  "registration.correctionHistory.read",
  "registration.paymentReceipts.read",
  "registration.paymentReceipts.upload",
  "registration.paymentReceipts.manage",
  "registration.assign",
  "team.manage",
  "notice.manage",
  "guardian.manage",
  "message.manage",
  "health.read",
  "organization.manage",
  "access.manage",
  "import.manage",
  "meeting.read",
  "meeting.manage",
] as const;
export type ScopedAction = (typeof scopedActions)[number];
export interface ScopedAccessOptions {
  enabled: boolean;
  restrictedDecisions?: boolean;
}
export type AccessDatabase = PrismaClient | Prisma.TransactionClient;
export interface EffectiveGrantInput {
  accountId: string | null;
  eventId: string;
  organizationId: string;
  role: string;
  status: string;
  departmentId: string | null;
  camperTeamId: string | null;
  campaignId?: string | null;
  sourceRegistrationId?: string | null;
  event: {
    id?: string;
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
  department?: { id?: string; eventId: string } | null;
  camperTeam?: {
    id?: string;
    campaignId: string;
    campaign: { eventId: string; kind: string };
  } | null;
}

/** A role never grants access merely because a matching registration exists. */
export function isEffectiveGrant(grant: EffectiveGrantInput): boolean {
  return effectiveGrant(grant);
}

export const effectiveGrantInclude = {
  event: {
    select: {
      id: true,
      organizationId: true,
      accessSettings: { select: { angelsDepartmentId: true } },
    },
  },
  sourceRegistration: {
    select: {
      accountId: true,
      teamId: true,
      status: true,
      campaign: { select: { eventId: true, kind: true } },
    },
  },
  department: { select: { id: true, eventId: true } },
  camperTeam: {
    select: {
      id: true,
      campaignId: true,
      campaign: { select: { eventId: true, kind: true } },
    },
  },
} satisfies Prisma.EventAccessGrantInclude;

export interface OrganizationAuthorization {
  actorId: string;
  organizationId: string;
  options: ScopedAccessOptions;
  membership: Membership | null;
  platformAdmin: boolean;
  organizer: boolean;
  generalEventIds: string[];
  departmentIds: string[];
  camperTeamIds: string[];
  departmentScopes: { id: string; eventId: string }[];
  camperTeamScopes: { id: string; eventId: string }[];
  healthEventIds: string[];
  grantEventIds: string[];
  visibleEventIds: string[] | null;
  fullRegistrationEventIds: string[] | null;
  boundEventId?: string;
}
export interface OrganizationAuthorizationSummary {
  roleLabel: string;
  scopedRole: string | null;
  permissions: ScopedAction[];
  eventPermissions: Record<string, ScopedAction[]>;
  visibleEventIds: string[] | null;
  departmentIds: string[];
  camperTeamIds: string[];
  canManageAccess: boolean;
}

const generalActions = new Set<ScopedAction>([
  "event.read",
  "registration.read",
  "registration.decide",
  "registration.correct",
  "registration.correctionHistory.read",
  "registration.assign",
  "team.manage",
  "notice.manage",
  "guardian.manage",
  "access.manage",
  "meeting.read",
  "meeting.manage",
]);
const unique = (values: string[]) => [...new Set(values)];

export async function scopedAccessReady(db: AccessDatabase): Promise<boolean> {
  const [row] = await db.$queryRaw<{ ready: boolean }[]>`
    SELECT to_regclass('organizacoes.concessoes_evento') IS NOT NULL
      AND to_regclass('acesso.historico_permissoes') IS NOT NULL
      AND to_regclass('organizacoes.configuracoes_acesso_evento') IS NOT NULL
      AND to_regclass('acesso.revisoes_permissoes_conta') IS NOT NULL AS ready`;
  return row?.ready === true;
}

export async function resolveOrganizationAuthorization(
  db: AccessDatabase,
  actorId: string,
  organizationId: string,
  options: ScopedAccessOptions,
): Promise<OrganizationAuthorization> {
  const organization = await db.organization.findUnique({
    where: { id: organizationId },
    select: { active: true },
  });
  assert(organization?.active, 404, "Paróquia indisponível.");
  const [actor, storedMembership] = await Promise.all([
    db.account.findUnique({
      where: { id: actorId },
      select: { platformAdmin: true },
    }),
    db.membership.findUnique({
      where: {
        organizationId_accountId: { organizationId, accountId: actorId },
      },
    }),
  ]);
  assert(actor, 401, "Entre na sua conta para continuar.");
  const membership = storedMembership?.active ? storedMembership : null;
  let grants: (EffectiveGrantInput & {
    departmentId: string | null;
    camperTeamId: string | null;
  })[] = [];
  if (options.enabled) {
    assert(
      await scopedAccessReady(db),
      503,
      "A estrutura de Gestão de acessos ainda não está disponível.",
      "SCOPED_ACCESS_NOT_READY",
    );
    grants = (
      await db.eventAccessGrant.findMany({
        where: { organizationId, accountId: actorId, status: "ACTIVE" },
        include: effectiveGrantInclude,
      })
    ).filter(isEffectiveGrant);
  }
  const platformAdmin = options.enabled && actor.platformAdmin;
  const organizer = membership?.role === "ORGANIZER";
  assert(
    platformAdmin || membership || grants.length,
    403,
    "Você não tem permissão para esta paróquia.",
  );
  const generalEventIds = unique(
    grants
      .filter((g) => g.role === "GENERAL_COORDINATOR")
      .map((g) => g.eventId),
  );
  const departmentScopes = grants
    .filter((g) => g.role === "DEPARTMENT_COORDINATOR" && g.departmentId)
    .map((g) => ({ id: g.departmentId!, eventId: g.eventId }));
  const camperTeamScopes = grants
    .filter((g) => g.role === "TEAM_COORDINATOR" && g.camperTeamId)
    .map((g) => ({ id: g.camperTeamId!, eventId: g.eventId }));
  const healthEventIds = unique(membership?.healthEventIds ?? []);
  const grantEventIds = unique(grants.map((g) => g.eventId));
  const wholeOrganization =
    platformAdmin || organizer || membership?.role === "SECRETARY";
  return {
    actorId,
    organizationId,
    options,
    membership,
    platformAdmin,
    organizer,
    generalEventIds,
    departmentScopes,
    camperTeamScopes,
    departmentIds: unique(departmentScopes.map((s) => s.id)),
    camperTeamIds: unique(camperTeamScopes.map((s) => s.id)),
    healthEventIds,
    grantEventIds,
    visibleEventIds: wholeOrganization
      ? null
      : unique([...grantEventIds, ...healthEventIds]),
    fullRegistrationEventIds: wholeOrganization ? null : generalEventIds,
  };
}

export function canAction(
  auth: OrganizationAuthorization,
  action: ScopedAction,
  eventId?: string,
): boolean {
  if (auth.platformAdmin || auth.organizer) return true;
  const secretary = auth.membership?.role === "SECRETARY";
  if (action === "meeting.read" || action === "meeting.manage")
    return eventId
      ? auth.grantEventIds.includes(eventId)
      : auth.grantEventIds.length > 0;
  if (action === "health.read")
    return Boolean(eventId && auth.healthEventIds.includes(eventId));
  if (action === "event.read")
    return (
      auth.visibleEventIds === null ||
      (eventId
        ? auth.visibleEventIds.includes(eventId)
        : auth.visibleEventIds.length > 0)
    );
  if (action === "registration.read")
    return (
      secretary ||
      (eventId
        ? auth.grantEventIds.includes(eventId)
        : auth.grantEventIds.length > 0)
    );
  if (action === "registration.contactEmail.edit")
    return eventId
      ? auth.generalEventIds.includes(eventId) ||
          auth.departmentScopes.some((scope) => scope.eventId === eventId)
      : auth.generalEventIds.length > 0 || auth.departmentScopes.length > 0;
  if (
    action === "registration.paymentReceipts.read" ||
    action === "registration.paymentReceipts.upload"
  )
    return eventId
      ? auth.grantEventIds.includes(eventId)
      : auth.grantEventIds.length > 0;
  if (
    action === "registration.decide" &&
    secretary &&
    !auth.options.restrictedDecisions
  )
    return true;
  if (action === "guardian.manage" && secretary) return true;
  if (!generalActions.has(action)) return false;
  if (eventId) return auth.generalEventIds.includes(eventId);
  return auth.generalEventIds.length > 0;
}

export function assertAction(
  auth: OrganizationAuthorization | undefined,
  action: ScopedAction,
  eventId?: string,
) {
  if (!auth) return;
  assert(
    canAction(auth, action, eventId),
    403,
    "Seu acesso não permite esta ação neste vínculo.",
    "SCOPED_ACCESS_DENIED",
  );
}
export function assertEventAccess(
  auth: OrganizationAuthorization | undefined,
  eventId: string,
) {
  if (!auth) return;
  assert(
    auth.visibleEventIds === null || auth.visibleEventIds.includes(eventId),
    404,
    "Evento não encontrado.",
  );
}

export function authorizationSummary(
  auth: OrganizationAuthorization,
): OrganizationAuthorizationSummary {
  // A legacy org-wide reader can also coordinate one event. That event grant
  // must not turn its write capabilities into organization-wide permissions.
  const organizationScope = {
    ...auth,
    generalEventIds: [],
    grantEventIds: [],
    departmentScopes: [],
    camperTeamScopes: [],
  };
  const permissions =
    auth.fullRegistrationEventIds === null
      ? scopedActions.filter(
          (action) =>
            canAction(organizationScope, action) &&
            !(
              action === "access.manage" &&
              !auth.platformAdmin &&
              !auth.organizer
            ),
        )
      : [];
  const eventPermissions: Record<string, ScopedAction[]> = {};
  for (const eventId of unique([...auth.grantEventIds, ...auth.healthEventIds]))
    eventPermissions[eventId] = scopedActions.filter((action) =>
      canAction(auth, action, eventId),
    );
  const scopedRole = auth.generalEventIds.length
    ? "GENERAL_COORDINATOR"
    : auth.departmentIds.length
      ? "DEPARTMENT_COORDINATOR"
      : auth.camperTeamIds.length
        ? "TEAM_COORDINATOR"
        : null;
  const roleLabel = auth.platformAdmin
    ? "Administrador"
    : auth.organizer
      ? "Organizador"
      : scopedRole === "GENERAL_COORDINATOR"
        ? "Coordenação geral"
        : scopedRole === "DEPARTMENT_COORDINATOR"
          ? "Coordenação de departamento"
          : scopedRole === "TEAM_COORDINATOR"
            ? "Coordenação de equipe"
            : auth.membership?.role === "HEALTH"
              ? "Saúde"
              : "Secretaria";
  return {
    roleLabel,
    scopedRole,
    permissions,
    eventPermissions,
    visibleEventIds: auth.visibleEventIds,
    departmentIds: auth.departmentIds,
    camperTeamIds: auth.camperTeamIds,
    canManageAccess: canAction(auth, "access.manage"),
  };
}

type ReadableRegistration = {
  accountId?: string | null;
  teamId?: string | null;
  camperTeamId?: string | null;
  campaign: {
    eventId?: string;
    kind?: string;
    event?: { id?: string; organizationId?: string };
  };
};
export function assertRegistrationAccess(
  auth: OrganizationAuthorization | undefined,
  registration: ReadableRegistration,
) {
  if (!auth) return;
  const eventId =
    registration.campaign.eventId ?? registration.campaign.event?.id;
  assert(eventId, 404, "Inscrição não encontrada.");
  if (registration.campaign.event?.organizationId)
    assert(
      registration.campaign.event.organizationId === auth.organizationId,
      404,
      "Inscrição não encontrada.",
    );
  const allowed =
    auth.fullRegistrationEventIds === null ||
    auth.fullRegistrationEventIds.includes(eventId) ||
    (registration.accountId === auth.actorId &&
      auth.grantEventIds.includes(eventId)) ||
    (registration.campaign.kind === "VOLUNTEER" &&
      auth.departmentScopes.some(
        (s) => s.id === registration.teamId && s.eventId === eventId,
      )) ||
    (registration.campaign.kind === "CAMPER" &&
      auth.camperTeamScopes.some(
        (s) => s.id === registration.camperTeamId && s.eventId === eventId,
      ));
  assert(allowed, 404, "Inscrição não encontrada.");
}

export function assertRegistrationContactEmailAccess(
  auth: OrganizationAuthorization | undefined,
  registration: ReadableRegistration,
) {
  if (!auth) return;
  assertRegistrationAccess(auth, registration);
  const eventId =
    registration.campaign.eventId ?? registration.campaign.event?.id;
  assert(eventId, 404, "Inscrição não encontrada.");
  assertAction(auth, "registration.contactEmail.edit", eventId);
  assert(
    auth.platformAdmin ||
      auth.organizer ||
      auth.generalEventIds.includes(eventId) ||
      (registration.campaign.kind === "VOLUNTEER" &&
        auth.departmentScopes.some(
          ({ id, eventId: scopedEvent }) =>
            id === registration.teamId && scopedEvent === eventId,
        )),
    403,
    "Seu acesso não permite editar o e-mail desta inscrição.",
    "SCOPED_ACCESS_DENIED",
  );
}

export function registrationWhere(
  auth: OrganizationAuthorization | undefined,
): Prisma.RegistrationWhereInput {
  if (!auth) return {};
  const organization = {
    campaign: { event: { organizationId: auth.organizationId } },
  };
  if (auth.fullRegistrationEventIds === null) return organization;
  const choices: Prisma.RegistrationWhereInput[] = [
    { campaign: { eventId: { in: auth.fullRegistrationEventIds } } },
    ...auth.departmentScopes.map((s) => ({
      teamId: s.id,
      campaign: { eventId: s.eventId, kind: "VOLUNTEER" as const },
    })),
    ...auth.camperTeamScopes.map((s) => ({
      camperTeamId: s.id,
      campaign: { eventId: s.eventId, kind: "CAMPER" as const },
    })),
    {
      accountId: auth.actorId,
      campaign: { eventId: { in: auth.grantEventIds } },
    },
  ];
  return { AND: [organization, { OR: choices }] };
}

export function registrationSql(
  auth: OrganizationAuthorization | undefined,
  alias = "r",
  campaignAlias = "c",
): Prisma.Sql {
  if (!auth || auth.fullRegistrationEventIds === null) return Prisma.sql`TRUE`;
  if (
    !/^[a-z][a-z0-9_]*$/i.test(alias) ||
    !/^[a-z][a-z0-9_]*$/i.test(campaignAlias)
  )
    throw new AppError(500, "Identificador SQL inválido.");
  const column = (name: string) => Prisma.raw(`${alias}.${name}`);
  const event = Prisma.raw(`${campaignAlias}.evento_id`);
  const campaignKind = Prisma.raw(`${campaignAlias}.publico`);
  const clauses: Prisma.Sql[] = [];
  if (auth.fullRegistrationEventIds.length)
    clauses.push(
      Prisma.sql`${event} IN (${Prisma.join(auth.fullRegistrationEventIds.map((id) => Prisma.sql`${id}::uuid`))})`,
    );
  for (const scope of auth.departmentScopes)
    clauses.push(
      Prisma.sql`(${column("equipe_id")}=${scope.id}::uuid AND ${event}=${scope.eventId}::uuid AND ${campaignKind}::text='SERVO')`,
    );
  for (const scope of auth.camperTeamScopes)
    clauses.push(
      Prisma.sql`(${column("equipe_campista_id")}=${scope.id}::uuid AND ${event}=${scope.eventId}::uuid AND ${campaignKind}::text='CAMPISTA')`,
    );
  if (auth.grantEventIds.length)
    clauses.push(
      Prisma.sql`(${column("conta_id")}=${auth.actorId}::uuid AND ${event} IN (${Prisma.join(auth.grantEventIds.map((id) => Prisma.sql`${id}::uuid`))}))`,
    );
  return clauses.length
    ? Prisma.sql`(${Prisma.join(clauses, " OR ")})`
    : Prisma.sql`FALSE`;
}

/** Permission changes and operational writes share this first lock and recheck. */
export async function reauthorize(
  tx: AccessDatabase,
  auth: OrganizationAuthorization,
  action: ScopedAction,
  eventId?: string,
) {
  await tx.$queryRaw`SELECT organizacao_id FROM organizacoes.organizacoes WHERE organizacao_id=${auth.organizationId}::uuid FOR UPDATE`;
  const fresh = await resolveOrganizationAuthorization(
    tx,
    auth.actorId,
    auth.organizationId,
    auth.options,
  );
  const targetEvent = eventId ?? auth.boundEventId;
  if (targetEvent) {
    assertEventAccess(fresh, targetEvent);
    fresh.boundEventId = targetEvent;
  }
  assertAction(fresh, action, targetEvent);
  return fresh;
}

export async function discoverOrganizationAuthorizations(
  db: AccessDatabase,
  actorId: string,
  options: ScopedAccessOptions,
) {
  if (!options.enabled) return [];
  assert(
    await scopedAccessReady(db),
    503,
    "A estrutura de Gestão de acessos ainda não está disponível.",
    "SCOPED_ACCESS_NOT_READY",
  );
  const [memberships, grants] = await Promise.all([
    db.membership.findMany({
      where: {
        accountId: actorId,
        active: true,
        organization: { active: true },
      },
      select: { organizationId: true },
    }),
    db.eventAccessGrant.findMany({
      where: {
        accountId: actorId,
        status: "ACTIVE",
        organization: { active: true },
      },
      include: effectiveGrantInclude,
    }),
  ]);
  const ids = unique([
    ...memberships.map((m) => m.organizationId),
    ...grants.filter(isEffectiveGrant).map((g) => g.organizationId),
  ]);
  const slugs = await organizationSlugs(db, ids);
  return Promise.all(
    ids.map(async (organizationId) => {
      const authorization = await resolveOrganizationAuthorization(
        db,
        actorId,
        organizationId,
        options,
      );
      const organization = await db.organization.findUniqueOrThrow({
        where: { id: organizationId },
      });
      return {
        organizationId,
        organization: {
          ...organization,
          slug: slugs.get(organizationId) ?? null,
        },
        membership: authorization.membership,
        authorization: authorizationSummary(authorization),
      };
    }),
  );
}
