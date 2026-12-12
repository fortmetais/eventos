import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { assert } from "../../core/errors.js";
import { id } from "../../core/security.js";
import type { FormConfig } from "../events/events.validation.js";
import {
  displayRegistrationHistoryChanges,
  registrationCorrectionDetailsReady,
  registrationHistoryActor,
  registrationHistoryMetadata,
  type RegistrationHistoryRecord,
} from "./registration-corrections-history.js";
import {
  registrationHistorySource,
  registrationHistorySources,
  registrationHistoryTypes,
  registrationHistoryActorKinds,
  registrationHistoryActorKindSql,
  type RegistrationHistorySource,
} from "./registration-history-source.js";
import {
  normalizeNameSql,
  normalizeSearch,
} from "./registrations.repository.js";

const pageSize = 20,
  batchSize = 40;
const campaignQuery = z.object({ campaignId: id });
const calendarDay = z.iso.date().refine((value) => !value.startsWith("0000-"));
const actorsQuery = campaignQuery.extend({ registrationId: id.optional() });
const listQuery = actorsQuery
  .extend({
    q: z.string().trim().max(120).optional(),
    from: calendarDay.optional(),
    to: calendarDay.optional(),
    type: z.enum(registrationHistoryTypes).optional(),
    actorKind: z.enum(registrationHistoryActorKinds).optional(),
    actorId: id.optional(),
    cursor: z
      .string()
      .regex(/^[A-Za-z0-9_-]+$/)
      .max(256)
      .optional(),
  })
  .refine(({ from, to }) => !from || !to || from <= to, {
    path: ["to"],
    message: "Informe uma data final igual ou posterior à inicial.",
  })
  .refine(
    ({ actorId, actorKind }) =>
      !actorId || !actorKind || actorKind === "USER" || actorKind === "SYSTEM",
    {
      path: ["actorId"],
      message: "Este tipo de responsável não possui uma conta para filtrar.",
    },
  );
const cursorDate = z.iso
  .datetime()
  .refine((value) => !value.startsWith("0000-"));
const cursorValue = z.union([
  z
    .object({
      v: z.literal(2),
      createdAt: cursorDate,
      source: z.enum(registrationHistorySources),
      id,
    })
    .strict(),
  z.object({ createdAt: cursorDate, id }).strict(),
]);
type Position = {
  createdAt: Date;
  source: RegistrationHistorySource;
  id: string;
};
type HistoryRow = RegistrationHistoryRecord & {
  registrationId: string;
  participantName: string;
  protocol: string;
  config: FormConfig;
};

export function parseRegistrationHistoryCursor(
  cursor: string | undefined,
): Position | undefined {
  if (!cursor) return;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {}
  const decoded = cursorValue.safeParse(value);
  assert(decoded.success, 422, "Página do histórico inválida.");
  return {
    createdAt: new Date(decoded.data.createdAt),
    id: decoded.data.id,
    source: "source" in decoded.data ? decoded.data.source : "AUDIT",
  };
}
function encodeCursor({ createdAt, source, id }: Position) {
  return Buffer.from(JSON.stringify({ v: 2, createdAt, source, id })).toString(
    "base64url",
  );
}
function cursorClause(after: Position | undefined) {
  return after
    ? Prisma.sql`AND (a.criado_em,a.source COLLATE "C",a.entry_id)<
    (${after.createdAt.toISOString().slice(0, -1)}::timestamp,${after.source}::text COLLATE "C",${after.id}::uuid)`
    : Prisma.empty;
}
function localDayStart(day: string, end = false) {
  return Prisma.sql`((${day}::date ${end ? Prisma.sql`+ 1` : Prisma.empty})::timestamp
    AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'UTC'`;
}
function typeClause(type: z.infer<typeof listQuery>["type"]): Prisma.Sql {
  if (!type) return Prisma.sql`TRUE`;
  switch (type) {
    case "DATA":
      return Prisma.sql`a.kind='DATA_CORRECTION' AND a.changes-'photo'<>'{}'::jsonb`;
    case "PHOTO":
      return Prisma.sql`a.kind='DATA_CORRECTION' AND a.changes?'photo'`;
    case "RECEIPT":
      return Prisma.sql`a.kind IN ('PAYMENT_RECEIPT_ADDED','PAYMENT_RECEIPT_REMOVED')`;
    case "ASSIGNMENT":
      return Prisma.sql`(a.kind='ASSIGNMENT_CHANGED' OR
      (a.kind='DECISION_CHANGED' AND jsonb_typeof(a.payload->'assignment')='object' AND a.payload->'assignment'<>'{}'::jsonb))`;
    case "DECISION":
      return Prisma.sql`a.kind='DECISION_CHANGED'`;
    case "PRESENCE":
      return Prisma.sql`a.kind='PRESENCE_RESPONDED'`;
    case "SPIRITUALITY":
      return Prisma.sql`a.kind='SPIRITUALITY_RESPONDED'`;
  }
}

