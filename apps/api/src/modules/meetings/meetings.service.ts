import {
  Prisma,
  type EventMeeting,
  type MeetingAttendee,
  type PrismaClient,
} from "@prisma/client";
import { assert, AppError } from "../../core/errors.js";
import {
  effectiveGrantInclude,
  resolveOrganizationAuthorization,
  canAction,
  registrationWhere,
  type AccessDatabase,
  type OrganizationAuthorization,
  type ScopedAccessOptions,
} from "../../core/access-policy.js";
import { grantIneligibilityReason } from "../access-management/access-grant-eligibility.js";
import { json } from "../../core/security.js";
import {
  meetingAttendeeInclude,
  meetingAttendeeName,
  meetingAttendeeRegistration,
  meetingAttendeeScope,
  readMeetingAttendancePage,
  type MeetingAttendeeRow,
} from "./meetings.attendance.js";
import {
  availableMeetingDepartments,
  hasMeetingEventScope,
  managesMeetingGroup,
  meetingDepartmentIds,
  meetingGroupKey,
  meetingManagementLevel,
  meetingManagementLevels,
  meetingScope,
  visibleMeetingDepartmentIds,
  type MeetingScopeGroup,
} from "./meetings.policy.js";
import {
  attendeeUpdateInput,
  candidateGroupQuery,
  lifecycleInput,
  meetingAttendanceQuery,
  meetingCreateInput,
  meetingQuery,
  meetingUpdateInput,
  rosterInput,
  rosterPreviewInput,
  type MeetingDetailMode,
  type MeetingGroup,
} from "./meetings.validation.js";
import {
  registrationPhotoId,
  registrationPhotoTargetFields,
  canEditRegistrationPhoto,
} from "../media/registration-photo.js";

const meetingScopeInclude = {
  department: { select: { name: true } },
  additionalDepartments: {
    orderBy: [{ department: { name: "asc" } }, { departmentId: "asc" }],
    select: { departmentId: true, department: { select: { name: true } } },
  },
} satisfies Prisma.EventMeetingInclude;
type ScopedMeeting = Prisma.EventMeetingGetPayload<{
  include: typeof meetingScopeInclude;
}>;
export type MeetingGalleryScope = readonly [
  actorId: string,
  organizationId: string,
  eventId: string,
  meetingId: string,
];
type MeetingDepartmentSummary = { id: string; name: string };
type AttendanceCounts = ReturnType<typeof emptyAttendanceCounts>;
const emptyAttendanceCounts = () => ({
  total: 0,
  present: 0,
  absent: 0,
  notMarked: 0,
});

function countAttendance(
  counts: AttendanceCounts,
  presence: string,
  quantity = 1,
) {
  counts.total += quantity;
  if (presence === "PRESENT") counts.present += quantity;
  if (presence === "ABSENT") counts.absent += quantity;
  if (presence === "NOT_MARKED") counts.notMarked += quantity;
}

type Candidate = {
  identityKey: string;
  personId: string | null;
  registrationId: string | null;
  registrationInvitationId: string | null;
  accountId: string | null;
  name: string;
  protocol: string | null;
  groupLabel: string | null;
  departmentId: string | null;
};
const publicCandidate = (c: Candidate) => ({
  identityKey: c.identityKey,
  name: c.name,
  protocol: c.protocol,
  groupLabel: c.groupLabel,
  ...(c.registrationInvitationId
    ? { invitationPending: !c.registrationId }
    : {}),
});
const conflict = () =>
  new AppError(
    409,
    "Esta reunião foi alterada por outro gestor. Atualize os dados antes de salvar.",
    "MEETING_CONFLICT",
  );
type ParticipantIdentity = Pick<
  Candidate,
  | "identityKey"
  | "personId"
  | "registrationId"
  | "registrationInvitationId"
  | "accountId"
>;
const samePerson = (
  candidate: ParticipantIdentity,
  attendee: ParticipantIdentity,
) =>
  candidate.identityKey === attendee.identityKey ||
  Boolean(candidate.personId && candidate.personId === attendee.personId) ||
  Boolean(
    candidate.registrationInvitationId &&
    candidate.registrationInvitationId === attendee.registrationInvitationId,
  ) ||
  Boolean(
    candidate.registrationId &&
    candidate.registrationId === attendee.registrationId,
  ) ||
  Boolean(candidate.accountId && candidate.accountId === attendee.accountId);

export class MeetingsService {
  constructor(
    private db: PrismaClient,
    private accessOptions: ScopedAccessOptions,
    private enabled = false,
  ) {}

  async ready(db: AccessDatabase = this.db) {
    const [row] = await db.$queryRaw<
      { ready: boolean }[]
    >`SELECT to_regclass('eventos.reunioes') IS NOT NULL
          AND to_regclass('eventos.participantes_reuniao') IS NOT NULL
          AND to_regclass('eventos.departamentos_reuniao') IS NOT NULL
          AND to_regclass('inscricoes.convites_inscricao') IS NOT NULL
          AND to_regprocedure('eventos.incluir_avulsas_na_chamada(uuid)') IS NOT NULL
          AND to_regprocedure('eventos.validar_departamento_atual_participante_reuniao()') IS NOT NULL
          AND (
            SELECT count(*) = 2 FROM information_schema.columns
            WHERE table_schema='eventos' AND table_name='participantes_reuniao'
              AND column_name IN ('departamento_id', 'convite_inscricao_id')
          ) AS ready`;
    return row?.ready === true;
  }

  private async authorize(
    db: AccessDatabase,
    actorId: string,
    organizationId: string,
    eventId: string,
  ) {
    assert(this.enabled, 404, "Recurso indisponível.");
    assert(
      await this.ready(db),
      503,
      "A estrutura de reuniões ainda não está disponível.",
      "MEETINGS_NOT_READY",
    );
    const auth = await resolveOrganizationAuthorization(
      db,
      actorId,
      organizationId,
      this.accessOptions,
    );
    assert(
      canAction(auth, "meeting.read", eventId),
      403,
      "Seu acesso não permite gerenciar reuniões neste evento.",
      "SCOPED_ACCESS_DENIED",
    );
    assert(
      await db.event.findFirst({
        where: { id: eventId, organizationId },
        select: { id: true },
      }),
      404,
      "Evento não encontrado.",
    );
    return auth;
  }

  private async verifyGroup(
    db: AccessDatabase,
    auth: OrganizationAuthorization,
    eventId: string,
    group: MeetingGroup,
  ) {
    assert(
      managesMeetingGroup(auth, eventId, group),
      404,
      "Grupo não encontrado.",
    );
    if (group.groupKind === "DEPARTMENT") {
      const ids = meetingDepartmentIds(group);
      const count = await db.team.count({
        where: { id: { in: ids }, eventId },
      });
      assert(count === ids.length, 404, "Departamento não encontrado.");
    }
    if (group.groupKind === "CAMPER_TEAM") {
      const row = await db.camperTeam.findFirst({
        where: {
          id: group.camperTeamId!,
          campaign: { eventId, kind: "CAMPER" },
        },
        select: { id: true },
      });
      assert(row, 404, "Equipe não encontrada.");
    }
  }

