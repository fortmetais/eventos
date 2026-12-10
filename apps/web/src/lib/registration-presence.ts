import type { Registration, RegistrationDecisionSummary } from "./types";

export type PresenceRegistration = Pick<
  Registration,
  "origin" | "status" | "decisionSummary"
>;

export function effectiveRegistrationPresence(
  registration: PresenceRegistration | null | undefined,
  notice: RegistrationDecisionSummary["notice"] | undefined,
) {
  if (
    !registration ||
    (registration.status !== "APPROVED" && registration.status !== "CONFIRMED")
  )
    return null;

  const avulsa = registration.origin === "ADMIN_INVITE";
  if (
    notice?.kind === "ACEITE" &&
    (notice.active || (avulsa && notice.revokedAt === null))
  ) {
    if (notice.declinedAt)
      return { answer: "NAO_IREI" as const, respondedAt: notice.declinedAt };
    if (notice.confirmedAt)
      return { answer: "VOU" as const, respondedAt: notice.confirmedAt };
  }

  return avulsa ? { answer: "VOU" as const, respondedAt: null } : null;
}
