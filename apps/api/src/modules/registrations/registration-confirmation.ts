import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient, RegistrationStatus } from "@prisma/client";
import { AppError, assert } from "../../core/errors.js";
import {
  basicTeam,
  DepartmentsRepository,
} from "../events/departments.repository.js";
import { CamperTeamsRepository } from "./camper-teams.repository.js";
import type { GuardianService } from "./guardian.service.js";
import { requiresGuardian } from "./guardian.validation.js";
import { basicCamperTeam } from "./registration-team.js";
import { assignmentAudit } from "./registration-assignment-audit.js";

export const guardianPendingInformation =
  "Autorização do responsável pendente: obrigatória antes do evento.";

export const confirmationRegistrationInclude = {
  campaign: { include: { event: true } },
  team: { select: basicTeam },
  camperTeam: { select: basicCamperTeam },
  consent: true,
  person: { select: { birthDate: true } },
} satisfies Prisma.RegistrationInclude;

type ConfirmationRegistration = Prisma.RegistrationGetPayload<{
  include: typeof confirmationRegistrationInclude;
}>;
type ConfirmationGuardians = Pick<
  GuardianService,
  "requireReady" | "requireSigned"
>;

function isMinor(registration: ConfirmationRegistration) {
  return requiresGuardian(
    registration.person.birthDate.toISOString().slice(0, 10),
    registration.campaign.event.startsAt,
  );
}

/** The caller holds the campaign and registration locks. */
export async function resolveConfirmationStatus(
  tx: Prisma.TransactionClient,
  registration: ConfirmationRegistration,
  guardians?: ConfirmationGuardians,
  requirePresence?: () => Promise<void>,
): Promise<"CONFIRMED" | "WAITLIST"> {
  if (registration.origin !== "IMPORT" && isMinor(registration)) {
    assert(guardians, 503, "A autorização de menores aguarda configuração.");
    await guardians.requireReady();
    await guardians.requireSigned(tx, registration.id);
  }
  await requirePresence?.();
  if (registration.campaign.kind === "VOLUNTEER")
    assert(
      registration.team?.eventId === registration.campaign.eventId,
      409,
      "Aloque o servo em um departamento antes da confirmação.",
    );
  if (registration.campaign.capacity === null) return "CONFIRMED";

  const confirmed = await tx.registration.count({
    where: { campaignId: registration.campaignId, status: "CONFIRMED" },
  });
  if (confirmed < registration.campaign.capacity) return "CONFIRMED";
  if (registration.campaign.allowWaitlist) return "WAITLIST";
  throw new AppError(409, "Não há vagas disponíveis.", "CAPACITY_REACHED");
}

export async function requireRegistrationTeamSpace(
  db: PrismaClient,
  tx: Prisma.TransactionClient,
  registration: ConfirmationRegistration,
  organizationId: string,
  departmentsReady: boolean,
) {
  if (
    registration.teamId &&
    departmentsReady &&
    registration.campaign.kind === "VOLUNTEER"
  )
    await new DepartmentsRepository(db).requireSpace(
      tx,
      organizationId,
      registration.campaign.eventId,
      registration.teamId,
      registration.id,
    );
  if (registration.camperTeamId && registration.campaign.kind === "CAMPER")
    await new CamperTeamsRepository(db).requireSpace(
      tx,
      organizationId,
      registration.campaignId,
      registration.camperTeamId,
      registration.id,
    );
}

