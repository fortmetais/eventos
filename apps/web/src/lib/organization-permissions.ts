import type { Membership } from "./types";

export interface OrganizationAuthorization {
  roleLabel: string;
  scopedRole: string | null;
  permissions: string[];
  eventPermissions: Record<string, string[]>;
  visibleEventIds: string[] | null;
  departmentIds: string[];
  camperTeamIds: string[];
  canManageAccess: boolean;
}

export type PermissionContext = {
  membership?: Membership | null;
  authorization?: OrganizationAuthorization;
};

/** New roles use only capabilities returned by the API. The fallback preserves
 * older API responses and the existing legacy screen behavior. */
export function canOrganizationAction(
  context: PermissionContext,
  action: string,
  eventId?: string | null,
  flags: { eventsEnabled?: boolean } = {},
) {
  if (context.authorization) {
    return (
      context.authorization.permissions.includes(action) ||
      Boolean(
        eventId &&
        context.authorization.eventPermissions[eventId]?.includes(action),
      )
    );
  }
  const member = context.membership;
  if (!member || member.active === false) return false;
  if (action === "health.read")
    return Boolean(eventId && member.healthEventIds.includes(eventId));
  if (member.role === "ORGANIZER") return true;
  if (action === "event.read")
    return (
      member.role === "SECRETARY" ||
      Boolean(
        member.role === "HEALTH" &&
        (eventId
          ? member.healthEventIds.includes(eventId)
          : member.healthEventIds.length),
      )
    );
  if (member.role !== "SECRETARY") return false;
  if (["registration.read", "guardian.manage"].includes(action)) return true;
  return action === "registration.decide" && flags.eventsEnabled === true;
}

export function hasOrganizationAction(
  context: PermissionContext,
  action: string,
  flags: { eventsEnabled?: boolean } = {},
) {
  return (
    canOrganizationAction(context, action, undefined, flags) ||
    [
      ...new Set([
        ...Object.keys(context.authorization?.eventPermissions ?? {}),
        ...(context.authorization
          ? []
          : (context.membership?.healthEventIds ?? [])),
      ]),
    ].some((id) => canOrganizationAction(context, action, id, flags))
  );
}
