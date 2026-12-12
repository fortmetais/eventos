import { Prisma, type PrismaClient } from "@prisma/client";

export type RegistrationHistoryKind =
  "DATA_CORRECTION" | "PAYMENT_RECEIPT_ADDED" | "PAYMENT_RECEIPT_REMOVED";

/** One scoped source for legacy field corrections and existing receipt audits.
 * Receipt metadata remains available after soft removal or storage cleanup.
 * The optional branch avoids referencing tables absent before SQL 28.
 */
export async function registrationHistorySource(
  db: PrismaClient,
  includePaymentReceipts = true,
) {
  const corrections = Prisma.sql`
    SELECT a.auditoria_id, a.organizacao_id, a.autor_id, a.criado_em,
      a.entidade_id AS inscricao_id,
      'DATA_CORRECTION'::text AS kind, NULL::text AS receipt_name,
      a.detalhes->'changes' AS changes, a.detalhes->>'reason' AS reason
    FROM organizacoes.auditoria a
    WHERE a.acao='REGISTRATION_DATA_CORRECTED'
      AND jsonb_typeof(a.detalhes->'changes')='object'
      AND a.detalhes->'changes'<>'{}'::jsonb`;
  if (!includePaymentReceipts) return Prisma.sql`(${corrections}) a`;
  const [schema] = await db.$queryRaw<{ ready: boolean }[]>`
    SELECT to_regclass('inscricoes.comprovantes_pagamento') IS NOT NULL AS ready`;
  if (!schema?.ready) return Prisma.sql`(${corrections}) a`;
  return Prisma.sql`(${corrections}
    UNION ALL
    SELECT a.auditoria_id, a.organizacao_id, a.autor_id, a.criado_em,
      receipt.inscricao_id::text AS inscricao_id,
      CASE a.acao WHEN 'REGISTRATION_PAYMENT_RECEIPT_UPLOADED'
        THEN 'PAYMENT_RECEIPT_ADDED' ELSE 'PAYMENT_RECEIPT_REMOVED' END AS kind,
      receipt.nome AS receipt_name, NULL::jsonb AS changes,
      CASE a.acao WHEN 'REGISTRATION_PAYMENT_RECEIPT_UPLOADED'
        THEN 'Comprovante de pagamento adicionado.'
        ELSE 'Comprovante de pagamento removido.' END AS reason
    FROM organizacoes.auditoria a
    JOIN inscricoes.comprovantes_pagamento receipt
      ON receipt.comprovante_id::text=a.entidade_id
      AND a.detalhes->>'registrationId'=receipt.inscricao_id::text
    JOIN arquivos.arquivos asset ON asset.arquivo_id=receipt.arquivo_id
      AND asset.organizacao_id=a.organizacao_id
      AND asset.finalidade='REGISTRATION_PAYMENT_RECEIPT'
    WHERE a.acao IN ('REGISTRATION_PAYMENT_RECEIPT_UPLOADED','REGISTRATION_PAYMENT_RECEIPT_REMOVED')
      AND receipt.situacao IN ('AVAILABLE','REMOVED')
  ) a`;
}
