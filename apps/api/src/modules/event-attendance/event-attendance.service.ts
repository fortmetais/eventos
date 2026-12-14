import { Prisma, type CampaignKind, type PrismaClient } from "@prisma/client";
import { assert } from "../../core/errors.js";
import { eventMedalCatalogReady } from "../../core/event-medal-catalog.js";
import type { PrivateStorage } from "../../core/supabase.js";
import { medalImageUrl } from "../event-medals/event-medal-art.js";
import {
  attendanceDate,
  attendanceQuery,
  markAttendanceInput,
  releaseAttendanceInput,
  reviewAttendanceInput,
} from "./event-attendance.validation.js";

export const facAttendanceEventId = "ab179ba5-9954-449f-90ae-c90982aa839d";
type AttendanceMode = "TEST" | "LIVE";
type Transaction = Prisma.TransactionClient;
type Target = { organizationId: string; eventId: string };
type EvidenceDay = {
  date: Date;
  arrival: boolean;
  participation: boolean;
  absent: boolean;
};
type RegistrationIdentity = { personId: string; accountId: string | null };

export const dayInBrazil = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo",
});
const calendarDay = (value: Date) => value.toISOString().slice(0, 10);
const markFields = {
  date: true,
  arrival: true,
  participation: true,
  absent: true,
  evidence: true,
} as const;
const recordFields = {
  review: true,
  reviewReason: true,
  reviewedAt: true,
  releasedAt: true,
  days: { select: markFields, orderBy: { date: "asc" } },
} satisfies Prisma.AttendanceRecordSelect;

export function attendanceEligibility(
  kind: CampaignKind,
  days: readonly EvidenceDay[],
  dates: readonly string[],
) {
  const valid = days.filter((day) => dates.includes(calendarDay(day.date)));
  const eligible =
    kind === "VOLUNTEER"
      ? valid.some((day) => day.participation)
      : valid.some(
          (arrival) =>
            arrival.arrival &&
            valid.some(
              (activity) =>
                activity.participation && activity.date >= arrival.date,
            ),
        );
  if (eligible) return "ELIGIBLE" as const;
  if (dates.length && valid.filter((day) => day.absent).length === dates.length)
    return "ABSENT" as const;
  return "INCOMPLETE" as const;
}

export function attendanceDates(startsAt: Date, endsAt: Date) {
  const dayMs = 86_400_000;
  const length =
    Math.round((endsAt.getTime() - startsAt.getTime()) / dayMs) + 1;
  assert(
    length > 0,
    409,
    "Confira as datas desta edição antes de registrar a presença.",
  );
  return Array.from({ length }, (_, i) =>
    calendarDay(new Date(startsAt.getTime() + i * dayMs)),
  );
}

export async function eventAttendanceReady(tx: Transaction) {
  const [row] = await tx.$queryRaw<{ ready: boolean }[]>`
    SELECT to_regclass('eventos.conferencias_presenca') IS NOT NULL
      AND to_regclass('eventos.conferencias_participantes') IS NOT NULL
      AND to_regclass('eventos.conferencias_dias') IS NOT NULL AS ready`;
  return row?.ready === true;
}

function participantIdentity(rows: RegistrationIdentity[]) {
  const parents = new Map<string, string>();
  function rootOf(key: string) {
    let root = key;
    let parent: string | undefined;
    while ((parent = parents.get(root))) root = parent;
    return root;
  }
  for (const row of rows) {
    if (!row.accountId) continue;
    const person = rootOf(`person:${row.personId}`);
    const account = rootOf(`account:${row.accountId}`);
    if (person !== account) parents.set(person, account);
  }
  return (row: RegistrationIdentity) => rootOf(`person:${row.personId}`);
}

function assertRevision(expected: number, current: number) {
  assert(
    expected === current,
    409,
    "A lista mudou em outra sessão. Atualize a conferência e tente novamente.",
    "ATTENDANCE_REVISION_CONFLICT",
  );
}

function assertUnreleased(
  record: { releasedAt: Date | null } | undefined | null,
) {
  assert(
    !record?.releasedAt,
    409,
    "Esta presença já teve a medalha liberada.",
    "ATTENDANCE_RELEASED",
  );
}

export class EventAttendanceService {
  private readonly mode: AttendanceMode;
  private readonly pilotEventId: string;
  private readonly clock: () => Date;
  private readonly storage?: PrivateStorage;

