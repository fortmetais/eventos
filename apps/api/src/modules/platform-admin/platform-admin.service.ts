import { Prisma, type PrismaClient, type EventStatus } from "@prisma/client";
import { AppError, assert } from "../../core/errors.js";
import { organizationSlugs } from "../../core/organization-addresses.js";
import {
  organizationThumbnail,
  publicThumbnailUrl,
} from "../../core/image-thumbnails.js";
import { validateMessageTemplate } from "../registrations/event-messages.service.js";
import { readAdminAudit } from "./platform-admin.audit.js";
import {
  adminQuery,
  settingsInput,
  eventTypeInput,
  eventTypePatch,
  messageInput,
  messagePatch,
  type AdminQuery,
} from "./platform-admin.validation.js";
import type {
  AdminAccount,
  AdminAccountDetail,
  AdminDiagnostics,
  AdminEvent,
  AdminEventTypeTemplate,
  AdminMessageTemplate,
  AdminOrganization,
  AdminPage,
  AdminRequests,
  AdminSettings,
  AdminSummary,
  OrganizationPlatformTemplates,
  PlatformInfo,
} from "./platform-admin.contracts.js";

const organizationSelect = {
  id: true,
  name: true,
  city: true,
  state: true,
  kind: true,
  active: true,
  contact: true,
  logoUrl: true,
  logoKey: true,
  logoThumbnailKey: true,
  cnpj: true,
  legalName: true,
  tradeName: true,
  postalCode: true,
  street: true,
  number: true,
  complement: true,
  neighborhood: true,
  _count: { select: { events: true, memberships: true } },
} satisfies Prisma.OrganizationSelect;
const briefOrganization = {
  id: true,
  name: true,
  active: true,
} satisfies Prisma.OrganizationSelect;
const accountSelect = {
  id: true,
  email: true,
  platformAdmin: true,
  createdAt: true,
  blockedAt: true,
  authSyncPending: true,
  accessRevisionRecord: { select: { revision: true } },
  memberships: {
    select: {
      role: true,
      active: true,
      organization: { select: briefOrganization },
    },
  },
  scopedGrants: {
    select: {
      role: true,
      status: true,
      organization: { select: briefOrganization },
    },
  },
  registrations: {
    select: {
      campaign: {
        select: {
          event: { select: { organization: { select: briefOrganization } } },
        },
      },
    },
  },
} satisfies Prisma.AccountSelect;
type AccountRow = Prisma.AccountGetPayload<{ select: typeof accountSelect }>;
const page = <T>(
  items: T[],
  total: number,
  query: AdminQuery,
): AdminPage<T> => ({
  items,
  total,
  page: query.page,
  pageSize: query.pageSize,
});
const skip = (query: AdminQuery) => (query.page - 1) * query.pageSize;
const textSearch = (value: string) => ({
  contains: value,
  mode: "insensitive" as const,
});
const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const orgAccountWhere = (organizationId?: string): Prisma.AccountWhereInput =>
  organizationId
    ? {
        OR: [
          { memberships: { some: { organizationId } } },
          { scopedGrants: { some: { organizationId } } },
          {
            registrations: {
              some: { campaign: { event: { organizationId } } },
            },
          },
        ],
      }
    : {};
