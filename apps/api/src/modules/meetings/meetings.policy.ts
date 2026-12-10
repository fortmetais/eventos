import type { EventMeeting, Prisma } from "@prisma/client";
import type { OrganizationAuthorization } from "../../core/access-policy.js";
import type { MeetingGroup } from "./meetings.validation.js";

type DepartmentScope = {
  departmentId?: string | null;
  departmentIds?: string[];
  additionalDepartments?: readonly { departmentId: string }[];
};
export type MeetingScopeGroup = DepartmentScope & {
  groupKind: string;
  camperTeamId?: string | null;
};

export function meetingDepartmentIds(group: DepartmentScope) {
  return (
    group.departmentIds ??
    (group.departmentId
      ? [
          group.departmentId,
          ...(group.additionalDepartments ?? []).map((row) => row.departmentId),
        ]
      : [])
  );
}

export function availableMeetingDepartments(
  auth: OrganizationAuthorization,
  eventId: string,
) {
  return auth.departmentScopes
    .filter((scope) => scope.eventId === eventId)
    .map((scope) => scope.id);
}

export function hasMeetingEventScope(
  auth: OrganizationAuthorization,
  eventId: string,
) {
  return (
    auth.platformAdmin ||
    auth.organizer ||
    auth.generalEventIds.includes(eventId)
  );
}

export function visibleMeetingDepartmentIds(
  auth: OrganizationAuthorization,
  eventId: string,
  group: MeetingScopeGroup,
) {
  if (group.groupKind !== "DEPARTMENT" || hasMeetingEventScope(auth, eventId))
    return null;
  const assigned = new Set(availableMeetingDepartments(auth, eventId));
  return meetingDepartmentIds(group).filter((id) => assigned.has(id));
}

export function managesMeetingGroup(
  auth: OrganizationAuthorization,
  eventId: string,
  group: MeetingScopeGroup,
) {
  if (hasMeetingEventScope(auth, eventId)) return true;
  if (group.groupKind === "DEPARTMENT") {
    const selected = meetingDepartmentIds(group);
    const available = new Set(availableMeetingDepartments(auth, eventId));
    return selected.length > 0 && selected.every((id) => available.has(id));
  }
  if (group.groupKind === "CAMPER_TEAM")
    return auth.camperTeamScopes.some(
      (s) => s.eventId === eventId && s.id === group.camperTeamId,
    );
  return false;
}

export const meetingManagementLevels = {
  none: 0,
  groupCoordinator: 1,
  generalCoordinator: 2,
  organizer: 3,
  platformAdmin: 4,
} as const;

export function meetingManagementLevel(
  auth: OrganizationAuthorization,
  meeting: Pick<
    EventMeeting,
    "organizationId" | "eventId" | "groupKind" | "departmentId" | "camperTeamId"
  > &
    DepartmentScope,
) {
  if (auth.organizationId !== meeting.organizationId)
    return meetingManagementLevels.none;
  if (auth.platformAdmin) return meetingManagementLevels.platformAdmin;
  if (auth.organizer) return meetingManagementLevels.organizer;
  if (auth.generalEventIds.includes(meeting.eventId))
    return meetingManagementLevels.generalCoordinator;
  return managesMeetingGroup(auth, meeting.eventId, meeting)
    ? meetingManagementLevels.groupCoordinator
    : meetingManagementLevels.none;
}

export function meetingScope(
  auth: OrganizationAuthorization,
  eventId: string,
): Prisma.EventMeetingWhereInput {
  const base = { organizationId: auth.organizationId, eventId };
  if (hasMeetingEventScope(auth, eventId)) return base;
  const departmentIds = availableMeetingDepartments(auth, eventId);
  return {
    ...base,
    OR: [
      {
        groupKind: "DEPARTMENT",
        OR: [
          { departmentId: { in: departmentIds } },
          {
            additionalDepartments: {
              some: { departmentId: { in: departmentIds } },
            },
          },
        ],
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
    ? `DEPARTMENT:${meetingDepartmentIds(group).join(",")}`
    : group.groupKind === "CAMPER_TEAM"
      ? `CAMPER_TEAM:${group.camperTeamId}`
      : "COORDINATORS";
}
