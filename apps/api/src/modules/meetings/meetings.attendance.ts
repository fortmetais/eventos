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
import { registrationPhotoFields } from "../media/registration-photo.js";

const attendeeRegistration = {
  ...registrationPhotoFields,
  origin: true,
  teamId: true,
  person: { select: { name: true } },
} satisfies Prisma.RegistrationSelect;

export const meetingAttendeeInclude = {
  registrationInvitation: {
    select: {
      registrationId: true,
      registration: { select: attendeeRegistration },
    },
  },
  registration: {
    select: attendeeRegistration,
  },
} satisfies Prisma.MeetingAttendeeInclude;

export type MeetingAttendeeRow = Prisma.MeetingAttendeeGetPayload<{
  include: typeof meetingAttendeeInclude;
}>;

export function meetingAttendeeRegistration(row: MeetingAttendeeRow) {
  return row.registrationInvitation?.registration ?? row.registration;
}

export function meetingAttendeeName(row: MeetingAttendeeRow) {
  return (
    row.registrationInvitation?.registration?.person.name ??
    (row.registration?.origin === "ADMIN_INVITE"
      ? row.registration.person.name
      : row.nameSnapshot)
  );
}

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
  const displayName = Prisma.sql`coalesce(p.nome, a.nome_original)`;
  if (visibleDepartmentIds !== null)
    clauses.push(
      visibleDepartmentIds.length
        ? Prisma.sql`a.departamento_id IN (${Prisma.join(visibleDepartmentIds.map((id) => Prisma.sql`${id}::uuid`))})`
        : Prisma.sql`FALSE`,
    );
  if (input.presence) clauses.push(Prisma.sql`a.presenca = ${input.presence}`);
  if (input.q)
    clauses.push(
      Prisma.sql`strpos(${normalizeNameSql(displayName)}, ${normalizeSearch(input.q)}) > 0`,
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
      SELECT a.participante_reuniao_id, ${displayName} AS nome, a.departamento_id
      FROM eventos.participantes_reuniao a
      LEFT JOIN inscricoes.convites_inscricao i ON i.convite_inscricao_id = a.convite_inscricao_id
      LEFT JOIN inscricoes.inscricoes r ON r.inscricao_id = coalesce(a.inscricao_id, i.inscricao_id)
        AND r.origem = 'ADMIN_INVITE'
      LEFT JOIN pessoas.pessoas p ON p.pessoa_id = r.pessoa_id
      WHERE ${Prisma.join(clauses, " AND ")}
    ) SELECT
      (SELECT count(*)::int FROM matched) AS total,
      ARRAY(SELECT a.participante_reuniao_id FROM matched a
        ORDER BY ${departmentOrder} a.nome ASC, a.participante_reuniao_id ASC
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
