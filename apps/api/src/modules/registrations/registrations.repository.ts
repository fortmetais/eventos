import {
  Prisma,
  type PrismaClient,
  type RegistrationStatus,
} from "@prisma/client";
import { basicTeam } from "../events/departments.repository.js";
import { basicCamperTeam } from "./registration-team.js";
import {
  registrationPresenceNoticeJoin,
  registrationPresenceSql,
} from "./registration-presence.sql.js";
import {
  registrationSql,
  registrationWhere,
  type OrganizationAuthorization,
} from "../../core/access-policy.js";
import { canCopyRegistrationInvitation } from "./registration-invitation-copy-access.js";
export type RegistrationFilters = {
  eventId?: string;
  campaignId?: string;
  teamId?: string | "NONE";
  status?: RegistrationStatus;
  origin?: "PUBLIC_FORM" | "IMPORT" | "ADMIN_INVITE";
  completeness?: "PENDING" | "COMPLETE";
  presence?: "VOU" | "NAO_IREI" | "SEM_RESPOSTA";
  spirituality?: "SIM" | "NAO" | "SEM_RESPOSTA";
  q?: string;
  sort?: "NAME_ASC" | "NAME_DESC" | "RECEIVED_ASC" | "ACCEPTED_FIRST";
  includeClosed?: boolean;
  includePendingInvitations?: boolean;
};

type RegistrationListEntry = {
  id: string;
  kind: "registration" | "invitation";
};

type PendingInvitationRow = {
  id: string;
  kind: "invitation";
  invitationName: string;
  campaignId: string;
  invitationEventId: string;
  invitationEventPublished: boolean;
  invitationIsVolunteer: boolean;
  teamId: string | null;
  teamName: string | null;
  invitationStatus: "PENDING" | "IN_PROGRESS" | "EXPIRED";
  invitationCreatedAt: Date;
};

type MixedReviewRow =
  (RegistrationListEntry & { kind: "registration" }) | PendingInvitationRow;

// Prisma exposes English enum names, while the existing PostgreSQL enums use
// the mapped Portuguese labels. Raw SQL must use the storage representation.
export const storedStatus = {
  RECEIVED: "RECEBIDA",
  REVIEW: "EM_ANALISE",
  APPROVED: "APROVADA",
  CONFIRMED: "CONFIRMADA",
  WAITLIST: "LISTA_ESPERA",
  REJECTED: "RECUSADA",
  CANCELLED: "CANCELADA",
} satisfies Record<RegistrationStatus, string>;

// Built-in functions keep this query usable on gradual installations without
// adding the unaccent extension. NFC and NFD Portuguese names share the order.
export const normalizeNameSql = (
  name: Prisma.Sql,
) => Prisma.sql`lower(translate(${name},
  'ÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäåéèêëíìîïóòôõöúùûüçņ̃́̀̂̃̈̊',
  'AAAAAAEEEEIIIIOOOOOUUUUCNaaaaaaeeeeiiiiooooouuuucn'))`;
const normalizedName = normalizeNameSql(Prisma.sql`p.nome`);
const normalizedInvitationName = normalizeNameSql(Prisma.sql`i.nome`);

export const normalizeSearch = (value: string) =>
  value
    .normalize("NFC")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const canIncludePendingInvitations = (filters: RegistrationFilters) =>
  filters.includePendingInvitations &&
  !filters.status &&
  (!filters.origin || filters.origin === "ADMIN_INVITE") &&
  filters.completeness !== "COMPLETE" &&
  (!filters.presence || filters.presence === "SEM_RESPOSTA") &&
  (!filters.spirituality || filters.spirituality === "SEM_RESPOSTA");

