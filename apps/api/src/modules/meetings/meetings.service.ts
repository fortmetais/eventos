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
  type AccessDatabase,
  type OrganizationAuthorization,
  type ScopedAccessOptions,
} from "../../core/access-policy.js";
import { grantIneligibilityReason } from "../access-management/access-grant-eligibility.js";
import { json } from "../../core/security.js";
import {
  managesMeetingGroup,
  meetingGroupKey,
  meetingScope,
} from "./meetings.policy.js";
import {
  attendeeUpdateInput,
  groupInput,
  lifecycleInput,
  meetingCreateInput,
  meetingQuery,
  meetingUpdateInput,
  rosterInput,
  rosterPreviewInput,
  type MeetingGroup,
} from "./meetings.validation.js";

type Candidate = {
  identityKey: string;
  personId: string | null;
  registrationId: string | null;
  accountId: string | null;
  name: string;
  protocol: string | null;
  groupLabel: string | null;
};
const publicCandidate = (c: Candidate) => ({
  identityKey: c.identityKey,
  name: c.name,
  protocol: c.protocol,
  groupLabel: c.groupLabel,
});
const conflict = () =>
  new AppError(
    409,
    "Esta reunião foi alterada por outro gestor. Atualize os dados antes de salvar.",
    "MEETING_CONFLICT",
  );
