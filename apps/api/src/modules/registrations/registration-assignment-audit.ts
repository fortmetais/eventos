import type { RegistrationStatus } from "@prisma/client";

type AuditTeam = { id: string; name: string } | null;

function assignmentMode(team: AuditTeam, status: RegistrationStatus) {
  if (!team) return "NONE";
  return status === "APPROVED" || status === "CONFIRMED"
    ? "ALLOCATED"
    : "INDICATED";
}

/** Capture names inside the mutation transaction; current names are not history. */
export function assignmentAudit(
  kind: "DEPARTMENT" | "CAMPER_TEAM",
  before: AuditTeam,
  after: AuditTeam,
  beforeStatus: RegistrationStatus,
  afterStatus: RegistrationStatus = beforeStatus,
) {
  return {
    kind,
    before: { id: before?.id ?? null, name: before?.name ?? null },
    after: { id: after?.id ?? null, name: after?.name ?? null },
    beforeMode: assignmentMode(before, beforeStatus),
    afterMode: assignmentMode(after, afterStatus),
  };
}