function activeFilter(query: AdminQuery) {
  if (query.active && query.active !== "all") return query.active === "true";
  if (
    query.status &&
    ["ACTIVE", "ARCHIVED", "SUSPENDED", "ATIVA", "SUSPENSA"].includes(
      query.status.toUpperCase(),
    )
  )
    return ["ACTIVE", "ATIVA"].includes(query.status.toUpperCase());
  return undefined;
}
function dayInBrasilia(now: Date) {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return new Date(
    values.year + "-" + values.month + "-" + values.day + "T00:00:00Z",
  );
}
export interface PlatformAdminOptions {
  now?: () => Date;
  diagnosticFlags?: Record<string, boolean>;
  localMode?: boolean;
}
export class PlatformAdminService {
  constructor(
    private db: PrismaClient,
    private options: PlatformAdminOptions = {},
  ) {}
  async ready() {
    const rows = await this.db.$queryRaw<
      { ready: boolean }[]
    >`SELECT to_regclass('acesso.configuracoes_plataforma') IS NOT NULL AND to_regclass('acesso.historico_plataforma') IS NOT NULL AND to_regclass('acesso.tipos_evento_plataforma') IS NOT NULL AND to_regclass('acesso.modelos_mensagem_plataforma') IS NOT NULL AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='acesso' AND table_name='contas' AND column_name='bloqueado_em') AS ready`;
    assert(
      rows[0]?.ready,
      503,
      "A Administração global ainda não foi preparada neste banco.",
      "PLATFORM_ADMIN_SETUP_REQUIRED",
    );
  }
  private now() {
    return this.options.now?.() ?? new Date();
  }
  async summary(input: unknown): Promise<AdminSummary> {
    await this.ready();
    const query = adminQuery.parse(input);
    const organizationId = query.organizationId;
    const organizations: Prisma.OrganizationWhereInput = organizationId
      ? { id: organizationId }
      : {};
    const eventWhere: Prisma.EventWhereInput = organizationId
      ? { organizationId }
      : {};
    const today = dayInBrasilia(this.now());
    const [
      totalOrganizations,
      activeOrganizations,
      accounts,
      blocked,
      events,
      published,
      ongoing,
      statuses,
    ] = await Promise.all([
      this.db.organization.count({ where: organizations }),
      this.db.organization.count({ where: { ...organizations, active: true } }),
      this.db.account.count({ where: orgAccountWhere(organizationId) }),
      this.db.account.count({
        where: {
          AND: [orgAccountWhere(organizationId), { blockedAt: { not: null } }],
        },
      }),
      this.db.event.count({ where: eventWhere }),
      this.db.event.count({ where: { ...eventWhere, status: "PUBLISHED" } }),
      this.db.event.count({
        where: {
          ...eventWhere,
          status: "PUBLISHED",
          startsAt: { lte: today },
          endsAt: { gte: today },
        },
      }),
      this.db.registration.groupBy({
        by: ["status"],
        where: organizationId
          ? { campaign: { event: { organizationId } } }
          : {},
        _count: { _all: true },
      }),
    ]);
    const byStatus = Object.fromEntries(
      [
        "RECEIVED",
        "REVIEW",
        "APPROVED",
        "CONFIRMED",
        "WAITLIST",
        "REJECTED",
        "CANCELLED",
      ].map((status) => [status, 0]),
    );
    for (const row of statuses) byStatus[row.status] = row._count._all;
    return {
      organizations: {
        total: totalOrganizations,
        active: activeOrganizations,
        suspended: totalOrganizations - activeOrganizations,
      },
      accounts: { total: accounts, blocked },
      events: { total: events, published, ongoing },
      registrations: {
        total: Object.values(byStatus).reduce((sum, count) => sum + count, 0),
        byStatus,
      },
      updatedAt: this.now().toISOString(),
    };
  }
  async organizations(input: unknown): Promise<AdminPage<AdminOrganization>> {
    await this.ready();
    const query = adminQuery.parse(input);
    const active = activeFilter(query);
    const where: Prisma.OrganizationWhereInput = {
      ...(active === undefined ? {} : { active }),
      ...(query.organizationId ? { id: query.organizationId } : {}),
      ...(query.q
        ? {
            OR: [
              { name: textSearch(query.q) },
              { city: textSearch(query.q) },
              { state: textSearch(query.q) },
            ],
          }
        : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.organization.findMany({
        where,
        select: organizationSelect,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: skip(query),
        take: query.pageSize,
      }),
      this.db.organization.count({ where }),
    ]);
    const slugs = await organizationSlugs(
      this.db,
      items.map((item) => item.id),
    );
    return page(
      items.map((item) => {
        const thumbnail = organizationThumbnail(item);
        return {
          id: item.id,
          name: item.name,
          slug: slugs.get(item.id) ?? null,
          city: item.city,
          state: item.state,
          kind: item.kind,
          active: item.active,
          contact: item.contact,
          logoUrl: item.logoUrl,
          logoThumbnailUrl: thumbnail.logoThumbnailUrl,
          cnpj: item.cnpj,
          legalName: item.legalName,
          tradeName: item.tradeName,
          postalCode: item.postalCode,
          street: item.street,
          number: item.number,
          complement: item.complement,
          neighborhood: item.neighborhood,
          _count: item._count,
        };
      }),
      total,
      query,
    );
  }
  private async accountRows(rows: AccountRow[]): Promise<AdminAccount[]> {
    const ids = rows.flatMap((row) => [
      ...row.memberships.map((member) => member.organization.id),
      ...row.scopedGrants.map((grant) => grant.organization.id),
      ...row.registrations.map(
        (registration) => registration.campaign.event.organization.id,
      ),
    ]);
    const [slugs, names] = await Promise.all([
      organizationSlugs(this.db, ids),
      rows.length
        ? this.db.$queryRaw<{ id: string; name: string }[]>`
          SELECT conta_id::text AS id, COALESCE(NULLIF(left(trim(CASE WHEN jsonb_typeof(perfil->'name')='string' THEN perfil->>'name' END),120),''),email) AS name
          FROM acesso.contas WHERE conta_id IN (${Prisma.join(rows.map((row) => Prisma.sql`${row.id}::uuid`))})`
        : Promise.resolve([]),
    ]);
    const nameById = new Map(names.map((value) => [value.id, value.name]));
    return rows.map((row) => {
      const organizations = new Map<
        string,
        AdminAccount["organizations"][number]
      >();
      const add = (
        organization: { id: string; name: string; active: boolean },
        role: string,
        active: boolean,
      ) => {
        const current = organizations.get(organization.id);
        const roles = new Set(current?.role.split(", ") ?? []);
        roles.add(role);
        organizations.set(organization.id, {
          id: organization.id,
          name: organization.name,
          slug: slugs.get(organization.id) ?? null,
          role: [...roles].join(", "),
          active: Boolean(current?.active || (active && organization.active)),
        });
      };
      row.memberships.forEach((member) =>
        add(member.organization, member.role, member.active),
      );
      row.scopedGrants.forEach((grant) =>
        add(grant.organization, grant.role, grant.status === "ACTIVE"),
      );
      row.registrations.forEach((registration) =>
        add(registration.campaign.event.organization, "PARTICIPANT", true),
      );
      return {
        id: row.id,
        name: nameById.get(row.id) ?? row.email,
        email: row.email,
        platformAdmin: row.platformAdmin,
        createdAt: row.createdAt.toISOString(),
        blockedAt: row.blockedAt?.toISOString() ?? null,
        authSyncPending: row.authSyncPending,
        revision: row.accessRevisionRecord?.revision ?? 0,
        organizations: [...organizations.values()].sort((a, b) =>
          a.name.localeCompare(b.name, "pt-BR"),
        ),
      };
    });
  }
  async accounts(input: unknown): Promise<AdminPage<AdminAccount>> {
    await this.ready();
    const query = adminQuery.parse(input);
    const status = query.status?.toUpperCase();
    assert(
      !status || ["ALL", "ACTIVE", "BLOCKED", "ADMIN"].includes(status),
      422,
      "Situação de conta inválida.",
    );
    const where: Prisma.AccountWhereInput = {
      AND: [
        orgAccountWhere(query.organizationId),
        ...(query.q
          ? [
              {
                OR: [
                  { email: textSearch(query.q) },
                  {
                    profile: {
                      path: ["name"],
                      string_contains: query.q,
                      mode: "insensitive" as const,
                    },
                  },
                ],
              },
            ]
          : []),
        ...(status === "BLOCKED"
          ? [{ blockedAt: { not: null } }]
          : status === "ACTIVE"
            ? [{ blockedAt: null }]
            : status === "ADMIN"
              ? [{ platformAdmin: true }]
              : []),
      ],
    };
    const [items, total] = await this.db.$transaction([
      this.db.account.findMany({
        where,
        select: accountSelect,
        orderBy: [{ email: "asc" }, { id: "asc" }],
        skip: skip(query),
        take: query.pageSize,
      }),
      this.db.account.count({ where }),
    ]);
    return page(await this.accountRows(items), total, query);
  }
  async account(accountId: string): Promise<AdminAccountDetail> {
    await this.ready();
    const value = await this.db.account.findUnique({
      where: { id: accountId },
      select: {
        ...accountSelect,
        blockedReason: true,
        sessionsValidAfter: true,
      },
    });
    assert(value, 404, "Conta não encontrada.");
    const [base] = await this.accountRows([value]);
    const [grants, audit] = await Promise.all([
      this.db.eventAccessGrant.findMany({
        where: { accountId },
        select: {
          id: true,
          role: true,
          status: true,
          eventId: true,
          organizationId: true,
          event: { select: { name: true } },
          department: { select: { name: true } },
          camperTeam: { select: { name: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      }),
      readAdminAudit(this.db, adminQuery.parse({ pageSize: 20 }), accountId),
    ]);
    return {
      ...base,
      blockedReason: value.blockedReason,
      sessionsValidAfter: value.sessionsValidAfter?.toISOString() ?? null,
      grants: grants.map((grant) => ({
        id: grant.id,
        role: grant.role,
        status: grant.status,
        eventId: grant.eventId,
        organizationId: grant.organizationId,
        eventName: grant.event.name,
        departmentName: grant.department?.name ?? null,
        teamName: grant.camperTeam?.name ?? null,
      })),
      audit: audit.items,
    };
  }
  async events(input: unknown): Promise<AdminPage<AdminEvent>> {
    await this.ready();
    const query = adminQuery.parse(input);
    const status = query.status?.toUpperCase();
    const statuses = ["DRAFT", "PUBLISHED", "CANCELLED", "COMPLETED"];
    assert(
      !status || status === "ALL" || statuses.includes(status),
      422,
      "Situação de evento inválida.",
    );
    const where: Prisma.EventWhereInput = {
      ...(query.organizationId ? { organizationId: query.organizationId } : {}),
      ...(status && status !== "ALL" ? { status: status as EventStatus } : {}),
      ...(query.q
        ? {
            OR: [
              { name: textSearch(query.q) },
              { city: textSearch(query.q) },
              { organization: { name: textSearch(query.q) } },
            ],
          }
        : {}),
      ...(query.from ? { endsAt: { gte: new Date(query.from) } } : {}),
      ...(query.to ? { startsAt: { lte: new Date(query.to) } } : {}),
      ...(query.kind ? { campaigns: { some: { kind: query.kind } } } : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.event.findMany({
        where,
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          imageUrl: true,
          imageKey: true,
          imageThumbnailKey: true,
          mobileImageUrl: true,
          startsAt: true,
          endsAt: true,
          city: true,
          type: { select: { name: true } },
          organization: { select: { id: true, name: true } },
          campaigns: {
            select: {
              id: true,
              kind: true,
              paused: true,
              _count: { select: { registrations: true } },
            },
          },
        },
        orderBy: [{ startsAt: "desc" }, { id: "asc" }],
        skip: skip(query),
        take: query.pageSize,
      }),
      this.db.event.count({ where }),
    ]);
    const slugs = await organizationSlugs(
      this.db,
      items.map((item) => item.organization.id),
    );
    return page(
      items.map((item) => ({
        id: item.id,
        name: item.name,
        slug: item.slug,
        imageUrl: item.imageUrl,
        imageThumbnailUrl: publicThumbnailUrl(
          item.imageUrl,
          item.imageKey,
          item.imageThumbnailKey,
        ),
        mobileImageUrl: item.mobileImageUrl,
        status: item.status,
        startDate: item.startsAt.toISOString().slice(0, 10),
        endDate: item.endsAt.toISOString().slice(0, 10),
        city: item.city,
        typeName: item.type.name,
        organization: {
          ...item.organization,
          slug: slugs.get(item.organization.id) ?? null,
        },
        registrations: item.campaigns.reduce(
          (sum, campaign) => sum + campaign._count.registrations,
          0,
        ),
        campaigns: item.campaigns.map((campaign) => ({
          id: campaign.id,
          kind: campaign.kind,
          paused: campaign.paused,
          registrations: campaign._count.registrations,
        })),
      })),
      total,
      query,
    );
  }
  async audit(input: unknown) {
    await this.ready();
    return readAdminAudit(this.db, adminQuery.parse(input));
  }
  async requests(input: unknown): Promise<AdminRequests> {
    await this.ready();
    const query = adminQuery.parse(input);
    const [availability] = await this.db.$queryRaw<
      { ready: boolean }[]
    >`SELECT to_regclass('eventos.fluxos_medalha') IS NOT NULL AS ready`;
    if (!availability?.ready)
      return {
        ...page([], 0, query),
        available: false,
        message: "O fluxo de medalhas ainda não foi preparado neste banco.",
      };
    const status = query.status?.toUpperCase();
    assert(
      !status ||
        [
          "ALL",
          "ADMIN_REVIEW",
          "ORG_REVIEW",
          "ORG_CHANGES",
          "ADMIN_CHANGES",
          "APPROVED",
        ].includes(status),
      422,
      "Situação de solicitação inválida.",
    );
    const where: Prisma.EventMedalWorkflowWhereInput = {
      ...(query.organizationId
        ? { event: { organizationId: query.organizationId } }
        : {}),
      ...(query.eventId ? { eventId: query.eventId } : {}),
      ...(query.kind ? { kind: query.kind } : {}),
      ...(status && status !== "ALL" ? { status } : {}),
      ...(query.q
        ? {
            OR: [
              { title: textSearch(query.q) },
              { event: { name: textSearch(query.q) } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.eventMedalWorkflow.findMany({
        where,
        select: {
          id: true,
          kind: true,
          title: true,
          status: true,
          updatedAt: true,
          event: {
            select: {
              id: true,
              name: true,
              slug: true,
              organization: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        skip: skip(query),
        take: query.pageSize,
      }),
      this.db.eventMedalWorkflow.count({ where }),
    ]);
    const slugs = await organizationSlugs(
      this.db,
      items.map((item) => item.event.organization.id),
    );
    return {
      ...page(
        items.map((item) => ({
          id: item.id,
          kind: item.kind,
          title: item.title,
          status: item.status,
          updatedAt: item.updatedAt.toISOString(),
          organization: {
            ...item.event.organization,
            slug: slugs.get(item.event.organization.id) ?? null,
          },
          event: {
            id: item.event.id,
            name: item.event.name,
            slug: item.event.slug,
          },
        })),
        total,
        query,
      ),
      available: true,
    };
  }
  async platformInfo(): Promise<PlatformInfo> {
    const { name, supportEmail, supportPhone } = await this.settings();
    return { name, supportEmail, supportPhone };
  }
  async settings(): Promise<AdminSettings> {
    await this.ready();
    const value = await this.db.platformSettings.findUnique({
      where: { id: "platform" },
    });
    return value
      ? {
          name: value.name,
          supportEmail: value.supportEmail,
          supportPhone: value.supportPhone,
          revision: value.revision,
          updatedAt: value.updatedAt.toISOString(),
        }
      : {
          name: "FAC",
          supportEmail: "",
          supportPhone: null,
          revision: 0,
          updatedAt: null,
        };
  }
  async saveSettings(actorId: string, input: unknown): Promise<AdminSettings> {
    await this.ready();
    const data = settingsInput.parse(input);
    return this.db.$transaction(async (tx) => {
      const before = await tx.platformSettings.upsert({
        where: { id: "platform" },
        create: { id: "platform" },
        update: {},
      });
      const changed = await tx.platformSettings.updateMany({
        where: { id: "platform", revision: data.revision },
        data: {
          name: data.name,
          supportEmail: data.supportEmail,
          supportPhone: data.supportPhone,
          revision: { increment: 1 },
        },
      });
      assert(
        changed.count === 1,
        409,
        "As configurações foram alteradas. Atualize antes de salvar.",
        "PLATFORM_REVISION_CONFLICT",
      );
      const after = await tx.platformSettings.findUniqueOrThrow({
        where: { id: "platform" },
      });
      await tx.platformAudit.create({
        data: {
          actorAccountId: actorId,
          action: "PLATFORM_SETTINGS_UPDATED",
          entityType: "SETTINGS",
          entityId: "platform",
          before: json(before),
          after: json(after),
        },
      });
      return {
        name: after.name,
        supportEmail: after.supportEmail,
        supportPhone: after.supportPhone,
        revision: after.revision,
        updatedAt: after.updatedAt.toISOString(),
      };
    });
  }
  async eventTypes(input: unknown): Promise<AdminPage<AdminEventTypeTemplate>> {
    await this.ready();
    const query = adminQuery.parse(input);
    const active = activeFilter(query);
    const where: Prisma.PlatformEventTypeTemplateWhereInput = {
      ...(active === undefined ? {} : { active }),
      ...(query.q ? { name: textSearch(query.q) } : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.platformEventTypeTemplate.findMany({
        where,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: skip(query),
        take: query.pageSize,
      }),
      this.db.platformEventTypeTemplate.count({ where }),
    ]);
    return page(
      items.map((item) => ({
        ...item,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      })),
      total,
      query,
    );
  }
  async saveEventType(
    actorId: string,
    input: unknown,
    id?: string,
  ): Promise<AdminEventTypeTemplate> {
    await this.ready();
    const data = id ? eventTypePatch.parse(input) : eventTypeInput.parse(input);
    return this.db.$transaction(async (tx) => {
      const before = id
        ? await tx.platformEventTypeTemplate.findUnique({ where: { id } })
        : null;
      if (id) assert(before, 404, "Tipo de evento não encontrado.");
      let after;
      if (id && "revision" in data) {
        const { revision, ...values } = data;
        assert(
          Object.keys(values).length,
          422,
          "Informe a alteração do tipo de evento.",
        );
        const changed = await tx.platformEventTypeTemplate.updateMany({
          where: { id, revision },
          data: { ...values, revision: { increment: 1 } },
        });
        assert(
          changed.count === 1,
          409,
          "Este tipo foi alterado. Atualize os dados.",
          "PLATFORM_REVISION_CONFLICT",
        );
        after = await tx.platformEventTypeTemplate.findUniqueOrThrow({
          where: { id },
        });
      } else {
        const value = eventTypeInput.parse(data);
        after = await tx.platformEventTypeTemplate.create({ data: value });
      }
      await tx.platformAudit.create({
        data: {
          actorAccountId: actorId,
          action: before
            ? "PLATFORM_EVENT_TYPE_UPDATED"
            : "PLATFORM_EVENT_TYPE_CREATED",
          entityType: "EVENT_TYPE_TEMPLATE",
          entityId: after.id,
          ...(before && { before: json(before) }),
          after: json(after),
        },
      });
      return {
        ...after,
        createdAt: after.createdAt.toISOString(),
        updatedAt: after.updatedAt.toISOString(),
      };
    });
  }
  async messageTemplates(
    input: unknown,
  ): Promise<AdminPage<AdminMessageTemplate>> {
    await this.ready();
    const query = adminQuery.parse(input);
    const active = activeFilter(query);
    const where: Prisma.PlatformMessageTemplateWhereInput = {
      ...(active === undefined ? {} : { active }),
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.q ? { name: textSearch(query.q) } : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.platformMessageTemplate.findMany({
        where,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: skip(query),
        take: query.pageSize,
      }),
      this.db.platformMessageTemplate.count({ where }),
    ]);
    return page(
      items.map((item) => ({
        ...item,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      })),
      total,
      query,
    );
  }
  async saveMessage(
    actorId: string,
    input: unknown,
    id?: string,
  ): Promise<AdminMessageTemplate> {
    await this.ready();
    const data = id ? messagePatch.parse(input) : messageInput.parse(input);
    return this.db.$transaction(async (tx) => {
      const before = id
        ? await tx.platformMessageTemplate.findUnique({ where: { id } })
        : null;
      if (id) assert(before, 404, "Modelo de mensagem não encontrado.");
      const body = data.body ?? before?.body;
      const kind = data.kind ?? before?.kind;
      assert(body && kind, 422, "Informe o público e o conteúdo da mensagem.");
      validateMessageTemplate(body, kind);
      let after;
      if (id && "revision" in data) {
        const { revision, ...values } = data;
        assert(
          Object.keys(values).length,
          422,
          "Informe a alteração do modelo de mensagem.",
        );
        const changed = await tx.platformMessageTemplate.updateMany({
          where: { id, revision },
          data: { ...values, revision: { increment: 1 } },
        });
        assert(
          changed.count === 1,
          409,
          "Este modelo foi alterado. Atualize os dados.",
          "PLATFORM_REVISION_CONFLICT",
        );
        after = await tx.platformMessageTemplate.findUniqueOrThrow({
          where: { id },
        });
      } else
        after = await tx.platformMessageTemplate.create({
          data: messageInput.parse(data),
        });
      await tx.platformAudit.create({
        data: {
          actorAccountId: actorId,
          action: before
            ? "PLATFORM_MESSAGE_UPDATED"
            : "PLATFORM_MESSAGE_CREATED",
          entityType: "MESSAGE_TEMPLATE",
          entityId: after.id,
          ...(before && { before: json(before) }),
          after: json(after),
        },
      });
      return {
        ...after,
        createdAt: after.createdAt.toISOString(),
        updatedAt: after.updatedAt.toISOString(),
      };
    });
  }
  async organizationTemplates(): Promise<OrganizationPlatformTemplates> {
    await this.ready();
    const [eventTypes, messageTemplates] = await Promise.all([
      this.db.platformEventTypeTemplate.findMany({
        where: { active: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      }),
      this.db.platformMessageTemplate.findMany({
        where: { active: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      }),
    ]);
    return {
      eventTypes: eventTypes.map((item) => ({
        ...item,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      })),
      messageTemplates: messageTemplates.map((item) => ({
        ...item,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      })),
    };
  }
  async copyEventType(
    actorId: string,
    organizationId: string,
    templateId: string,
  ) {
    await this.ready();
    return this.db.$transaction(async (tx) => {
      const template = await tx.platformEventTypeTemplate.findFirst({
        where: { id: templateId, active: true },
      });
      assert(template, 404, "Tipo de evento da plataforma indisponível.");
      const inserted = await tx.eventType.createMany({
        data: [{ organizationId, name: template.name }],
        skipDuplicates: true,
      });
      const value = await tx.eventType.findUniqueOrThrow({
        where: { organizationId_name: { organizationId, name: template.name } },
      });
      if (inserted.count)
        await tx.auditLog.create({
          data: {
            actorId,
            organizationId,
            entityId: value.id,
            action: "PLATFORM_EVENT_TYPE_COPIED",
            details: { templateId, name: template.name },
          },
        });
      return { ...value, reused: inserted.count === 0 };
    });
  }
  async diagnostics(): Promise<AdminDiagnostics> {
    const now = this.now();
    const checks: AdminDiagnostics["checks"] = [];
    try {
      await this.db.$queryRaw`SELECT 1`;
      checks.push({
        id: "database",
        label: "Banco de dados",
        status: "ok",
        message: "Consulta de leitura concluída.",
      });
      await this.ready();
      checks.push({
        id: "administration",
        label: "Administração global",
        status: "ok",
        message: "Estrutura do módulo preparada.",
      });
    } catch (error) {
      checks.push({
        id: "administration",
        label: "Administração global",
        status: "unavailable",
        message:
          error instanceof AppError
            ? error.message
            : "Consulta indisponível. Nenhum dado foi alterado.",
      });
    }
    try {
      const [assets, pendingSync] = await Promise.all([
        this.db.mediaAsset.aggregate({
          _count: { _all: true },
          _sum: { size: true },
        }),
        this.db.account.count({ where: { authSyncPending: true } }),
      ]);
      checks.push({
        id: "storage",
        label: "Arquivos registrados",
        status: "ok",
        message:
          assets._count._all +
          " arquivos · " +
          (assets._sum.size ?? 0) +
          " bytes registrados na plataforma. Não representa a ocupação total do provedor.",
      });
      checks.push({
        id: "auth-sync",
        label: "Sincronização de bloqueios",
        status: pendingSync ? "warning" : "ok",
        message: pendingSync
          ? pendingSync + " contas aguardando sincronização com o provedor."
          : "Nenhuma sincronização de bloqueio pendente.",
      });
    } catch {
      checks.push({
        id: "storage",
        label: "Arquivos e sincronização",
        status: "unavailable",
        message: "Métricas indisponíveis neste banco.",
      });
    }
    for (const [id, enabled] of Object.entries(
      this.options.diagnosticFlags ?? {},
    ))
      checks.push({
        id: "module-" + id,
        label: id,
        status: enabled ? "ok" : "warning",
        message: enabled
          ? "Recurso habilitado."
          : "Recurso desabilitado pela configuração de execução.",
      });
    checks.push({
      id: "environment",
      label: "Ambiente",
      status: "ok",
      message: this.options.localMode
        ? "Testes locais com dados fictícios e autenticação simulada. Nenhuma ação é enviada à produção."
        : "Execução da aplicação. Segredos e infraestrutura não são editáveis neste painel.",
    });
    return { checks, updatedAt: now.toISOString() };
  }
}