  constructor(
    private readonly db: PrismaClient,
    options: {
      live?: boolean;
      eventId?: string;
      now?: () => Date;
      storage?: PrivateStorage;
    } = {},
  ) {
    this.mode = options.live ? "LIVE" : "TEST";
    this.pilotEventId = options.eventId ?? facAttendanceEventId;
    this.clock = options.now ?? (() => new Date());
    this.storage = options.storage;
  }

  private async event(tx: Transaction, target: Target, lock: boolean) {
    if (lock) {
      await tx.$queryRaw`
        SELECT evento_id FROM eventos.eventos
        WHERE evento_id=${target.eventId}::uuid AND organizacao_id=${target.organizationId}::uuid
        FOR UPDATE`;
    }
    const event = await tx.event.findFirst({
      where: {
        id: target.eventId,
        organizationId: target.organizationId,
        organization: { active: true },
      },
      select: {
        id: true,
        name: true,
        startsAt: true,
        endsAt: true,
        status: true,
      },
    });
    assert(
      event && ["PUBLISHED", "COMPLETED"].includes(event.status),
      404,
      "Conferência de presença indisponível para este evento.",
    );
    assert(
      await eventAttendanceReady(tx),
      503,
      "A conferência de presença ainda não está disponível.",
    );
    const legacyEvent = event.id === this.pilotEventId;
    const pilot = this.mode === "TEST" && legacyEvent;
    const catalogReady = await eventMedalCatalogReady(tx);
    const designs = catalogReady
      ? await tx.eventMedalWorkflow.findMany({
          where: { eventId: event.id, publishedDesignId: { not: null } },
          select: { kind: true, publishedDesignId: true },
        })
      : [];
    assert(
      legacyEvent || designs.length,
      404,
      "A conferência fica disponível quando o evento tem um modelo de medalha aprovado.",
    );
    return { event, pilot, designs };
  }

  private async edition(tx: Transaction, eventId: string) {
    return tx.attendanceEdition.findUnique({
      where: { eventId_mode: { eventId, mode: this.mode } },
    });
  }

  private async writeEdition(
    tx: Transaction,
    eventId: string,
    revision: number,
  ) {
    const current = await this.edition(tx, eventId);
    assertRevision(revision, current?.revision ?? 0);
    return (
      current ??
      tx.attendanceEdition.create({ data: { eventId, mode: this.mode } })
    );
  }

  private canRelease(today: string, endsAt: Date) {
    return this.mode === "TEST" || today > calendarDay(endsAt);
  }

  private assertMode(mode: AttendanceMode) {
    assert(
      mode === this.mode,
      409,
      "O modo da conferência mudou. Atualize a lista para continuar.",
      "ATTENDANCE_REVISION_CONFLICT",
    );
  }

  private async auditedChange(
    tx: Transaction,
    target: Target,
    editionId: string,
    actorId: string,
    action: string,
    entityId: string,
    details: Prisma.InputJsonObject,
  ) {
    const { revision } = await tx.attendanceEdition.update({
      where: { id: editionId },
      data: { revision: { increment: 1 } },
      select: { revision: true },
    });
    await tx.auditLog.create({
      data: {
        organizationId: target.organizationId,
        actorId,
        action,
        entityId,
        details: {
          eventId: target.eventId,
          mode: this.mode,
          revision,
          ...details,
        },
      },
    });
    return revision;
  }

  private async registration(
    tx: Transaction,
    target: Target,
    editionId: string,
    registrationId: string,
  ) {
    const registration = await tx.registration.findFirst({
      where: {
        id: registrationId,
        campaign: { eventId: target.eventId },
        person: { organizationId: target.organizationId },
        OR: [
          { status: { in: ["APPROVED", "CONFIRMED"] } },
          { attendanceRecords: { some: { editionId } } },
        ],
      },
      select: {
        campaign: { select: { kind: true } },
        attendanceRecords: { where: { editionId }, select: recordFields },
      },
    });
    assert(registration, 404, "Inscrição indisponível nesta conferência.");
    return {
      kind: registration.campaign.kind,
      record: registration.attendanceRecords[0],
    };
  }