const samePerson = (candidate: Candidate, attendee: MeetingAttendee) =>
  candidate.identityKey === attendee.identityKey ||
  Boolean(candidate.personId && candidate.personId === attendee.personId) ||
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
    >`SELECT to_regclass('eventos.reunioes') IS NOT NULL AND to_regclass('eventos.participantes_reuniao') IS NOT NULL AS ready`;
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

  private async group(
    db: AccessDatabase,
    auth: OrganizationAuthorization,
    eventId: string,
    input: MeetingGroup,
  ) {
    const group = groupInput.parse({
      groupKind: input.groupKind,
      departmentId: input.departmentId,
      camperTeamId: input.camperTeamId,
    });
    assert(
      managesMeetingGroup(auth, eventId, group),
      404,
      "Grupo não encontrado.",
    );
    if (group.groupKind === "DEPARTMENT") {
      const row = await db.team.findFirst({
        where: { id: group.departmentId!, eventId },
        select: { name: true },
      });
      assert(row, 404, "Departamento não encontrado.");
      return row.name;
    }
    if (group.groupKind === "CAMPER_TEAM") {
      const row = await db.camperTeam.findFirst({
        where: {
          id: group.camperTeamId!,
          campaign: { eventId, kind: "CAMPER" },
        },
        select: { name: true },
      });
      assert(row, 404, "Equipe não encontrada.");
      return row.name;
    }
    return "Coordenação do evento";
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
                  in: auth.departmentScopes
                    .filter((s) => s.eventId === eventId)
                    .map((s) => s.id),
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
    group: MeetingGroup,
    existing: MeetingAttendee[] = [],
  ): Promise<Candidate[]> {
    let rows: Candidate[];
    if (group.groupKind !== "COORDINATORS") {
      const registrations = await db.registration.findMany({
        where: {
          status: { in: ["APPROVED", "CONFIRMED"] },
          campaign: {
            eventId,
            event: { organizationId },
            kind: group.groupKind === "DEPARTMENT" ? "VOLUNTEER" : "CAMPER",
          },
          ...(group.groupKind === "DEPARTMENT"
            ? { teamId: group.departmentId }
            : { camperTeamId: group.camperTeamId }),
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          accountId: true,
          personId: true,
          protocol: true,
          person: { select: { name: true } },
          team: { select: { name: true } },
          camperTeam: { select: { name: true } },
        },
      });
      rows = registrations.map((r) => ({
        identityKey: `person:${r.personId}`,
        personId: r.personId,
        registrationId: r.id,
        accountId: r.accountId,
        name: r.person.name,
        protocol: r.protocol,
        groupLabel: r.team?.name ?? r.camperTeam?.name ?? null,
      }));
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
              accountId: r.accountId,
              name: r.person.name,
              protocol: r.protocol,
              groupLabel: g.department?.name ?? g.camperTeam?.name ?? null,
            },
          ];
        });
    }
    const chosen: Candidate[] = [];
    for (const row of rows) {
      const duplicate = chosen.find(
        (c) =>
          c.personId === row.personId ||
          Boolean(row.accountId && c.accountId === row.accountId),
      );
      if (duplicate) {
        const labels = new Set([
          ...(duplicate.groupLabel?.split(" · ") ?? []),
          ...(row.groupLabel?.split(" · ") ?? []),
        ]);
        duplicate.groupLabel = [...labels].join(" · ") || null;
        continue;
      }
      const snapshot = existing.find((a) => samePerson(row, a));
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
    const group = groupInput.parse(input);
    const auth = await this.authorize(
      this.db,
      actorId,
      organizationId,
      eventId,
    );
    await this.group(this.db, auth, eventId, group);
    const rows = await this.candidates(this.db, organizationId, eventId, group);
    return { items: rows.map(publicCandidate), total: rows.length };
  }

  private async summary(
    db: AccessDatabase,
    meeting: EventMeeting,
    rows?: MeetingAttendee[],
  ) {
    const attendees = (
      rows ??
      (await db.meetingAttendee.findMany({ where: { meetingId: meeting.id } }))
    ).filter((a) => !a.excludedAt);
    const groupLabel =
      meeting.groupKind === "DEPARTMENT"
        ? ((
            await db.team.findUnique({
              where: { id: meeting.departmentId! },
              select: { name: true },
            })
          )?.name ?? "Departamento")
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
      departmentId: meeting.departmentId,
      camperTeamId: meeting.camperTeamId,
      groupLabel,
      status: meeting.status,
      revision: meeting.revision,
      notes: meeting.notes,
      counts: {
        total: attendees.length,
        present: attendees.filter((a) => a.presence === "PRESENT").length,
        absent: attendees.filter((a) => a.presence === "ABSENT").length,
        notMarked: attendees.filter((a) => a.presence === "NOT_MARKED").length,
      },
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
    if (!(
      auth.platformAdmin ||
      auth.organizer ||
      auth.generalEventIds.includes(eventId)
    )) {
      const scopes = [
        ...auth.departmentScopes
          .filter((s) => s.eventId === eventId)
          .map(
            (s) =>
              Prisma.sql`(m.tipo_grupo='DEPARTMENT' AND m.departamento_id=${s.id}::uuid)`,
          ),
        ...auth.camperTeamScopes
          .filter((s) => s.eventId === eventId)
          .map(
            (s) =>
              Prisma.sql`(m.tipo_grupo='CAMPER_TEAM' AND m.equipe_campista_id=${s.id}::uuid)`,
          ),
      ];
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
          ? Prisma.sql`m.tipo_grupo='DEPARTMENT' AND m.departamento_id=${id}::uuid`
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
        WHERE a.retirado_em IS NULL GROUP BY a.reuniao_id
      ) SELECT p.reuniao_id AS id,p.evento_id AS "eventId",p.titulo AS title,p.inicio_em AS "startsAt",p.fuso_horario AS "timeZone",
        p.tipo_grupo AS "groupKind",p.departamento_id AS "departmentId",p.equipe_campista_id AS "camperTeamId",
        p.situacao AS status,p.revisao AS revision,p.observacao AS notes,p.criado_em AS "createdAt",p.atualizado_em AS "updatedAt",
        COALESCE(d.nome,t.nome,'Coordenação do evento') AS "groupLabel",COALESCE(c.total,0)::int AS total,
        COALESCE(c.present,0)::int AS present,COALESCE(c.absent,0)::int AS absent,COALESCE(c."notMarked",0)::int AS "notMarked"
        FROM page p LEFT JOIN counts c ON c.reuniao_id=p.reuniao_id
        LEFT JOIN eventos.equipes d ON d.equipe_id=p.departamento_id
        LEFT JOIN eventos.equipes_campistas t ON t.equipe_campista_id=p.equipe_campista_id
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
    });
    assert(meeting, 404, "Reunião não encontrada.");
    return meeting;
  }

  private attendee(row: MeetingAttendee, current: Candidate[]) {
    return {
      id: row.id,
      identityKey: row.identityKey,
      name: row.nameSnapshot,
      protocol: row.protocolSnapshot,
      groupLabel: row.groupLabelSnapshot,
      presence: row.presence,
      notes: row.notes,
      revision: row.revision,
      markedAt: row.markedAt,
      excludedAt: row.excludedAt,
      outsideGroup: !current.some((c) => samePerson(c, row)),
    };
  }

  private async detail(db: AccessDatabase, meeting: EventMeeting) {
    const rows = await db.meetingAttendee.findMany({
      where: { meetingId: meeting.id },
      orderBy: [{ nameSnapshot: "asc" }, { id: "asc" }],
    });
    const current = await this.candidates(
      db,
      meeting.organizationId,
      meeting.eventId,
      meeting as MeetingGroup,
      rows,
    );
    const history = await db.auditLog.findMany({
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
    });
    return {
      meeting: await this.summary(db, meeting, rows),
      attendees: rows.map((a) => this.attendee(a, current)),
      history: history.map(({ actor, ...entry }) => ({
        ...entry,
        actorName:
          actor.profile &&
          typeof actor.profile === "object" &&
          !Array.isArray(actor.profile) &&
          typeof actor.profile.name === "string"
            ? actor.profile.name
            : "Gestor da organização",
      })),
      capabilities: {
        edit: meeting.status === "OPEN",
        reopen: meeting.status === "COMPLETED",
      },
    };
  }

  async get(
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
  ) {
    const auth = await this.authorize(
      this.db,
      actorId,
      organizationId,
      eventId,
    );
    return this.detail(
      this.db,
      await this.meeting(this.db, auth, eventId, meetingId),
    );
  }

  private async audit(
    db: AccessDatabase,
    actorId: string,
    meeting: EventMeeting,
    action: string,
    details: unknown,
  ) {
    await db.auditLog.create({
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
    revision?: number,
    allowClosed = false,
  ) {
    await tx.$queryRaw`SELECT reuniao_id FROM eventos.reunioes WHERE reuniao_id=${meetingId}::uuid AND organizacao_id=${auth.organizationId}::uuid AND evento_id=${eventId}::uuid FOR UPDATE`;
    const meeting = await this.meeting(tx, auth, eventId, meetingId);
    if (revision !== undefined && meeting.revision !== revision)
      throw conflict();
    assert(
      allowClosed || meeting.status === "OPEN",
      409,
      "Esta reunião está encerrada. Reabra para alterar.",
      "MEETING_CLOSED",
    );
    return meeting;
  }

  private createAttendee(meetingId: string, c: Candidate) {
    return {
      meetingId,
      identityKey: c.identityKey,
      personId: c.personId,
      registrationId: c.registrationId,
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
  ) {
    const input = meetingCreateInput.parse(raw);
    return this.write(actorId, organizationId, eventId, async (tx, auth) => {
      await this.group(tx, auth, eventId, input);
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
      const meeting = await tx.eventMeeting.create({
        data: {
          organizationId,
          eventId,
          groupKind: input.groupKind,
          departmentId: input.departmentId ?? null,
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
      return this.detail(tx, meeting);
    });
  }

  async update(
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
    raw: unknown,
  ) {
    const input = meetingUpdateInput.parse(raw);
    return this.write(actorId, organizationId, eventId, async (tx, auth) => {
      const meeting = await this.locked(
        tx,
        auth,
        eventId,
        meetingId,
        input.revision,
      );
      const next = await tx.eventMeeting.update({
        where: { id: meeting.id },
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
      return this.detail(tx, next);
    });
  }

  async updateAttendee(
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
    attendeeId: string,
    raw: unknown,
  ) {
    const input = attendeeUpdateInput.parse(raw);
    return this.write(actorId, organizationId, eventId, async (tx, auth) => {
      const meeting = await this.locked(tx, auth, eventId, meetingId);
      const row = await tx.meetingAttendee.findFirst({
        where: { id: attendeeId, meetingId, excludedAt: null },
      });
      assert(row, 404, "Participante não encontrado nesta reunião.");
      if (row.revision !== input.revision) throw conflict();
      const nextPresence = input.presence ?? row.presence;
      const changed = nextPresence !== row.presence;
      if (!changed && (input.notes === undefined || input.notes === row.notes))
        return this.detail(tx, meeting);
      await tx.meetingAttendee.update({
        where: { id: row.id },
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
        data: { revision: { increment: 1 }, updatedBy: actorId },
      });
      await this.audit(tx, actorId, meeting, "MEETING_ATTENDANCE_UPDATED", {
        attendeeId: row.id,
        name: row.nameSnapshot,
        before: { presence: row.presence, notes: row.notes },
        after: { presence: nextPresence, notes: input.notes ?? row.notes },
      });
      return this.detail(tx, next);
    });
  }

  async lifecycle(
    actorId: string,
    organizationId: string,
    eventId: string,
    meetingId: string,
    raw: unknown,
  ) {
    const input = lifecycleInput.parse(raw);
    return this.write(actorId, organizationId, eventId, async (tx, auth) => {
      const meeting = await this.locked(
        tx,
        auth,
        eventId,
        meetingId,
        input.revision,
        true,
      );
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
      const next = await tx.eventMeeting.update({
        where: { id: meeting.id },
        data: { status, revision: { increment: 1 }, updatedBy: actorId },
      });
      await this.audit(
        tx,
        actorId,
        meeting,
        `MEETING_${input.action === "reopen" ? "REOPENED" : input.action === "complete" ? "COMPLETED" : "CANCELLED"}`,
        { before: meeting.status, after: status },
      );
      return this.detail(tx, next);
    });
  }

  private async rosterChanges(db: AccessDatabase, meeting: EventMeeting) {
    const rows = await db.meetingAttendee.findMany({
      where: { meetingId: meeting.id },
    });
    const candidates = await this.candidates(
      db,
      meeting.organizationId,
      meeting.eventId,
      meeting as MeetingGroup,
      rows,
    );
    const additions = candidates.filter(
      (c) => !rows.some((a) => !a.excludedAt && samePerson(c, a)),
    );
    const departures = rows.filter(
      (a) => !a.excludedAt && !candidates.some((c) => samePerson(c, a)),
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
    if (meeting.revision !== input.revision) throw conflict();
    assert(
      meeting.status === "OPEN",
      409,
      "Reabra a reunião para atualizar os participantes.",
      "MEETING_CLOSED",
    );
    const changes = await this.rosterChanges(this.db, meeting);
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
  ) {
    const input = rosterInput.parse(raw);
    return this.write(actorId, organizationId, eventId, async (tx, auth) => {
      const meeting = await this.locked(
        tx,
        auth,
        eventId,
        meetingId,
        input.revision,
      );
      const changes = await this.rosterChanges(tx, meeting);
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
        data: { revision: { increment: 1 }, updatedBy: actorId },
      });
      await this.audit(tx, actorId, meeting, "MEETING_ROSTER_UPDATED", {
        added: [...addKeys],
        excluded: [...removeIds],
      });
      return this.detail(tx, next);
    });
  }
}