  async options(actorId: string, organizationId: string, eventId: string) {
    const auth = await this.authorize(
      this.db,
      actorId,
      organizationId,
      eventId,
    );
    const all =
      auth.platformAdmin ||
      auth.organizer ||
      auth.generalEventIds.includes(eventId);
    const [departments, teams] = await Promise.all([
      this.db.team.findMany({
        where: {
          eventId,
          ...(all
            ? {}
            : {
                id: {
                  in: availableMeetingDepartments(auth, eventId),
                },
              }),
        },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      this.db.camperTeam.findMany({
        where: {
          campaign: { eventId, kind: "CAMPER" },
          ...(all
            ? {}
            : {
                id: {
                  in: auth.camperTeamScopes
                    .filter((s) => s.eventId === eventId)
                    .map((s) => s.id),
                },
              }),
        },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
    ]);
    const groups = [
      ...(all
        ? [
            {
              key: "COORDINATORS",
              groupKind: "COORDINATORS",
              departmentId: null,
              camperTeamId: null,
              label: "Coordenação do evento",
            },
          ]
        : []),
      ...departments.map((d) => ({
        key: `DEPARTMENT:${d.id}`,
        groupKind: "DEPARTMENT",
        departmentId: d.id,
        camperTeamId: null,
        label: d.name,
      })),
      ...teams.map((d) => ({
        key: `CAMPER_TEAM:${d.id}`,
        groupKind: "CAMPER_TEAM",
        departmentId: null,
        camperTeamId: d.id,
        label: d.name,
      })),
    ];
    return { groups };
  }

  private async candidates(
    db: AccessDatabase,
    organizationId: string,
    eventId: string,
    group: MeetingScopeGroup,
    existing: MeetingAttendee[] = [],
  ): Promise<Candidate[]> {
    let rows: Candidate[];
    if (group.groupKind !== "COORDINATORS") {
      const byDepartment = group.groupKind === "DEPARTMENT";
      if (!byDepartment && !group.camperTeamId) return [];
      const departmentIds = meetingDepartmentIds(group);
      const campaign = {
        eventId,
        event: { organizationId },
        kind: byDepartment ? ("VOLUNTEER" as const) : ("CAMPER" as const),
      };
      // Read pending invitations first: a concurrent submission can then be
      // deduplicated by invitation without temporarily losing its attendee.
      const invitations = await db.registrationInvitation.findMany({
        where: {
          organizationId,
          campaign,
          completedAt: null,
          registrationId: null,
          revokedAt: null,
          ...(byDepartment
            ? { departmentId: { in: departmentIds } }
            : { camperTeamId: group.camperTeamId }),
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          departmentId: true,
          camperTeamId: true,
        },
      });
      const registrations = await db.registration.findMany({
        where: {
          status: { in: ["APPROVED", "CONFIRMED"] },
          campaign,
          ...(byDepartment
            ? { teamId: { in: departmentIds } }
            : { camperTeamId: group.camperTeamId }),
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          accountId: true,
          personId: true,
          protocol: true,
          invitation: { select: { id: true } },
          person: { select: { name: true } },
          team: { select: { id: true, name: true } },
          camperTeam: { select: { name: true } },
        },
      });
      rows = registrations.map((r) => ({
        identityKey: `person:${r.personId}`,
        personId: r.personId,
        registrationId: r.id,
        registrationInvitationId: r.invitation?.id ?? null,
        accountId: r.accountId,
        name: r.person.name,
        protocol: r.protocol,
        groupLabel: r.team?.name ?? r.camperTeam?.name ?? null,
        departmentId: byDepartment ? (r.team?.id ?? null) : null,
      }));
      if (invitations.length) {
        const groups = byDepartment
          ? await db.team.findMany({
              where: { eventId, id: { in: departmentIds } },
              select: { id: true, name: true },
            })
          : await db.camperTeam.findMany({
              where: {
                id: group.camperTeamId!,
                campaign: { eventId, kind: "CAMPER" },
              },
              select: { id: true, name: true },
            });
        const labels = new Map(groups.map((team) => [team.id, team.name]));
        for (const invitation of invitations) {
          rows.push({
            identityKey: `invitation:${invitation.id}`,
            personId: null,
            registrationId: null,
            registrationInvitationId: invitation.id,
            accountId: null,
            name: invitation.name,
            protocol: null,
            groupLabel:
              labels.get(
                invitation.departmentId ?? invitation.camperTeamId ?? "",
              ) ?? null,
            departmentId: invitation.departmentId,
          });
        }
      }
    } else {
      const grants = await db.eventAccessGrant.findMany({
        where: {
          organizationId,
          eventId,
          status: { in: ["ACTIVE", "PENDING_ACCOUNT"] },
          role: { in: ["DEPARTMENT_COORDINATOR", "TEAM_COORDINATOR"] },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        include: {
          ...effectiveGrantInclude,
          sourceRegistration: {
            select: {
              id: true,
              personId: true,
              accountId: true,
              teamId: true,
              status: true,
              protocol: true,
              person: { select: { name: true } },
              campaign: { select: { eventId: true, kind: true } },
            },
          },
          department: { select: { id: true, eventId: true, name: true } },
          camperTeam: {
            select: {
              id: true,
              campaignId: true,
              name: true,
              campaign: { select: { eventId: true, kind: true } },
            },
          },
        },
      });
      rows = grants
        .filter(
          (g) => grantIneligibilityReason(g, g.status === "ACTIVE") === null,
        )
        .flatMap((g) => {
          const r = g.sourceRegistration;
          if (!r) return [];
          return [
            {
              identityKey: `person:${r.personId}`,
              personId: r.personId,
              registrationId: r.id,
              registrationInvitationId: null,
              accountId: r.accountId,
              name: r.person.name,
              protocol: r.protocol,
              groupLabel: g.department?.name ?? g.camperTeam?.name ?? null,
              departmentId: null,
            },
          ];
        });
    }
    const chosen: Candidate[] = [];
    for (const row of rows) {
      const duplicate = chosen.find((c) => samePerson(c, row));
      if (duplicate) {
        if (group.groupKind === "DEPARTMENT") continue;
        const labels = new Set([
          ...(duplicate.groupLabel?.split(" · ") ?? []),
          ...(row.groupLabel?.split(" · ") ?? []),
        ]);
        duplicate.groupLabel = [...labels].join(" · ") || null;
        continue;
      }
      const snapshot =
        (row.registrationInvitationId &&
          existing.find(
            (a) => a.registrationInvitationId === row.registrationInvitationId,
          )) ||
        existing.find((a) => samePerson(row, a));
      chosen.push(
        snapshot ? { ...row, identityKey: snapshot.identityKey } : row,
      );
    }
    return chosen.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }

  async candidateOptions(
    actorId: string,
    organizationId: string,
    eventId: string,
    input: unknown,
  ) {
    const group = candidateGroupQuery.parse(input);
    const auth = await this.authorize(
      this.db,
      actorId,
      organizationId,
      eventId,
    );
    await this.verifyGroup(this.db, auth, eventId, group);
    const rows = await this.candidates(this.db, organizationId, eventId, group);
    return { items: rows.map(publicCandidate), total: rows.length };
  }

  private async summary(
    db: AccessDatabase,
    meeting: ScopedMeeting,
    counts: AttendanceCounts,
    visibleDepartmentIds: string[] | null,
  ) {
    const departments = [
      ...(meeting.departmentId && meeting.department
        ? [{ id: meeting.departmentId, name: meeting.department.name }]
        : []),
      ...meeting.additionalDepartments.map(({ departmentId, department }) => ({
        id: departmentId,
        name: department.name,
      })),
    ].filter(
      ({ id }) =>
        visibleDepartmentIds === null || visibleDepartmentIds.includes(id),
    );
    const groupLabel =
      meeting.groupKind === "DEPARTMENT"
        ? departments.map(({ name }) => name).join(", ")
        : meeting.groupKind === "CAMPER_TEAM"
          ? ((
              await db.camperTeam.findUnique({
                where: { id: meeting.camperTeamId! },
                select: { name: true },
              })
            )?.name ?? "Equipe")
          : "Coordenação do evento";
    return {
      id: meeting.id,
      eventId: meeting.eventId,
      title: meeting.title,
      startsAt: meeting.startsAt,
      timeZone: meeting.timeZone,
      groupKind: meeting.groupKind,
      departmentId: departments[0]?.id ?? null,
      departmentIds: departments.map(({ id }) => id),
      departments,
      camperTeamId: meeting.camperTeamId,
      groupLabel,
      status: meeting.status,
      revision: meeting.revision,
      notes: meeting.notes,
      counts,
      createdAt: meeting.createdAt,
      updatedAt: meeting.updatedAt,
    };
  }

  async list(
    actorId: string,
    organizationId: string,
    eventId: string,
    query: unknown,
  ) {
    const input = meetingQuery.parse(query);
    const auth = await this.authorize(
      this.db,
      actorId,
      organizationId,
      eventId,
    );
    const filters: Prisma.Sql[] = [
      Prisma.sql`m.organizacao_id=${organizationId}::uuid AND m.evento_id=${eventId}::uuid`,
    ];
    const fullEventScope = hasMeetingEventScope(auth, eventId);
    const departmentIds = availableMeetingDepartments(auth, eventId);
    const allowedDepartments = departmentIds.length
      ? Prisma.join(departmentIds.map((id) => Prisma.sql`${id}::uuid`))
      : null;
    const visibleDepartment = (column: Prisma.Sql) => {
      if (fullEventScope) return Prisma.sql`TRUE`;
      return allowedDepartments
        ? Prisma.sql`${column} IN (${allowedDepartments})`
        : Prisma.sql`FALSE`;
    };
    if (!fullEventScope) {
      const scopes = auth.camperTeamScopes
        .filter((s) => s.eventId === eventId)
        .map(
          (s) =>
            Prisma.sql`(m.tipo_grupo='CAMPER_TEAM' AND m.equipe_campista_id=${s.id}::uuid)`,
        );
      if (allowedDepartments) {
        scopes.push(Prisma.sql`(m.tipo_grupo='DEPARTMENT' AND (
          ${visibleDepartment(Prisma.sql`m.departamento_id`)}
          OR EXISTS (
            SELECT 1 FROM eventos.departamentos_reuniao dr
            WHERE dr.reuniao_id=m.reuniao_id
              AND ${visibleDepartment(Prisma.sql`dr.departamento_id`)}
          )))`);
      }
      filters.push(
        scopes.length
          ? Prisma.sql`(${Prisma.join(scopes, " OR ")})`
          : Prisma.sql`FALSE`,
      );
    }
    if (input.status) filters.push(Prisma.sql`m.situacao=${input.status}`);
    if (input.from)
      filters.push(Prisma.sql`m.inicio_em>=${new Date(input.from)}`);
    if (input.to) filters.push(Prisma.sql`m.inicio_em<=${new Date(input.to)}`);
    if (input.groupKey) {
      const [kind, id] = input.groupKey.split(":");
      filters.push(
        kind === "DEPARTMENT"
          ? Prisma.sql`m.tipo_grupo='DEPARTMENT'
            AND ${visibleDepartment(Prisma.sql`${id}::uuid`)}
            AND (
              m.departamento_id=${id}::uuid OR EXISTS (
                SELECT 1 FROM eventos.departamentos_reuniao dr
                WHERE dr.reuniao_id=m.reuniao_id AND dr.departamento_id=${id}::uuid
              )
            )`
          : kind === "CAMPER_TEAM"
            ? Prisma.sql`m.tipo_grupo='CAMPER_TEAM' AND m.equipe_campista_id=${id}::uuid`
            : Prisma.sql`m.tipo_grupo='COORDINATORS'`,
      );
    }
    if (input.q) {
      const normalized = input.q
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      filters.push(Prisma.sql`POSITION(${normalized} IN lower(translate(m.titulo,
        'ÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäåéèêëíìîïóòôõöúùûüçņ̃́̀̂̃̈̊',
        'AAAAAAEEEEIIIIOOOOOUUUUCNaaaaaaeeeeiiiiooooouuuucn'))) > 0`);
    }
    const filtered = Prisma.sql`WITH filtered AS (SELECT m.* FROM eventos.reunioes m WHERE ${Prisma.join(filters, " AND ")})`;
    type ListRow = Pick<
      EventMeeting,
      | "id"
      | "eventId"
      | "title"
      | "startsAt"
      | "timeZone"
      | "groupKind"
      | "departmentId"
      | "camperTeamId"
      | "status"
      | "revision"
      | "notes"
      | "createdAt"
      | "updatedAt"
    > & {
      departmentIds: string[];
      departments: MeetingDepartmentSummary[];
      groupLabel: string;
      total: number;
      present: number;
      absent: number;
      notMarked: number;
    };
    const [items, totals] = await Promise.all([
      this.db.$queryRaw<ListRow[]>(Prisma.sql`${filtered}, page AS (
        SELECT * FROM filtered ORDER BY inicio_em DESC,reuniao_id LIMIT ${input.pageSize} OFFSET ${(input.page - 1) * input.pageSize}
      ), counts AS (
        SELECT a.reuniao_id,COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE a.presenca='PRESENT')::int AS present,
          COUNT(*) FILTER (WHERE a.presenca='ABSENT')::int AS absent,
          COUNT(*) FILTER (WHERE a.presenca='NOT_MARKED')::int AS "notMarked"
        FROM eventos.participantes_reuniao a JOIN page p ON p.reuniao_id=a.reuniao_id
        WHERE a.retirado_em IS NULL
          AND (p.tipo_grupo<>'DEPARTMENT' OR ${visibleDepartment(Prisma.sql`a.departamento_id`)})
        GROUP BY a.reuniao_id
      ) SELECT p.reuniao_id AS id,p.evento_id AS "eventId",p.titulo AS title,p.inicio_em AS "startsAt",p.fuso_horario AS "timeZone",
        p.tipo_grupo AS "groupKind",(dept.ids)[1] AS "departmentId",p.equipe_campista_id AS "camperTeamId",
        p.situacao AS status,p.revisao AS revision,p.observacao AS notes,p.criado_em AS "createdAt",p.atualizado_em AS "updatedAt",
        COALESCE(dept.ids,ARRAY[]::text[]) AS "departmentIds",
        COALESCE(dept.items,'[]'::json) AS departments,
        CASE WHEN p.tipo_grupo='DEPARTMENT' THEN dept.names
          ELSE COALESCE(t.nome,'Coordenação do evento') END AS "groupLabel",COALESCE(c.total,0)::int AS total,
        COALESCE(c.present,0)::int AS present,COALESCE(c.absent,0)::int AS absent,COALESCE(c."notMarked",0)::int AS "notMarked"
        FROM page p LEFT JOIN counts c ON c.reuniao_id=p.reuniao_id
        LEFT JOIN eventos.equipes_campistas t ON t.equipe_campista_id=p.equipe_campista_id
        LEFT JOIN LATERAL (
          SELECT ARRAY_AGG(d.equipe_id::text ORDER BY grp.pos,d.nome,d.equipe_id) AS ids,
            STRING_AGG(d.nome,', ' ORDER BY grp.pos,d.nome,d.equipe_id) AS names,
            JSON_AGG(JSON_BUILD_OBJECT('id',d.equipe_id,'name',d.nome)
              ORDER BY grp.pos,d.nome,d.equipe_id) AS items
          FROM (
            SELECT p.departamento_id, 0 AS pos
            UNION ALL
            SELECT dr.departamento_id, 1 AS pos FROM eventos.departamentos_reuniao dr
            WHERE dr.reuniao_id=p.reuniao_id
          ) grp JOIN eventos.equipes d ON d.equipe_id=grp.departamento_id
          WHERE ${visibleDepartment(Prisma.sql`d.equipe_id`)}
        ) dept ON p.tipo_grupo='DEPARTMENT'
        ORDER BY p.inicio_em DESC,p.reuniao_id`),
      this.db.$queryRaw<{ total: number }[]>(
        Prisma.sql`${filtered} SELECT COUNT(*)::int AS total FROM filtered`,
      ),
    ]);
    return {
      items: items.map(({ total, present, absent, notMarked, ...meeting }) => ({
        ...meeting,
        counts: { total, present, absent, notMarked },
      })),
      total: totals[0]?.total ?? 0,
      page: input.page,
      pageSize: input.pageSize,
    };
  }

  private async meeting(
    db: AccessDatabase,
    auth: OrganizationAuthorization,
    eventId: string,
    meetingId: string,
  ) {
    const meeting = await db.eventMeeting.findFirst({
      where: { AND: [meetingScope(auth, eventId), { id: meetingId }] },
      include: meetingScopeInclude,
    });
    assert(meeting, 404, "Reunião não encontrada.");
    return meeting;
  }

  private attendee(
    row: MeetingAttendeeRow,
    current: Candidate[],
    groupLabel = row.groupLabelSnapshot,
  ) {
    const participant = current.find(
      (c) =>
        samePerson(c, row) &&
        (!row.departmentId || row.departmentId === c.departmentId),
    );
    return {
      id: row.id,
      identityKey: row.identityKey,
      name: meetingAttendeeName(row),
      protocol:
        row.protocolSnapshot ??
        (row.registrationInvitationId ? participant?.protocol : null) ??
        null,
      groupLabel,
      departmentId: row.departmentId,
      presence: row.presence,
      notes: row.notes,
      revision: row.revision,
      markedAt: row.markedAt,
      excludedAt: row.excludedAt,
      outsideGroup: !participant,
      ...(row.registrationInvitationId
        ? {
            invitationPending: !(
              row.registrationInvitation?.registrationId ||
              participant?.registrationId
            ),
          }
        : {}),
    };
  }

  private async displayAttendees(
    db: AccessDatabase,
    auth: OrganizationAuthorization,
    meeting: ScopedMeeting,
    rows: MeetingAttendeeRow[],
    visibleDepartmentIds: string[] | null,
  ) {
    if (!rows.length) return [];
    const current = await this.candidates(
      db,
      meeting.organizationId,
      meeting.eventId,
      visibleDepartmentIds
        ? { ...meeting, departmentIds: visibleDepartmentIds }
        : meeting,
      rows,
    );
    const redactGroupLabel =
      visibleDepartmentIds !== null && meeting.additionalDepartments.length > 0;
    const names = new Map(
      meeting.additionalDepartments.map(({ departmentId, department }) => [
        departmentId,
        department.name,
      ]),
    );
    if (meeting.departmentId && meeting.department)
      names.set(meeting.departmentId, meeting.department.name);
    return rows.map((row) => {
      const participant = this.attendee(
        row,
        current,
        redactGroupLabel
          ? (names.get(row.departmentId ?? "") ?? null)
          : row.groupLabelSnapshot,
      );
      const registration = meetingAttendeeRegistration(row);
      const mayView = Boolean(
        registration &&
        (hasMeetingEventScope(auth, meeting.eventId) ||
          !participant.outsideGroup),
      );
      const photoId =
        registration && mayView ? registrationPhotoId(registration) : null;
      return {
        ...participant,
        photo: {
          available: Boolean(photoId),
          editable: Boolean(
            registration &&
            mayView &&
            canEditRegistrationPhoto(
              auth,
              meeting.eventId,
              registration.teamId,
            ),
          ),
          version: photoId ?? "none",
        },
      };
    });
  }

  async attendance(
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
    query: unknown,
  ) {
    const input = meetingAttendanceQuery.parse(query);
    const auth = await this.authorize(
      this.db,
      actorId,
      organizationId,
      eventId,
    );
    const meeting = await this.meeting(this.db, auth, eventId, meetingId);
    const visible = visibleMeetingDepartmentIds(auth, eventId, meeting);
    const { rows, total } = await readMeetingAttendancePage(
      this.db,
      meeting,
      visible,
      input,
    );
    return {
      items: await this.displayAttendees(this.db, auth, meeting, rows, visible),
      total,
      page: input.page,
      pageSize: input.pageSize,
    };
  }

  private async attendanceSummary(
    db: AccessDatabase,
    meeting: ScopedMeeting,
    visible: string[] | null,
  ) {
    const scope = meetingAttendeeScope(meeting.id, visible);
    const [groups, excluded] = await Promise.all([
      db.meetingAttendee.groupBy({
        by: ["departmentId", "presence"],
        where: { ...scope, excludedAt: null },
        _count: { _all: true },
      }),
      db.meetingAttendee.findMany({
        where: { ...scope, excludedAt: { not: null } },
        include: meetingAttendeeInclude,
        orderBy: [{ nameSnapshot: "asc" }, { id: "asc" }],
      }),
    ]);
    const counts = emptyAttendanceCounts();
    const known = new Set(visible ?? meetingDepartmentIds(meeting));
    const attendanceDepartmentCounts: Record<string, AttendanceCounts> = {};
    for (const group of groups) {
      countAttendance(counts, group.presence, group._count._all);
      if (meeting.groupKind !== "DEPARTMENT") continue;
      const id =
        group.departmentId && known.has(group.departmentId)
          ? group.departmentId
          : "unassigned";
      const department = (attendanceDepartmentCounts[id] ??=
        emptyAttendanceCounts());
      countAttendance(department, group.presence, group._count._all);
    }
    return {
      counts,
      attendanceDepartmentCounts,
      excludedAttendees: excluded.map((row) => ({
        id: row.id,
        name: meetingAttendeeName(row),
      })),
    };
  }

  private async canEditMetadata(
    db: AccessDatabase,
    auth: OrganizationAuthorization,
    meeting: ScopedMeeting,
  ) {
    const actorLevel = meetingManagementLevel(auth, meeting);
    if (!actorLevel) return false;
    if (auth.actorId === meeting.createdBy) return true;

    const minimumCreatorLevel =
      meeting.groupKind === "COORDINATORS"
        ? meetingManagementLevels.generalCoordinator
        : meetingManagementLevels.groupCoordinator;
    if (actorLevel <= minimumCreatorLevel) return false;
    try {
      const creatorAuth = await resolveOrganizationAuthorization(
        db,
        meeting.createdBy,
        meeting.organizationId,
        this.accessOptions,
      );
      const creatorLevel = Math.max(
        minimumCreatorLevel,
        meetingManagementLevel(creatorAuth, meeting),
      );
      return actorLevel > creatorLevel;
    } catch (error) {
      if (error instanceof AppError && error.status === 403) {
        // A revogação do criador mantém a reunião sob supervisão do mesmo grupo.
        return actorLevel > minimumCreatorLevel;
      }
      throw error;
    }
  }

  private async detail(
    db: AccessDatabase,
    auth: OrganizationAuthorization,
    meeting: ScopedMeeting,
    mode?: MeetingDetailMode,
    updatedAttendee?: MeetingAttendeeRow,
  ) {
    const visibleDepartmentIds = visibleMeetingDepartmentIds(
      auth,
      meeting.eventId,
      meeting,
    );
    const managesMeeting = managesMeetingGroup(auth, meeting.eventId, meeting);
    const canViewHistory =
      visibleDepartmentIds === null ||
      meeting.additionalDepartments.length === 0;
    const compact = mode === "summary";
    const rows = compact
      ? updatedAttendee
        ? [updatedAttendee]
        : []
      : await db.meetingAttendee.findMany({
          where: meetingAttendeeScope(meeting.id, visibleDepartmentIds),
          include: meetingAttendeeInclude,
          orderBy: [{ nameSnapshot: "asc" }, { id: "asc" }],
        });
    const aggregates = compact
      ? await this.attendanceSummary(db, meeting, visibleDepartmentIds)
      : null;
    const counts = aggregates?.counts ?? emptyAttendanceCounts();
    if (!aggregates) {
      for (const row of rows)
        if (!row.excludedAt) countAttendance(counts, row.presence);
    }
    const history = canViewHistory
      ? await db.auditLog.findMany({
          where: {
            organizationId: meeting.organizationId,
            entityId: meeting.id,
            action: { startsWith: "MEETING_" },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: {
            id: true,
            action: true,
            details: true,
            createdAt: true,
            actor: { select: { profile: true } },
          },
        })
      : [];
    const summary = await this.summary(
      db,
      meeting,
      counts,
      visibleDepartmentIds,
    );
    return {
      meeting: summary,
      attendees: await this.displayAttendees(
        db,
        auth,
        meeting,
        rows,
        visibleDepartmentIds,
      ),
      ...(aggregates && {
        attendanceDepartmentCounts: aggregates.attendanceDepartmentCounts,
        excludedAttendees: aggregates.excludedAttendees,
      }),
      history: history.map(({ actor, ...entry }) => ({
        ...entry,
        actorName:
          actor.profile &&
          typeof actor.profile === "object" &&
          !Array.isArray(actor.profile) &&
          typeof actor.profile.name === "string"
            ? actor.profile.name
            : "Gestor da paróquia",
      })),
      capabilities: {
        edit: meeting.status === "OPEN",
        manageMeeting: managesMeeting && meeting.status === "OPEN",
        editMetadata:
          managesMeeting &&
          meeting.status === "OPEN" &&
          (await this.canEditMetadata(db, auth, meeting)),
        reopen: managesMeeting && meeting.status === "COMPLETED",
      },
    };
  }

  async get(
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
    mode?: MeetingDetailMode,
  ) {
    const auth = await this.authorize(
      this.db,
      actorId,
      organizationId,
      eventId,
    );
    return this.detail(
      this.db,
      auth,
      await this.meeting(this.db, auth, eventId, meetingId),
      mode,
    );
  }

  /** Reconcile derived membership, without allowing the caller to choose other groups. */
  async synchronize(
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
    mode?: MeetingDetailMode,
  ) {
    return this.write(actorId, organizationId, eventId, async (tx, auth) => {
      const meeting = await this.locked(tx, auth, eventId, meetingId, {
        allowClosed: true,
      });
      const current = await this.synchronizeAttendees(tx, actorId, meeting);
      return this.detail(tx, auth, current, mode);
    });
  }

  private async synchronizeAttendees(
    tx: Prisma.TransactionClient,
    actorId: string,
    meeting: ScopedMeeting,
  ) {
    // Coordinator meetings may contain an explicitly chosen subset of people.
    if (meeting.status !== "OPEN" || meeting.groupKind === "COORDINATORS")
      return meeting;
    const rows = await tx.meetingAttendee.findMany({
      where: { meetingId: meeting.id },
    });
    const candidates = await this.candidates(
      tx,
      meeting.organizationId,
      meeting.eventId,
      meeting,
      rows,
    );
    const active = new Set<string>();
    const additions: Candidate[] = [];
    const updates: { prior: MeetingAttendee; candidate: Candidate }[] = [];
    for (const candidate of candidates) {
      const prior = rows.find((row) => samePerson(candidate, row));
      if (!prior) {
        additions.push(candidate);
        continue;
      }
      active.add(prior.id);
      const changedGroup =
        prior.departmentId !== candidate.departmentId ||
        prior.groupLabelSnapshot !== candidate.groupLabel;
      if (!prior.excludedAt && !changedGroup) continue;
      updates.push({ prior, candidate });
    }
    const departures = rows.filter(
      (row) => !row.excludedAt && !active.has(row.id),
    );
    if (!additions.length && !updates.length && !departures.length)
      return meeting;
    const audit = await this.audit(
      tx,
      actorId,
      meeting,
      "MEETING_ROSTER_SYNCHRONIZED",
      {
        added: additions.map((candidate) => candidate.identityKey),
        restored: updates
          .filter(({ prior }) => prior.excludedAt)
          .map(({ prior }) => prior.id),
        excluded: departures.map((row) => row.id),
        moved: updates.map(({ prior, candidate }) => ({
          id: prior.id,
          before: {
            departmentId: prior.departmentId,
            groupLabel: prior.groupLabelSnapshot,
          },
          after: {
            departmentId: candidate.departmentId,
            groupLabel: candidate.groupLabel,
          },
        })),
      },
    );
    // Archiving a marked row requires this exact audit record in the same transaction.
    await tx.$queryRaw`SELECT set_config('fac.meeting_roster_sync', ${audit.id}, true)`;
    if (additions.length)
      await tx.meetingAttendee.createMany({
        data: additions.map((candidate) =>
          this.createAttendee(meeting.id, candidate),
        ),
      });
    const transfers = new Map<
      string,
      { candidate: Candidate; ids: string[] }
    >();
    for (const { prior, candidate } of updates) {
      const key = JSON.stringify([
        candidate.departmentId,
        candidate.groupLabel,
      ]);
      const transfer = transfers.get(key) ?? { candidate, ids: [] };
      transfer.ids.push(prior.id);
      transfers.set(key, transfer);
    }
    for (const { candidate, ids } of transfers.values()) {
      await tx.meetingAttendee.updateMany({
        where: { meetingId: meeting.id, id: { in: ids } },
        data: {
          departmentId: candidate.departmentId,
          groupLabelSnapshot: candidate.groupLabel,
          excludedAt: null,
          revision: { increment: 1 },
        },
      });
    }
    if (departures.length)
      await tx.meetingAttendee.updateMany({
        where: {
          meetingId: meeting.id,
          id: { in: departures.map((row) => row.id) },
        },
        data: { excludedAt: new Date(), revision: { increment: 1 } },
      });
    const next = await tx.eventMeeting.update({
      where: { id: meeting.id },
      include: meetingScopeInclude,
      data: { revision: { increment: 1 }, updatedBy: actorId },
    });
    return next;
  }

  async photoRegistration(
    db: AccessDatabase,
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
    attendeeId: string,
    editing = false,
  ) {
    const auth = await this.authorize(db, actorId, organizationId, eventId);
    const meeting = await this.meeting(db, auth, eventId, meetingId);
    const row = await db.meetingAttendee.findFirst({
      where: {
        ...meetingAttendeeScope(
          meeting.id,
          visibleMeetingDepartmentIds(auth, eventId, meeting),
        ),
        id: attendeeId,
        excludedAt: null,
      },
      include: meetingAttendeeInclude,
    });
    const registrationId = row && meetingAttendeeRegistration(row)?.id;
    assert(
      registrationId,
      404,
      "A foto estará disponível quando a ficha do participante for concluída.",
    );
    const registration = await db.registration.findFirst({
      where: {
        AND: [
          registrationWhere(auth),
          {
            id: registrationId,
            campaign: { eventId, event: { organizationId } },
          },
        ],
      },
      select: registrationPhotoTargetFields,
    });
    assert(registration, 404, "Participante indisponível para o seu acesso.");
    if (editing)
      assert(
        canEditRegistrationPhoto(auth, eventId, registration.teamId),
        403,
        "Somente a coordenação geral ou do departamento pode alterar esta foto.",
      );
    return { registration, auth };
  }

  async readGalleryScope(
    [actorId, organizationId, eventId, meetingId]: MeetingGalleryScope,
  ) {
    const auth = await this.authorize(this.db, actorId, organizationId, eventId);
    const meeting = await this.meeting(this.db, auth, eventId, meetingId);
    const canManage =
      meeting.status === "OPEN" &&
      managesMeetingGroup(auth, eventId, meeting) &&
      (await this.canEditMetadata(this.db, auth, meeting));
    return { status: meeting.status, canManage };
  }

  async writeGallery<T>(
    [actorId, organizationId, eventId, meetingId]: MeetingGalleryScope,
    operation: (
      tx: Prisma.TransactionClient,
      audit: (
        action: "MEETING_PHOTO_ADDED" | "MEETING_PHOTO_REMOVED",
        photoId: string,
      ) => Promise<unknown>,
    ) => Promise<T>,
  ) {
    return this.write(actorId, organizationId, eventId, async (tx, auth) => {
      const meeting = await this.locked(tx, auth, eventId, meetingId, {
        fullAccess: true,
      });
      await this.assertCanEditMetadata(tx, auth, meeting);
      return operation(tx, (action, photoId) =>
        this.audit(tx, actorId, meeting, action, { photoId }),
      );
    });
  }

  private async audit(
    db: AccessDatabase,
    actorId: string,
    meeting: EventMeeting,
    action: string,
    details: unknown,
  ) {
    return db.auditLog.create({
      data: {
        organizationId: meeting.organizationId,
        actorId,
        action,
        entityId: meeting.id,
        details: json(details),
      },
    });
  }

  private async write<T>(
    actorId: string,
    organizationId: string,
    eventId: string,
    operation: (
      tx: Prisma.TransactionClient,
      auth: OrganizationAuthorization,
    ) => Promise<T>,
  ): Promise<T> {
    await this.authorize(this.db, actorId, organizationId, eventId);
    return this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT organizacao_id FROM organizacoes.organizacoes WHERE organizacao_id=${organizationId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT evento_id FROM eventos.eventos WHERE evento_id=${eventId}::uuid AND organizacao_id=${organizationId}::uuid FOR UPDATE`;
        const auth = await this.authorize(tx, actorId, organizationId, eventId);
        return operation(tx, auth);
      },
      { timeout: 20000 },
    );
  }

  private async locked(
    tx: Prisma.TransactionClient,
    auth: OrganizationAuthorization,
    eventId: string,
    meetingId: string,
    options: {
      revision?: number;
      allowClosed?: boolean;
      fullAccess?: boolean;
    } = {},
  ) {
    await tx.$queryRaw`SELECT reuniao_id FROM eventos.reunioes WHERE reuniao_id=${meetingId}::uuid AND organizacao_id=${auth.organizationId}::uuid AND evento_id=${eventId}::uuid FOR UPDATE`;
    const meeting = await this.meeting(tx, auth, eventId, meetingId);
    if (options.fullAccess) this.assertManagesMeeting(auth, meeting);
    if (options.revision !== undefined && meeting.revision !== options.revision)
      throw conflict();
    assert(
      options.allowClosed || meeting.status === "OPEN",
      409,
      "Esta reunião está encerrada. Reabra para alterar.",
      "MEETING_CLOSED",
    );
    return meeting;
  }

  private assertManagesMeeting(
    auth: OrganizationAuthorization,
    meeting: ScopedMeeting,
  ) {
    assert(
      managesMeetingGroup(auth, meeting.eventId, meeting),
      403,
      "A alteração da reunião exige acesso a todos os departamentos envolvidos.",
      "MEETING_MANAGEMENT_DENIED",
    );
  }

  private createAttendee(meetingId: string, c: Candidate) {
    return {
      meetingId,
      departmentId: c.departmentId,
      identityKey: c.identityKey,
      personId: c.personId,
      registrationId: c.registrationId,
      registrationInvitationId: c.registrationId
        ? null
        : c.registrationInvitationId,
      accountId: c.accountId,
      nameSnapshot: c.name,
      protocolSnapshot: c.protocol,
      groupLabelSnapshot: c.groupLabel,
    };
  }

  async create(
    actorId: string,
    organizationId: string,
    eventId: string,
    raw: unknown,
    mode?: MeetingDetailMode,
  ) {
    const input = meetingCreateInput.parse(raw);
    return this.write(actorId, organizationId, eventId, async (tx, auth) => {
      await this.verifyGroup(tx, auth, eventId, input);
      const candidates = await this.candidates(
        tx,
        organizationId,
        eventId,
        input,
      );
      const keys = input.participantKeys
        ? new Set(input.participantKeys)
        : null;
      assert(
        !keys ||
          [...keys].every((key) =>
            candidates.some((c) => c.identityKey === key),
          ),
        409,
        "A lista de participantes mudou. Atualize e confira a seleção.",
        "MEETING_ROSTER_CHANGED",
      );
      const [departmentId, ...additionalDepartments] =
        meetingDepartmentIds(input);
      const meeting = await tx.eventMeeting.create({
        include: meetingScopeInclude,
        data: {
          organizationId,
          eventId,
          groupKind: input.groupKind,
          departmentId: departmentId ?? null,
          additionalDepartments: additionalDepartments.length
            ? {
                createMany: {
                  data: additionalDepartments.map((departmentId) => ({
                    departmentId,
                  })),
                },
              }
            : undefined,
          camperTeamId: input.camperTeamId ?? null,
          title: input.title,
          startsAt: new Date(input.startsAt),
          timeZone: input.timeZone,
          notes: input.notes,
          createdBy: actorId,
          updatedBy: actorId,
        },
      });
      const selected = candidates.filter(
        (c) => !keys || keys.has(c.identityKey),
      );
      if (selected.length)
        await tx.meetingAttendee.createMany({
          data: selected.map((c) => this.createAttendee(meeting.id, c)),
        });
      await this.audit(tx, actorId, meeting, "MEETING_CREATED", {
        title: meeting.title,
        startsAt: meeting.startsAt,
        groupKey: meetingGroupKey(input),
        participants: selected.length,
      });
      return this.detail(tx, auth, meeting, mode);
    });
  }

  private async assertCanEditMetadata(
    db: AccessDatabase,
    auth: OrganizationAuthorization,
    meeting: ScopedMeeting,
  ) {
    assert(
      await this.canEditMetadata(db, auth, meeting),
      403,
      "A edição é reservada a quem criou a reunião ou a gestores com nível de acesso superior.",
      "MEETING_EDIT_DENIED",
    );
  }

  async update(
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
    raw: unknown,
    mode?: MeetingDetailMode,
  ) {
    const input = meetingUpdateInput.parse(raw);
    return this.write(actorId, organizationId, eventId, async (tx, auth) => {
      const meeting = await this.locked(tx, auth, eventId, meetingId, {
        revision: input.revision,
        fullAccess: true,
      });
      await this.assertCanEditMetadata(tx, auth, meeting);
      const next = await tx.eventMeeting.update({
        where: { id: meeting.id },
        include: meetingScopeInclude,
        data: {
          title: input.title,
          startsAt: input.startsAt ? new Date(input.startsAt) : undefined,
          notes: input.notes,
          revision: { increment: 1 },
          updatedBy: actorId,
        },
      });
      await this.audit(tx, actorId, meeting, "MEETING_UPDATED", {
        before: {
          title: meeting.title,
          startsAt: meeting.startsAt,
          notes: meeting.notes,
        },
        after: {
          title: next.title,
          startsAt: next.startsAt,
          notes: next.notes,
        },
      });
      return this.detail(tx, auth, next, mode);
    });
  }

  async updateAttendee(
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
    attendeeId: string,
    raw: unknown,
    mode?: MeetingDetailMode,
  ) {
    const input = attendeeUpdateInput.parse(raw);
    return this.write(actorId, organizationId, eventId, async (tx, auth) => {
      const locked = await this.locked(tx, auth, eventId, meetingId);
      const meeting = await this.synchronizeAttendees(tx, actorId, locked);
      const departmentIds = visibleMeetingDepartmentIds(auth, eventId, meeting);
      const row = await tx.meetingAttendee.findFirst({
        where: {
          id: attendeeId,
          meetingId,
          excludedAt: null,
          ...(departmentIds ? { departmentId: { in: departmentIds } } : {}),
        },
        include: meetingAttendeeInclude,
      });
      assert(row, 404, "Participante não encontrado nesta reunião.");
      if (row.revision !== input.revision) throw conflict();
      const nextPresence = input.presence ?? row.presence;
      const changed = nextPresence !== row.presence;
      if (!changed && (input.notes === undefined || input.notes === row.notes))
        return this.detail(tx, auth, meeting, mode, row);
      const updated = await tx.meetingAttendee.update({
        where: { id: row.id },
        include: meetingAttendeeInclude,
        data: {
          presence: input.presence,
          notes: input.notes,
          ...(changed
            ? {
                markedBy: nextPresence === "NOT_MARKED" ? null : actorId,
                markedAt: nextPresence === "NOT_MARKED" ? null : new Date(),
              }
            : {}),
          revision: { increment: 1 },
        },
      });
      const next = await tx.eventMeeting.update({
        where: { id: meeting.id },
        include: meetingScopeInclude,
        data: { revision: { increment: 1 }, updatedBy: actorId },
      });
      await this.audit(tx, actorId, meeting, "MEETING_ATTENDANCE_UPDATED", {
        attendeeId: row.id,
        departmentId: row.departmentId,
        name: row.nameSnapshot,
        before: { presence: row.presence, notes: row.notes },
        after: { presence: nextPresence, notes: input.notes ?? row.notes },
      });
      return this.detail(tx, auth, next, mode, updated);
    });
  }

  async lifecycle(
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
    raw: unknown,
    mode?: MeetingDetailMode,
  ) {
    const input = lifecycleInput.parse(raw);
    return this.write(actorId, organizationId, eventId, async (tx, auth) => {
      const meeting = await this.locked(tx, auth, eventId, meetingId, {
        revision: input.revision,
        allowClosed: true,
        fullAccess: true,
      });
      assert(
        input.action === "reopen"
          ? meeting.status === "COMPLETED"
          : meeting.status === "OPEN",
        409,
        "Esta mudança não está disponível para a situação atual.",
        "MEETING_CLOSED",
      );
      const status =
        input.action === "reopen"
          ? "OPEN"
          : input.action === "complete"
            ? "COMPLETED"
            : "CANCELLED";
      // Take the final membership snapshot under the same event/meeting locks.
      // Reopening resumes synchronization only after the meeting becomes OPEN.
      if (meeting.status === "OPEN")
        await this.synchronizeAttendees(tx, actorId, meeting);
      const next = await tx.eventMeeting.update({
        where: { id: meeting.id },
        include: meetingScopeInclude,
        data: { status, revision: { increment: 1 }, updatedBy: actorId },
      });
      await this.audit(
        tx,
        actorId,
        meeting,
        `MEETING_${input.action === "reopen" ? "REOPENED" : input.action === "complete" ? "COMPLETED" : "CANCELLED"}`,
        { before: meeting.status, after: status },
      );
      const current =
        status === "OPEN"
          ? await this.synchronizeAttendees(tx, actorId, next)
          : next;
      return this.detail(tx, auth, current, mode);
    });
  }

  private async rosterChanges(
    db: AccessDatabase,
    auth: OrganizationAuthorization,
    meeting: ScopedMeeting,
  ) {
    const rows = await db.meetingAttendee.findMany({
      where: { meetingId: meeting.id },
      include: meetingAttendeeInclude,
    });
    const departmentIds = visibleMeetingDepartmentIds(
      auth,
      meeting.eventId,
      meeting,
    );
    const canAccess = (row: MeetingAttendee) =>
      departmentIds === null ||
      (row.departmentId !== null && departmentIds.includes(row.departmentId));
    const candidates = await this.candidates(
      db,
      meeting.organizationId,
      meeting.eventId,
      meeting,
      rows,
    );
    const additions = candidates.filter(
      (c) =>
        !rows.some((a) => samePerson(c, a) && (!a.excludedAt || !canAccess(a))),
    );
    const departures = rows.filter(
      (a) =>
        canAccess(a) &&
        !a.excludedAt &&
        !candidates.some((c) => samePerson(c, a)),
    );
    return { rows, candidates, additions, departures };
  }

  async rosterPreview(
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
    raw: unknown,
  ) {
    const input = rosterPreviewInput.parse(raw);
    const auth = await this.authorize(
      this.db,
      actorId,
      organizationId,
      eventId,
    );
    const meeting = await this.meeting(this.db, auth, eventId, meetingId);
    this.assertManagesMeeting(auth, meeting);
    if (meeting.revision !== input.revision) throw conflict();
    assert(
      meeting.status === "OPEN",
      409,
      "Reabra a reunião para atualizar os participantes.",
      "MEETING_CLOSED",
    );
    const changes = await this.rosterChanges(this.db, auth, meeting);
    return {
      revision: meeting.revision,
      additions: changes.additions.map(publicCandidate),
      departures: changes.departures.map((a) =>
        this.attendee(a, changes.candidates),
      ),
    };
  }

  async roster(
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
    raw: unknown,
    mode?: MeetingDetailMode,
  ) {
    const input = rosterInput.parse(raw);
    return this.write(actorId, organizationId, eventId, async (tx, auth) => {
      const meeting = await this.locked(tx, auth, eventId, meetingId, {
        revision: input.revision,
        fullAccess: true,
      });
      const changes = await this.rosterChanges(tx, auth, meeting);
      const addKeys = new Set(input.addKeys),
        removeIds = new Set(input.removeIds);
      assert(
        [...addKeys].every((key) =>
          changes.additions.some((c) => c.identityKey === key),
        ),
        409,
        "Os participantes disponíveis mudaram. Confira novamente.",
        "MEETING_ROSTER_CHANGED",
      );
      assert(
        [...removeIds].every((id) =>
          changes.departures.some(
            (a) =>
              a.id === id && a.presence === "NOT_MARKED" && !a.notes.trim(),
          ),
        ),
        409,
        "Presenças e observações registradas devem ser preservadas.",
        "MEETING_ROSTER_EVIDENCE",
      );
      for (const c of changes.additions.filter((c) =>
        addKeys.has(c.identityKey),
      )) {
        const prior = changes.rows.find((a) => samePerson(c, a));
        if (prior)
          await tx.meetingAttendee.update({
            where: { id: prior.id },
            data: { excludedAt: null, revision: { increment: 1 } },
          });
        else
          await tx.meetingAttendee.create({
            data: this.createAttendee(meeting.id, c),
          });
      }
      if (removeIds.size)
        await tx.meetingAttendee.updateMany({
          where: { id: { in: [...removeIds] }, meetingId: meeting.id },
          data: { excludedAt: new Date(), revision: { increment: 1 } },
        });
      const next = await tx.eventMeeting.update({
        where: { id: meeting.id },
        include: meetingScopeInclude,
        data: { revision: { increment: 1 }, updatedBy: actorId },
      });
      await this.audit(tx, actorId, meeting, "MEETING_ROSTER_UPDATED", {
        added: [...addKeys],
        excluded: [...removeIds],
      });
      return this.detail(tx, auth, next, mode);
    });
  }
}
