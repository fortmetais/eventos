import { randomUUID } from "node:crypto";
import {
  Prisma,
  type Membership,
  type RegistrationStatus,
} from "@prisma/client";
import { assert, AppError } from "../../core/errors.js";
import {
  assertAction,
  assertEventAccess,
  canAction,
  registrationWhere,
  reauthorize,
  type OrganizationAuthorization,
} from "../../core/access-policy.js";
import { hashToken, newToken, json } from "../../core/security.js";
import { verifyAccountEmail } from "../../core/supabase.js";
import {
  campaignIsOpen,
  type FormConfig,
} from "../events/events.validation.js";
import {
  assignmentSchema,
  draftUpdateSchema,
  manualLinkSchema,
  statusSchema,
  teamSchema,
  transitions,
  validateSubmission,
  validateEmergencyRelationship,
} from "./registrations.validation.js";
import {
  RegistrationsRepository,
  type RegistrationFilters,
} from "./registrations.repository.js";
import type { DecisionNoticesService } from "./decision-notices.service.js";
import {
  DepartmentsRepository,
  basicTeam,
  allocatedStatuses,
  departmentName,
} from "../events/departments.repository.js";
import {
  departmentCapacitySchema,
  departmentRenameSchema,
} from "../events/departments.validation.js";
import type { GuardianService } from "./guardian.service.js";
import { requireOrganizationManager } from "../organizations/organization-functions.service.js";
import { assertNoAccessResourceReferences } from "../access-management/access-resource-integrity.js";
import type { AccessManagementService } from "../access-management/access-management.service.js";
import type { DepartmentCoordinationSummary } from "../access-management/access-management.types.js";
import { requiresGuardian } from "./guardian.validation.js";
import { sanitizeHidden } from "@fac/form-layout";
import { readRegistrationCorrections } from "./registration-corrections-history.js";
import { EventRegistrationSummaryService } from "./event-registration-summary.service.js";
import { assignmentAudit } from "./registration-assignment-audit.js";
import { CamperTeamsRepository } from "./camper-teams.repository.js";
import { registrationPhotoSummaries } from "../media/registration-photo.js";
import {
  hasFullRegistrationRead,
  scopedRegistrationView,
} from "./scoped-registration-access.js";
import {
  basicCamperTeam,
  normalizeRegistrationTeam,
} from "./registration-team.js";
import type { RegistrationInvitationsService } from "./registration-invitations.service.js";
import {
  confirmationRegistrationInclude,
  confirmFromPresence,
  guardianPendingInformation,
  recordRegistrationDecision,
  requireRegistrationTeamSpace,
  resolveConfirmationStatus,
} from "./registration-confirmation.js";

