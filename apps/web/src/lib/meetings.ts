export type MeetingGroupKind = "DEPARTMENT" | "CAMPER_TEAM" | "COORDINATORS";
export type MeetingStatus = "OPEN" | "COMPLETED" | "CANCELLED";
export type MeetingPresence = "NOT_MARKED" | "PRESENT" | "ABSENT";
export interface MeetingGroup {
  key: string;
  groupKind: MeetingGroupKind;
  departmentId: string | null;
  camperTeamId: string | null;
  label: string;
}
export interface MeetingGroupTarget {
  groupKind: MeetingGroupKind;
  departmentIds?: string[];
  camperTeamId?: string;
}
export interface MeetingCandidate {
  identityKey: string;
  name: string;
  protocol: string | null;
  groupLabel: string | null;
}
export interface MeetingSummary {
  id: string;
  eventId: string;
  title: string;
  startsAt: string;
  timeZone: string;
  groupKind: MeetingGroupKind;
  departmentId: string | null;
  departmentIds?: string[];
  departments?: { id: string; name: string }[];
  camperTeamId: string | null;
  groupLabel: string;
  status: MeetingStatus;
  revision: number;
  notes: string;
  counts: { total: number; present: number; absent: number; notMarked: number };
  createdAt: string;
  updatedAt: string;
}
export interface MeetingAttendee extends MeetingCandidate {
  id: string;
  photo?: { available: boolean; editable: boolean; version: string };
  invitationPending?: boolean;
  departmentId?: string | null;
  presence: MeetingPresence;
  notes: string;
  revision: number;
  markedAt: string | null;
  excludedAt: string | null;
  outsideGroup: boolean;
}
export interface MeetingDetail {
  meeting: MeetingSummary;
  attendees: MeetingAttendee[];
  history: {
    id: string;
    action: string;
    actorName: string;
    createdAt: string;
    details: Record<string, unknown> | null;
  }[];
  capabilities: {
    edit: boolean;
    editMetadata?: boolean;
    manageMeeting?: boolean;
    reopen: boolean;
  };
}
export interface MeetingAttendanceDetail extends MeetingDetail {
  attendanceDepartmentCounts: Record<string, MeetingSummary["counts"]>;
  excludedAttendees: Pick<MeetingAttendee, "id" | "name">[];
}
export interface MeetingAttendancePage {
  items: MeetingAttendee[];
  total: number;
  page: number;
  pageSize: number;
}
export interface MeetingRosterPreview {
  revision: number;
  additions: MeetingCandidate[];
  departures: MeetingAttendee[];
}
export interface MeetingPage {
  items: MeetingSummary[];
  total: number;
  page: number;
  pageSize: number;
}
export const unassignedMeetingDepartment = {
  id: "unassigned",
  name: "Sem departamento identificado",
};

export function attendanceByDepartment(
  departments: NonNullable<MeetingSummary["departments"]>,
  attendees: MeetingAttendee[],
) {
  const groups = departments.map((department) => ({
    ...department,
    attendees: [] as MeetingAttendee[],
  }));
  const byId = new Map(groups.map((group) => [group.id, group]));
  const unassigned = byId.get(unassignedMeetingDepartment.id) ?? {
    ...unassignedMeetingDepartment,
    attendees: [] as MeetingAttendee[],
  };
  for (const person of attendees) {
    const group = person.departmentId
      ? byId.get(person.departmentId)
      : undefined;
    (group ?? unassigned).attendees.push(person);
  }
  if (!byId.has(unassigned.id) && unassigned.attendees.length)
    groups.push(unassigned);
  return groups;
}

export const meetingStatusLabels: Record<MeetingStatus, string> = {
  OPEN: "Aberta",
  COMPLETED: "Concluída",
  CANCELLED: "Cancelada",
};
export const presenceLabels: Record<MeetingPresence, string> = {
  NOT_MARKED: "Não marcada",
  PRESENT: "Presente",
  ABSENT: "Ausente",
};
export const meetingTimeZone = "America/Sao_Paulo";
export function meetingDateFields(iso: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: meetingTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    date: `${value("year")}-${value("month")}-${value("day")}`,
    time: `${value("hour")}:${value("minute")}`,
  };
}
/** Resolve wall-clock time in Brasília without using the browser's timezone. */
export function meetingStartsAt(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time))
    return null;
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(wall)) return null;
  let instant = wall;
  for (let i = 0; i < 3; i++) {
    const observed = meetingDateFields(new Date(instant).toISOString());
    const offset = Date.parse(`${observed.date}T${observed.time}:00Z`) - wall;
    if (offset === 0) break;
    instant -= offset;
  }
  const result = new Date(instant).toISOString();
  const observed = meetingDateFields(result);
  return observed.date === date && observed.time === time ? result : null;
}
export function meetingDateTime(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: meetingTimeZone,
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
}
export function meetingBase(organizationId: string, eventId: string) {
  return `/organizations/${organizationId}/events/${eventId}/meetings`;
}
export function candidateQuery(group: MeetingGroupTarget) {
  const query = new URLSearchParams({ groupKind: group.groupKind });
  if (group.departmentIds?.length)
    query.set("departmentIds", group.departmentIds.join(","));
  if (group.camperTeamId) query.set("camperTeamId", group.camperTeamId);
  return query.toString();
}
