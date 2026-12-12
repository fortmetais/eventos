import { Prisma, type PrismaClient } from "@prisma/client";

export const registrationHistorySources = [
  "AUDIT",
  "STATUS",
  "PRESENCE",
  "SPIRITUALITY",
  "LEGACY_PRESENCE",
  "LEGACY_SPIRITUALITY",
] as const;
export type RegistrationHistorySource =
  (typeof registrationHistorySources)[number];
export const registrationHistoryTypes = [
  "DATA",
  "PHOTO",
  "RECEIPT",
  "ASSIGNMENT",
  "DECISION",
  "PRESENCE",
  "SPIRITUALITY",
] as const;
export type RegistrationHistoryType = (typeof registrationHistoryTypes)[number];
export const registrationHistoryActorKinds = [
  "USER",
  "SYSTEM",
  "PARTICIPANT_LINK",
  "UNKNOWN",
] as const;
export type RegistrationHistoryActorKind =
  (typeof registrationHistoryActorKinds)[number];
export type RegistrationHistoryKind =
  | "DATA_CORRECTION"
  | "PAYMENT_RECEIPT_ADDED"
  | "PAYMENT_RECEIPT_REMOVED"
  | "ASSIGNMENT_CHANGED"
  | "DECISION_CHANGED"
  | "PRESENCE_RESPONDED"
  | "SPIRITUALITY_RESPONDED";
export const automaticConfirmationActorId =
  "3e303ff1-5e1a-557a-8420-5ec1e858278e";

export const registrationHistoryActorKindSql = Prisma.sql`CASE
  WHEN a.source IN ('PRESENCE','SPIRITUALITY') THEN 'PARTICIPANT_LINK'
  WHEN a.source IN ('LEGACY_PRESENCE','LEGACY_SPIRITUALITY') THEN 'UNKNOWN'
  WHEN a.autor_id=${automaticConfirmationActorId}::uuid THEN 'SYSTEM'
  WHEN actor.conta_id IS NOT NULL THEN 'USER'
  ELSE 'UNKNOWN' END`;

type HistorySchema = {
  receipts: boolean;
  statuses: boolean;
  notices: boolean;
  presence: boolean;
  declined: boolean;
  spirituality: boolean;
  spiritualitySnapshot: boolean;
};

/** Sources stay separate, so one administrative decision is never repeated by its audit.
 * Optional sources are omitted entirely before their additive SQL is available.
 */
