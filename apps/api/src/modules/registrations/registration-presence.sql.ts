import { Prisma } from "@prisma/client";

// Shared by the listing filters and dashboard. Both queries use r for the
// registration and a for its single unrevoked acceptance notice.
export const registrationPresenceNoticeJoin = Prisma.sql`
  LEFT JOIN inscricoes.avisos_decisao a ON a.inscricao_id = r.inscricao_id
    AND a.tipo = 'ACEITE' AND a.revogado_em IS NULL
`;

export const registrationPresenceSql = Prisma.sql`CASE
  WHEN r.situacao::text NOT IN ('APROVADA', 'CONFIRMADA') THEN NULL
  WHEN a.presenca_recusada_em IS NOT NULL THEN 'NAO_IREI'
  WHEN a.presenca_confirmada_em IS NOT NULL OR r.origem = 'ADMIN_INVITE' THEN 'VOU'
  ELSE NULL
END`;