export async function recordRegistrationDecision(
  tx: Prisma.TransactionClient,
  registration: ConfirmationRegistration,
  actorId: string,
  status: RegistrationStatus,
  reason: string,
  metadata: {
    origin: "MANUAL" | "AUTOMATIC";
    cause: "ADMIN_DECISION" | "PRESENCE_RESPONSE" | "ALLOCATION_AFTER_RESPONSE";
  } = { origin: "MANUAL", cause: "ADMIN_DECISION" },
) {
  let confirmedWithPendingInformation = false;
  if (status === "CONFIRMED" && registration.origin === "IMPORT") {
    let guardianPending = isMinor(registration);
    if (guardianPending) {
      const [result] = await tx.$queryRaw<{ ready: boolean }[]>`
        SELECT to_regclass('inscricoes.autorizacoes_responsavel') IS NOT NULL AS ready`;
      if (result?.ready)
        guardianPending = !(
          await tx.guardianAuthorization.findUnique({
            where: { registrationId: registration.id },
            select: { signedAt: true },
          })
        )?.signedAt;
    }
    const pending = (registration.importData as { pending?: unknown } | null)
      ?.pending;
    confirmedWithPendingInformation =
      !Array.isArray(pending) ||
      pending.length > 0 ||
      registration.consent?.accepted !== true ||
      guardianPending;
    if (confirmedWithPendingInformation) {
      reason +=
        "\nVaga confirmada com informações pendentes de candidatura importada. A complementação continua obrigatória.";
      if (guardianPending) reason += ` ${guardianPendingInformation}`;
    }
  }

  const historyId = randomUUID();
  const updated = await tx.registration.update({
    where: { id: registration.id },
    data: {
      status,
      // Returning to received/review preserves a non-reserving indication.
      ...(["REJECTED", "CANCELLED"].includes(status)
        ? { teamId: null, camperTeamId: null }
        : {}),
      history: {
        create: {
          id: historyId,
          actorId,
          fromStatus: registration.status,
          toStatus: status,
          reason,
        },
      },
    },
  });
  const audit = {
    organizationId: registration.campaign.event.organizationId,
    actorId,
    entityId: registration.id,
  };
  await tx.auditLog.create({
    data: {
      ...audit,
      action: `REGISTRATION_${status}`,
      details: {
        version: 1,
        historyId,
        ...metadata,
        ...(["REJECTED", "CANCELLED"].includes(status) &&
        (registration.team || registration.camperTeam)
          ? {
              assignment: assignmentAudit(
                registration.campaign.kind === "CAMPER"
                  ? "CAMPER_TEAM"
                  : "DEPARTMENT",
                registration.campaign.kind === "CAMPER"
                  ? registration.camperTeam
                  : registration.team,
                null,
                registration.status,
                status,
              ),
            }
          : {}),
      },
    },
  });
  if (confirmedWithPendingInformation)
    await tx.auditLog.create({
      data: {
        ...audit,
        action: "REGISTRATION_CONFIRMED_WITH_PENDING_INFORMATION",
      },
    });
  return { updated, historyId, confirmedWithPendingInformation };
}

const automaticActor = {
  id: "3e303ff1-5e1a-557a-8420-5ec1e858278e",
  email: "confirmacao.automatica@fac.invalid",
  profile: { name: "Sistema FAC" },
};

/** The active acceptance notice and the registration are checked under lock. */
export async function confirmFromPresence(
  db: PrismaClient,
  tx: Prisma.TransactionClient,
  registrationId: string,
  guardians?: ConfirmationGuardians,
  expectedNoticeId?: string,
  cause:
    "PRESENCE_RESPONSE" | "ALLOCATION_AFTER_RESPONSE" = "PRESENCE_RESPONSE",
) {
  const registration = await tx.registration.findUniqueOrThrow({
    where: { id: registrationId },
    include: confirmationRegistrationInclude,
  });
  if (
    registration.status !== "APPROVED" ||
    registration.campaign.event.status !== "PUBLISHED"
  )
    return null;

  const notice = await tx.decisionNotice.findFirst({
    where: { registrationId, kind: "ACEITE", revokedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, confirmedAt: true, declinedAt: true },
  });
  if (
    !notice?.confirmedAt ||
    notice.declinedAt ||
    (expectedNoticeId && notice.id !== expectedNoticeId)
  )
    return null;

  try {
    if (
      (await resolveConfirmationStatus(tx, registration, guardians)) !==
      "CONFIRMED"
    )
      return null;
    await requireRegistrationTeamSpace(
      db,
      tx,
      registration,
      registration.campaign.event.organizationId,
      await new DepartmentsRepository(db).ready(tx),
    );
  } catch (error) {
    // A prerequisite can block the vacancy without discarding the response.
    if (error instanceof AppError) return null;
    throw error;
  }

  await tx.account.createMany({ data: [automaticActor], skipDuplicates: true });
  const { updated } = await recordRegistrationDecision(
    tx,
    registration,
    automaticActor.id,
    "CONFIRMED",
    "Confirmação automática após a resposta “Vou participar” pelo convite.",
    { origin: "AUTOMATIC", cause },
  );
  return updated;
}