export async function registrationHistorySource(
  db: PrismaClient,
  includeOperationalHistory = true,
) {
  const sources: Prisma.Sql[] = [
    Prisma.sql`
    SELECT a.auditoria_id AS entry_id, a.organizacao_id, a.autor_id, a.criado_em,
      a.entidade_id AS inscricao_id, 'DATA_CORRECTION'::text AS kind,
      'AUDIT'::text AS source, NULL::text AS receipt_name,
      a.detalhes->'changes' AS changes, a.detalhes->>'reason' AS reason,
      '{}'::jsonb AS payload
    FROM organizacoes.auditoria a
    WHERE a.acao='REGISTRATION_DATA_CORRECTED'
      AND jsonb_typeof(a.detalhes->'changes')='object'
      AND a.detalhes->'changes'<>'{}'::jsonb`,
  ];
  // Legacy Secretaria access to field corrections must not acquire operational history.
  if (!includeOperationalHistory)
    return Prisma.sql`(${Prisma.join(sources, " UNION ALL ")}) a`;
  const [schema] = await db.$queryRaw<HistorySchema[]>`
    SELECT to_regclass('inscricoes.comprovantes_pagamento') IS NOT NULL AS receipts,
      to_regclass('inscricoes.historico') IS NOT NULL AS statuses,
      to_regclass('inscricoes.avisos_decisao') IS NOT NULL AS notices,
      to_regclass('inscricoes.respostas_presenca_historico') IS NOT NULL AS presence,
      EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='inscricoes'
        AND table_name='avisos_decisao' AND column_name='presenca_recusada_em') AS declined,
      to_regclass('inscricoes.respostas_espiritualidade_historico') IS NOT NULL AS spirituality,
      (SELECT count(*)=3 FROM information_schema.columns WHERE table_schema='inscricoes'
        AND table_name='inscricoes' AND column_name IN
          ('espiritualidade_participara','espiritualidade_respondido_em','espiritualidade_em')) AS "spiritualitySnapshot"`;

  sources.push(Prisma.sql`
    SELECT a.auditoria_id, a.organizacao_id, a.autor_id, a.criado_em,
      a.entidade_id, 'ASSIGNMENT_CHANGED'::text, 'AUDIT'::text,
      NULL::text, NULL::jsonb, NULL::text,
      coalesce(a.detalhes,'{}'::jsonb) || jsonb_build_object('action',a.acao)
    FROM organizacoes.auditoria a
    WHERE a.acao IN ('DEPARTMENT_ASSIGNED','DEPARTMENT_INDICATED','DEPARTMENT_REMOVED',
      'CAMPER_TEAM_ASSIGNED','CAMPER_TEAM_INDICATED','CAMPER_TEAM_REMOVED')`);

  if (schema?.receipts)
    sources.push(Prisma.sql`
    SELECT a.auditoria_id, a.organizacao_id, a.autor_id, a.criado_em,
      receipt.inscricao_id::text,
      CASE a.acao WHEN 'REGISTRATION_PAYMENT_RECEIPT_UPLOADED'
        THEN 'PAYMENT_RECEIPT_ADDED' ELSE 'PAYMENT_RECEIPT_REMOVED' END,
      'AUDIT'::text, receipt.nome, NULL::jsonb,
      CASE a.acao WHEN 'REGISTRATION_PAYMENT_RECEIPT_UPLOADED'
        THEN 'Comprovante de pagamento adicionado.' ELSE 'Comprovante de pagamento removido.' END,
      '{}'::jsonb
    FROM organizacoes.auditoria a
    JOIN inscricoes.comprovantes_pagamento receipt
      ON receipt.comprovante_id::text=a.entidade_id
      AND a.detalhes->>'registrationId'=receipt.inscricao_id::text
    JOIN arquivos.arquivos asset ON asset.arquivo_id=receipt.arquivo_id
      AND asset.organizacao_id=a.organizacao_id AND asset.finalidade='REGISTRATION_PAYMENT_RECEIPT'
    WHERE a.acao IN ('REGISTRATION_PAYMENT_RECEIPT_UPLOADED','REGISTRATION_PAYMENT_RECEIPT_REMOVED')
      AND receipt.situacao IN ('AVAILABLE','REMOVED')`);

  if (schema?.statuses)
    sources.push(Prisma.sql`
    SELECT h.historico_id, e.organizacao_id, h.autor_id, h.criado_em,
      h.inscricao_id::text, 'DECISION_CHANGED'::text, 'STATUS'::text,
      NULL::text, NULL::jsonb, h.motivo,
      coalesce(decision_audit.detalhes,'{}'::jsonb) || jsonb_build_object(
        'fromStatus',h.situacao_anterior::text,'toStatus',h.situacao_nova::text)
    FROM inscricoes.historico h
    JOIN inscricoes.inscricoes r ON r.inscricao_id=h.inscricao_id
    JOIN eventos.campanhas c ON c.campanha_id=r.campanha_id
    JOIN eventos.eventos e ON e.evento_id=c.evento_id
    LEFT JOIN (
      SELECT DISTINCT ON (a.organizacao_id,a.entidade_id,a.detalhes->>'historyId',a.acao,a.autor_id)
        a.organizacao_id,a.entidade_id,a.detalhes,a.acao,a.autor_id
      FROM organizacoes.auditoria a
      WHERE a.acao IN ('REGISTRATION_RECEIVED','REGISTRATION_REVIEW','REGISTRATION_APPROVED',
        'REGISTRATION_CONFIRMED','REGISTRATION_WAITLIST','REGISTRATION_REJECTED','REGISTRATION_CANCELLED')
        AND jsonb_typeof(a.detalhes->'historyId')='string'
      ORDER BY a.organizacao_id,a.entidade_id,a.detalhes->>'historyId',a.acao,a.autor_id,
        a.criado_em DESC,a.auditoria_id DESC
    ) decision_audit ON decision_audit.organizacao_id=e.organizacao_id
      AND decision_audit.entidade_id=r.inscricao_id::text
      AND decision_audit.detalhes->>'historyId'=h.historico_id::text
      AND decision_audit.autor_id=h.autor_id
      AND decision_audit.acao='REGISTRATION_' || CASE h.situacao_nova::text
        WHEN 'RECEBIDA' THEN 'RECEIVED' WHEN 'EM_ANALISE' THEN 'REVIEW'
        WHEN 'APROVADA' THEN 'APPROVED' WHEN 'CONFIRMADA' THEN 'CONFIRMED'
        WHEN 'LISTA_ESPERA' THEN 'WAITLIST' WHEN 'RECUSADA' THEN 'REJECTED'
        WHEN 'CANCELADA' THEN 'CANCELLED' END
    WHERE h.situacao_anterior<>h.situacao_nova`);

  if (schema?.notices && schema.presence)
    sources.push(Prisma.sql`
    SELECT h.resposta_id,e.organizacao_id,NULL::uuid,h.respondido_em,
      n.inscricao_id::text,'PRESENCE_RESPONDED'::text,'PRESENCE'::text,
      NULL::text,NULL::jsonb,NULL::text,
      jsonb_build_object('response',h.resposta,'previous',h.previous_response,
        'previousKnown',h.previous_response IS NOT NULL)
    FROM (SELECT h.*,lag(h.resposta) OVER(PARTITION BY h.aviso_id ORDER BY h.respondido_em,h.resposta_id) AS previous_response
      FROM inscricoes.respostas_presenca_historico h) h
    JOIN inscricoes.avisos_decisao n ON n.aviso_id=h.aviso_id AND n.tipo='ACEITE'
    JOIN inscricoes.inscricoes r ON r.inscricao_id=n.inscricao_id
    JOIN eventos.campanhas c ON c.campanha_id=r.campanha_id
    JOIN eventos.eventos e ON e.evento_id=c.evento_id`);

  if (schema?.notices) {
    const responseAt = schema.declined
      ? Prisma.sql`coalesce(n.presenca_confirmada_em,n.presenca_recusada_em)`
      : Prisma.sql`n.presenca_confirmada_em`;
    const response = schema.declined
      ? Prisma.sql`CASE WHEN n.presenca_confirmada_em IS NOT NULL THEN 'VOU' ELSE 'NAO_IREI' END`
      : Prisma.sql`'VOU'::text`;
    const deduplicate = schema.presence
      ? Prisma.sql`AND NOT EXISTS (
      SELECT 1 FROM inscricoes.respostas_presenca_historico h WHERE h.aviso_id=n.aviso_id
        AND h.respondido_em=${responseAt} AND h.resposta=${response})`
      : Prisma.empty;
    sources.push(Prisma.sql`
      SELECT n.aviso_id,e.organizacao_id,NULL::uuid,${responseAt},
        n.inscricao_id::text,'PRESENCE_RESPONDED'::text,'LEGACY_PRESENCE'::text,
      NULL::text,NULL::jsonb,NULL::text,
        jsonb_build_object('response',${response},'previousKnown',false)
      FROM inscricoes.avisos_decisao n
      JOIN inscricoes.inscricoes r ON r.inscricao_id=n.inscricao_id
      JOIN eventos.campanhas c ON c.campanha_id=r.campanha_id
      JOIN eventos.eventos e ON e.evento_id=c.evento_id
      WHERE n.tipo='ACEITE' AND ${responseAt} IS NOT NULL ${deduplicate}`);
  }

  if (schema?.spirituality)
    sources.push(Prisma.sql`
    SELECT h.resposta_id,e.organizacao_id,NULL::uuid,h.respondido_em,
      h.inscricao_id::text,'SPIRITUALITY_RESPONDED'::text,'SPIRITUALITY'::text,
      NULL::text,NULL::jsonb,NULL::text,
      jsonb_build_object('response',h.participara,'previous',h.previous_response,
        'previousKnown',h.previous_response IS NOT NULL,'spiritualityAt',h.espiritualidade_em)
    FROM (SELECT h.*,lag(h.participara) OVER(PARTITION BY h.inscricao_id,h.espiritualidade_em
      ORDER BY h.respondido_em,h.resposta_id) AS previous_response
      FROM inscricoes.respostas_espiritualidade_historico h) h
    JOIN inscricoes.inscricoes r ON r.inscricao_id=h.inscricao_id
    JOIN eventos.campanhas c ON c.campanha_id=r.campanha_id
    JOIN eventos.eventos e ON e.evento_id=c.evento_id`);

  if (schema?.spiritualitySnapshot) {
    const deduplicate = schema.spirituality
      ? Prisma.sql`AND NOT EXISTS (
      SELECT 1 FROM inscricoes.respostas_espiritualidade_historico h
      WHERE h.inscricao_id=r.inscricao_id AND h.espiritualidade_em=r.espiritualidade_em
        AND h.respondido_em=r.espiritualidade_respondido_em AND h.participara=r.espiritualidade_participara)`
      : Prisma.empty;
    sources.push(Prisma.sql`
      SELECT r.inscricao_id,e.organizacao_id,NULL::uuid,r.espiritualidade_respondido_em,
        r.inscricao_id::text,'SPIRITUALITY_RESPONDED'::text,'LEGACY_SPIRITUALITY'::text,
        NULL::text,NULL::jsonb,NULL::text,
        jsonb_build_object('response',r.espiritualidade_participara,'previousKnown',false,
          'spiritualityAt',r.espiritualidade_em)
      FROM inscricoes.inscricoes r
      JOIN eventos.campanhas c ON c.campanha_id=r.campanha_id
      JOIN eventos.eventos e ON e.evento_id=c.evento_id
      WHERE r.espiritualidade_participara IS NOT NULL AND r.espiritualidade_respondido_em IS NOT NULL
        AND r.espiritualidade_em IS NOT NULL ${deduplicate}`);
  }
  return Prisma.sql`(${Prisma.join(sources, " UNION ALL ")}) a`;
}