function pendingInvitationSql(
  organizationId: string,
  filters: RegistrationFilters,
  volunteersOnly: boolean,
  authorization?: OrganizationAuthorization,
) {
  const target = Prisma.sql`CASE WHEN c.publico::text = 'CAMPISTA'
    THEN ct.equipe_campista_id ELSE d.equipe_id END`;
  const clauses: Prisma.Sql[] = [
    Prisma.sql`i.organizacao_id = ${organizationId}::uuid`,
    Prisma.sql`e.organizacao_id = i.organizacao_id`,
    Prisma.sql`i.revogado_em IS NULL AND i.concluido_em IS NULL AND i.inscricao_id IS NULL`,
  ];
  if (authorization)
    clauses.push(registrationSql(authorization, "invited_scope", "c"));
  if (volunteersOnly || filters.spirituality)
    clauses.push(Prisma.sql`c.publico::text = 'SERVO'`);
  if (filters.spirituality)
    clauses.push(Prisma.sql`e.espiritualidade_em IS NOT NULL`);
  if (filters.eventId)
    clauses.push(Prisma.sql`e.evento_id = ${filters.eventId}::uuid`);
  if (filters.campaignId)
    clauses.push(Prisma.sql`i.campanha_id = ${filters.campaignId}::uuid`);
  if (filters.teamId)
    clauses.push(
      filters.teamId === "NONE"
        ? Prisma.sql`(${target}) IS NULL`
        : Prisma.sql`(${target}) = ${filters.teamId}::uuid`,
    );
  if (filters.q)
    clauses.push(
      Prisma.sql`strpos(${normalizedInvitationName}, ${normalizeSearch(filters.q)}) > 0`,
    );
  return Prisma.sql`
    SELECT i.convite_inscricao_id AS id, 'invitation'::text AS kind,
      ${normalizedInvitationName} AS sort_name,
      i.criado_em AT TIME ZONE 'UTC' AS sort_received,
      i.criado_em AT TIME ZONE 'UTC' AS sort_created,
      1 AS accepted_rank, i.nome AS "invitationName",
      i.campanha_id AS "campaignId", (${target}) AS "teamId",
      e.evento_id AS "invitationEventId",
      e.situacao::text = 'PUBLICADO' AS "invitationEventPublished",
      c.publico::text = 'SERVO' AS "invitationIsVolunteer",
      CASE WHEN c.publico::text = 'CAMPISTA' THEN ct.nome ELSE d.nome END AS "teamName",
      CASE WHEN i.expira_em <= CURRENT_TIMESTAMP THEN 'EXPIRED'
        WHEN i.aberto_em IS NOT NULL THEN 'IN_PROGRESS'
        ELSE 'PENDING' END AS "invitationStatus",
      i.criado_em AS "invitationCreatedAt"
    FROM inscricoes.convites_inscricao i
    JOIN eventos.campanhas c ON c.campanha_id = i.campanha_id
    JOIN eventos.eventos e ON e.evento_id = c.evento_id
    LEFT JOIN eventos.equipes d ON d.equipe_id = i.departamento_id AND d.evento_id = e.evento_id
    LEFT JOIN eventos.equipes_campistas ct ON ct.equipe_campista_id = i.equipe_campista_id
      AND ct.campanha_id = c.campanha_id
    CROSS JOIN LATERAL (
      SELECT d.equipe_id, ct.equipe_campista_id, NULL::uuid AS conta_id
    ) invited_scope
    WHERE ${Prisma.join(clauses, " AND ")}`;
}

function mixedPageOrder(sort: RegistrationFilters["sort"]) {
  switch (sort) {
    case "NAME_ASC":
      return Prisma.sql`sort_name ASC, id ASC, kind ASC`;
    case "NAME_DESC":
      return Prisma.sql`sort_name DESC, id ASC, kind ASC`;
    case "ACCEPTED_FIRST":
      return Prisma.sql`accepted_rank ASC, sort_name ASC, id ASC, kind ASC`;
    case "RECEIVED_ASC":
      return Prisma.sql`sort_received ASC, id ASC, kind ASC`;
    default:
      return Prisma.sql`sort_created DESC, id ASC, kind ASC`;
  }
}

// PostgreSQL 12 has no pg_input_is_valid. Validate ISO syntax and the actual
// calendar day before casting arbitrary historical JSON to a timestamp.
const originalDate = Prisma.sql`r.dados_importacao #>> '{source,submittedAt}'`;
const receivedDate = Prisma.sql`CASE WHEN r.origem = 'IMPORT' AND ${originalDate} ~
  '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\\.[0-9]{1,3})?Z$'
  THEN CASE WHEN substring(${originalDate}, 1, 4)::int > 0
    AND substring(${originalDate}, 9, 2)::int <= extract(day FROM
      make_date(greatest(substring(${originalDate}, 1, 4)::int, 1),
        substring(${originalDate}, 6, 2)::int, 1) + interval '1 month - 1 day')
    THEN (${originalDate})::timestamp ELSE r.criado_em END
  ELSE r.criado_em END`;
