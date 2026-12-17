import { createHmac, randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { assert } from "../../core/errors.js";
import {
  resolveOrganizationAuthorization,
  type ScopedAccessOptions,
} from "../../core/access-policy.js";
import { hashToken, json, newToken } from "../../core/security.js";
import { requireOrganizationManager } from "../organizations/organization-functions.service.js";
import { DepartmentsRepository } from "../events/departments.repository.js";
import { EventsService } from "../events/events.service.js";
import { EventsRepository } from "../events/events.repository.js";
import { CamperTeamsRepository } from "./camper-teams.repository.js";
import { sanitizeHidden } from "@fac/form-layout";
import type { FormConfig } from "../events/events.validation.js";
import type { GuardianService } from "./guardian.service.js";
import { canCopyRegistrationInvitation } from "./registration-invitation-copy-access.js";
import {
  createRegistrationInvitationSchema,
  invitationDestinationSchema,
  invitationListSchema,
  invitationRevisionSchema,
} from "./registration-invitations.validation.js";

const invitationInclude = {
  campaign: {
    include: {
      event: { include: { organization: { select: { active: true } } } },
    },
  },
  registration: {
    select: {
      id: true,
      protocol: true,
      status: true,
      person: { select: { name: true } },
      teamId: true,
      team: { select: { id: true, name: true } },
      camperTeamId: true,
      camperTeam: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.RegistrationInvitationInclude;
type Invitation = Prisma.RegistrationInvitationGetPayload<{
  include: typeof invitationInclude;
}>;
type Database = PrismaClient | Prisma.TransactionClient;
export type DraftInvitation = Awaited<
  ReturnType<RegistrationInvitationsService["forDraft"]>
>;

/** Invitations are administrative pre-registrations, not fabricated people. */
export class RegistrationInvitationsService {
  private schemaAvailable = false;
  constructor(
    private db: PrismaClient,
    private secret: string | undefined,
    private webUrl: string,
    private volunteersOnly = false,
    private guardians?: GuardianService,
  ) {}

  private async schemaReady(db: Database = this.db) {
    if (this.schemaAvailable) return true;
    const [row] = await db.$queryRaw<{ ready: boolean }[]>`
      SELECT to_regclass('inscricoes.convites_inscricao') IS NOT NULL AS ready`;
    this.schemaAvailable = row?.ready === true;
    return this.schemaAvailable;
  }
  async ready() {
    return Boolean(this.secret) && (await this.schemaReady());
  }
  private async includeInOpenMeetings(
    tx: Prisma.TransactionClient,
    invitationId: string,
  ) {
    const [meetings] = await tx.$queryRaw<{ ready: boolean }[]>`
      SELECT to_regprocedure('eventos.incluir_avulsas_na_chamada(uuid)') IS NOT NULL AS ready`;
    if (meetings?.ready)
      await tx.$queryRaw`SELECT eventos.incluir_avulsas_na_chamada(${invitationId}::uuid)`;
  }
  private async requireReady() {
    assert(
      await this.ready(),
      503,
      "As inscrições avulsas aguardam a configuração e o SQL 25.",
      "REGISTRATION_INVITATIONS_NOT_READY",
    );
  }
  private token(id: string, expiresAt: Date, version: number) {
    assert(this.secret, 503, "Os links de inscrição aguardam configuração.");
    return createHmac("sha256", this.secret)
      .update(
        `registration-invitation:${id}:${version}:${expiresAt.toISOString()}`,
      )
      .digest("base64url");
  }
  private available(invitation: {
    revokedAt: Date | null;
    expiresAt: Date;
    campaign: { event: { status: string; organization: { active: boolean } } };
  }) {
    assert(
      !invitation.revokedAt &&
        invitation.expiresAt > new Date() &&
        invitation.campaign.event.status === "PUBLISHED" &&
        invitation.campaign.event.organization.active,
      410,
      "Este link está expirado, revogado ou indisponível. Procure a paróquia.",
      "REGISTRATION_INVITATION_UNAVAILABLE",
    );
  }
  private async manager(organizationId: string, actorId: string) {
    // Deliberately narrower than registration.decide: event coordinators cannot issue invitations.
    return this.db.$transaction((tx) =>
      requireOrganizationManager(tx, organizationId, actorId),
    );
  }
  private async campaign(
    db: Database,
    organizationId: string,
    campaignId: string,
  ) {
    const campaign = await db.campaign.findFirst({
      where: {
        id: campaignId,
        event: { organizationId },
        ...(this.volunteersOnly ? { kind: "VOLUNTEER" } : {}),
      },
      include: {
        event: { include: { organization: true } },
        forms: {
          where: { publishedAt: { not: null } },
          orderBy: { version: "desc" },
          take: 1,
        },
      },
    });
    assert(campaign, 404, "Campanha não encontrada nesta paróquia.");
    return campaign;
  }
  private operable(campaign: {
    forms: unknown[];
    event: { status: string; organization: { active: boolean } };
  }) {
    assert(
      campaign.event.organization.active &&
        campaign.event.status === "PUBLISHED" &&
        campaign.forms.length,
      409,
      "A inscrição avulsa exige paróquia ativa, evento publicado e ficha publicada.",
      "INVITATION_CAMPAIGN_UNAVAILABLE",
    );
  }
  private async team(
    db: Database,
    invitation: { departmentId: string | null; camperTeamId: string | null },
  ) {
    if (invitation.departmentId)
      return db.team.findUnique({
        where: { id: invitation.departmentId },
        select: { id: true, name: true },
      });
    if (invitation.camperTeamId)
      return db.camperTeam.findUnique({
        where: { id: invitation.camperTeamId },
        select: { id: true, name: true },
      });
    return null;
  }
  private async destination(
    db: Database,
    campaign: { id: string; eventId: string; kind: string },
    teamId: string,
  ) {
    const team =
      campaign.kind === "CAMPER"
        ? await db.camperTeam.findFirst({
            where: { id: teamId, campaignId: campaign.id },
            select: { id: true, name: true },
          })
        : await db.team.findFirst({
            where: { id: teamId, eventId: campaign.eventId },
            select: { id: true, name: true },
          });
    assert(
      team,
      422,
      "Escolha um departamento ou equipe desta campanha.",
      "INVITATION_TEAM_INVALID",
    );
    return {
      team,
      departmentId: campaign.kind === "VOLUNTEER" ? teamId : null,
      camperTeamId: campaign.kind === "CAMPER" ? teamId : null,
    };
  }
  private summary(
    invitation: Invitation,
    team: { id: string; name: string } | null,
  ) {
    const status = invitation.completedAt
      ? "COMPLETED"
      : invitation.revokedAt
        ? "REVOKED"
        : invitation.expiresAt <= new Date()
          ? "EXPIRED"
          : invitation.openedAt
            ? "IN_PROGRESS"
            : "PENDING";
    return {
      id: invitation.id,
      name: invitation.registration?.person.name ?? invitation.name,
      phone: invitation.phone,
      teamId: invitation.departmentId ?? invitation.camperTeamId,
      team,
      status,
      expiresAt: invitation.expiresAt,
      revision: invitation.revision,
      registration: invitation.registration
        ? this.registration(invitation.registration)
        : null,
      createdAt: invitation.createdAt,
    };
  }
  private registration(registration: NonNullable<Invitation["registration"]>) {
    return {
      id: registration.id,
      protocol: registration.protocol,
      status: registration.status,
      teamId: registration.camperTeamId ?? registration.teamId,
      team: registration.camperTeam ?? registration.team,
    };
  }
  private async find(
    organizationId: string,
    campaignId: string,
    id: string,
    db: Database = this.db,
  ) {
    const invitation = await db.registrationInvitation.findFirst({
      where: {
        id,
        organizationId,
        campaignId,
        ...(this.volunteersOnly ? { campaign: { kind: "VOLUNTEER" } } : {}),
      },
      include: invitationInclude,
    });
    assert(invitation, 404, "Inscrição avulsa não encontrada.");
    return invitation;
  }
  async list(
    organizationId: string,
    campaignId: string,
    actorId: string,
    input: unknown,
  ) {
    await this.requireReady();
    await this.manager(organizationId, actorId);
    await this.campaign(this.db, organizationId, campaignId);
    const { page, pageSize, q } = invitationListSchema.parse(input);
    const where = {
      organizationId,
      campaignId,
      ...(q
        ? {
            OR: [
              {
                registrationId: null,
                name: { contains: q, mode: "insensitive" as const },
              },
              {
                registration: {
                  person: {
                    name: { contains: q, mode: "insensitive" as const },
                  },
                },
              },
            ],
          }
        : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.registrationInvitation.findMany({
        where,
        include: invitationInclude,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.db.registrationInvitation.count({ where }),
    ]);
    const departmentIds = items.flatMap((item) =>
      item.departmentId ? [item.departmentId] : [],
    );
    const camperIds = items.flatMap((item) =>
      item.camperTeamId ? [item.camperTeamId] : [],
    );
    const [departments, campers] = await Promise.all([
      this.db.team.findMany({
        where: { id: { in: departmentIds } },
        select: { id: true, name: true },
      }),
      this.db.camperTeam.findMany({
        where: { id: { in: camperIds } },
        select: { id: true, name: true },
      }),
    ]);
    const teams = new Map(
      [...departments, ...campers].map((team) => [team.id, team]),
    );
    return {
      items: items.map((item) =>
        this.summary(
          item,
          teams.get(item.departmentId ?? item.camperTeamId ?? "") ?? null,
        ),
      ),
      total,
      page,
      pageSize,
    };
  }
  async create(
    organizationId: string,
    campaignId: string,
    actorId: string,
    input: unknown,
  ) {
    await this.requireReady();
    const data = createRegistrationInvitationSchema.parse(input);
    return this.db.$transaction(async (tx) => {
      await requireOrganizationManager(tx, organizationId, actorId);
      await this.campaign(tx, organizationId, campaignId);
      await tx.$queryRaw`SELECT campanha_id FROM eventos.campanhas WHERE campanha_id=${campaignId}::uuid FOR UPDATE`;
      const campaign = await this.campaign(tx, organizationId, campaignId);
      this.operable(campaign);
      const target = await this.destination(tx, campaign, data.teamId);
      const id = randomUUID(),
        expiresAt = new Date(Date.now() + 15 * 86400000);
      const tokenHash = hashToken(this.token(id, expiresAt, 0));
      const draft = await tx.draft.create({
        data: {
          campaignId,
          formVersionId: campaign.forms[0].id,
          tokenHash,
          expiresAt,
          payload: json({
            name: data.name,
            ...(data.phone ? { phone: data.phone } : {}),
          }),
          health: { create: { data: {} } },
        },
      });
      const invitation = await tx.registrationInvitation.create({
        data: {
          id,
          organizationId,
          campaignId,
          draftId: draft.id,
          name: data.name,
          phone: data.phone || null,
          departmentId: target.departmentId,
          camperTeamId: target.camperTeamId,
          tokenHash,
          expiresAt,
          createdById: actorId,
        },
        include: invitationInclude,
      });
      await this.includeInOpenMeetings(tx, invitation.id);
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "REGISTRATION_INVITATION_CREATED",
          entityId: id,
        },
      });
      return this.summary(invitation, target.team);
    });
  }
  async change(
    organizationId: string,
    campaignId: string,
    id: string,
    actorId: string,
    action: "destination" | "renew" | "revoke",
    input: unknown,
  ) {
    await this.requireReady();
    const data =
      action === "destination"
        ? invitationDestinationSchema.parse(input)
        : invitationRevisionSchema.parse(input);
    return this.db.$transaction(async (tx) => {
      await requireOrganizationManager(tx, organizationId, actorId);
      const candidate = await this.find(organizationId, campaignId, id, tx);
      await tx.$queryRaw`SELECT rascunho_id FROM inscricoes.rascunhos WHERE rascunho_id=${candidate.draftId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT campanha_id FROM eventos.campanhas WHERE campanha_id=${campaignId}::uuid FOR UPDATE`;
      const current = await this.find(organizationId, campaignId, id, tx);
      assert(
        current.revision === data.revision,
        409,
        "Esta inscrição avulsa foi alterada. Atualize a lista.",
        "REVISION_CONFLICT",
      );
      assert(
        !current.completedAt && !current.registrationId,
        409,
        "Esta inscrição já foi concluída. Corrija pela ficha do participante.",
        "INVITATION_COMPLETED",
      );
      assert(
        !current.revokedAt,
        409,
        "Este convite já foi revogado.",
        "REGISTRATION_INVITATION_UNAVAILABLE",
      );
      const campaign = await this.campaign(tx, organizationId, campaignId);
      if (action !== "revoke") this.operable(campaign);
      let changes: Prisma.RegistrationInvitationUpdateInput = {};
      if (
        action === "destination" &&
        "teamId" in data &&
        typeof data.teamId === "string"
      ) {
        const target = await this.destination(tx, campaign, data.teamId);
        changes = {
          departmentId: target.departmentId,
          camperTeamId: target.camperTeamId,
        };
      } else if (action === "renew") {
        const expiresAt = new Date(Date.now() + 15 * 86400000),
          linkVersion = current.linkVersion + 1;
        const tokenHash = hashToken(
          this.token(current.id, expiresAt, linkVersion),
        );
        changes = { expiresAt, tokenHash, linkVersion };
        await tx.draft.update({
          where: { id: current.draftId },
          data: { expiresAt, tokenHash },
        });
      } else if (action === "revoke") {
        const revokedAt = new Date();
        changes = { revokedAt };
        // Every old draft, photo and upload credential is invalidated in this same transaction.
        await tx.draft.update({
          where: { id: current.draftId },
          data: { expiresAt: revokedAt, tokenHash: hashToken(newToken()) },
        });
      }
      const updated = await tx.registrationInvitation.update({
        where: { id },
        data: { ...changes, revision: { increment: 1 } },
        include: invitationInclude,
      });
      if (action === "destination")
        await this.includeInOpenMeetings(tx, updated.id);
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: `REGISTRATION_INVITATION_${action.toUpperCase()}`,
          entityId: id,
          details: json({
            previousTeamId: current.departmentId ?? current.camperTeamId,
            teamId: updated.departmentId ?? updated.camperTeamId,
            revision: updated.revision,
          }),
        },
      });
      return this.summary(updated, await this.team(tx, updated));
    });
  }
  private link(invitation: Invitation) {
    this.available(invitation);
    assert(
      !invitation.completedAt && !invitation.registrationId,
      409,
      "Esta inscrição já foi concluída.",
      "INVITATION_COMPLETED",
    );
    const { id } = invitation;
    const token = this.token(id, invitation.expiresAt, invitation.linkVersion);
    assert(
      hashToken(token) === invitation.tokenHash,
      409,
      "Renove o link para usar a configuração atual.",
      "INVITATION_LINK_RENEW_REQUIRED",
    );
    const link = new URL(`/completar-inscricao/${id}`, this.webUrl);
    link.hash = `token=${token}`;
    return link.toString();
  }

  async copyLink(
    organizationId: string,
    campaignId: string,
    id: string,
    actorId: string,
    accessOptions?: ScopedAccessOptions,
  ) {
    await this.requireReady();
    return this.db.$transaction(async (tx) => {
      const authorization = accessOptions?.enabled
        ? await resolveOrganizationAuthorization(
            tx,
            actorId,
            organizationId,
            accessOptions,
          )
        : undefined;
      if (!authorization)
        await requireOrganizationManager(tx, organizationId, actorId);
      const invitation = await this.find(organizationId, campaignId, id, tx);
      assert(
        invitation.campaign.event.organizationId === organizationId &&
          canCopyRegistrationInvitation(
            authorization,
            {
              isVolunteer: invitation.campaign.kind === "VOLUNTEER",
              eventId: invitation.campaign.eventId,
              departmentId: invitation.departmentId,
            },
            true,
          ),
        404,
        "Inscrição avulsa não encontrada.",
      );
      return {
        link: this.link(invitation),
        expiresAt: invitation.expiresAt,
      };
    });
  }

  async share(
    organizationId: string,
    campaignId: string,
    id: string,
    actorId: string,
  ) {
    await this.requireReady();
    await this.manager(organizationId, actorId);
    const invitation = await this.find(organizationId, campaignId, id);
    const link = this.link(invitation);
    const message = `Olá, ${invitation.name}! A equipe do evento ${invitation.campaign.event.name} convida você a completar sua inscrição pelo link pessoal:\n${link}\n\nPreencha os dados e confirme os termos para concluir. Este link é pessoal; não o encaminhe para outras pessoas.`;
    let phone = invitation.phone ?? "";
    if (phone.length === 10 || phone.length === 11) phone = `55${phone}`;
    return {
      link,
      message,
      whatsappLink: /^\d{12,13}$/.test(phone)
        ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
        : null,
      expiresAt: invitation.expiresAt,
    };
  }
  async open(id: string, token: string) {
    await this.requireReady();
    const invitation = await this.db.$transaction(async (tx) => {
      const candidate = await tx.registrationInvitation.findUnique({
        where: { id },
        select: { draftId: true },
      });
      assert(
        candidate,
        401,
        "Este link é inválido ou indisponível.",
        "REGISTRATION_INVITATION_UNAVAILABLE",
      );
      await tx.$queryRaw`SELECT rascunho_id FROM inscricoes.rascunhos WHERE rascunho_id=${candidate.draftId}::uuid FOR UPDATE`;
      const current = await tx.registrationInvitation.findFirst({
        where: {
          id,
          tokenHash: hashToken(token),
          ...(this.volunteersOnly ? { campaign: { kind: "VOLUNTEER" } } : {}),
        },
        include: invitationInclude,
      });
      assert(
        current,
        401,
        "Este link é inválido ou indisponível.",
        "REGISTRATION_INVITATION_UNAVAILABLE",
      );
      this.available(current);
      if (!current.openedAt && !current.completedAt)
        return tx.registrationInvitation.update({
          where: { id },
          data: { openedAt: new Date(), revision: { increment: 1 } },
          include: invitationInclude,
        });
      return current;
    });
    const campaign = await new EventsService(
      new EventsRepository(this.db, this.volunteersOnly),
      this.volunteersOnly,
    ).publicCampaign(invitation.campaignId);
    const source = await this.db.draft.findUniqueOrThrow({
      where: { id: invitation.draftId },
      include: { form: true, health: true },
    });
    // Continue the version originally assigned, rather than silently changing required questions mid-fill.
    campaign.form = {
      ...source.form,
      config: source.form.config as unknown as FormConfig,
    };
    const clean = sanitizeHidden(
      campaign.form.config,
      campaign.kind,
      source.payload as Record<string, unknown>,
      (source.health?.data ?? {}) as Record<string, unknown>,
    );
    const draft = invitation.registration
      ? {
          id: invitation.draftId,
          campaignId: invitation.campaignId,
          form: campaign.form,
          submitted: true,
          registration: this.registration(invitation.registration),
          guardian:
            this.guardians && (await this.guardians.ready())
              ? await this.guardians.forRegistration(invitation.registration.id)
              : null,
          email: (source.payload as Record<string, unknown>).email ?? "",
        }
      : {
          id: invitation.draftId,
          campaignId: invitation.campaignId,
          form: campaign.form,
          payload: clean.payload,
          health: clean.health,
          submitted: false,
          expiresAt: invitation.expiresAt,
        };
    return {
      credential: {
        id: invitation.draftId,
        token,
        expiresAt: invitation.expiresAt,
      },
      campaign,
      draft,
      invitation: this.summary(
        invitation,
        await this.team(this.db, invitation),
      ),
    };
  }
  /** No unconditional relation query: public forms continue working before SQL 25. */
  async forDraft(tx: Database, draftId: string) {
    if (!(await this.schemaReady(tx))) return null;
    return tx.registrationInvitation.findUnique({
      where: { draftId },
      include: {
        campaign: { include: { event: { include: { organization: true } } } },
      },
    });
  }
  assertUsable(invitation: NonNullable<DraftInvitation>, token: string) {
    assert(
      this.secret,
      503,
      "Os links de inscrição aguardam configuração.",
      "REGISTRATION_INVITATIONS_NOT_READY",
    );
    this.available(invitation);
    assert(
      invitation.tokenHash === hashToken(token),
      401,
      "Este link foi renovado. Use o novo link recebido.",
      "REGISTRATION_INVITATION_UNAVAILABLE",
    );
  }
  async allocate(
    tx: Prisma.TransactionClient,
    invitation: NonNullable<DraftInvitation>,
    registrationId: string,
  ) {
    this.available(invitation);
    if (invitation.campaign.kind === "VOLUNTEER") {
      assert(
        invitation.departmentId,
        409,
        "A paróquia precisa definir o departamento.",
      );
      await new DepartmentsRepository(this.db).requireSpace(
        tx,
        invitation.organizationId,
        invitation.campaign.eventId,
        invitation.departmentId,
        registrationId,
      );
    } else {
      assert(
        invitation.camperTeamId,
        409,
        "A paróquia precisa definir a equipe.",
      );
      await new CamperTeamsRepository(this.db).requireSpace(
        tx,
        invitation.organizationId,
        invitation.campaignId,
        invitation.camperTeamId,
        registrationId,
      );
    }
    return {
      teamId: invitation.departmentId,
      camperTeamId: invitation.camperTeamId,
    };
  }
  async completed(
    tx: Prisma.TransactionClient,
    invitation: NonNullable<DraftInvitation>,
    registrationId: string,
  ) {
    await tx.registrationInvitation.update({
      where: { id: invitation.id },
      data: {
        completedAt: new Date(),
        registrationId,
        revision: { increment: 1 },
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: invitation.organizationId,
        actorId: invitation.createdById,
        action: "REGISTRATION_INVITATION_COMPLETED",
        entityId: registrationId,
        details: json({
          invitationId: invitation.id,
          completionVia: "PARTICIPANT_LINK",
          approvalAuthorizedBy: invitation.createdById,
          departmentId: invitation.departmentId,
          camperTeamId: invitation.camperTeamId,
        }),
      },
    });
  }
}
