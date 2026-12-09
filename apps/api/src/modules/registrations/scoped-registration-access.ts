import type { Prisma, PrismaClient } from "@prisma/client";
import { assert } from "../../core/errors.js";
import {
  assertAction,
  reauthorize,
  type OrganizationAuthorization,
  type ScopedAction,
} from "../../core/access-policy.js";

export function hasFullRegistrationRead(
  authorization: OrganizationAuthorization | undefined,
  eventId: string,
) {
  return (
    !authorization ||
    authorization.fullRegistrationEventIds === null ||
    authorization.fullRegistrationEventIds.includes(eventId)
  );
}

export function campaignInRegistrationScope(
  authorization: OrganizationAuthorization | undefined,
  eventId: string,
  kind: string,
) {
  if (hasFullRegistrationRead(authorization, eventId)) return true;
  return kind === "VOLUNTEER"
    ? authorization!.grantEventIds.includes(eventId)
    : authorization!.camperTeamScopes.some(
        (scope) => scope.eventId === eventId,
      );
}

/** Branch coordinators see the current ficha, without private import/audit evidence. */
export function scopedRegistrationView<
  T extends { campaign: { eventId: string } },
>(authorization: OrganizationAuthorization | undefined, registration: T) {
  return hasFullRegistrationRead(authorization, registration.campaign.eventId)
    ? registration
    : {
        ...registration,
        history: [],
        corrections: null,
        importData: null,
        consent: null,
      };
}

/** A write uses this inside its transaction, before taking resource locks. */
export async function requireRegistrationAction(
  db: PrismaClient | Prisma.TransactionClient,
  authorization: OrganizationAuthorization | undefined,
  registrationId: string,
  action: ScopedAction,
  lock = false,
) {
  if (!authorization) return;
  const current = lock
    ? await reauthorize(db, authorization, action)
    : authorization;
  const registration = await db.registration.findFirst({
    where: {
      id: registrationId,
      campaign: { event: { organizationId: current.organizationId } },
    },
    select: { campaign: { select: { eventId: true } } },
  });
  assert(registration, 404, "Inscrição não encontrada.");
  assertAction(current, action, registration.campaign.eventId);
}

export async function scopedRegistrationMutation<T>(
  db: PrismaClient,
  authorization: OrganizationAuthorization | undefined,
  registrationId: string,
  action: ScopedAction,
  write: (tx: PrismaClient | Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (!authorization) return write(db);
  return db.$transaction(async (tx) => {
    await requireRegistrationAction(
      tx,
      authorization,
      registrationId,
      action,
      true,
    );
    return write(tx);
  });
}
