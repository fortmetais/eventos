import type { Prisma } from "@prisma/client";
import type { OrganizationAuthorization } from "../../core/access-policy.js";
import type { MeetingGroup } from "./meetings.validation.js";

export function managesMeetingGroup(
  auth: OrganizationAuthorization,
  eventId: string,
  group: MeetingGroup,
) {
  if (
    auth.platformAdmin ||
    auth.organizer ||
    auth.generalEventIds.includes(eventId)
  )
    return true;
  if (group.groupKind === "DEPARTMENT")
    return auth.departmentScopes.some(
      (s) => s.eventId === eventId && s.id === group.departmentId,
    );
  if (group.groupKind === "CAMPER_TEAM")
    return auth.camperTeamScopes.some(
      (s) => s.eventId === eventId && s.id === group.camperTeamId,
    );
  return false;
}

export function meetingScope(
  auth: OrganizationAuthorization,
  eventId: string,
): Prisma.EventMeetingWhereInput {
  const base = { organizationId: auth.organizationId, eventId };
  if (
    auth.platformAdmin ||
    auth.organizer ||
    auth.generalEventIds.includes(eventId)
  )
    return base;
  return {
    ...base,
    OR: [
      {
        groupKind: "DEPARTMENT",
        departmentId: {
          in: auth.departmentScopes
            .filter((s) => s.eventId === eventId)
            .map((s) => s.id),
        },
      },
      {
        groupKind: "CAMPER_TEAM",
        camperTeamId: {
          in: auth.camperTeamScopes
            .filter((s) => s.eventId === eventId)
            .map((s) => s.id),
        },
      },
    ],
  };
}

export function meetingGroupKey(group: MeetingGroup) {
  return group.groupKind === "DEPARTMENT"
    ? `DEPARTMENT:${group.departmentId}`
    : group.groupKind === "CAMPER_TEAM"
      ? `CAMPER_TEAM:${group.camperTeamId}`
      : "COORDINATORS";
}
