import type { OrganizationAuthorization } from "../../core/access-policy.js";

export function canCopyRegistrationInvitation(
  auth: OrganizationAuthorization | undefined,
  target: {
    isVolunteer: boolean;
    eventId: string;
    departmentId: string | null;
  },
  legacyManager = false,
): boolean {
  if (!target.isVolunteer) return false;
  if (!auth) return legacyManager;
  return (
    auth.platformAdmin ||
    auth.organizer ||
    auth.generalEventIds.includes(target.eventId) ||
    auth.departmentScopes.some(
      ({ id, eventId }) =>
        id === target.departmentId && eventId === target.eventId,
    )
  );
}
