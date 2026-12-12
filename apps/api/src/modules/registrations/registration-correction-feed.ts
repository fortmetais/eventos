import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { assert } from "../../core/errors.js";
import { id } from "../../core/security.js";
import type { FormConfig } from "../events/events.validation.js";
import {
  displayRegistrationHistoryChanges,
  registrationCorrectionDetailsReady,
} from "./registration-corrections-history.js";
import {
  registrationHistorySource,
  type RegistrationHistoryKind,
} from "./registration-history-source.js";
import {
  normalizeNameSql,
  normalizeSearch,
} from "./registrations.repository.js";

const pageSize = 20;
const batchSize = 40;
const campaignQuery = z.object({ campaignId: id });
const calendarDay = z.iso.date().refine((value) => !value.startsWith("0000-"));
const listQuery = campaignQuery
  .extend({
    q: z.string().trim().max(120).optional(),
    from: calendarDay.optional(),
    to: calendarDay.optional(),
    registrationId: id.optional(),
    cursor: z
      .string()
      .regex(/^[A-Za-z0-9_-]+$/)
      .max(128)
      .optional(),
  })
  .refine(({ from, to }) => !from || !to || from <= to, {
    path: ["to"],
    message: "Informe uma data final igual ou posterior à inicial.",
  });
const cursorValue = z.object({
  createdAt: z.iso.datetime().refine((value) => !value.startsWith("0000-")),
  id,
});

type Position = { createdAt: Date; id: string };
type CorrectionRow = Position & {
  registrationId: string;
  participantName: string;
  protocol: string;
  actorName: string | null;
  config: FormConfig;
  changes: unknown;
  kind: RegistrationHistoryKind;
  receiptName: string | null;
};

function parseCursor(cursor: string | undefined): Position | undefined {
  if (!cursor) return;
  let input: unknown;
  try {
    input = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    // Report the same error for malformed and semantically invalid cursors.
  }
  const decoded = cursorValue.safeParse(input);
  assert(decoded.success, 422, "Página do histórico inválida.");
  return { createdAt: new Date(decoded.data.createdAt), id: decoded.data.id };
}

function encodeCursor({ createdAt, id }: Position) {
  return Buffer.from(JSON.stringify({ createdAt, id })).toString("base64url");
}

function localDayStart(day: string, endOfRange = false) {
  return Prisma.sql`((${day}::date ${endOfRange ? Prisma.sql`+ 1` : Prisma.empty})::timestamp
    AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'UTC'`;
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
    return Prisma.sql`a.organizacao_id = ${organizationId}::uuid
      AND e.organizacao_id = a.organizacao_id
      AND c.evento_id = ${eventId}::uuid
      AND r.campanha_id = ${campaign.id}::uuid`;
  }

  private query(where: Prisma.Sql, limit: number, source: Prisma.Sql) {
    return this.db.$queryRaw<CorrectionRow[]>`
      SELECT a.auditoria_id::text AS id, a.criado_em AS "createdAt",
        r.inscricao_id::text AS "registrationId", r.protocolo AS protocol,
        p.nome AS "participantName", f.configuracao AS config,
        CASE WHEN jsonb_typeof(actor.perfil->'name') = 'string'
            AND btrim(actor.perfil->>'name')<>''
          THEN actor.perfil->>'name'
          WHEN a.kind<>'DATA_CORRECTION' THEN actor.email END AS "actorName",
        a.changes, a.kind, a.receipt_name AS "receiptName"
      FROM ${source}
      JOIN inscricoes.inscricoes r ON r.inscricao_id::text = a.inscricao_id
      JOIN inscricoes.versoes_ficha f ON f.versao_ficha_id = r.versao_ficha_id
        AND f.campanha_id = r.campanha_id
      JOIN eventos.campanhas c ON c.campanha_id = r.campanha_id
      JOIN eventos.eventos e ON e.evento_id = c.evento_id
      JOIN pessoas.pessoas p ON p.pessoa_id = r.pessoa_id
        AND p.organizacao_id = e.organizacao_id
      JOIN acesso.contas actor ON actor.conta_id = a.autor_id
      WHERE ${where}
      ORDER BY a.criado_em DESC, a.auditoria_id DESC
      LIMIT ${limit}`;
  }

  async list(organizationId: string, eventId: string, input: unknown) {
    const filters = listQuery.parse(input);
    let after = parseCursor(filters.cursor);
    const scope = await this.scope(organizationId, eventId, filters.campaignId);
    const source = await registrationHistorySource(this.db);
    const clauses = [scope];
    if (filters.registrationId)
      clauses.push(
        Prisma.sql`r.inscricao_id = ${filters.registrationId}::uuid`,
      );
    if (filters.q) {
      const name = normalizeNameSql(Prisma.sql`p.nome`);
      const search = normalizeSearch(filters.q);
      clauses.push(Prisma.sql`(strpos(${name}, ${search}) > 0
        OR strpos(lower(r.protocolo), ${search}) > 0)`);
    }
    if (filters.from)
      clauses.push(Prisma.sql`a.criado_em >= (${localDayStart(filters.from)})`);
    if (filters.to)
      clauses.push(
        Prisma.sql`a.criado_em < (${localDayStart(filters.to, true)})`,
      );

    const items = [];
    // Validate changes before counting them toward the page. Older or malformed
    // events with only protected fields never affect the visible page size.
    do {
      const cursorFilter = after
        ? Prisma.sql`AND (a.criado_em, a.auditoria_id) < (${after.createdAt.toISOString().slice(0, -1)}::timestamp, ${after.id}::uuid)`
        : Prisma.empty;
      const rows = await this.query(
        Prisma.sql`${Prisma.join(clauses, " AND ")} ${cursorFilter}`,
        batchSize,
        source,
      );
      for (const row of rows) {
        const fields = displayRegistrationHistoryChanges(row.config, row).map(
          ({ label }) => label,
        );
        if (!fields.length) continue;
        items.push({
          id: row.id,
          registrationId: row.registrationId,
          participantName: row.participantName,
          protocol: row.protocol,
          actorName:
            row.actorName?.trim().slice(0, 150) || "Conta da organização",
          createdAt: row.createdAt,
          fields,
          kind: row.kind,
          ...(row.kind === "DATA_CORRECTION"
            ? {}
            : { receiptName: row.receiptName! }),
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
    auditId: string,
    input: unknown,
  ) {
    const { campaignId } = campaignQuery.parse(input);
    const scope = await this.scope(organizationId, eventId, campaignId);
    const source = await registrationHistorySource(this.db);
    const [row] = await this.query(
      Prisma.sql`${scope} AND a.auditoria_id = ${auditId}::uuid`,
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
      kind: row.kind,
      ...(row.kind === "DATA_CORRECTION"
        ? {}
        : { receiptName: row.receiptName! }),
    };
  }
}