export class RegistrationCorrectionFeed {
  constructor(
    private db: PrismaClient,
    private volunteersOnly: boolean,
  ) {}
  private async scope(
    organizationId: string,
    eventId: string,
    campaignId: string,
  ) {
    const campaign = await this.db.campaign.findFirst({
      where: {
        id: campaignId,
        event: { id: eventId, organizationId, organization: { active: true } },
        ...(this.volunteersOnly ? { kind: "VOLUNTEER" } : {}),
      },
      select: { id: true },
    });
    assert(campaign, 404, "Campanha indisponível neste evento.");
    assert(
      await registrationCorrectionDetailsReady(this.db),
      503,
      "O histórico de correções aguarda a atualização 21 do banco.",
      "REGISTRATION_CORRECTION_SETUP_REQUIRED",
    );
    return Prisma.sql`a.organizacao_id=${organizationId}::uuid AND e.organizacao_id=a.organizacao_id
      AND c.evento_id=${eventId}::uuid AND r.campanha_id=${campaign.id}::uuid`;
  }
  private query(where: Prisma.Sql, limit: number, source: Prisma.Sql) {
    return this.db.$queryRaw<HistoryRow[]>`
      SELECT a.entry_id::text AS id,a.criado_em AS "createdAt",a.source,
        r.inscricao_id::text AS "registrationId",r.protocolo AS protocol,
        p.nome AS "participantName",f.configuracao AS config,
        a.autor_id::text AS "actorId",actor.email AS "actorEmail",
        CASE WHEN jsonb_typeof(actor.perfil->'name')='string' THEN actor.perfil->>'name' END AS "actorName",
        ${registrationHistoryActorKindSql} AS "actorKind",
        a.changes,a.kind,a.receipt_name AS "receiptName",a.reason,a.payload
      FROM ${source}
      JOIN inscricoes.inscricoes r ON r.inscricao_id::text=a.inscricao_id
      JOIN inscricoes.versoes_ficha f ON f.versao_ficha_id=r.versao_ficha_id AND f.campanha_id=r.campanha_id
      JOIN eventos.campanhas c ON c.campanha_id=r.campanha_id
      JOIN eventos.eventos e ON e.evento_id=c.evento_id
      JOIN pessoas.pessoas p ON p.pessoa_id=r.pessoa_id AND p.organizacao_id=e.organizacao_id
      LEFT JOIN acesso.contas actor ON actor.conta_id=a.autor_id
      WHERE ${where}
      ORDER BY a.criado_em DESC,a.source COLLATE "C" DESC,a.entry_id DESC LIMIT ${limit}`;
  }
  async list(organizationId: string, eventId: string, input: unknown) {
    const filters = listQuery.parse(input);
    let after = parseRegistrationHistoryCursor(filters.cursor);
    const scope = await this.scope(organizationId, eventId, filters.campaignId);
    const source = await registrationHistorySource(this.db);
    const clauses = [scope, typeClause(filters.type)];
    if (filters.registrationId)
      clauses.push(Prisma.sql`r.inscricao_id=${filters.registrationId}::uuid`);
    if (filters.actorKind)
      clauses.push(
        Prisma.sql`${registrationHistoryActorKindSql}=${filters.actorKind}`,
      );
    if (filters.actorId)
      clauses.push(Prisma.sql`a.autor_id=${filters.actorId}::uuid AND
        ${registrationHistoryActorKindSql} IN ('USER','SYSTEM')`);
    if (filters.q) {
      const name = normalizeNameSql(Prisma.sql`p.nome`),
        search = normalizeSearch(filters.q);
      clauses.push(
        Prisma.sql`(strpos(${name},${search})>0 OR strpos(lower(r.protocolo),${search})>0)`,
      );
    }
    if (filters.from)
      clauses.push(Prisma.sql`a.criado_em>=(${localDayStart(filters.from)})`);
    if (filters.to)
      clauses.push(
        Prisma.sql`a.criado_em<(${localDayStart(filters.to, true)})`,
      );
    const items = [];
    do {
      const rows = await this.query(
        Prisma.sql`${Prisma.join(clauses, " AND ")} ${cursorClause(after)}`,
        batchSize,
        source,
      );
      for (const row of rows) {
        const changes = displayRegistrationHistoryChanges(row.config, row);
        if (!changes.length) continue;
        const metadata = registrationHistoryMetadata(row, changes);
        if (filters.type && !metadata.types.includes(filters.type)) continue;
        items.push({
          id: row.id,
          registrationId: row.registrationId,
          participantName: row.participantName,
          protocol: row.protocol,
          actorName: registrationHistoryActor(row).name,
          createdAt: row.createdAt,
          fields: changes.map(({ label }) => label),
          ...metadata,
        });
        if (items.length > pageSize) {
          items.pop();
          return { items, nextCursor: encodeCursor(items[pageSize - 1]) };
        }
      }
      after = rows.length === batchSize ? rows.at(-1) : undefined;
    } while (after);
    return { items, nextCursor: null };
  }
  async detail(
    organizationId: string,
    eventId: string,
    eventIdOrAuditId: string,
    input: unknown,
  ) {
    const filters = campaignQuery
      .extend({ source: z.enum(registrationHistorySources).default("AUDIT") })
      .parse(input);
    const scope = await this.scope(organizationId, eventId, filters.campaignId);
    const source = await registrationHistorySource(this.db);
    const [row] = await this.query(
      Prisma.sql`${scope} AND a.entry_id=${eventIdOrAuditId}::uuid AND a.source=${filters.source}`,
      1,
      source,
    );
    const changes = row
      ? displayRegistrationHistoryChanges(row.config, row)
      : [];
    assert(row && changes.length, 404, "Edição não encontrada.");
    return {
      id: row.id,
      changes,
      ...registrationHistoryMetadata(row, changes),
    };
  }
  /** All visible actors in the authorized context, never only the current page. */
  async actors(organizationId: string, eventId: string, input: unknown) {
    const filters = actorsQuery.parse(input);
    const scope = await this.scope(organizationId, eventId, filters.campaignId);
    const source = await registrationHistorySource(this.db);
    const registration = filters.registrationId
      ? Prisma.sql`AND r.inscricao_id=${filters.registrationId}::uuid`
      : Prisma.empty;
    const actors = new Map<
      string,
      {
        actorKind: RegistrationHistoryRecord["actorKind"];
        actorId: string | null;
        name: string;
      }
    >();
    let after: Position | undefined;
    do {
      const rows = await this.query(
        Prisma.sql`${scope} ${registration} ${cursorClause(after)}`,
        200,
        source,
      );
      for (const row of rows) {
        if (!displayRegistrationHistoryChanges(row.config, row).length)
          continue;
        const actor = registrationHistoryActor(row);
        actors.set(`${row.actorKind}:${actor.id ?? ""}`, {
          actorKind: row.actorKind,
          actorId: actor.id,
          name: actor.name,
        });
      }
      after = rows.length === 200 ? rows.at(-1) : undefined;
    } while (after);
    return {
      items: [...actors.values()].sort(
        (a, b) =>
          a.name.localeCompare(b.name, "pt-BR") ||
          a.actorKind.localeCompare(b.actorKind) ||
          String(a.actorId).localeCompare(String(b.actorId)),
      ),
    };
  }
}
