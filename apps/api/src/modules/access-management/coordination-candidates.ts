import { Prisma } from "@prisma/client";
import type { AccessDatabase } from "../../core/access-policy.js";
import type { CoordinationCandidate } from "./access-management.types.js";

interface CandidateQuery {
  role: "GENERAL_COORDINATOR" | "TEAM_COORDINATOR";
  q?: string;
  page: number;
  pageSize: number;
}
type CandidateRow = Omit<CoordinationCandidate, "accountLinked">;

/** One database union deduplicates linked accounts before searching/pagination.
 * Registration sources are preferred over memberships, keeping the source
 * needed by team coordination without exposing profiles or participant answers. */
export async function coordinationCandidatesPage(
  db: AccessDatabase,
  organizationId: string,
  eventId: string,
  angelsDepartmentId: string | null,
  query: CandidateQuery,
) {
  const empty = {
    items: [] as CoordinationCandidate[],
    total: 0,
    page: query.page,
    pageSize: query.pageSize,
  };
  if (query.role === "TEAM_COORDINATOR" && !angelsDepartmentId) return empty;
  const members =
    query.role === "GENERAL_COORDINATOR"
      ? Prisma.sql`UNION ALL
        SELECT 'ACCOUNT'::text AS kind, a.conta_id::text AS id,
          CASE WHEN jsonb_typeof(a.perfil->'name')='string'
            THEN COALESCE(NULLIF(BTRIM(a.perfil->>'name'), ''), 'Conta sem nome')
            ELSE 'Conta sem nome' END AS name,
          NULL::text AS protocol, a.conta_id::text AS "accountId",
          'account:' || a.conta_id::text AS identity, 1 AS priority
        FROM organizacoes.membros m
        JOIN acesso.contas a ON a.conta_id=m.conta_id
        WHERE m.organizacao_id=${organizationId}::uuid AND m.ativo=true`
      : Prisma.empty;
  // Same extension-free normalization as the registration list, including NFD
  // combining marks. Search remains a literal substring, not a glob/LIKE rule.
  const normalizedName = Prisma.sql`lower(translate(name,
    'ÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäåéèêëíìîïóòôõöúùûüçņ̃́̀̂̃̈̊',
    'AAAAAAEEEEIIIIOOOOOUUUUCNaaaaaaeeeeiiiiooooouuuucn'))`;
  const normalizedQuery = query.q
    ?.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const candidates = Prisma.sql`WITH sources AS (
    SELECT 'REGISTRATION'::text AS kind, r.inscricao_id::text AS id,
      p.nome AS name, r.protocolo AS protocol,
      r.conta_id::text AS "accountId",
      CASE WHEN r.conta_id IS NOT NULL THEN 'account:' || r.conta_id::text
        ELSE 'registration:' || r.inscricao_id::text END AS identity,
      0 AS priority
    FROM inscricoes.inscricoes r
    JOIN eventos.campanhas c ON c.campanha_id=r.campanha_id
    JOIN eventos.eventos e ON e.evento_id=c.evento_id
    JOIN pessoas.pessoas p ON p.pessoa_id=r.pessoa_id
    WHERE e.organizacao_id=${organizationId}::uuid
      AND e.evento_id=${eventId}::uuid AND c.publico::text='SERVO'
      AND r.situacao::text NOT IN ('RECUSADA','CANCELADA')
      ${query.role === "TEAM_COORDINATOR" ? Prisma.sql`AND r.equipe_id=${angelsDepartmentId}::uuid` : Prisma.empty}
    ${members}
  ), deduplicated AS (
    SELECT DISTINCT ON (identity) kind, id, name, protocol, "accountId"
    FROM sources ORDER BY identity, priority, LOWER(name), id
  ), filtered AS (
    SELECT * FROM deduplicated
    ${normalizedQuery ? Prisma.sql`WHERE POSITION(${normalizedQuery} IN ${normalizedName}) > 0 OR POSITION(${normalizedQuery} IN LOWER(COALESCE(protocol,''))) > 0` : Prisma.empty}
  )`;
  const [items, totals] = await Promise.all([
    db.$queryRaw<CandidateRow[]>(Prisma.sql`${candidates}
      SELECT kind, id, name, protocol, "accountId" FROM filtered
      ORDER BY ${normalizedName}, id
      LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`),
    db.$queryRaw<{ total: number }[]>(Prisma.sql`${candidates}
      SELECT COUNT(*)::int AS total FROM filtered`),
  ]);
  return {
    ...empty,
    items: items.map((item) => ({
      ...item,
      accountLinked: item.accountId !== null,
    })),
    total: totals[0]?.total ?? 0,
  };
}
