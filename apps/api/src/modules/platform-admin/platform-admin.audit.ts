import { Prisma, type PrismaClient } from "@prisma/client";
import type { AdminAuditItem, AdminPage } from "./platform-admin.contracts.js";
import type { AdminQuery } from "./platform-admin.validation.js";

interface Row {
  id: string;
  source: AdminAuditItem["source"];
  action: string;
  created_at: Date;
  actor_id: string | null;
  actor_name: string;
  target_name: string | null;
  organization_id: string | null;
  organization_name: string | null;
  event_id: string | null;
  event_name: string | null;
  fields: string[] | null;
}
const actorName = (alias: string, fallback = "'Sistema'") =>
  Prisma.raw(
    "COALESCE(NULLIF(left(CASE WHEN jsonb_typeof(" +
      alias +
      ".perfil->'name')='string' THEN " +
      alias +
      ".perfil->>'name' END,120),'')," +
      alias +
      ".email," +
      fallback +
      ")",
  );
const jsonObject = (column: string) =>
  "(CASE WHEN jsonb_typeof(" +
  column +
  ")='object' THEN " +
  column +
  " ELSE '{}'::jsonb END)";
const fields = (before: string, after?: string) => {
  const previous = jsonObject(before);
  if (!after)
    return Prisma.raw(
      "(SELECT jsonb_agg(field) FROM jsonb_object_keys(" +
        previous +
        ") AS keys(field))",
    );
  const current = jsonObject(after);
  return Prisma.raw(
    "(SELECT jsonb_agg(field) FROM jsonb_object_keys(" +
      previous +
      " || " +
      current +
      ") AS keys(field) WHERE " +
      previous +
      "->field IS DISTINCT FROM " +
      current +
      "->field)",
  );
};
const sources = Prisma.sql`
  SELECT 'ORGANIZATION'::text source, a.auditoria_id::text id, a.acao AS action, a.criado_em AT TIME ZONE 'UTC' created_at,
    a.autor_id::text actor_id, ${actorName("u")} actor_name, r.protocolo target_name,
    a.organizacao_id::text organization_id, o.nome organization_name, e.evento_id::text event_id, e.nome event_name,
    ${fields("a.detalhes")} fields
  FROM organizacoes.auditoria a LEFT JOIN acesso.contas u ON u.conta_id=a.autor_id
  LEFT JOIN organizacoes.organizacoes o ON o.organizacao_id=a.organizacao_id
  LEFT JOIN inscricoes.inscricoes r ON r.inscricao_id::text=a.entidade_id::text
  LEFT JOIN eventos.campanhas c ON c.campanha_id=r.campanha_id
  LEFT JOIN eventos.eventos e ON e.evento_id=c.evento_id
  UNION ALL
  SELECT 'ACCESS', h.historico_id::text, h.acao, h.criado_em,
    h.autor_id::text, ${actorName("u")}, ${actorName("t", "r.protocolo")},
    h.organizacao_id::text, o.nome, h.evento_id::text, e.nome, ${fields("h.antes", "h.depois")}
  FROM acesso.historico_permissoes h LEFT JOIN acesso.contas u ON u.conta_id=h.autor_id
  LEFT JOIN acesso.contas t ON t.conta_id=h.conta_destino_id
  LEFT JOIN organizacoes.organizacoes o ON o.organizacao_id=h.organizacao_id
  LEFT JOIN eventos.eventos e ON e.evento_id=h.evento_id
  LEFT JOIN inscricoes.inscricoes r ON r.inscricao_id=h.inscricao_origem_id
  UNION ALL
  SELECT 'PLATFORM', p.id::text, p.acao, p.criado_em, p.autor_id::text, ${actorName("u")},
    p.tipo_entidade, NULL::text, NULL::text, NULL::text, NULL::text, ${fields("p.antes", "p.depois")}
  FROM acesso.historico_plataforma p LEFT JOIN acesso.contas u ON u.conta_id=p.autor_id`;

/** Only field labels leave the server; historical JSON values and personal links never do. */
export function adminAuditItem(row: Row): AdminAuditItem {
  const changedFields = [...new Set(row.fields ?? [])]
    .filter(
      (key) =>
        /^[a-zA-Z_][\w .-]{0,79}$/.test(key) &&
        !/token|secret|password|senha|saude|health|signed|url|storage|bucket|objectkey|medical|cpf|document/i.test(
          key,
        ),
    )
    .slice(0, 20);
  return {
    id: row.source + ":" + row.id,
    source: row.source,
    action: row.action,
    createdAt: new Date(row.created_at).toISOString(),
    actorId: row.actor_id,
    actorName: row.actor_name,
    targetName: row.target_name,
    organizationId: row.organization_id,
    organizationName: row.organization_name,
    eventId: row.event_id,
    eventName: row.event_name,
    changedFields,
    summary: changedFields.length
      ? "Campos: " + changedFields.join(", ")
      : "Alteração registrada no histórico.",
  };
}
export async function readAdminAudit(
  db: PrismaClient,
  query: AdminQuery,
  targetAccountId?: string,
): Promise<AdminPage<AdminAuditItem>> {
  const conditions: Prisma.Sql[] = [];
  if (query.organizationId)
    conditions.push(Prisma.sql`organization_id=${query.organizationId}`);
  if (query.eventId) conditions.push(Prisma.sql`event_id=${query.eventId}`);
  if (query.actorId) conditions.push(Prisma.sql`actor_id=${query.actorId}`);
  if (query.source) conditions.push(Prisma.sql`source=${query.source}`);
  if (query.type) conditions.push(Prisma.sql`action=${query.type}`);
  if (query.from)
    conditions.push(
      Prisma.sql`created_at>=${new Date(query.from + "T00:00:00-03:00")}`,
    );
  if (query.to)
    conditions.push(
      Prisma.sql`created_at<${new Date(new Date(query.to + "T00:00:00-03:00").getTime() + 86400000)}`,
    );
  if (targetAccountId)
    conditions.push(
      Prisma.sql`source='ACCESS' AND id IN (SELECT historico_id::text FROM acesso.historico_permissoes WHERE conta_destino_id=${targetAccountId}::uuid)`,
    );
  if (query.q) {
    const term = "%" + query.q + "%";
    conditions.push(
      Prisma.sql`(action ILIKE ${term} OR actor_name ILIKE ${term} OR target_name ILIKE ${term} OR organization_name ILIKE ${term} OR event_name ILIKE ${term})`,
    );
  }
  const where = conditions.length
    ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`
    : Prisma.empty;
  const [rows, total] = await db.$transaction([
    db.$queryRaw<
      Row[]
    >`SELECT * FROM (${sources}) all_audits ${where} ORDER BY created_at DESC, source, id DESC LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
    db.$queryRaw<
      { count: bigint }[]
    >`SELECT count(*) count FROM (${sources}) all_audits ${where}`,
  ]);
  return {
    items: rows.map(adminAuditItem),
    total: Number(total[0]?.count ?? 0),
    page: query.page,
    pageSize: query.pageSize,
  };
}