  private roster(
    tx: Transaction,
    target: Target,
    kind: CampaignKind,
    editionId?: string,
  ) {
    return tx.registration.findMany({
      where: {
        campaign: { eventId: target.eventId, kind },
        person: { organizationId: target.organizationId },
        OR: [
          { status: { in: ["APPROVED", "CONFIRMED"] } },
          ...(editionId
            ? [{ attendanceRecords: { some: { editionId } } }]
            : []),
        ],
      },
      select: {
        id: true,
        accountId: true,
        personId: true,
        protocol: true,
        status: true,
        person: { select: { name: true } },
        team: { select: { name: true } },
        camperTeam: { select: { name: true } },
        attendanceRecords: {
          where: editionId ? { editionId } : { editionId: { in: [] } },
          select: recordFields,
        },
      },
      orderBy: [{ person: { name: "asc" } }, { id: "asc" }],
    });
  }

  async list(target: Target, query: unknown) {
    const { kind } = attendanceQuery.parse(query);
    return this.db.$transaction(
      async (tx) => {
        const { event, pilot, designs } = await this.event(tx, target, false);
        const medalDesignId =
          designs.find((design) => design.kind === kind)?.publishedDesignId ??
          null;
        const medalAvailable = pilot || medalDesignId !== null;
        const edition = await this.edition(tx, event.id);
        const dates = attendanceDates(event.startsAt, event.endsAt);
        const today = dayInBrazil.format(this.clock());
        const rows = await this.roster(tx, target, kind, edition?.id);
        const identity = participantIdentity(rows);
        const releasedKeys = new Set(
          rows
            .filter((row) => row.attendanceRecords[0]?.releasedAt)
            .map(identity),
        );
        const items = rows.map((row) => {
          const record = row.attendanceRecords[0];
          const days = record?.days ?? [];
          const releasedAt = record?.releasedAt ?? null;
          return {
            registrationId: row.id,
            name: row.person.name,
            protocol: row.protocol,
            groupName:
              (kind === "CAMPER" ? row.camperTeam?.name : row.team?.name) ??
              null,
            status: row.status,
            hasAccount: row.accountId !== null,
            days: days.map((day) => ({ ...day, date: calendarDay(day.date) })),
            eligibility: attendanceEligibility(kind, days, dates),
            review: record?.review ?? null,
            reviewReason: record?.reviewReason ?? null,
            releasedAt,
            duplicate: !releasedAt && releasedKeys.has(identity(row)),
          };
        });
        return {
          mode: this.mode,
          kind,
          event: {
            ...event,
            startsAt: calendarDay(event.startsAt),
            endsAt: calendarDay(event.endsAt),
          },
          dates,
          today,
          revision: edition?.revision ?? 0,
          medalDesignId,
          medalAvailable,
          canRelease:
            medalAvailable &&
            this.canRelease(today, event.endsAt) &&
            items.some(
              (item) =>
                !item.releasedAt &&
                !item.duplicate &&
                item.review === "APPROVED" &&
                item.eligibility === "ELIGIBLE",
            ),
          items,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async mark(
    target: Target,
    actorId: string,
    registrationId: string,
    day: unknown,
    body: unknown,
  ) {
    const dateText = attendanceDate.parse(day);
    const input = markAttendanceInput.parse(body);
    this.assertMode(input.mode);
    return this.db.$transaction(async (tx) => {
      const { event } = await this.event(tx, target, true);
      assert(
        dateText >= calendarDay(event.startsAt) &&
          dateText <= calendarDay(event.endsAt),
        422,
        "Selecione um dia desta edição.",
      );
      const now = this.clock();
      assert(
        this.mode === "TEST" || dateText <= dayInBrazil.format(now),
        422,
        "A presença só pode ser marcada no dia do evento ou depois.",
      );
      const edition = await this.writeEdition(tx, event.id, input.revision);
      const { kind, record } = await this.registration(
        tx,
        target,
        edition.id,
        registrationId,
      );
      assertUnreleased(record);
      assert(
        kind === "CAMPER" || !input.arrival,
        422,
        "Para servos, registre o turno ou a tarefa realizada.",
      );
      const previous = record?.days.find(
        (mark) => calendarDay(mark.date) === dateText,
      );
      const { arrival, participation, absent } = input;
      const evidence = input.evidence || null;
      const marked = arrival || participation || absent || evidence !== null;
      if (
        (!marked && !previous) ||
        (previous &&
          previous.arrival === arrival &&
          previous.participation === participation &&
          previous.absent === absent &&
          previous.evidence === evidence)
      )
        return { revision: edition.revision };

      const key = { editionId: edition.id, registrationId };
      const date = new Date(`${dateText}T00:00:00Z`);
      await tx.attendanceRecord.upsert({
        where: { editionId_registrationId: key },
        select: { registrationId: true },
        create: key,
        update: {
          review: null,
          reviewReason: null,
          reviewedBy: null,
          reviewedAt: null,
        },
      });
      if (marked) {
        const values = {
          arrival,
          participation,
          absent,
          evidence,
          markedBy: actorId,
          markedAt: now,
        };
        await tx.attendanceDay.upsert({
          where: { editionId_registrationId_date: { ...key, date } },
          create: { ...key, date, ...values },
          update: values,
        });
      } else {
        await tx.attendanceDay.delete({
          where: { editionId_registrationId_date: { ...key, date } },
        });
      }
      return {
        revision: await this.auditedChange(
          tx,
          target,
          edition.id,
          actorId,
          "EVENT_ATTENDANCE_MARKED",
          registrationId,
          { date: dateText, arrival, participation, absent, cleared: !marked },
        ),
      };
    });
  }

  async review(
    target: Target,
    actorId: string,
    registrationId: string,
    body: unknown,
  ) {
    const input = reviewAttendanceInput.parse(body);
    this.assertMode(input.mode);
    return this.db.$transaction(async (tx) => {
      const { event } = await this.event(tx, target, true);
      const edition = await this.writeEdition(tx, event.id, input.revision);
      const { kind, record } = await this.registration(
        tx,
        target,
        edition.id,
        registrationId,
      );
      assertUnreleased(record);
      const dates = attendanceDates(event.startsAt, event.endsAt);
      assert(
        input.decision !== "APPROVED" ||
          attendanceEligibility(kind, record?.days ?? [], dates) === "ELIGIBLE",
        422,
        "Registre os comprovantes de participação antes de aprovar a medalha.",
        "ATTENDANCE_INCOMPLETE",
      );
      const reviewReason = input.reason || null;
      if (
        record?.review === input.decision &&
        record.reviewReason === reviewReason
      )
        return { revision: edition.revision };
      const key = { editionId: edition.id, registrationId };
      const values = {
        review: input.decision,
        reviewReason,
        reviewedBy: actorId,
        reviewedAt: this.clock(),
      };
      await tx.attendanceRecord.upsert({
        where: { editionId_registrationId: key },
        select: { registrationId: true },
        create: { ...key, ...values },
        update: values,
      });
      return {
        revision: await this.auditedChange(
          tx,
          target,
          edition.id,
          actorId,
          "EVENT_ATTENDANCE_REVIEWED",
          registrationId,
          { decision: input.decision },
        ),
      };
    });
  }

  async release(target: Target, actorId: string, body: unknown) {
    const {
      kind,
      mode,
      revision,
      medalDesignId: expectedDesignId,
    } = releaseAttendanceInput.parse(body);
    this.assertMode(mode);
    return this.db.$transaction(async (tx) => {
      const { event, pilot, designs } = await this.event(tx, target, true);
      const medalDesignId =
        designs.find((design) => design.kind === kind)?.publishedDesignId ??
        null;
      assert(
        pilot || medalDesignId,
        422,
        "Aprove um modelo no quadro de medalhas para esta ficha.",
      );
      assert(
        (expectedDesignId ?? null) === medalDesignId,
        409,
        "O modelo aprovado mudou. Atualize a conferência antes de liberar.",
        "ATTENDANCE_REVISION_CONFLICT",
      );
      const now = this.clock();
      assert(
        this.canRelease(dayInBrazil.format(now), event.endsAt),
        422,
        "A liberação oficial fica disponível após o último dia do evento.",
      );
      const edition = await this.edition(tx, event.id);
      assertRevision(revision, edition?.revision ?? 0);
      if (!edition) return { revision: 0, released: 0, skippedDuplicates: 0 };

      const dates = attendanceDates(event.startsAt, event.endsAt);
      const rows = await this.roster(tx, target, kind, edition.id);
      const identity = participantIdentity(rows);
      const releasedKeys = new Set(
        rows
          .filter((row) => row.attendanceRecords[0]?.releasedAt)
          .map(identity),
      );
      const reviewed = rows.flatMap((row) => {
        const record = row.attendanceRecords[0];
        return record?.review === "APPROVED" &&
          record.reviewedAt &&
          !record.releasedAt &&
          attendanceEligibility(kind, record.days, dates) === "ELIGIBLE"
          ? [{ row, reviewedAt: record.reviewedAt.getTime() }]
          : [];
      });
      reviewed.sort(
        (a, b) =>
          Number(Boolean(b.row.accountId)) - Number(Boolean(a.row.accountId)) ||
          a.reviewedAt - b.reviewedAt ||
          a.row.id.localeCompare(b.row.id),
      );
      const releaseIds: string[] = [];
      let skippedDuplicates = 0;
      for (const { row } of reviewed) {
        const key = identity(row);
        if (releasedKeys.has(key)) {
          skippedDuplicates += 1;
          continue;
        }
        releasedKeys.add(key);
        releaseIds.push(row.id);
      }
      if (!releaseIds.length)
        return { revision, released: 0, skippedDuplicates };
      const { count } = await tx.attendanceRecord.updateMany({
        where: {
          editionId: edition.id,
          registrationId: { in: releaseIds },
          releasedAt: null,
          review: "APPROVED",
        },
        data: {
          releasedAt: now,
          releasedBy: actorId,
          ...(medalDesignId && { medalDesignId }),
        },
      });
      return {
        revision: await this.auditedChange(
          tx,
          target,
          edition.id,
          actorId,
          "EVENT_ATTENDANCE_RELEASED",
          event.id,
          { kind, count, skippedDuplicates, medalDesignId },
        ),
        released: count,
        skippedDuplicates,
      };
    });
  }

  async medals(accountId: string, platformAdmin: boolean) {
    if (!(await eventAttendanceReady(this.db))) return [];
    const catalogReady = await eventMedalCatalogReady(this.db);
    const showTest = this.mode === "TEST" && platformAdmin;
    const args = {
      where: {
        releasedAt: { not: null },
        review: "APPROVED",
        registration: { accountId },
        edition: {
          ...(!catalogReady && { eventId: this.pilotEventId }),
          mode: showTest ? { in: ["LIVE", "TEST"] } : "LIVE",
          event: { organization: { active: true } },
        },
      },
      select: {
        releasedAt: true,
        edition: {
          select: { mode: true, event: { select: { id: true, name: true } } },
        },
        registration: {
          select: { campaign: { select: { eventId: true, kind: true } } },
        },
      },
      orderBy: { releasedAt: "desc" },
    } satisfies Prisma.AttendanceRecordFindManyArgs;
    const rows = catalogReady
      ? await this.db.attendanceRecord.findMany({
          ...args,
          select: {
            ...args.select,
            medalDesign: {
              select: {
                label: true,
                storageKey: true,
                workflow: { select: { eventId: true, kind: true } },
              },
            },
          },
        })
      : (await this.db.attendanceRecord.findMany(args)).map((row) => ({
          ...row,
          medalDesign: null,
        }));
    const seen = new Set<string>();
    const medals = rows.flatMap((row) => {
      const { eventId, kind } = row.registration.campaign;
      const mode = row.edition.mode;
      if (mode !== "LIVE" && (mode !== "TEST" || !showTest)) return [];
      const key = `${eventId}:${kind}:${mode}`;
      const design = row.medalDesign;
      const legacyArtwork = !design && eventId === this.pilotEventId;
      if (!row.releasedAt || eventId !== row.edition.event.id || seen.has(key))
        return [];
      if (
        design
          ? design.workflow.eventId !== eventId || design.workflow.kind !== kind
          : !legacyArtwork
      )
        return [];
      seen.add(key);
      return [
        {
          eventId,
          eventName: row.edition.event.name,
          kind,
          mode,
          releasedAt: row.releasedAt,
          title: design?.label,
          storageKey: design?.storageKey,
          legacyArtwork,
        },
      ];
    });
    return Promise.all(
      medals.map(async ({ storageKey, ...medal }) => ({
        ...medal,
        imageUrl:
          storageKey && this.storage
            ? await medalImageUrl(this.storage, storageKey)
            : null,
      })),
    );
  }
}