type PendingInformationRecord = {
  id: string;
  origin: string;
  importData: Prisma.JsonValue | null;
  person: { birthDate: Date };
  campaign: { event: { startsAt: Date } };
};
export class RegistrationsService {
  constructor(
    private repo: RegistrationsRepository,
    private volunteersOnly = false,
    private notices?: DecisionNoticesService,
    private guardians?: GuardianService,
    private accessManagement?: AccessManagementService,
    private invitations?: RegistrationInvitationsService,
    private verifyLinkAccountEmail = verifyAccountEmail,
  ) {}
  summary(
    organizationId: string,
    eventId: string,
    authorization?: OrganizationAuthorization,
  ) {
    return new EventRegistrationSummaryService(
      this.repo.db,
      this.volunteersOnly,
    ).read(organizationId, eventId, authorization);
  }
  private async guardianAuthorizationTableReady() {
    // Existing signatures remain evidence even when link sending is not configured.
    const [result] = await this.repo.db.$queryRaw<{ ready: boolean }[]>`
      SELECT to_regclass('inscricoes.autorizacoes_responsavel') IS NOT NULL AS ready`;
    return result?.ready === true;
  }
  private async decisionNoticeTableReady() {
    const [result] = await this.repo.db.$queryRaw<{ ready: boolean }[]>`
      SELECT to_regclass('inscricoes.avisos_decisao') IS NOT NULL AS ready`;
    return result?.ready === true;
  }
  private async withPendingInformation<T extends PendingInformationRecord>(
    items: T[],
  ) {
    const importedIds = items
      .filter((item) => item.origin === "IMPORT")
      .map((item) => item.id);
    const acceptances = importedIds.length
      ? await this.repo.db.consent.findMany({
          where: { registrationId: { in: importedIds }, accepted: true },
          select: { registrationId: true },
        })
      : [];
    const acceptedIds = new Set(acceptances.map((item) => item.registrationId));
    const minorIds = items
      .filter(
        (item) =>
          item.origin === "IMPORT" &&
          requiresGuardian(
            item.person.birthDate.toISOString().slice(0, 10),
            item.campaign.event.startsAt,
          ),
      )
      .map((item) => item.id);
    const signatures =
      minorIds.length && (await this.guardianAuthorizationTableReady())
        ? await this.repo.db.guardianAuthorization.findMany({
            where: {
              registrationId: { in: minorIds },
              signedAt: { not: null },
            },
            select: { registrationId: true },
          })
        : [];
    const signedIds = new Set(signatures.map((item) => item.registrationId));
    const minors = new Set(minorIds);
    return items.map((item) => {
      if (item.origin !== "IMPORT") return item;
      const pending = (item.importData as { pending?: unknown } | null)
        ?.pending;
      return {
        ...item,
        pendingInformation: [
          ...new Set([
            ...(Array.isArray(pending)
              ? pending.filter(
                  (value): value is string => typeof value === "string",
                )
              : []),
            ...(minors.has(item.id) && !signedIds.has(item.id)
              ? [guardianPendingInformation]
              : []),
            ...(!acceptedIds.has(item.id)
              ? ["Termos gerais atuais não confirmados"]
              : []),
          ]),
        ],
      };
    });
  }
  async createDraft(campaignId: string) {
    const campaign = await this.repo.db.campaign.findUnique({
      where: { id: campaignId },
      include: {
        event: { include: { organization: true } },
        forms: {
          where: { publishedAt: { not: null } },
          orderBy: { version: "desc" },
          take: 1,
        },
      },
    });
    assert(
      campaign && campaign.forms.length && campaignIsOpen(campaign),
      409,
      "As inscrições desta campanha não estão abertas.",
      "CAMPAIGN_CLOSED",
    );
    assert(
      !this.volunteersOnly || campaign.kind === "VOLUNTEER",
      404,
      "Campanha indisponível.",
    );
    const token = newToken();
    const draft = await this.repo.db.draft.create({
      data: {
        campaignId,
        formVersionId: campaign.forms[0].id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 14 * 86400000),
        health: { create: { data: {} } },
      },
    });
    return { id: draft.id, token, expiresAt: draft.expiresAt };
  }
  async authorizedDraft(draftId: string, token: string) {
    const draft = await this.repo.draft(draftId, hashToken(token));
    assert(
      draft && draft.expiresAt > new Date(),
      401,
      "A credencial desta inscrição expirou ou é inválida.",
    );
    assert(
      !this.volunteersOnly || draft.campaign.kind === "VOLUNTEER",
      404,
      "Inscrição indisponível.",
    );
    const invitation = await this.invitations?.forDraft(this.repo.db, draftId);
    if (invitation) this.invitations!.assertUsable(invitation, token);
    return draft;
  }
  async getDraft(draftId: string, token: string) {
    const draft = await this.authorizedDraft(draftId, token);
    if (draft.registration) {
      const invitation = await this.invitations?.forDraft(
        this.repo.db,
        draftId,
      );
      const allocated = invitation
        ? await this.repo.db.registration.findUnique({
            where: { id: draft.registration.id },
            select: {
              teamId: true,
              team: { select: basicTeam },
              camperTeamId: true,
              camperTeam: { select: basicCamperTeam },
              campaign: { select: { kind: true } },
            },
          })
        : null;
      return {
        id: draft.id,
        campaignId: draft.campaignId,
        form: draft.form,
        submitted: true,
        registration: {
          ...draft.registration,
          ...(allocated ? normalizeRegistrationTeam(allocated) : {}),
        },
        guardian:
          this.guardians && (await this.guardians.ready())
            ? await this.guardians.forRegistration(draft.registration.id)
            : null,
        email: (draft.payload as Record<string, unknown>).email ?? "",
      };
    }
    const clean = sanitizeHidden(
      draft.form.config as unknown as FormConfig,
      draft.campaign.kind,
      draft.payload as Record<string, unknown>,
      (draft.health?.data ?? {}) as Record<string, unknown>,
    );
    return {
      id: draft.id,
      campaignId: draft.campaignId,
      payload: clean.payload,
      health: clean.health,
      form: draft.form,
      submitted: false,
      expiresAt: draft.expiresAt,
    };
  }
  async saveDraft(draftId: string, token: string, input: unknown) {
    const parsed = draftUpdateSchema.parse(input);
    return this.repo.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT rascunho_id FROM inscricoes.rascunhos WHERE rascunho_id = ${draftId}::uuid FOR UPDATE`;
      const draft = await tx.draft.findFirst({
        where: {
          id: draftId,
          tokenHash: hashToken(token),
          expiresAt: { gt: new Date() },
        },
        include: {
          registration: true,
          form: true,
          campaign: { select: { kind: true } },
        },
      });
      assert(draft, 401, "Credencial inválida ou expirada.");
      const invitation = await this.invitations?.forDraft(tx, draftId);
      if (invitation) this.invitations!.assertUsable(invitation, token);
      assert(
        !this.volunteersOnly || draft.campaign.kind === "VOLUNTEER",
        404,
        "Inscrição indisponível.",
      );
      assert(!draft.registration, 409, "Esta inscrição já foi enviada.");
      const data = sanitizeHidden(
        draft.form.config as unknown as FormConfig,
        draft.campaign.kind,
        parsed.payload,
        parsed.health,
      );
      validateEmergencyRelationship(
        data.payload.emergencyRelationship,
        (draft.payload as Record<string, unknown>).emergencyRelationship,
      );
      if (data.payload.photoAssetId)
        assert(
          await tx.mediaAsset.findFirst({
            where: { id: data.payload.photoAssetId, draftId },
          }),
          422,
          "Foto inválida para esta inscrição.",
        );
      await tx.draft.update({
        where: { id: draftId },
        data: { payload: json(data.payload) },
      });
      await tx.draftHealth.upsert({
        where: { draftId },
        create: { draftId, data: json(data.health) },
        update: { data: json(data.health) },
      });
      return { saved: true };
    });
  }
  async submit(draftId: string, token: string) {
    let administrative = false;
    const result = await this.repo.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT rascunho_id FROM inscricoes.rascunhos WHERE rascunho_id = ${draftId}::uuid FOR UPDATE`;
        const draft = await tx.draft.findFirst({
          where: {
            id: draftId,
            tokenHash: hashToken(token),
            expiresAt: { gt: new Date() },
          },
          include: {
            health: true,
            registration: {
              select: { id: true, protocol: true, status: true },
            },
            form: true,
            campaign: {
              include: { event: { include: { organization: true } } },
            },
          },
        });
        assert(draft, 401, "Credencial inválida ou expirada.");
        assert(
          !this.volunteersOnly || draft.campaign.kind === "VOLUNTEER",
          404,
          "Inscrição indisponível.",
        );
        if (draft.registration) {
          administrative = Boolean(
            await this.invitations?.forDraft(tx, draftId),
          );
          return draft.registration;
        }
        await tx.$queryRaw`SELECT campanha_id FROM eventos.campanhas WHERE campanha_id = ${draft.campaignId}::uuid FOR UPDATE`;
        const campaign = await tx.campaign.findUniqueOrThrow({
          where: { id: draft.campaignId },
          include: { event: { include: { organization: true } } },
        });
        const invitation = await this.invitations?.forDraft(tx, draftId);
        if (invitation) this.invitations!.assertUsable(invitation, token);
        administrative = Boolean(invitation);
        assert(
          Boolean(invitation) || campaignIsOpen(campaign),
          409,
          "A campanha encerrou ou foi pausada. Seu rascunho foi preservado.",
          "CAMPAIGN_CLOSED",
        );
        const { payload, health } = validateSubmission(
          draft.payload,
          draft.health?.data ?? {},
          draft.form.config as unknown as FormConfig,
          campaign.event.startsAt,
          campaign.kind,
        );
        // Camper groups are assigned by the organization, never by the public form.
        if (campaign.kind === "CAMPER" || invitation)
          delete payload.preferredTeamId;
        const minor = requiresGuardian(
          payload.birthDate,
          campaign.event.startsAt,
        );
        if (minor) {
          assert(
            this.guardians,
            503,
            "A autorização de menores aguarda configuração.",
          );
          await this.guardians.requireReady();
          payload.guardianAuthorization = false;
          payload.imageAuthorized = false;
        }
        const photo = payload.photoAssetId
          ? await tx.mediaAsset.findFirst({
              where: {
                id: payload.photoAssetId,
                draftId,
                organizationId: campaign.event.organizationId,
                purpose: "REGISTRATION",
              },
            })
          : null;
        if (payload.photoAssetId)
          assert(photo, 422, "Adicione uma foto válida.");
        if (payload.preferredTeamId)
          assert(
            await tx.team.findFirst({
              where: { id: payload.preferredTeamId, eventId: campaign.eventId },
              select: basicTeam,
            }),
            422,
            "Escolha uma equipe deste evento.",
          );
        const name = payload.name.trim().replace(/\s+/g, " ");
        const cpf = payload.cpf?.replace(/\D/g, "") || null;
        const duplicate = await tx.registration.findFirst({
          where: {
            campaignId: campaign.id,
            status: { notIn: ["CANCELLED", "REJECTED"] },
            person: {
              organizationId: campaign.event.organizationId,
              OR: [
                ...(cpf ? [{ cpf }] : []),
                {
                  name: { equals: name, mode: "insensitive" },
                  birthDate: new Date(payload.birthDate),
                  phone: payload.phone,
                },
              ],
            },
          },
        });
        assert(
          !duplicate,
          409,
          "Já existe uma inscrição ativa com esses dados. Procure a paróquia para conferir.",
          "DUPLICATE_REGISTRATION",
        );
        // Cada envio cria um cadastro local. Nunca unir pessoas/históricos por identificadores não verificados.
        const person = await tx.person.create({
          data: {
            organizationId: campaign.event.organizationId,
            name,
            birthDate: new Date(payload.birthDate),
            phone: payload.phone,
            email: payload.email || null,
            cpf,
          },
        });
        const protocol = `INS-${new Date().getUTCFullYear()}-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
        const registrationId = randomUUID();
        const allocation = invitation
          ? await this.invitations!.allocate(tx, invitation, registrationId)
          : {};
        const historyId = randomUUID();
        const registration = await tx.registration.create({
          data: {
            id: registrationId,
            protocol,
            draftId,
            personId: person.id,
            campaignId: campaign.id,
            formVersionId: draft.formVersionId,
            snapshot: json(payload),
            ...(invitation
              ? {
                  origin: "ADMIN_INVITE",
                  status: "APPROVED" as const,
                  ...allocation,
                  history: {
                    create: {
                      id: historyId,
                      actorId: invitation.createdById,
                      fromStatus: "RECEIVED" as const,
                      toStatus: "APPROVED" as const,
                      reason:
                        "Aprovação autorizada na criação da inscrição avulsa e aplicada após o preenchimento pelo participante.",
                    },
                  },
                }
              : {}),
            health: { create: { data: json(health) } },
            consent: {
              create: {
                version: draft.formVersionId,
                termsText: (draft.form.config as unknown as FormConfig).terms,
                accepted: true,
                imageAuthorized: payload.imageAuthorized ?? false,
                guardianAuthorized: false,
              },
            },
          },
          select: { id: true, protocol: true, status: true },
        });
        if (minor)
          await this.guardians!.prepare(
            tx,
            registration.id,
            payload,
            campaign.event,
            campaign.kind,
            (draft.form.config as unknown as FormConfig).terms,
            health,
          );
        if (invitation) {
          await this.invitations!.completed(tx, invitation, registration.id);
          const eventStart = new Date(
            `${campaign.event.startsAt.toISOString().slice(0, 10)}T00:00:00-03:00`,
          );
          if (
            eventStart > new Date() &&
            this.notices &&
            (await this.notices.ready())
          )
            await this.notices.prepare(
              tx,
              registration.id,
              historyId,
              invitation.createdById,
              "APPROVED",
              campaign.event.startsAt,
            );
        }
        await tx.draftHealth.deleteMany({ where: { draftId } });
        return registration;
      },
      { timeout: 15000 },
    );
    let guardian = null;
    if (this.guardians && (await this.guardians.ready())) {
      guardian = await this.guardians.forRegistration(result.id);
      if (
        guardian &&
        !guardian.signedAt &&
        guardian.emailStatus === "PENDENTE" &&
        !administrative
      ) {
        try {
          await this.guardians.deliver(result.id);
        } catch {
          /* Inscrição persistida; envio pode ser retomado no painel. */
        }
        guardian = await this.guardians.forRegistration(result.id);
      }
    }
    const allocated = administrative
      ? await this.repo.db.registration.findUnique({
          where: { id: result.id },
          select: {
            teamId: true,
            team: { select: basicTeam },
            camperTeamId: true,
            camperTeam: { select: basicCamperTeam },
            campaign: { select: { kind: true } },
          },
        })
      : null;
    return {
      ...result,
      ...(allocated ? normalizeRegistrationTeam(allocated) : {}),
      guardian,
    };
  }
  async list(
    organizationId: string,
    filters: RegistrationFilters,
    page: number,
    pageSize: number,
    authorization?: OrganizationAuthorization,
    legacyInvitationManager = false,
  ) {
    const where: Prisma.RegistrationWhereInput = {
      campaign: {
        event: { organizationId },
        ...(this.volunteersOnly ? { kind: "VOLUNTEER" } : {}),
        ...(filters.eventId ? { eventId: filters.eventId } : {}),
      },
      ...(filters.campaignId ? { campaignId: filters.campaignId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.origin ? { origin: filters.origin } : {}),
      ...(filters.completeness === "PENDING"
        ? {
            AND: {
              origin: "IMPORT",
              OR: [
                { importData: { path: ["pending"], not: [] } },
                { consent: { is: null } },
                { consent: { is: { accepted: false } } },
              ],
            },
          }
        : filters.completeness === "COMPLETE"
          ? {
              OR: [
                { origin: { in: ["PUBLIC_FORM", "ADMIN_INVITE"] } },
                {
                  origin: "IMPORT",
                  importData: { path: ["pending"], equals: [] },
                  consent: { is: { accepted: true } },
                },
              ],
            }
          : {}),
    };
    if (authorization) {
      where.AND = [
        ...(Array.isArray(where.AND)
          ? where.AND
          : where.AND
            ? [where.AND]
            : []),
        registrationWhere(authorization),
      ];
      if (filters.eventId) assertEventAccess(authorization, filters.eventId);
    }
    const [items, total, supplemental] =
      filters.q !== undefined ||
      filters.teamId !== undefined ||
      filters.presence !== undefined ||
      filters.spirituality !== undefined ||
      filters.sort !== undefined ||
      filters.includeClosed !== undefined ||
      filters.includePendingInvitations
        ? await this.repo.reviewList(
            organizationId,
            filters,
            this.volunteersOnly,
            (page - 1) * pageSize,
            pageSize,
            authorization,
            legacyInvitationManager,
          )
        : await this.repo.list(where, (page - 1) * pageSize, pageSize);
    const [
      summaries,
      itemsWithPendingInformation,
      departmentCoordinations,
      photos,
    ] = await Promise.all([
      this.notices
        ? this.notices.summaries(
            organizationId,
            items.map((item) => item.id),
          )
        : Promise.resolve(new Map()),
      this.withPendingInformation(items),
      this.accessManagement
        ? this.accessManagement.departmentCoordinationSummaries(
            organizationId,
            items,
            authorization,
          )
        : Promise.resolve(new Map<string, DepartmentCoordinationSummary>()),
      registrationPhotoSummaries(this.repo.db, items, authorization),
    ]);
    return {
      items: itemsWithPendingInformation.map((item) =>
        scopedRegistrationView(authorization, {
          ...normalizeRegistrationTeam(item),
          photo: photos.get(item.id),
          decisionSummary: summaries.get(item.id) ?? {
            ready: false,
            notice: null,
          },
          ...(departmentCoordinations.get(item.id)?.ready
            ? { departmentCoordination: departmentCoordinations.get(item.id) }
            : {}),
        }),
      ),
      total,
      page,
      pageSize,
      ...supplemental,
    };
  }
  async detail(
    organizationId: string,
    registrationId: string,
    authorization?: OrganizationAuthorization,
    legacyReceiptHistory = false,
  ) {
    const result = await this.repo.find(
      organizationId,
      registrationId,
      authorization,
    );
    assert(result, 404, "Inscrição não encontrada.");
    assert(
      !this.volunteersOnly || result.campaign.kind === "VOLUNTEER",
      404,
      "Inscrição indisponível.",
    );
    const [items, summaries, corrections, departmentCoordinations, photos] =
      await Promise.all([
        this.withPendingInformation([result]),
        this.notices
          ? this.notices.summaries(organizationId, [registrationId])
          : Promise.resolve(new Map()),
        hasFullRegistrationRead(authorization, result.campaign.eventId)
          ? readRegistrationCorrections(
              this.repo.db,
              organizationId,
              registrationId,
              result.form.config as unknown as FormConfig,
              authorization
                ? canAction(
                    authorization,
                    "registration.correctionHistory.read",
                    result.campaign.eventId,
                  )
                : legacyReceiptHistory,
            )
          : Promise.resolve(null),
        this.accessManagement
          ? this.accessManagement.departmentCoordinationSummaries(
              organizationId,
              [result],
              authorization,
            )
          : Promise.resolve(new Map<string, DepartmentCoordinationSummary>()),
        registrationPhotoSummaries(this.repo.db, [result], authorization),
      ]);
    const detail = {
      ...normalizeRegistrationTeam(items[0]),
      photo: photos.get(registrationId),
      corrections,
      decisionSummary: summaries.get(registrationId) ?? {
        ready: false,
        notice: null,
      },
      ...(departmentCoordinations.get(registrationId)?.ready
        ? {
            departmentCoordination: departmentCoordinations.get(registrationId),
          }
        : {}),
    };
    return scopedRegistrationView(authorization, detail);
  }
  async transition(
    organizationId: string,
    registrationId: string,
    actorId: string,
    input: unknown,
    authorization?: OrganizationAuthorization,
  ) {
    const data = statusSchema.parse(input);
    const noticesReady = this.notices ? await this.notices.ready() : false;
    const reopenNoticeStorageReady =
      ["RECEIVED", "REVIEW"].includes(data.status) &&
      (noticesReady || (await this.decisionNoticeTableReady()));
    const confirmationNoticeStorageReady =
      data.status === "CONFIRMED" &&
      Boolean(this.notices) &&
      (noticesReady || (await this.decisionNoticeTableReady()));
    const departmentsRepo = new DepartmentsRepository(this.repo.db);
    const departmentsReady = await departmentsRepo.ready();
    let decisionNoticeMissing = false;
    let confirmedWithPendingInformation = false;
    const result = await this.repo.db.$transaction(
      async (tx) => {
        const currentAuthorization = authorization
          ? await reauthorize(tx, authorization, "registration.decide")
          : undefined;
        const candidate = await tx.registration.findFirst({
          where: {
            id: registrationId,
            campaign: { event: { organizationId } },
          },
          select: {
            campaignId: true,
            campaign: { select: { kind: true, eventId: true } },
          },
        });
        assert(candidate, 404, "Inscrição não encontrada.");
        if (currentAuthorization)
          assertAction(
            currentAuthorization,
            "registration.decide",
            candidate.campaign.eventId,
          );
        assert(
          !this.volunteersOnly || candidate.campaign.kind === "VOLUNTEER",
          404,
          "Inscrição indisponível.",
        );
        await tx.$queryRaw`SELECT campanha_id FROM eventos.campanhas WHERE campanha_id = ${candidate.campaignId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT inscricao_id FROM inscricoes.inscricoes WHERE inscricao_id = ${registrationId}::uuid FOR UPDATE`;
        const registration = await tx.registration.findUniqueOrThrow({
          where: { id: registrationId },
          include: confirmationRegistrationInclude,
        });
        assert(
          transitions[registration.status].includes(data.status),
          409,
          "Esta mudança de estado não é permitida.",
        );
        assert(
          !["CANCELLED", "COMPLETED"].includes(
            registration.campaign.event.status,
          ) || data.status === "CANCELLED",
          409,
          ["RECEIVED", "REVIEW"].includes(data.status)
            ? "Este evento foi encerrado ou cancelado e não aceita reabertura de inscrições."
            : "Este evento não aceita novas confirmações.",
        );
        let status: RegistrationStatus = data.status;
        if (status === "WAITLIST")
          assert(
            registration.campaign.allowWaitlist,
            409,
            "Esta campanha não possui lista de espera.",
          );
        if (status === "CONFIRMED")
          status = await resolveConfirmationStatus(
            tx,
            registration,
            this.guardians,
            this.notices &&
              (noticesReady ||
                (confirmationNoticeStorageReady &&
                  registration.origin === "ADMIN_INVITE"))
              ? () => this.notices!.requirePresence(tx, registration)
              : undefined,
          );
        if (status === "APPROVED" || status === "CONFIRMED") {
          await requireRegistrationTeamSpace(
            this.repo.db,
            tx,
            registration,
            organizationId,
            departmentsReady,
          );
        } else {
          if (
            registration.teamId &&
            departmentsReady &&
            registration.campaign.kind === "VOLUNTEER"
          )
            await tx.$queryRaw`SELECT equipe_id FROM eventos.equipes WHERE equipe_id = ${registration.teamId}::uuid FOR UPDATE`;
          if (
            registration.camperTeamId &&
            registration.campaign.kind === "CAMPER"
          )
            await new CamperTeamsRepository(this.repo.db).lock(
              tx,
              organizationId,
              registration.campaignId,
              registration.camperTeamId,
            );
        }
        const decision = await recordRegistrationDecision(
          tx,
          registration,
          actorId,
          status,
          data.reason,
        );
        const { updated, historyId } = decision;
        confirmedWithPendingInformation =
          decision.confirmedWithPendingInformation;
        if (["APPROVED", "REJECTED"].includes(status)) {
          if (noticesReady) {
            await this.notices!.prepare(
              tx,
              registrationId,
              historyId,
              actorId,
              status,
              registration.campaign.event.startsAt,
            );
          } else decisionNoticeMissing = Boolean(this.notices);
        } else if (reopenNoticeStorageReady) {
          // Revocation needs only the existing table, not a configured sending
          // secret. Old links must not revive when configuration is restored.
          await tx.decisionNotice.updateMany({
            where: { registrationId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        } else if (
          noticesReady &&
          !["APPROVED", "CONFIRMED"].includes(status)
        ) {
          await this.notices!.invalidate(tx, registrationId);
        }
        return updated;
      },
      { timeout: 15000 },
    );
    // Preparing a notice never sends it: the organizer chooses the channel.
    return {
      ...normalizeRegistrationTeam(result),
      ...(decisionNoticeMissing
        ? {
            noticeWarning:
              "Decisão registrada. Os avisos ao candidato aguardam a configuração do banco e dos links.",
          }
        : {}),
      ...(confirmedWithPendingInformation
        ? {
            noticeWarning:
              "Vaga confirmada. As informações pendentes continuam registradas para preenchimento posterior; a autorização do responsável, quando aplicável, permanece obrigatória antes do evento.",
          }
        : {}),
    };
  }
  async createTeam(
    organizationId: string,
    eventId: string,
    input: unknown,
    actorId: string,
    authorization?: OrganizationAuthorization,
  ) {
    const data = teamSchema.parse(input);
    await new DepartmentsRepository(this.repo.db).requireReady();
    return this.repo.db.$transaction(async (tx) => {
      if (authorization)
        await reauthorize(tx, authorization, "team.manage", eventId);
      await tx.$queryRaw`SELECT evento_id FROM eventos.eventos WHERE evento_id = ${eventId}::uuid AND organizacao_id = ${organizationId}::uuid FOR UPDATE`;
      const event = await tx.event.findFirst({
        where: { id: eventId, organizationId },
      });
      assert(event, 404, "Evento não encontrado.");
      assert(
        ["DRAFT", "PUBLISHED"].includes(event.status),
        409,
        "Este evento não aceita novos departamentos.",
      );
      const existing = await tx.team.findMany({
        where: { eventId },
        select: basicTeam,
      });
      assert(
        existing.length < 30,
        422,
        "Cadastre no máximo 30 departamentos por evento.",
      );
      assert(
        !existing.some((team) => departmentName(team.name) === data.name),
        409,
        "Já existe um departamento com este nome neste evento.",
      );
      const team = await tx.team.create({ data: { ...data, eventId } });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "DEPARTMENT_CREATED",
          entityId: team.id,
        },
      });
      return team;
    });
  }
  async renameDepartment(
    organizationId: string,
    eventId: string,
    teamId: string,
    actorId: string,
    input: unknown,
  ) {
    const data = departmentRenameSchema.parse(input);
    await new DepartmentsRepository(this.repo.db).requireReady();
    return this.repo.db.$transaction(async (tx) => {
      // Recheck the organization-level role under the same lock used by revocation.
      // A general coordinator's team.manage grant must never authorize this write.
      await requireOrganizationManager(tx, organizationId, actorId);
      await tx.$queryRaw`SELECT evento_id FROM eventos.eventos WHERE evento_id=${eventId}::uuid AND organizacao_id=${organizationId}::uuid FOR UPDATE`;
      const event = await tx.event.findFirst({
        where: { id: eventId, organizationId },
        select: { id: true, status: true },
      });
      assert(event, 404, "Evento não encontrado.");
      await tx.$queryRaw`SELECT equipe_id FROM eventos.equipes WHERE equipe_id=${teamId}::uuid AND evento_id=${event.id}::uuid FOR UPDATE`;
      const team = await tx.team.findFirst({
        where: { id: teamId, eventId: event.id, event: { organizationId } },
      });
      assert(team, 404, "Departamento não encontrado.");
      assert(
        ["DRAFT", "PUBLISHED"].includes(event.status),
        409,
        "Este evento não aceita alteração do nome dos departamentos.",
        "DEPARTMENT_RENAME_UNAVAILABLE",
      );
      assert(
        team.name === data.expectedName,
        409,
        "O nome deste departamento foi alterado. Atualize a página e confira antes de salvar.",
        "DEPARTMENT_NAME_STALE",
      );
      if (team.name === data.name) return team;
      const otherTeams = await tx.team.findMany({
        where: { eventId: event.id, id: { not: team.id } },
        select: { name: true },
      });
      assert(
        !otherTeams.some((other) => departmentName(other.name) === data.name),
        409,
        "Já existe um departamento com este nome neste evento.",
        "DEPARTMENT_NAME_CONFLICT",
      );
      const updated = await tx.team.update({
        where: { id: team.id },
        data: { name: data.name },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          entityId: team.id,
          action: "DEPARTMENT_RENAMED",
          details: {
            version: 1,
            eventId: event.id,
            before: { name: team.name },
            after: { name: updated.name },
          },
        },
      });
      return updated;
    });
  }
  async deleteDepartment(
    organizationId: string,
    eventId: string,
    teamId: string,
    actorId: string,
    authorization?: OrganizationAuthorization,
  ) {
    await new DepartmentsRepository(this.repo.db).requireReady();
    return this.repo.db.$transaction(async (tx) => {
      if (authorization)
        await reauthorize(tx, authorization, "team.manage", eventId);
      else await requireOrganizationManager(tx, organizationId, actorId);
      await tx.$queryRaw`SELECT evento_id FROM eventos.eventos WHERE evento_id = ${eventId}::uuid AND organizacao_id = ${organizationId}::uuid FOR UPDATE`;
      const event = await tx.event.findFirst({
        where: { id: eventId, organizationId },
      });
      assert(event, 404, "Evento não encontrado.");
      assert(
        ["DRAFT", "PUBLISHED"].includes(event.status),
        409,
        "Este evento não aceita exclusão de departamentos.",
      );
      await tx.$queryRaw`SELECT equipe_id FROM eventos.equipes WHERE equipe_id = ${teamId}::uuid AND evento_id = ${eventId}::uuid FOR UPDATE`;
      const team = await tx.team.findFirst({
        where: { id: teamId, eventId, event: { organizationId } },
      });
      assert(team, 404, "Departamento não encontrado.");
      assert(
        (await tx.registration.count({ where: { teamId } })) === 0,
        409,
        "Um departamento com participantes vinculados não pode ser excluído.",
        "DEPARTMENT_IN_USE",
      );
      const forms = await tx.formVersion.findMany({
        where: { campaign: { eventId }, publishedAt: { not: null } },
        select: { config: true },
      });
      const referencedNames = new Set([departmentName(team.name)]);
      const [auditSchema] = await tx.$queryRaw<{ ready: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='organizacoes'
          AND table_name='auditoria' AND column_name='detalhes') AS ready`;
      if (auditSchema?.ready) {
        const renames = await tx.auditLog.findMany({
          where: {
            organizationId,
            entityId: team.id,
            action: "DEPARTMENT_RENAMED",
            AND: [
              { details: { path: ["version"], equals: 1 } },
              { details: { path: ["eventId"], equals: eventId } },
            ],
          },
          select: { details: true },
        });
        for (const { details } of renames) {
          if (!details || typeof details !== "object" || Array.isArray(details))
            continue;
          for (const point of [details.before, details.after]) {
            if (!point || typeof point !== "object" || Array.isArray(point))
              continue;
            const name = point.name;
            if (typeof name === "string" && name.trim() && name.length <= 100)
              referencedNames.add(departmentName(name));
          }
        }
      }
      assert(
        !forms.some((form) =>
          (form.config as unknown as FormConfig).questions.some(
            (question) =>
              question.id === "equipes_preferencia" &&
              question.options.some((option) =>
                referencedNames.has(departmentName(option)),
              ),
          ),
        ),
        409,
        "Este departamento está nas preferências de uma ficha publicada e não pode ser excluído.",
        "DEPARTMENT_PUBLISHED",
      );
      await assertNoAccessResourceReferences(tx, "DEPARTMENT", teamId);
      await tx.team.delete({ where: { id: teamId } });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          entityId: teamId,
          action: "DEPARTMENT_DELETED",
        },
      });
      return { deleted: true };
    });
  }
  async departmentCapacity(
    organizationId: string,
    eventId: string,
    teamId: string,
    actorId: string,
    input: unknown,
    authorization?: OrganizationAuthorization,
  ) {
    const { capacity } = departmentCapacitySchema.parse(input);
    const repo = new DepartmentsRepository(this.repo.db);
    await repo.requireReady();
    return this.repo.db.$transaction(async (tx) => {
      if (authorization)
        await reauthorize(tx, authorization, "team.manage", eventId);
      const team = await tx.team.findFirst({
        where: { id: teamId, eventId, event: { organizationId } },
        select: basicTeam,
      });
      assert(team, 404, "Departamento não encontrado.");
      await repo.requireSpaceForCapacity(
        tx,
        organizationId,
        eventId,
        teamId,
        capacity,
      );
      const updated = await tx.team.update({
        where: { id: teamId },
        data: { capacity },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "DEPARTMENT_CAPACITY_UPDATED",
          entityId: teamId,
        },
      });
      return updated;
    });
  }
  async assign(
    organizationId: string,
    registrationId: string,
    input: unknown,
    actorId: string,
    authorization?: OrganizationAuthorization,
  ) {
    const { teamId } = assignmentSchema.parse(input);
    const departmentsRepo = new DepartmentsRepository(this.repo.db);
    const noticesReady = teamId !== null && (await this.notices?.ready());
    return this.repo.db.$transaction(async (tx) => {
      const currentAuthorization = authorization
        ? await reauthorize(tx, authorization, "registration.assign")
        : undefined;
      if (!authorization)
        await requireOrganizationManager(tx, organizationId, actorId);
      const candidate = await tx.registration.findFirst({
        where: { id: registrationId, campaign: { event: { organizationId } } },
        select: { campaignId: true, campaign: { select: { eventId: true } } },
      });
      assert(candidate, 404, "Inscrição não encontrada.");
      if (currentAuthorization)
        assertAction(
          currentAuthorization,
          "registration.assign",
          candidate.campaign.eventId,
        );
      // A exclusão de departamentos também começa pelo evento. Compartilhar
      // essa ordem evita disputa entre a chave estrangeira e a inscrição.
      await tx.$queryRaw`SELECT evento_id FROM eventos.eventos WHERE evento_id = ${candidate.campaign.eventId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT campanha_id FROM eventos.campanhas WHERE campanha_id = ${candidate.campaignId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT inscricao_id FROM inscricoes.inscricoes WHERE inscricao_id = ${registrationId}::uuid FOR UPDATE`;
      const registration = await tx.registration.findFirst({
        where: { id: registrationId, campaign: { event: { organizationId } } },
        include: {
          campaign: { include: { event: true } },
          team: { select: basicTeam },
          camperTeam: { select: basicCamperTeam },
        },
      });
      assert(registration, 404, "Inscrição não encontrada.");
      assert(
        !this.volunteersOnly || registration.campaign.kind === "VOLUNTEER",
        404,
        "Inscrição indisponível.",
      );
      if (registration.campaign.kind === "CAMPER")
        return this.assignCamper(
          tx,
          organizationId,
          registration,
          teamId,
          actorId,
        );
      await departmentsRepo.requireReady();
      assert(
        registration.campaign.kind === "VOLUNTEER" &&
          ["RECEIVED", "REVIEW", "WAITLIST", "APPROVED", "CONFIRMED"].includes(
            registration.status,
          ),
        409,
        "Esta candidatura não permite indicar departamento.",
      );
      assert(
        teamId !== null || registration.status !== "CONFIRMED",
        409,
        "Uma participação confirmada precisa manter um departamento.",
      );
      assert(
        !["CANCELLED", "COMPLETED"].includes(
          registration.campaign.event.status,
        ),
        409,
        "Este evento não aceita alocação de servos.",
      );
      // Ordem estável também nas trocas entre dois departamentos.
      for (const id of [
        ...new Set(
          [registration.teamId, teamId].filter((value): value is string =>
            Boolean(value),
          ),
        ),
      ].sort())
        await tx.$queryRaw`SELECT e.equipe_id FROM eventos.equipes e JOIN eventos.eventos v ON v.evento_id = e.evento_id
          WHERE e.equipe_id = ${id}::uuid AND v.organizacao_id = ${organizationId}::uuid FOR UPDATE OF e`;
      let nextTeam: { id: string; name: string } | null = null;
      if (teamId !== null) {
        if (
          [...allocatedStatuses].includes(
            registration.status as "APPROVED" | "CONFIRMED",
          )
        ) {
          nextTeam = await departmentsRepo.requireSpace(
            tx,
            organizationId,
            registration.campaign.eventId,
            teamId,
            registrationId,
          );
        } else {
          nextTeam = await tx.team.findFirst({
            where: {
              id: teamId,
              eventId: registration.campaign.eventId,
              event: { organizationId },
            },
          });
          assert(nextTeam, 422, "Departamento inválido para este evento.");
        }
      }
      const updated = await tx.registration.update({
        where: { id: registrationId },
        data: { teamId },
      });
      if (registration.teamId !== teamId)
        await tx.auditLog.create({
          data: {
            organizationId,
            actorId,
            action:
              teamId === null
                ? "DEPARTMENT_REMOVED"
                : ["APPROVED", "CONFIRMED"].includes(registration.status)
                  ? "DEPARTMENT_ASSIGNED"
                  : "DEPARTMENT_INDICATED",
            entityId: registrationId,
            details: {
              version: 1,
              assignment: assignmentAudit(
                "DEPARTMENT",
                registration.team,
                nextTeam,
                registration.status,
              ),
            },
          },
        });
      if (noticesReady && updated.status === "APPROVED") {
        const confirmed = await confirmFromPresence(
          this.repo.db,
          tx,
          registrationId,
          this.guardians,
          undefined,
          "ALLOCATION_AFTER_RESPONSE",
        );
        if (confirmed) return normalizeRegistrationTeam(confirmed);
      }
      return normalizeRegistrationTeam(updated);
    });
  }
  private async assignCamper(
    tx: Prisma.TransactionClient,
    organizationId: string,
    registration: {
      id: string;
      campaignId: string;
      camperTeamId: string | null;
      camperTeam: { id: string; name: string } | null;
      status: RegistrationStatus;
      campaign: { event: { status: string } };
    },
    teamId: string | null,
    actorId: string,
  ) {
    assert(
      ["RECEIVED", "REVIEW", "WAITLIST", "APPROVED", "CONFIRMED"].includes(
        registration.status,
      ),
      409,
      "Esta inscrição não permite indicar equipe.",
    );
    assert(
      !["CANCELLED", "COMPLETED"].includes(registration.campaign.event.status),
      409,
      "Este evento não aceita alocação de campistas.",
    );
    const teams = new CamperTeamsRepository(this.repo.db);
    await teams.requireReady();
    let nextTeam: { id: string; name: string } | null = null;
    for (const id of [
      ...new Set(
        [registration.camperTeamId, teamId].filter((id): id is string =>
          Boolean(id),
        ),
      ),
    ].sort()) {
      const locked = await teams.lock(
        tx,
        organizationId,
        registration.campaignId,
        id,
      );
      if (id === teamId) nextTeam = locked;
    }
    if (
      teamId !== null &&
      [...allocatedStatuses].includes(
        registration.status as "APPROVED" | "CONFIRMED",
      )
    )
      await teams.requireSpace(
        tx,
        organizationId,
        registration.campaignId,
        teamId,
        registration.id,
      );
    const updated = await tx.registration.update({
      where: { id: registration.id },
      data: { camperTeamId: teamId, teamId: null },
    });
    if (registration.camperTeamId !== teamId)
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          entityId: registration.id,
          action:
            teamId === null
              ? "CAMPER_TEAM_REMOVED"
              : ["APPROVED", "CONFIRMED"].includes(registration.status)
                ? "CAMPER_TEAM_ASSIGNED"
                : "CAMPER_TEAM_INDICATED",
          details: {
            version: 1,
            assignment: assignmentAudit(
              "CAMPER_TEAM",
              registration.camperTeam,
              nextTeam,
              registration.status,
            ),
          },
        },
      });
    return normalizeRegistrationTeam(updated);
  }
  async health(
    organizationId: string,
    registrationId: string,
    membership: Membership | undefined,
    actorId: string,
    authorization?: OrganizationAuthorization,
  ) {
    const registration = await this.repo.db.registration.findFirst({
      where: { id: registrationId, campaign: { event: { organizationId } } },
      select: { campaign: { select: { eventId: true } } },
    });
    assert(registration, 404, "Inscrição não encontrada.");
    if (authorization)
      assertAction(authorization, "health.read", registration.campaign.eventId);
    else
      assert(
        membership?.healthEventIds.includes(registration.campaign.eventId),
        403,
        "Você não tem autorização de saúde para este evento.",
      );
    await this.repo.db.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: "HEALTH_VIEWED",
        entityId: registrationId,
      },
    });
    const health = await this.repo.db.healthSubmission.findUnique({
      where: { registrationId },
      select: { data: true },
    });
    return health?.data ?? {};
  }
  async healthList(
    organizationId: string,
    eventId: string,
    membership: Membership | undefined,
    authorization?: OrganizationAuthorization,
  ) {
    if (authorization) assertAction(authorization, "health.read", eventId);
    else
      assert(
        membership?.healthEventIds.includes(eventId),
        403,
        "Evento sem autorização de saúde.",
      );
    assert(
      await this.repo.db.event.findFirst({
        where: { id: eventId, organizationId },
      }),
      404,
      "Evento não encontrado.",
    );
    return this.repo.db.registration.findMany({
      where: {
        campaign: { eventId, event: { organizationId } },
        status: { notIn: ["CANCELLED", "REJECTED"] },
      },
      select: {
        id: true,
        protocol: true,
        person: { select: { name: true } },
        campaign: { select: { kind: true } },
      },
      orderBy: { person: { name: "asc" } },
    });
  }
  async manualLink(
    organizationId: string,
    registrationId: string,
    actorId: string,
    input: unknown,
    authorization?: OrganizationAuthorization,
  ) {
    const data = manualLinkSchema.parse(input);
    return this.repo.db.$transaction(async (tx) => {
      if (authorization)
        await reauthorize(tx, authorization, "organization.manage");
      await tx.$queryRaw`SELECT inscricao_id FROM inscricoes.inscricoes WHERE inscricao_id = ${registrationId}::uuid FOR UPDATE`;
      const registration = await tx.registration.findFirst({
        where: { id: registrationId, campaign: { event: { organizationId } } },
      });
      assert(registration, 404, "Inscrição não encontrada.");
      assert(!registration.accountId, 409, "A inscrição já está vinculada.");
      const candidates = await tx.account.findMany({
        where: { email: data.email },
        select: { id: true },
        take: 2,
      });
      assert(
        candidates.length === 1 &&
          (await this.verifyLinkAccountEmail(candidates[0].id, data.email)),
        422,
        "Peça à pessoa para entrar na plataforma com o e-mail verificado antes de realizar o vínculo.",
        "ACCOUNT_EMAIL_VERIFICATION_REQUIRED",
      );
      await tx.registration.update({
        where: { id: registrationId },
        data: { accountId: candidates[0].id },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "REGISTRATION_LINKED_BY_REVIEW",
          entityId: registrationId,
        },
      });
      await tx.statusHistory.create({
        data: {
          registrationId,
          actorId,
          fromStatus: registration.status,
          toStatus: registration.status,
          reason: `Vínculo após comprovação: ${data.reason}`,
        },
      });
      return { linked: true };
    });
  }
}