export const registrationInclude = {
  person: true,
  campaign: {
    include: {
      event: {
        select: {
          id: true,
          name: true,
          organizationId: true,
          startsAt: true,
          endsAt: true,
          spiritualityStartsAt: true,
        },
      },
    },
  },
  team: { select: basicTeam },
  camperTeam: { select: basicCamperTeam },
  history: { orderBy: { createdAt: "asc" as const } },
} satisfies Prisma.RegistrationInclude;
export class RegistrationsRepository {
  constructor(public db: PrismaClient) {}
  draft(id: string, tokenHash: string) {
    return this.db.draft.findFirst({
      where: { id, tokenHash },
      include: {
        health: true,
        registration: {
          select: { id: true, protocol: true, status: true, accountId: true },
        },
        form: true,
        campaign: { include: { event: { include: { organization: true } } } },
      },
    });
  }
  list(where: Prisma.RegistrationWhereInput, skip: number, take: number) {
    return this.db.$transaction([
      this.db.registration.findMany({
        where,
        skip,
        take,
        include: registrationInclude,
        orderBy: { createdAt: "desc" },
      }),
      this.db.registration.count({ where }),
    ]);
  }
  async reviewList(
    organizationId: string,
    filters: RegistrationFilters,
    volunteersOnly: boolean,
    skip: number,
    take: number,
    authorization?: OrganizationAuthorization,
    legacyInvitationManager = false,
  ) {
    const clauses: Prisma.Sql[] = [
      Prisma.sql`e.organizacao_id = ${organizationId}::uuid`,
    ];
    if (authorization) clauses.push(registrationSql(authorization, "r", "c"));
    if (volunteersOnly) clauses.push(Prisma.sql`c.publico::text = 'SERVO'`);
    if (filters.eventId)
      clauses.push(Prisma.sql`e.evento_id = ${filters.eventId}::uuid`);
    if (filters.campaignId)
      clauses.push(Prisma.sql`r.campanha_id = ${filters.campaignId}::uuid`);
    if (filters.teamId)
      clauses.push(
        filters.teamId === "NONE"
          ? Prisma.sql`(CASE WHEN c.publico::text='CAMPISTA' THEN r.equipe_campista_id ELSE r.equipe_id END) IS NULL`
          : Prisma.sql`(CASE WHEN c.publico::text='CAMPISTA' THEN r.equipe_campista_id ELSE r.equipe_id END) = ${filters.teamId}::uuid`,
      );
    if (filters.status)
      clauses.push(
        Prisma.sql`r.situacao::text = ${storedStatus[filters.status]}`,
      );
    if (filters.origin) clauses.push(Prisma.sql`r.origem = ${filters.origin}`);
    if (filters.presence) {
      clauses.push(
        filters.presence === "SEM_RESPOSTA"
          ? Prisma.sql`(${registrationPresenceSql}) IS NULL`
          : Prisma.sql`(${registrationPresenceSql}) = ${filters.presence}`,
      );
    }
    if (filters.spirituality) {
      clauses.push(
        Prisma.sql`c.publico::text = 'SERVO' AND e.espiritualidade_em IS NOT NULL`,
      );
      clauses.push(
        filters.spirituality === "SEM_RESPOSTA"
          ? Prisma.sql`(r.espiritualidade_em IS DISTINCT FROM e.espiritualidade_em OR r.espiritualidade_participara IS NULL)`
          : Prisma.sql`r.espiritualidade_em = e.espiritualidade_em AND r.espiritualidade_participara = ${filters.spirituality === "SIM"}`,
      );
    }
    if (filters.includeClosed === false)
      clauses.push(
        Prisma.sql`r.situacao::text NOT IN ('RECUSADA', 'CANCELADA')`,
      );
    if (filters.q) {
      // strpos uses literal substring matching; % and _ are not SQL wildcards.
      clauses.push(
        Prisma.sql`strpos(${normalizedName}, ${normalizeSearch(filters.q)}) > 0`,
      );
    }
    if (filters.completeness === "PENDING")
      clauses.push(Prisma.sql`
      r.origem = 'IMPORT' AND ((r.dados_importacao -> 'pending') <> '[]'::jsonb
        OR NOT EXISTS (SELECT 1 FROM inscricoes.aceites a
          WHERE a.inscricao_id = r.inscricao_id AND a.aceito = true))`);
    if (filters.completeness === "COMPLETE")
      clauses.push(Prisma.sql`
      (r.origem IN ('PUBLIC_FORM','ADMIN_INVITE') OR (r.origem = 'IMPORT'
        AND (r.dados_importacao -> 'pending') = '[]'::jsonb
        AND EXISTS (SELECT 1 FROM inscricoes.aceites a
          WHERE a.inscricao_id = r.inscricao_id AND a.aceito = true)))`);
    const from = Prisma.sql`FROM inscricoes.inscricoes r
      JOIN eventos.campanhas c ON c.campanha_id = r.campanha_id
      JOIN eventos.eventos e ON e.evento_id = c.evento_id
      JOIN pessoas.pessoas p ON p.pessoa_id = r.pessoa_id
      ${filters.presence ? registrationPresenceNoticeJoin : Prisma.empty}
      WHERE ${Prisma.join(
        clauses.map((clause) => Prisma.sql`(${clause})`),
        " AND ",
      )}`;
    const order =
      filters.sort === "NAME_ASC"
        ? Prisma.sql`${normalizedName} ASC, r.inscricao_id ASC`
        : filters.sort === "NAME_DESC"
          ? Prisma.sql`${normalizedName} DESC, r.inscricao_id ASC`
          : filters.sort === "ACCEPTED_FIRST"
            ? Prisma.sql`CASE WHEN r.situacao::text IN ('APROVADA', 'CONFIRMADA') THEN 0 ELSE 1 END,
              ${normalizedName} ASC, r.inscricao_id ASC`
            : filters.sort === "RECEIVED_ASC"
              ? Prisma.sql`${receivedDate} ASC, r.inscricao_id ASC`
              : Prisma.sql`r.criado_em DESC, r.inscricao_id ASC`;
    const includePending = canIncludePendingInvitations(filters);
    return this.db.$transaction(
      async (tx) => {
        const [invitationStorage] = includePending
          ? await tx.$queryRaw<
              { ready: boolean }[]
            >`SELECT to_regclass('inscricoes.convites_inscricao') IS NOT NULL AS ready`
          : [];
        const mixed = invitationStorage?.ready
          ? Prisma.sql`
          SELECT r.inscricao_id AS id, 'registration'::text AS kind,
            ${normalizedName} AS sort_name, ${receivedDate} AS sort_received,
            r.criado_em AS sort_created,
            CASE WHEN r.situacao::text IN ('APROVADA', 'CONFIRMADA') THEN 0 ELSE 1 END AS accepted_rank,
            NULL::text AS "invitationName", NULL::uuid AS "campaignId",
            NULL::uuid AS "teamId", NULL::uuid AS "invitationEventId",
            NULL::boolean AS "invitationEventPublished", NULL::boolean AS "invitationIsVolunteer",
            NULL::text AS "teamName",
            NULL::text AS "invitationStatus", NULL::timestamptz AS "invitationCreatedAt"
          ${from}
          UNION ALL
          ${pendingInvitationSql(organizationId, filters, volunteersOnly, authorization)}
        `
          : null;
        const rows = mixed
          ? await tx.$queryRaw<MixedReviewRow[]>(Prisma.sql`
          SELECT id, kind, "invitationName", "campaignId", "teamId", "teamName",
            "invitationStatus", "invitationCreatedAt", "invitationEventId",
            "invitationEventPublished", "invitationIsVolunteer"
          FROM (${mixed}) review_entries
          ORDER BY ${mixedPageOrder(filters.sort)} OFFSET ${skip} LIMIT ${take}`)
          : (
              await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
          SELECT r.inscricao_id AS id ${from} ORDER BY ${order} OFFSET ${skip} LIMIT ${take}`)
            ).map(({ id }) => ({ id, kind: "registration" as const }));
        const [count] = await tx.$queryRaw<{ total: bigint }[]>(
          mixed
            ? Prisma.sql`SELECT count(*) AS total FROM (${mixed}) review_entries`
            : Prisma.sql`SELECT count(*) AS total ${from}`,
        );
        const registrationIds = rows
          .filter((row) => row.kind === "registration")
          .map(({ id }) => id);
        const items = registrationIds.length
          ? await tx.registration.findMany({
              where: {
                id: { in: registrationIds },
                campaign: { event: { organizationId } },
                ...(authorization
                  ? { AND: registrationWhere(authorization) }
                  : {}),
              },
              include: registrationInclude,
            })
          : [];
        const positions = new Map(
          registrationIds.map((id, index) => [id, index]),
        );
        items.sort((a, b) => positions.get(a.id)! - positions.get(b.id)!);
        const supplemental = filters.includePendingInvitations
          ? {
              order: rows.map(({ id, kind }) => ({ id, kind })),
              pendingInvitations: rows
                .filter(
                  (row): row is PendingInvitationRow =>
                    row.kind === "invitation",
                )
                .map((row) => ({
                  id: row.id,
                  name: row.invitationName,
                  campaignId: row.campaignId,
                  team:
                    row.teamId && row.teamName
                      ? { id: row.teamId, name: row.teamName }
                      : null,
                  status: row.invitationStatus,
                  createdAt: row.invitationCreatedAt,
                  canCopyLink:
                    row.invitationStatus !== "EXPIRED" &&
                    row.invitationEventPublished &&
                    canCopyRegistrationInvitation(
                      authorization,
                      {
                        isVolunteer: row.invitationIsVolunteer,
                        eventId: row.invitationEventId,
                        departmentId: row.teamId,
                      },
                      legacyInvitationManager,
                    ),
                })),
            }
          : undefined;
        return [items, Number(count.total), supplemental] as const;
      },
      includePending
        ? { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
        : undefined,
    );
  }
  find(
    organizationId: string,
    id: string,
    authorization?: OrganizationAuthorization,
  ) {
    return this.db.registration.findFirst({
      where: {
        id,
        campaign: { event: { organizationId } },
        ...(authorization ? { AND: registrationWhere(authorization) } : {}),
      },
      include: { ...registrationInclude, form: true, consent: true },
    });
  }
}
