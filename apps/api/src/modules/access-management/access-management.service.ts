import {
  Prisma,
  type PrismaClient,
  type EventAccessGrant,
} from "@prisma/client";
import { assert } from "../../core/errors.js";
import { organizationSlugs } from "../../core/organization-addresses.js";
import {
  effectiveGrantInclude,
  canAction,
  resolveOrganizationAuthorization,
  scopedAccessReady,
  type AccessDatabase,
  type ScopedAction,
  type OrganizationAuthorization,
} from "../../core/access-policy.js";
import { verifyAccountEmail } from "../../core/supabase.js";
import { accountSecurityReady } from "../../core/account-security-state.js";
import { hasAcceptedRegistrationAccountInvitation } from "../registrations/registration-account-invitation-audit.js";
import {
  grantIneligibilityReason,
  effectiveGrant,
} from "./access-grant-eligibility.js";
import {
  accessQuerySchema,
  accessSettingsSchema,
  createGrantSchema,
  platformAccessSchema,
  revisionSchema,
  updateGrantSchema,
  departmentCoordinationSchema,
  coordinationOptionsSchema,
} from "./access-management.validation.js";
import type {
  AccessManagementResponse,
  AccessSubjectResponse,
  CoordinationRole,
  GrantStatus,
  ManagedGrant,
  AccessManagerKind,
  DepartmentCoordinationSummary,
  CoordinationOptionsResponse,
} from "./access-management.types.js";
import { coordinationCandidatesPage } from "./coordination-candidates.js";

export interface AccessManagementOptions {
  enabled: boolean;
  restrictedDecisions?: boolean;
  verifyAccount?: (accountId: string) => Promise<boolean>;
}
export interface DepartmentCoordinationRegistration {
  id: string;
  accountId: string | null;
  teamId: string | null;
  status: string;
  campaign: {
    eventId: string;
    kind: string;
    event?: { organizationId?: string };
  };
}
const unique = (values: string[]) => [...new Set(values)];
function requestedAccessEventId(
  events: readonly { id: string; slug?: string | null }[],
  query: { eventId?: string; eventReference?: string },
) {
  const reference = query.eventId ?? query.eventReference;
  if (!reference) return undefined;
  const event = events.find(
    (value) =>
      value.id === reference ||
      (query.eventReference !== undefined && value.slug === reference),
  );
  assert(event, 404, "Evento não encontrado.");
  return event.id;
}
function accountName(
  value: { email: string; profile: Prisma.JsonValue },
  fallback = value.email,
) {
  const profile = value.profile;
  return profile &&
    typeof profile === "object" &&
    !Array.isArray(profile) &&
    typeof profile.name === "string" &&
    profile.name.trim()
    ? profile.name.trim()
    : fallback;
}
const grantInclude = {
  ...effectiveGrantInclude,
  account: { select: { id: true, email: true, profile: true } },
  sourceRegistration: {
    select: {
      id: true,
      accountId: true,
      teamId: true,
      status: true,
      person: { select: { name: true } },
      campaign: { select: { eventId: true, kind: true } },
    },
  },
  event: {
    select: {
      id: true,
      organizationId: true,
      name: true,
      accessSettings: { select: { angelsDepartmentId: true } },
    },
  },
  department: { select: { id: true, eventId: true, name: true } },
  camperTeam: {
    select: {
      id: true,
      campaignId: true,
      name: true,
      campaign: { select: { eventId: true, kind: true } },
    },
  },
} satisfies Prisma.EventAccessGrantInclude;
type GrantRecord = Prisma.EventAccessGrantGetPayload<{
  include: typeof grantInclude;
}>;
function coordinationChecked(grant: GrantRecord) {
  return (
    (grant.status === "ACTIVE" || grant.status === "PENDING_ACCOUNT") &&
    grantIneligibilityReason(grant, grant.status === "ACTIVE") === null
  );
}
function coordinationCandidates(
  grants: GrantRecord[],
  registration: DepartmentCoordinationRegistration,
) {
  return grants
    .filter(
      (grant) =>
        grant.role === "DEPARTMENT_COORDINATOR" &&
        grant.eventId === registration.campaign.eventId &&
        grant.departmentId === registration.teamId &&
        (grant.sourceRegistrationId === registration.id ||
          (registration.accountId !== null &&
            (grant.accountId === registration.accountId ||
              grant.sourceRegistration?.accountId === registration.accountId))),
    )
    .sort(
      (a, b) =>
        Number(coordinationChecked(b)) - Number(coordinationChecked(a)) ||
        Number(b.status === "ACTIVE") - Number(a.status === "ACTIVE") ||
        b.updatedAt.getTime() - a.updatedAt.getTime() ||
        a.id.localeCompare(b.id),
    );
}
function coordinationSummary(
  registration: DepartmentCoordinationRegistration,
  grants: GrantRecord[],
  authorization?: OrganizationAuthorization,
): DepartmentCoordinationSummary {
  const current = coordinationCandidates(grants, registration)[0];
  return {
    ready: true,
    canManage: Boolean(
      authorization &&
      canAction(authorization, "access.manage", registration.campaign.eventId),
    ),
    checked: Boolean(current && coordinationChecked(current)),
    status: current ? (current.status as GrantStatus) : null,
    grantId: current?.id ?? null,
    revision: current?.revision ?? null,
    departmentId: registration.teamId,
  };
}
function grantSnapshot(value: EventAccessGrant) {
  return {
    id: value.id,
    organizationId: value.organizationId,
    eventId: value.eventId,
    accountId: value.accountId,
    sourceRegistrationId: value.sourceRegistrationId,
    role: value.role,
    status: value.status,
    departmentId: value.departmentId,
    camperTeamId: value.camperTeamId,
    revision: value.revision,
  };
}
export async function writeAccessAudit(
  db: AccessDatabase,
  value: {
    organizationId?: string | null;
    eventId?: string | null;
    grantId?: string | null;
    actorId?: string | null;
    targetAccountId?: string | null;
    sourceRegistrationId?: string | null;
    action: string;
    origin?: "USER" | "SYSTEM";
    before?: Prisma.InputJsonValue;
    after?: Prisma.InputJsonValue;
  },
) {
  return db.accessAudit.create({ data: value });
}

