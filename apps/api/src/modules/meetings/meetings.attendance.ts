import { Prisma } from "@prisma/client";
import type { AccessDatabase } from "../../core/access-policy.js";
import {
  normalizeNameSql,
  normalizeSearch,
} from "../registrations/registrations.repository.js";
import {
  meetingDepartmentIds,
  type MeetingScopeGroup,
} from "./meetings.policy.js";
import type { MeetingAttendanceFilters } from "./meetings.validation.js";

export const meetingAttendeeInclude = {
  registrationInvitation: { select: { registrationId: true } },
} satisfies Prisma.MeetingAttendeeInclude;

export type MeetingAttendeeRow = Prisma.MeetingAttendeeGetPayload<{
  include: typeof meetingAttendeeInclude;
}>;

export function meetingAttendeeScope(
  meetingId: string,
  visibleDepartmentIds: string[] | null,
) {
  return {
    meetingId,
    ...(visibleDepartmentIds !== null && {
      departmentId: { in: visibleDepartmentIds },
    }),
  } satisfies Prisma.MeetingAttendeeWhereInput;
}

export async function readMeetingAttendancePage(
  db: AccessDatabase,
  meeting: MeetingScopeGroup & { id: string },
  visibleDepartmentIds: string[] | null,
  input: MeetingAttendanceFilters,
) {
  const departments = visibleDepartmentIds ?? meetingDepartmentIds(meeting);
  const departmentOrder =
    departments.length > 0
      ? Prisma.sql`array_position(ARRAY[${Prisma.join(departments.map((id) => Prisma.sql`${id}::uuid`))}], a.departamento_id) NULLS LAST,`
      : Prisma.empty;
  const clauses = [
    Prisma.sql`a.reuniao_id = ${meeting.id}::uuid AND a.retirado_em IS NULL`,
  ];
  if (visibleDepartmentIds !== null)
    clauses.push(
      visibleDepartmentIds.length
        ? Prisma.sql`a.departamento_id IN (${Prisma.join(visibleDepartmentIds.map((id) => Prisma.sql`${id}::uuid`))})`
        : Prisma.sql`FALSE`,
    );
  if (input.presence) clauses.push(Prisma.sql`a.presenca = ${input.presence}`);
  if (input.q)
    clauses.push(
      Prisma.sql`strpos(${normalizeNameSql(Prisma.sql`a.nome_original`)}, ${normalizeSearch(input.q)}) > 0`,
    );
  if (input.departmentId === "unassigned") {
    clauses.push(
      meeting.groupKind !== "DEPARTMENT"
        ? Prisma.sql`FALSE`
        : departments.length
          ? Prisma.sql`(a.departamento_id IS NULL OR a.departamento_id NOT IN (${Prisma.join(departments.map((id) => Prisma.sql`${id}::uuid`))}))`
          : Prisma.sql`TRUE`,
    );
  } else if (input.departmentId) {
    clauses.push(
      departments.includes(input.departmentId)
        ? Prisma.sql`a.departamento_id = ${input.departmentId}::uuid`
        : Prisma.sql`FALSE`,
    );
  }
  const [page] = await db.$queryRaw<{ ids: string[]; total: number }[]>`
    WITH matched AS (
      SELECT a.participante_reuniao_id, a.nome_original, a.departamento_id
      FROM eventos.participantes_reuniao a
      WHERE ${Prisma.join(clauses, " AND ")}
    ) SELECT
      (SELECT count(*)::int FROM matched) AS total,
      ARRAY(SELECT a.participante_reuniao_id FROM matched a
        ORDER BY ${departmentOrder} a.nome_original ASC, a.participante_reuniao_id ASC
        LIMIT ${input.pageSize} OFFSET ${(input.page - 1) * input.pageSize}) AS ids`;
  const rows = page.ids.length
    ? await db.meetingAttendee.findMany({
        where: {
          ...meetingAttendeeScope(meeting.id, visibleDepartmentIds),
          id: { in: page.ids },
          excludedAt: null,
        },
        include: meetingAttendeeInclude,
      })
    : [];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = page.ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
  return { rows: ordered, total: page.total };
}