export class AccessManagementService {
  constructor(
    private db: PrismaClient,
    private options: AccessManagementOptions,
  ) {}
  private async ready(db: AccessDatabase = this.db) {
    assert(
      this.options.enabled,
      503,
      "A Gestão de acessos ainda não está habilitada.",
      "SCOPED_ACCESS_DISABLED",
    );
    assert(
      await scopedAccessReady(db),
      503,
      "Aplique a atualização de Gestão de acessos antes de habilitar esta página.",
      "SCOPED_ACCESS_NOT_READY",
    );
  }
  private async verifyAccount(
    accountId: string,
    registrationProof?: () => Promise<boolean>,
  ) {
    const verifier = this.options.verifyAccount ?? verifyAccountEmail;
    assert(
      (await verifier(accountId)) || (await registrationProof?.()),
      422,
      "A conta precisa existir e possuir e-mail verificado antes da ativação.",
      "ACCESS_ACCOUNT_NOT_VERIFIED",
    );
  }
  private async manager(actorId: string) {
    await this.ready();
    const actor = await this.db.account.findUnique({ where: { id: actorId } });
    assert(actor, 401, "Entre na sua conta para continuar.");
    const [memberships, grants] = await Promise.all([
      this.db.membership.findMany({
        where: {
          accountId: actorId,
          active: true,
          role: "ORGANIZER",
          organization: { active: true },
        },
        select: { organizationId: true },
      }),
      this.db.eventAccessGrant.findMany({
        where: {
          accountId: actorId,
          status: "ACTIVE",
          role: "GENERAL_COORDINATOR",
          organization: { active: true },
        },
        include: grantInclude,
      }),
    ]);
    const effective = grants.filter(effectiveGrant);
    const organizerIds = unique(
      memberships.map((value) => value.organizationId),
    );
    const eventIds = unique(effective.map((value) => value.eventId));
    const organizationIds = unique([
      ...organizerIds,
      ...effective.map((value) => value.organizationId),
    ]);
    assert(
      actor.platformAdmin || organizationIds.length,
      403,
      "A gestão de acessos é restrita à Administração, Organizadores e Coordenação Geral.",
    );
    const kind: AccessManagerKind = actor.platformAdmin
      ? "ADMIN"
      : organizerIds.length
        ? "ORGANIZER"
        : "GENERAL_COORDINATOR";
    return { actor, organizerIds, eventIds, organizationIds, kind };
  }
  async managementCapabilities(actorId: string) {
    if (!this.options.enabled)
      return {
        available: false,
        canManage: false,
        managerKind: null,
        organizationIds: [],
        eventIds: [],
      };
    await this.ready();
    try {
      const manager = await this.manager(actorId);
      return {
        available: true,
        canManage: true,
        managerKind: manager.kind,
        organizationIds: manager.organizationIds,
        eventIds: manager.eventIds,
      };
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "status" in error &&
        error.status === 403
      )
        return {
          available: true,
          canManage: false,
          managerKind: null,
          organizationIds: [],
          eventIds: [],
        };
      throw error;
    }
  }
  private async lockScope(
    db: Prisma.TransactionClient,
    actorId: string,
    organizationId: string,
    eventId: string,
  ) {
    await db.$queryRaw`SELECT organizacao_id FROM organizacoes.organizacoes WHERE organizacao_id=${organizationId}::uuid FOR UPDATE`;
    const context = await resolveOrganizationAuthorization(
      db,
      actorId,
      organizationId,
      { enabled: true, restrictedDecisions: this.options.restrictedDecisions },
    );
    const event = await db.event.findFirst({
      where: { id: eventId, organizationId },
    });
    assert(event, 404, "Evento não encontrado.");
    assert(
      context.platformAdmin ||
        context.organizer ||
        context.generalEventIds.includes(eventId),
      403,
      "Você não pode gerenciar acessos deste evento.",
    );
    await db.$queryRaw`SELECT evento_id FROM eventos.eventos WHERE evento_id=${eventId}::uuid FOR UPDATE`;
    return { context, event };
  }
  private assertRole(
    manager: { platformAdmin: boolean; organizer: boolean },
    role: string,
  ) {
    assert(
      role !== "GENERAL_COORDINATOR" ||
        manager.platformAdmin ||
        manager.organizer,
      403,
      "Somente Administração e Organizadores podem atribuir Coordenação Geral.",
    );
  }
  private async recordsForInput(
    db: Prisma.TransactionClient,
    actorId: string,
    organizationId: string,
    eventId: string,
    input: {
      role: string;
      accountId?: string | null;
      sourceRegistrationId?: string | null;
      departmentId?: string | null;
      camperTeamId?: string | null;
      status: string;
    },
  ) {
    if (input.sourceRegistrationId)
      await db.$queryRaw`SELECT r.inscricao_id FROM inscricoes.inscricoes r
      JOIN eventos.campanhas c ON c.campanha_id=r.campanha_id JOIN eventos.eventos e ON e.evento_id=c.evento_id
      WHERE r.inscricao_id=${input.sourceRegistrationId}::uuid AND e.evento_id=${eventId}::uuid
        AND e.organizacao_id=${organizationId}::uuid FOR UPDATE OF r`;
    const source = input.sourceRegistrationId
      ? await db.registration.findFirst({
          where: {
            id: input.sourceRegistrationId,
            campaign: { eventId, event: { organizationId } },
          },
          include: { campaign: true },
        })
      : null;
    assert(
      !input.sourceRegistrationId || source,
      404,
      "Inscrição de origem não encontrada neste evento.",
    );
    const accountId =
      input.status === "PENDING_ACCOUNT"
        ? null
        : (input.accountId ?? source?.accountId ?? null);
    if (input.status === "ACTIVE") {
      assert(
        accountId,
        422,
        "Vincule a inscrição a uma conta verificada antes de ativar o cargo.",
        "ACCESS_ACCOUNT_REQUIRED",
      );
      assert(
        await db.account.findUnique({
          where: { id: accountId },
          select: { id: true },
        }),
        422,
        "Conta não encontrada.",
      );
      await this.verifyAccount(
        accountId,
        source?.accountId === accountId
          ? () =>
              hasAcceptedRegistrationAccountInvitation(
                db,
                organizationId,
                source.id,
                accountId,
              )
          : undefined,
      );
    }
    const event = await db.event.findFirstOrThrow({
      where: { id: eventId, organizationId },
      include: { accessSettings: true },
    });
    const department = input.departmentId
      ? await db.team.findFirst({ where: { id: input.departmentId, eventId } })
      : null;
    const camperTeam = input.camperTeamId
      ? await db.camperTeam.findFirst({
          where: {
            id: input.camperTeamId,
            campaign: { eventId, kind: "CAMPER" },
          },
          include: { campaign: true },
        })
      : null;
    assert(
      !input.departmentId || department,
      404,
      "Departamento não encontrado neste evento.",
    );
    assert(
      !input.camperTeamId || camperTeam,
      404,
      "Equipe não encontrada neste evento.",
    );
    const issue = grantIneligibilityReason(
      {
        organizationId,
        eventId,
        accountId,
        role: input.role,
        status: input.status,
        sourceRegistrationId: source?.id,
        departmentId: department?.id ?? null,
        camperTeamId: camperTeam?.id ?? null,
        sourceRegistration: source,
        event,
        department,
        camperTeam,
      },
      false,
    );
    assert(
      !issue,
      422,
      issue ?? "Origem de coordenação inválida.",
      "ACCESS_SOURCE_INELIGIBLE",
    );
    assert(
      accountId || source,
      422,
      "Selecione uma conta ou inscrição de origem.",
    );
    if (input.role === "GENERAL_COORDINATOR" && accountId && !source) {
      const actor = await db.account.findUnique({
        where: { id: actorId },
        select: { platformAdmin: true },
      });
      const eligible =
        actor?.platformAdmin ||
        (await db.membership.findFirst({
          where: { organizationId, accountId },
          select: { id: true },
        })) ||
        (await db.registration.findFirst({
          where: { accountId, campaign: { eventId } },
          select: { id: true },
        }));
      assert(
        eligible,
        422,
        "Selecione uma conta vinculada à paróquia ou uma inscrição deste evento.",
      );
    }
    return {
      accountId,
      sourceRegistrationId: source?.id ?? null,
      departmentId: department?.id ?? null,
      camperTeamId: camperTeam?.id ?? null,
      subjectKey: accountId
        ? `account:${accountId}`
        : `registration:${source!.id}`,
      scopeKey:
        input.role === "GENERAL_COORDINATOR"
          ? `GENERAL:${eventId}`
          : input.role === "DEPARTMENT_COORDINATOR"
            ? `DEPARTMENT:${department!.id}`
            : `TEAM:${camperTeam!.id}`,
    };
  }
  private managedGrant(value: GrantRecord, canEdit: boolean): ManagedGrant {
    const issue = grantIneligibilityReason(value);
    return {
      id: value.id,
      organizationId: value.organizationId,
      eventId: value.eventId,
      accountId: value.accountId,
      sourceRegistrationId: value.sourceRegistrationId,
      role: value.role as CoordinationRole,
      status: value.status as GrantStatus,
      effective: !issue,
      ineligibilityReason: issue,
      departmentId: value.departmentId,
      camperTeamId: value.camperTeamId,
      revision: value.revision,
      name:
        value.sourceRegistration?.person.name ??
        (value.account ? accountName(value.account) : "Conta pendente"),
      email: value.account?.email ?? null,
      canEdit,
    };
  }
  private async coordinationGrants(
    db: AccessDatabase,
    organizationId: string,
    registrations: DepartmentCoordinationRegistration[],
  ) {
    const withDepartment = registrations.filter((value) => value.teamId);
    if (!withDepartment.length) return [];
    const accountIds = unique(
      withDepartment.flatMap((value) =>
        value.accountId ? [value.accountId] : [],
      ),
    );
    return db.eventAccessGrant.findMany({
      where: {
        organizationId,
        role: "DEPARTMENT_COORDINATOR",
        eventId: {
          in: unique(withDepartment.map((value) => value.campaign.eventId)),
        },
        departmentId: {
          in: unique(withDepartment.map((value) => value.teamId!)),
        },
        OR: [
          {
            sourceRegistrationId: {
              in: withDepartment.map((value) => value.id),
            },
          },
          ...(accountIds.length
            ? [
                { accountId: { in: accountIds } },
                { sourceRegistration: { accountId: { in: accountIds } } },
              ]
            : []),
        ],
      },
      include: grantInclude,
    });
  }
  /** One batch per page. Never exposes personal links, answers or other roles. */
  async departmentCoordinationSummaries(
    organizationId: string,
    registrations: DepartmentCoordinationRegistration[],
    authorization?: OrganizationAuthorization,
  ): Promise<Map<string, DepartmentCoordinationSummary>> {
    const result = new Map<string, DepartmentCoordinationSummary>();
    const volunteers = registrations.filter(
      (value) => value.campaign.kind === "VOLUNTEER",
    );
    if (!this.options.enabled || !volunteers.length) return result;
    await this.ready();
    const grants = await this.coordinationGrants(
      this.db,
      organizationId,
      volunteers,
    );
    for (const registration of volunteers)
      result.set(
        registration.id,
        coordinationSummary(registration, grants, authorization),
      );
    return result;
  }
  /** The checkbox changes only this department coordination, within one transaction. */
  async setDepartmentCoordination(
    actorId: string,
    organizationId: string,
    registrationId: string,
    input: unknown,
  ): Promise<DepartmentCoordinationSummary> {
    await this.ready();
    const data = departmentCoordinationSchema.parse(input);
    return this.db.$transaction(
      async (tx) => {
        // Same lock order as all access/registration writes. Resolve again after lock.
        await tx.$queryRaw`SELECT organizacao_id FROM organizacoes.organizacoes WHERE organizacao_id=${organizationId}::uuid FOR UPDATE`;
        const authorization = await resolveOrganizationAuthorization(
          tx,
          actorId,
          organizationId,
          {
            enabled: true,
            restrictedDecisions: this.options.restrictedDecisions,
          },
        );
        const source = await tx.registration.findFirst({
          where: {
            id: registrationId,
            campaign: { event: { organizationId } },
          },
          include: { campaign: true },
        });
        assert(source, 404, "Inscrição não encontrada.");
        const eventId = source.campaign.eventId;
        assert(
          canAction(authorization, "access.manage", eventId),
          403,
          "Você não pode gerenciar acessos deste evento.",
          "SCOPED_ACCESS_DENIED",
        );
        await tx.$queryRaw`SELECT evento_id FROM eventos.eventos WHERE evento_id=${eventId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT inscricao_id FROM inscricoes.inscricoes WHERE inscricao_id=${registrationId}::uuid FOR UPDATE`;
        const registration = await tx.registration.findFirst({
          where: {
            id: registrationId,
            campaign: { eventId, event: { organizationId } },
          },
          include: { campaign: true },
        });
        assert(
          registration,
          409,
          "A inscrição mudou. Atualize a listagem antes de continuar.",
          "ACCESS_REVISION_CONFLICT",
        );
        assert(
          registration.campaign.kind === "VOLUNTEER",
          422,
          "Somente inscrições de servos podem receber coordenação de departamento.",
          "ACCESS_VOLUNTEER_REQUIRED",
        );
        assert(
          registration.teamId === data.departmentId,
          409,
          "O departamento foi alterado. Atualize a listagem antes de definir a coordenação.",
          "ACCESS_DEPARTMENT_CHANGED",
        );
        assert(
          registration.teamId,
          422,
          "Selecione o departamento do servo antes de atribuir a coordenação.",
          "ACCESS_DEPARTMENT_REQUIRED",
        );
        const grants = await this.coordinationGrants(tx, organizationId, [
          registration,
        ]);
        const currentSummary = coordinationSummary(
          registration,
          grants,
          authorization,
        );
        assert(
          currentSummary.grantId === data.grantId &&
            currentSummary.revision === data.revision,
          409,
          "A coordenação foi alterada por outra pessoa. Atualize a listagem antes de salvar.",
          "ACCESS_REVISION_CONFLICT",
        );
        const candidates = coordinationCandidates(grants, registration);
        if (!data.enabled) {
          for (const current of candidates.filter(
            (value) => value.status !== "REVOKED",
          )) {
            const value = await tx.eventAccessGrant.update({
              where: { id: current.id },
              data: {
                status: "REVOKED",
                revision: { increment: 1 },
                revokedAt: new Date(),
                updatedBy: actorId,
              },
              include: grantInclude,
            });
            await writeAccessAudit(tx, {
              organizationId,
              eventId,
              grantId: value.id,
              actorId,
              targetAccountId: value.accountId,
              sourceRegistrationId: value.sourceRegistrationId,
              action: "GRANT_REVOKED",
              before: grantSnapshot(current),
              after: grantSnapshot(value),
            });
          }
        } else if (!currentSummary.checked) {
          const status = registration.accountId ? "ACTIVE" : "PENDING_ACCOUNT";
          const records = await this.recordsForInput(
            tx,
            actorId,
            organizationId,
            eventId,
            {
              role: "DEPARTMENT_COORDINATOR",
              status,
              accountId: registration.accountId,
              sourceRegistrationId: registration.id,
              departmentId: registration.teamId,
            },
          );
          const current =
            candidates.find(
              (value) => value.subjectKey === records.subjectKey,
            ) ?? candidates[0];
          const value = current
            ? await tx.eventAccessGrant.update({
                where: { id: current.id },
                data: {
                  ...records,
                  status,
                  revision: { increment: 1 },
                  revokedAt: null,
                  updatedBy: actorId,
                },
                include: grantInclude,
              })
            : await tx.eventAccessGrant.create({
                data: {
                  ...records,
                  organizationId,
                  eventId,
                  role: "DEPARTMENT_COORDINATOR",
                  status,
                  createdBy: actorId,
                  updatedBy: actorId,
                },
                include: grantInclude,
              });
          await writeAccessAudit(tx, {
            organizationId,
            eventId,
            grantId: value.id,
            actorId,
            targetAccountId: value.accountId,
            sourceRegistrationId: value.sourceRegistrationId,
            action: current
              ? status === "ACTIVE"
                ? "GRANT_ACTIVATED"
                : "GRANT_UPDATED"
              : "GRANT_CREATED",
            ...(current ? { before: grantSnapshot(current) } : {}),
            after: grantSnapshot(value),
          });
        }
        const freshGrants = await this.coordinationGrants(tx, organizationId, [
          registration,
        ]);
        return coordinationSummary(registration, freshGrants, authorization);
      },
      { timeout: 20000 },
    );
  }
  async read(
    actorId: string,
    input: unknown,
  ): Promise<AccessManagementResponse> {
    const query = accessQuerySchema.parse(input);
    const manager = await this.manager(actorId);
    const organizations = await this.db.organization.findMany({
      where: manager.actor.platformAdmin
        ? {}
        : { id: { in: manager.organizationIds }, active: true },
      select: { id: true, name: true, active: true },
      orderBy: { name: "asc" },
    });
    const slugs = await organizationSlugs(
      this.db,
      organizations.map(({ id }) => id),
    );
    if (query.organizationId)
      assert(
        organizations.some((value) => value.id === query.organizationId),
        404,
        "Paróquia não encontrada.",
      );
    const organizationId =
      query.organizationId ??
      (organizations.length === 1 ? organizations[0].id : undefined);
    const canManageOrganization = Boolean(
      organizationId &&
      (manager.actor.platformAdmin ||
        manager.organizerIds.includes(organizationId)),
    );
    const events = organizationId
      ? await this.db.event.findMany({
          where: {
            organizationId,
            ...(canManageOrganization ? {} : { id: { in: manager.eventIds } }),
          },
          select: {
            id: true,
            organizationId: true,
            name: true,
            slug: true,
            status: true,
            accessSettings: {
              select: { angelsDepartmentId: true, revision: true },
            },
          },
          orderBy: [{ startsAt: "desc" }, { id: "asc" }],
        })
      : [];
    const eventId =
      requestedAccessEventId(events, query) ??
      (events.length === 1 ? events[0].id : undefined);
    const visibleEvents = eventId ? [eventId] : events.map((value) => value.id);
    const loadParticipants =
      query.includeRegistrations && visibleEvents.length > 0;
    const whereParticipants: Prisma.RegistrationWhereInput = {
      campaign: { eventId: { in: visibleEvents } },
      ...(query.q
        ? {
            OR: [
              { person: { name: { contains: query.q, mode: "insensitive" } } },
              {
                account: { email: { contains: query.q, mode: "insensitive" } },
              },
              { protocol: { contains: query.q, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [
      members,
      grants,
      departments,
      camperTeams,
      participants,
      total,
      administrators,
    ] = await Promise.all([
      organizationId && canManageOrganization
        ? this.db.membership.findMany({
            where: { organizationId },
            include: { account: true, function: true },
            orderBy: { account: { email: "asc" } },
          })
        : [],
      organizationId
        ? this.db.eventAccessGrant.findMany({
            where: { organizationId, eventId: { in: visibleEvents } },
            include: grantInclude,
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          })
        : [],
      this.db.team.findMany({
        where: { eventId: { in: visibleEvents } },
        select: { id: true, eventId: true, name: true, capacity: true },
        orderBy: { name: "asc" },
      }),
      this.db.camperTeam.findMany({
        where: { campaign: { eventId: { in: visibleEvents }, kind: "CAMPER" } },
        include: { campaign: { select: { eventId: true } } },
        orderBy: { name: "asc" },
      }),
      loadParticipants
        ? this.db.registration.findMany({
            where: whereParticipants,
            skip: (query.page - 1) * query.pageSize,
            take: query.pageSize,
            select: {
              id: true,
              protocol: true,
              accountId: true,
              status: true,
              teamId: true,
              camperTeamId: true,
              person: { select: { name: true } },
              campaign: { select: { id: true, eventId: true, kind: true } },
            },
            orderBy: [{ person: { name: "asc" } }, { id: "asc" }],
          })
        : [],
      loadParticipants
        ? this.db.registration.count({ where: whereParticipants })
        : 0,
      manager.actor.platformAdmin
        ? this.db.account.findMany({
            where: { platformAdmin: true },
            select: {
              id: true,
              email: true,
              profile: true,
              platformAdmin: true,
              accessRevisionRecord: { select: { revision: true } },
            },
            orderBy: { email: "asc" },
          })
        : [],
    ]);
    return {
      viewer: {
        accountId: actorId,
        managerKind: manager.kind,
        organizationIds: organizations.map((value) => value.id),
        eventIds: events.map((value) => value.id),
      },
      organizations: organizations.map((value) => ({
        ...value,
        slug: slugs.get(value.id) ?? null,
        canManageOrganization:
          manager.actor.platformAdmin ||
          manager.organizerIds.includes(value.id),
      })),
      events: events.map(({ accessSettings, ...value }) => ({
        ...value,
        angelsDepartmentId: accessSettings?.angelsDepartmentId ?? null,
        accessSettingsRevision: accessSettings?.revision ?? 0,
        canManage: true,
        canConfigure: canManageOrganization,
      })),
      members: members.map((value) => ({
        id: value.id,
        organizationId: value.organizationId,
        accountId: value.accountId,
        role: value.role,
        active: value.active,
        name: accountName(value.account),
        email: value.account.email,
        functionName: value.function?.name ?? null,
        canEdit: true,
      })),
      grants: grants.map((value) =>
        this.managedGrant(
          value,
          canManageOrganization || value.role !== "GENERAL_COORDINATOR",
        ),
      ),
      departments,
      camperTeams: camperTeams.map((value) => ({
        id: value.id,
        eventId: value.campaign.eventId,
        campaignId: value.campaignId,
        name: value.name,
        capacity: value.capacity,
      })),
      participants: participants.map((value) => ({
        id: value.id,
        name: value.person.name,
        protocol: value.protocol,
        status: value.status,
        accountId: value.accountId,
        eventId: value.campaign.eventId,
        campaignId: value.campaign.id,
        kind: value.campaign.kind,
        departmentId: value.teamId,
        camperTeamId: value.camperTeamId,
      })),
      administrators: administrators.map((value) => ({
        id: value.id,
        name: accountName(value),
        email: value.email,
        platformAdmin: value.platformAdmin,
        revision: value.accessRevisionRecord?.revision ?? 0,
      })),
      pagination: { page: query.page, pageSize: query.pageSize, total },
      capabilities: {
        canManagePlatform: manager.actor.platformAdmin,
        canManageOrganization,
        canConfigureAngelsDepartment: canManageOrganization,
        grantableRoles: canManageOrganization
          ? [
              "GENERAL_COORDINATOR",
              "DEPARTMENT_COORDINATOR",
              "TEAM_COORDINATOR",
            ]
          : organizationId
            ? ["DEPARTMENT_COORDINATOR", "TEAM_COORDINATOR"]
            : [],
      },
    };
  }
  async coordinationOptions(
    actorId: string,
    organizationId: string,
    eventId: string,
    input: unknown,
  ): Promise<CoordinationOptionsResponse> {
    const query = coordinationOptionsSchema.parse(input);
    const manager = await this.manager(actorId);
    const managesOrganization =
      manager.actor.platformAdmin ||
      manager.organizerIds.includes(organizationId);
    assert(
      managesOrganization ||
        (manager.organizationIds.includes(organizationId) &&
          manager.eventIds.includes(eventId)),
      403,
      "Você não pode gerenciar acessos deste evento.",
      "SCOPED_ACCESS_DENIED",
    );
    const event = await this.db.event.findFirst({
      where: { id: eventId, organizationId },
      select: {
        accessSettings: {
          select: { angelsDepartmentId: true, revision: true },
        },
      },
    });
    assert(event, 404, "Evento não encontrado.");
    if (query.camperTeamId)
      assert(
        await this.db.camperTeam.findFirst({
          where: {
            id: query.camperTeamId,
            campaign: { eventId, kind: "CAMPER", event: { organizationId } },
          },
          select: { id: true },
        }),
        404,
        "Equipe não encontrada neste evento.",
      );
    const canManage = managesOrganization || query.role === "TEAM_COORDINATOR";
    const angelsDepartmentId = event.accessSettings?.angelsDepartmentId ?? null;
    const [candidatesPage, grants, departments] = await Promise.all([
      canManage
        ? coordinationCandidatesPage(
            this.db,
            organizationId,
            eventId,
            angelsDepartmentId,
            query,
          )
        : Promise.resolve({
            items: [],
            total: 0,
            page: query.page,
            pageSize: query.pageSize,
          }),
      this.db.eventAccessGrant.findMany({
        where: {
          organizationId,
          eventId,
          role: query.role,
          ...(query.role === "TEAM_COORDINATOR"
            ? {
                ...(query.camperTeamId
                  ? { camperTeamId: query.camperTeamId }
                  : {}),
                camperTeam: { campaign: { eventId, kind: "CAMPER" } },
              }
            : {}),
        },
        include: grantInclude,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
      this.db.team.findMany({
        where: { eventId },
        select: { id: true, name: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      }),
    ]);
    return {
      ready: true,
      canManage,
      canConfigureAngelsDepartment: managesOrganization,
      angelsDepartmentId,
      accessSettingsRevision: event.accessSettings?.revision ?? 0,
      departments,
      candidatesPage,
      grants: grants.map((value) => ({
        ...this.managedGrant(value, canManage),
        name:
          value.sourceRegistration?.person.name ??
          (value.account
            ? accountName(value.account, "Conta sem nome")
            : "Conta pendente"),
        email: null,
      })),
    };
  }
  async create(
    actorId: string,
    organizationId: string,
    eventId: string,
    input: unknown,
  ) {
    await this.ready();
    const data = createGrantSchema.parse(input);
    return this.db.$transaction(
      async (tx) => {
        const { context } = await this.lockScope(
          tx,
          actorId,
          organizationId,
          eventId,
        );
        this.assertRole(context, data.role);
        const knownSource = data.sourceRegistrationId
          ? await tx.registration.findFirst({
              where: { id: data.sourceRegistrationId, campaign: { eventId } },
              select: { accountId: true },
            })
          : null;
        const status =
          data.status ??
          (data.accountId || knownSource?.accountId
            ? "ACTIVE"
            : "PENDING_ACCOUNT");
        const records = await this.recordsForInput(
          tx,
          actorId,
          organizationId,
          eventId,
          { ...data, status },
        );
        const current = await tx.eventAccessGrant.findUnique({
          where: {
            subjectKey_eventId_scopeKey: {
              subjectKey: records.subjectKey,
              eventId,
              scopeKey: records.scopeKey,
            },
          },
        });
        assert(
          !current,
          409,
          "Este vínculo já existe. Selecione-o para editar ou reativar.",
          "ACCESS_GRANT_EXISTS",
        );
        const value = await tx.eventAccessGrant.create({
          data: {
            ...records,
            organizationId,
            eventId,
            role: data.role,
            status,
            createdBy: actorId,
            updatedBy: actorId,
          },
          include: grantInclude,
        });
        await writeAccessAudit(tx, {
          organizationId,
          eventId,
          grantId: value.id,
          actorId,
          targetAccountId: value.accountId,
          sourceRegistrationId: value.sourceRegistrationId,
          action: "GRANT_CREATED",
          after: grantSnapshot(value),
        });
        return this.managedGrant(value, true);
      },
      { timeout: 20000 },
    );
  }
  async change(
    actorId: string,
    organizationId: string,
    eventId: string,
    grantId: string,
    input: unknown,
    operation: "update" | "activate" | "suspend" | "revoke",
  ) {
    await this.ready();
    const data =
      operation === "update"
        ? updateGrantSchema.parse(input)
        : revisionSchema.parse(input);
    return this.db.$transaction(
      async (tx) => {
        const { context } = await this.lockScope(
          tx,
          actorId,
          organizationId,
          eventId,
        );
        const current = await tx.eventAccessGrant.findFirst({
          where: { id: grantId, organizationId, eventId },
        });
        assert(current, 404, "Vínculo não encontrado.");
        this.assertRole(context, current.role);
        if (operation === "revoke" && current.status === "REVOKED") {
          const value = await tx.eventAccessGrant.findUniqueOrThrow({
            where: { id: grantId },
            include: grantInclude,
          });
          return this.managedGrant(value, true);
        }
        assert(
          current.revision === data.revision,
          409,
          "Este vínculo foi alterado por outra pessoa. Atualize os dados antes de salvar.",
          "ACCESS_REVISION_CONFLICT",
        );
        const patch =
          operation === "update"
            ? updateGrantSchema.parse(input)
            : {
                role: undefined,
                departmentId: undefined,
                camperTeamId: undefined,
              };
        const role = patch.role ?? current.role;
        this.assertRole(context, role);
        const status =
          operation === "activate"
            ? "ACTIVE"
            : operation === "suspend"
              ? "SUSPENDED"
              : operation === "revoke"
                ? "REVOKED"
                : current.status;
        const departmentId =
          role === "DEPARTMENT_COORDINATOR"
            ? (patch.departmentId ?? current.departmentId)
            : null;
        const camperTeamId =
          role === "TEAM_COORDINATOR"
            ? (patch.camperTeamId ?? current.camperTeamId)
            : null;
        const records = ["ACTIVE", "PENDING_ACCOUNT"].includes(status)
          ? await this.recordsForInput(tx, actorId, organizationId, eventId, {
              role,
              status,
              accountId: current.accountId,
              sourceRegistrationId: current.sourceRegistrationId,
              departmentId,
              camperTeamId,
            })
          : {
              accountId: current.accountId,
              sourceRegistrationId: current.sourceRegistrationId,
              departmentId,
              camperTeamId,
              subjectKey: current.subjectKey,
              scopeKey:
                role === "GENERAL_COORDINATOR"
                  ? `GENERAL:${eventId}`
                  : role === "DEPARTMENT_COORDINATOR"
                    ? `DEPARTMENT:${departmentId}`
                    : `TEAM:${camperTeamId}`,
            };
        const value = await tx.eventAccessGrant.update({
          where: { id: grantId },
          data: {
            ...records,
            role,
            status,
            revision: { increment: 1 },
            updatedBy: actorId,
            revokedAt: status === "REVOKED" ? new Date() : null,
          },
          include: grantInclude,
        });
        await writeAccessAudit(tx, {
          organizationId,
          eventId,
          grantId,
          actorId,
          targetAccountId: value.accountId,
          sourceRegistrationId: value.sourceRegistrationId,
          action: {
            update: "GRANT_UPDATED",
            activate: "GRANT_ACTIVATED",
            suspend: "GRANT_SUSPENDED",
            revoke: "GRANT_REVOKED",
          }[operation],
          before: grantSnapshot(current),
          after: grantSnapshot(value),
        });
        return this.managedGrant(value, true);
      },
      { timeout: 20000 },
    );
  }
  async settings(
    actorId: string,
    organizationId: string,
    eventId: string,
    input: unknown,
  ) {
    await this.ready();
    const data = accessSettingsSchema.parse(input);
    return this.db.$transaction(async (tx) => {
      const { context } = await this.lockScope(
        tx,
        actorId,
        organizationId,
        eventId,
      );
      assert(
        context.platformAdmin || context.organizer,
        403,
        "Somente Administração e Organizadores configuram o departamento ANJOS.",
      );
      assert(
        !data.angelsDepartmentId ||
          (await tx.team.findFirst({
            where: { id: data.angelsDepartmentId, eventId },
            select: { id: true },
          })),
        422,
        "Selecione um departamento deste evento.",
      );
      const previous = await tx.eventAccessSettings.findUnique({
        where: { eventId },
      });
      assert(
        (previous?.revision ?? 0) === data.revision,
        409,
        "A configuração de ANJOS foi alterada. Atualize os dados antes de salvar.",
        "ACCESS_REVISION_CONFLICT",
      );
      const value = await tx.eventAccessSettings.upsert({
        where: { eventId },
        create: {
          eventId,
          angelsDepartmentId: data.angelsDepartmentId,
          revision: 1,
          updatedBy: actorId,
        },
        update: {
          angelsDepartmentId: data.angelsDepartmentId,
          revision: { increment: 1 },
          updatedBy: actorId,
        },
        select: { eventId: true, angelsDepartmentId: true, revision: true },
      });
      await writeAccessAudit(tx, {
        organizationId,
        eventId,
        actorId,
        action: "ANGELS_DEPARTMENT_CONFIGURED",
        before: {
          angelsDepartmentId: previous?.angelsDepartmentId ?? null,
          revision: previous?.revision ?? 0,
        },
        after: {
          angelsDepartmentId: value.angelsDepartmentId,
          revision: value.revision,
        },
      });
      return {
        id: value.eventId,
        angelsDepartmentId: value.angelsDepartmentId,
        revision: value.revision,
      };
    });
  }
  async platformAccess(actorId: string, accountId: string, input: unknown) {
    await this.ready();
    const data = platformAccessSchema.parse(input);
    return this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('fac.platform.access',0))::text AS locked`;
        const securityReady = await accountSecurityReady(tx);
        const accountSelect = {
          id: true,
          platformAdmin: true,
          ...(securityReady ? { blockedAt: true } : {}),
        } as const;
        const actor = await tx.account.findUnique({
          where: { id: actorId },
          select: accountSelect,
        });
        assert(
          actor?.platformAdmin && (!securityReady || !actor.blockedAt),
          403,
          "Acesso restrito ao administrador da plataforma.",
        );
        const target = await tx.account.findUnique({
          where: { id: accountId },
          select: { ...accountSelect, accessRevisionRecord: true },
        });
        assert(target, 404, "Conta não encontrada.");
        assert(
          (target.accessRevisionRecord?.revision ?? 0) === data.revision,
          409,
          "Este acesso foi alterado. Atualize os dados.",
          "ACCESS_REVISION_CONFLICT",
        );
        if (!data.platformAdmin && target.platformAdmin)
          assert(
            await tx.account.count({
              where: {
                platformAdmin: true,
                id: { not: accountId },
                ...(securityReady ? { blockedAt: null } : {}),
              },
            }),
            409,
            "Mantenha pelo menos um administrador da plataforma.",
            "LAST_PLATFORM_ADMIN",
          );
        if (data.platformAdmin && !target.platformAdmin) {
          assert(
            !securityReady || !target.blockedAt,
            409,
            "Desbloqueie a conta antes de conceder acesso administrativo.",
            "ACCOUNT_BLOCKED",
          );
          await this.verifyAccount(accountId);
        }
        const value = await tx.account.update({
          where: { id: accountId },
          data: {
            platformAdmin: data.platformAdmin,
          },
          select: { id: true, platformAdmin: true },
        });
        const revision = await tx.accessAccountRevision.upsert({
          where: { accountId },
          create: { accountId, revision: 1 },
          update: { revision: { increment: 1 } },
        });
        await writeAccessAudit(tx, {
          actorId,
          targetAccountId: accountId,
          action: "PLATFORM_ACCESS_UPDATED",
          before: {
            platformAdmin: target.platformAdmin,
            revision: target.accessRevisionRecord?.revision ?? 0,
          },
          after: {
            platformAdmin: value.platformAdmin,
            revision: revision.revision,
          },
        });
        return {
          id: value.id,
          platformAdmin: value.platformAdmin,
          revision: revision.revision,
        };
      },
      { timeout: 20000 },
    );
  }
  async subject(
    actorId: string,
    kind: "ACCOUNT" | "REGISTRATION",
    subjectId: string,
    input: unknown,
  ): Promise<AccessSubjectResponse> {
    const query = accessQuerySchema.parse(input);
    const context = await this.read(actorId, {
      ...query,
      includeRegistrations: "false",
      page: 1,
      pageSize: 1,
    });
    const manager = await this.manager(actorId);
    const orgId =
      query.organizationId ??
      (context.organizations.length === 1
        ? context.organizations[0].id
        : undefined);
    const eventId = requestedAccessEventId(context.events, query);
    const eventIds = context.events
      .filter((value) => !eventId || value.id === eventId)
      .map((value) => value.id);
    let accountId: string | null = kind === "ACCOUNT" ? subjectId : null;
    let name = "",
      email: string | null = null;
    let selectedRegistration: {
      id: string;
      accountId: string | null;
      person: { name: string };
      campaign: { eventId: string };
    } | null = null;
    if (kind === "REGISTRATION") {
      selectedRegistration = await this.db.registration.findFirst({
        where: { id: subjectId, campaign: { eventId: { in: eventIds } } },
        select: {
          id: true,
          accountId: true,
          person: { select: { name: true } },
          campaign: { select: { eventId: true } },
        },
      });
      assert(selectedRegistration, 404, "Pessoa não encontrada neste escopo.");
      accountId = selectedRegistration.accountId;
      name = selectedRegistration.person.name;
    }
    const account = accountId
      ? await this.db.account.findUnique({
          where: { id: accountId },
          include: { accessRevisionRecord: true },
        })
      : null;
    if (account) {
      email = account.email;
      if (!name) name = accountName(account);
    }
    const canOrg = Boolean(
      orgId &&
      (manager.actor.platformAdmin || manager.organizerIds.includes(orgId)),
    );
    const memberships =
      accountId && orgId && canOrg
        ? await this.db.membership.findMany({
            where: { accountId, organizationId: orgId },
            include: { organization: { select: { name: true } } },
          })
        : [];
    const registrations = await this.db.registration.findMany({
      where: {
        campaign: { eventId: { in: eventIds } },
        ...(accountId ? { accountId } : { id: subjectId }),
      },
      select: {
        id: true,
        status: true,
        accountId: true,
        person: { select: { name: true } },
        campaign: {
          select: {
            eventId: true,
            kind: true,
            event: { select: { name: true } },
          },
        },
      },
    });
    const grants = await this.db.eventAccessGrant.findMany({
      where: {
        eventId: { in: eventIds },
        ...(accountId
          ? {
              OR: [
                { accountId },
                { sourceRegistration: { accountId } },
                ...(selectedRegistration
                  ? [{ sourceRegistrationId: selectedRegistration.id }]
                  : []),
                ...(registrations.length
                  ? [
                      {
                        sourceRegistrationId: {
                          in: registrations.map((value) => value.id),
                        },
                      },
                    ]
                  : []),
              ],
            }
          : { sourceRegistrationId: subjectId }),
      },
      include: grantInclude,
    });
    assert(
      (manager.actor.platformAdmin && account) ||
        memberships.length ||
        registrations.length ||
        grants.length,
      404,
      "Pessoa não encontrada neste escopo.",
    );
    const bindings: AccessSubjectResponse["bindings"] = [];
    if (manager.actor.platformAdmin && account?.platformAdmin)
      bindings.push({
        id: `platform:${account.id}`,
        kind: "PLATFORM",
        role: "ADMIN",
        label: "Administrador",
        scope: "Toda a plataforma",
        status: "ACTIVE",
      });
    for (const member of memberships)
      bindings.push({
        id: member.id,
        kind: "ORGANIZATION",
        role: member.role,
        label:
          member.role === "ORGANIZER"
            ? "Organizador"
            : member.role === "SECRETARY"
              ? "Secretaria"
              : "Saúde",
        scope: member.organization.name,
        status: member.active ? "ACTIVE" : "SUSPENDED",
      });
    for (const grant of grants)
      bindings.push({
        id: grant.id,
        kind: "COORDINATION",
        role: grant.role,
        label:
          grant.role === "GENERAL_COORDINATOR"
            ? "Coordenação geral"
            : grant.role === "DEPARTMENT_COORDINATOR"
              ? "Coordenação de departamento"
              : "Coordenação de equipe",
        scope: `${grant.event.name}${grant.department ? " · " + grant.department.name : grant.camperTeam ? " · " + grant.camperTeam.name : ""}`,
        status:
          grant.status === "ACTIVE" && !effectiveGrant(grant)
            ? "SUSPENDED"
            : grant.status,
        grantId: grant.id,
        revision: grant.revision,
      });
    for (const registration of registrations)
      bindings.push({
        id: registration.id,
        kind: "PARTICIPATION",
        role: registration.campaign.kind,
        label:
          registration.campaign.kind === "VOLUNTEER" ? "Servo" : "Campista",
        scope: registration.campaign.event.name,
        status: registration.status,
      });
    const activeGrants = grants.filter(effectiveGrant);
    const global = manager.actor.platformAdmin && account?.platformAdmin;
    const general = activeGrants.some(
      (value) => value.role === "GENERAL_COORDINATOR",
    );
    const branch = activeGrants.some(
      (value) => value.role !== "GENERAL_COORDINATOR",
    );
    // Use the same authority resolver as the protected endpoints. In particular,
    // Secretariat decisions and explicit Health access are independent bindings.
    const subjectAuthorizations = accountId
      ? await Promise.all(
          context.organizations
            .filter((value) => value.active && (!orgId || value.id === orgId))
            .map(async (organization) => {
              try {
                return await resolveOrganizationAuthorization(
                  this.db,
                  accountId!,
                  organization.id,
                  {
                    enabled: true,
                    restrictedDecisions: this.options.restrictedDecisions,
                  },
                );
              } catch (error) {
                if (
                  error &&
                  typeof error === "object" &&
                  "status" in error &&
                  (error.status === 403 || error.status === 404)
                )
                  return null;
                throw error;
              }
            }),
        )
      : [];
    const permits = (action: ScopedAction) =>
      Boolean(
        global ||
        subjectAuthorizations.some((authorization) => {
          if (!authorization) return false;
          const selectedEvents = context.events.filter(
            (event) =>
              event.organizationId === authorization.organizationId &&
              eventIds.includes(event.id),
          );
          return selectedEvents.length
            ? selectedEvents.some((event) =>
                canAction(authorization, action, event.id),
              )
            : canAction(authorization, action);
        }),
      );
    const organizer = subjectAuthorizations.some(
      (authorization) => authorization?.organizer,
    );
    const wholeOrganizationRead = subjectAuthorizations.some(
      (authorization) => authorization?.fullRegistrationEventIds === null,
    );
    const health = permits("health.read");
    const scope = orgId
      ? (context.organizations.find((value) => value.id === orgId)?.name ??
        "Escopo selecionado")
      : "Plataforma";
    const permissions: AccessSubjectResponse["permissions"] = [
      {
        label: "Consultar participantes",
        allowed: permits("registration.read"),
        scope:
          branch && !global && !wholeOrganizationRead && !general
            ? "Somente departamentos/equipes atribuídos"
            : scope,
        source: "Vínculos ativos visíveis neste escopo",
      },
      {
        label: "Decidir candidaturas",
        allowed: permits("registration.decide"),
        scope,
        source: "Autoridade efetiva do vínculo e regras atuais da Secretaria",
      },
      {
        label: "Corrigir dados cadastrais e respostas gerais",
        allowed: permits("registration.correct"),
        scope,
        source: "Administração, organizadores ou coordenação geral do evento",
      },
      {
        label: "Alocar participantes e gerir equipes e vagas",
        allowed: permits("registration.assign") && permits("team.manage"),
        scope,
        source: "Administração, organizadores ou coordenação geral do evento",
      },
      {
        label: "Gerenciar acessos",
        allowed: permits("access.manage"),
        scope:
          general && !global && !organizer
            ? "Somente cargos subordinados nos próprios eventos"
            : scope,
        source: "Autoridade do vínculo",
      },
      {
        label: "Configurar paróquia, fichas e períodos",
        allowed: permits("organization.manage") && permits("form.manage"),
        scope,
        source: "Administração ou organizadores da paróquia",
      },
      {
        label: "Consultar saúde",
        allowed: Boolean(health),
        scope,
        source: health
          ? "Administração, organizadores ou autorização específica legada"
          : "Coordenação não concede saúde pelo cargo",
      },
      {
        label: "Consultar suas próprias informações",
        allowed: Boolean(accountId),
        scope: "Somente suas inscrições e cadastro",
        source: "Identidade da própria conta",
      },
    ];
    const historyWhere: Prisma.AccessAuditWhereInput = {
      AND: [
        manager.actor.platformAdmin
          ? {}
          : {
              organizationId: { in: manager.organizationIds },
              ...(canOrg ? {} : { eventId: { in: eventIds } }),
            },
        {
          OR: [
            ...(accountId ? [{ targetAccountId: accountId }] : []),
            ...(grants.length
              ? [{ grantId: { in: grants.map((value) => value.id) } }]
              : []),
            ...(selectedRegistration
              ? [{ sourceRegistrationId: selectedRegistration.id }]
              : []),
            ...(registrations.length
              ? [
                  {
                    sourceRegistrationId: {
                      in: registrations.map((registration) => registration.id),
                    },
                  },
                ]
              : []),
          ],
        },
        ...(orgId
          ? [
              {
                OR: [
                  { organizationId: orgId },
                  ...(manager.actor.platformAdmin
                    ? [{ organizationId: null }]
                    : []),
                ],
              },
            ]
          : []),
        ...(eventId && (canOrg || manager.actor.platformAdmin)
          ? [{ OR: [{ eventId }, { eventId: null }] }]
          : []),
      ],
    };
    const history = await this.db.accessAudit.findMany({
      where: historyWhere,
      include: { actor: { select: { email: true, profile: true } } },
      take: 100,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return {
      subject: {
        id: subjectId,
        kind,
        accountId,
        name: name || registrations[0]?.person.name || "Pessoa sem conta",
        email,
      },
      ...(manager.actor.platformAdmin && account
        ? {
            platformAccess: {
              platformAdmin: account.platformAdmin,
              revision: account.accessRevisionRecord?.revision ?? 0,
              canEdit: true,
            },
          }
        : {}),
      bindings,
      permissions,
      history: history.map((value) => ({
        id: value.id,
        action: value.action,
        actor: value.actor ? accountName(value.actor) : "Sistema",
        origin: value.origin,
        createdAt: value.createdAt.toISOString(),
        before:
          value.before &&
          typeof value.before === "object" &&
          !Array.isArray(value.before)
            ? (value.before as Record<string, unknown>)
            : null,
        after:
          value.after &&
          typeof value.after === "object" &&
          !Array.isArray(value.after)
            ? (value.after as Record<string, unknown>)
            : null,
      })),
    };
  }
}
