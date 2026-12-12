import type { PrismaClient } from "@prisma/client";
import { fieldVisible } from "@fac/form-layout";
import type { FormConfig } from "../events/events.validation.js";
import {
  asCorrectionObject,
  correctionBaseLabels,
} from "./registration-corrections.validation.js";
import {
  registrationHistorySource,
  type RegistrationHistoryKind,
} from "./registration-history-source.js";

export type CorrectionHistoryValue =
  string | number | boolean | string[] | null;
export type RegistrationCorrectionHistory = {
  id: string;
  createdAt: Date;
  actor: { id: string; name: string; email: string };
  reason: string;
  kind: RegistrationHistoryKind;
  receiptName?: string;
  changes: {
    field: string;
    label: string;
    before: CorrectionHistoryValue;
    after: CorrectionHistoryValue;
  }[];
};

function isDisplayValue(value: unknown): value is CorrectionHistoryValue {
  return (
    value === null ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value)) ||
    (typeof value === "string" && value.length <= 2000) ||
    (Array.isArray(value) &&
      value.length <= 100 &&
      value.every((entry) => typeof entry === "string" && entry.length <= 100))
  );
}

export async function registrationCorrectionDetailsReady(db: PrismaClient) {
  const [schema] = await db.$queryRaw<{ ready: boolean }[]>`
    SELECT EXISTS(SELECT 1 FROM information_schema.columns
      WHERE table_schema='organizacoes' AND table_name='auditoria' AND column_name='detalhes') AS ready`;
  return schema?.ready === true;
}

export function displayCorrectionChanges(
  config: FormConfig,
  input: unknown,
): RegistrationCorrectionHistory["changes"] {
  const labels = new Map(Object.entries(correctionBaseLabels));
  labels.set("photo", "Foto do participante");
  const reserved = new Set([
    "aceite_formacao",
    "aceite_regras",
    "aceite_orientacoes",
  ]);
  const kind = config.layout?.kind ?? (config.camper ? "CAMPER" : "VOLUNTEER");
  for (const question of config.questions ?? [])
    if (
      !question.mustBeTrue &&
      !reserved.has(question.id) &&
      fieldVisible(config, kind, `question:${question.id}`)
    )
      labels.set(`question:${question.id}`, question.label);
  const changes: RegistrationCorrectionHistory["changes"] = [];
  for (const [field, raw] of Object.entries(asCorrectionObject(input))) {
    const label = labels.get(field);
    const change = asCorrectionObject(raw);
    if (label && isDisplayValue(change.before) && isDisplayValue(change.after))
      changes.push({
        field,
        label,
        before: change.before,
        after: change.after,
      });
  }
  return changes;
}

export function displayRegistrationHistoryChanges(
  config: FormConfig,
  row: {
    kind: RegistrationHistoryKind;
    receiptName: string | null;
    changes: unknown;
  },
): RegistrationCorrectionHistory["changes"] {
  if (row.kind === "DATA_CORRECTION")
    return displayCorrectionChanges(config, row.changes);
  if (!row.receiptName) return [];
  return [
    {
      field: "paymentReceipt",
      label: "Comprovante de pagamento",
      before: row.kind === "PAYMENT_RECEIPT_REMOVED" ? row.receiptName : null,
      after: row.kind === "PAYMENT_RECEIPT_ADDED" ? row.receiptName : null,
    },
  ];
}

/** Private field-level history, without the complete evidence snapshots or credentials. */
export async function readRegistrationCorrections(
  db: PrismaClient,
  organizationId: string,
  registrationId: string,
  config: FormConfig,
  includePaymentReceipts = true,
): Promise<RegistrationCorrectionHistory[]> {
  if (!(await registrationCorrectionDetailsReady(db))) return [];
  const source = await registrationHistorySource(db, includePaymentReceipts);
  const rows = await db.$queryRaw<
    {
      id: string;
      createdAt: Date;
      actorId: string;
      actorName: string | null;
      actorEmail: string;
      reason: string | null;
      changes: unknown;
      kind: RegistrationHistoryKind;
      receiptName: string | null;
    }[]
  >`
    SELECT a.auditoria_id::text AS id, a.criado_em AS "createdAt",
      a.autor_id::text AS "actorId", c.email AS "actorEmail",
      CASE WHEN jsonb_typeof(c.perfil->'name')='string' THEN c.perfil->>'name' ELSE NULL END AS "actorName",
      a.reason, a.changes, a.kind, a.receipt_name AS "receiptName"
    FROM ${source}
    JOIN acesso.contas c ON c.conta_id=a.autor_id
    WHERE a.organizacao_id=${organizationId}::uuid
      AND a.inscricao_id=${registrationId}
      AND EXISTS (SELECT 1 FROM inscricoes.inscricoes r
        JOIN eventos.campanhas p ON p.campanha_id=r.campanha_id
        JOIN eventos.eventos e ON e.evento_id=p.evento_id
        WHERE r.inscricao_id=${registrationId}::uuid AND e.organizacao_id=${organizationId}::uuid)
    ORDER BY a.criado_em DESC, a.auditoria_id DESC`;
  return rows
    .map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      actor: {
        id: row.actorId,
        name: row.actorName?.trim().slice(0, 150) || row.actorEmail,
        email: row.actorEmail,
      },
      reason: row.reason?.slice(0, 1000) ?? "",
      kind: row.kind,
      ...(row.kind === "DATA_CORRECTION"
        ? {}
        : { receiptName: row.receiptName! }),
      changes: displayRegistrationHistoryChanges(config, row),
    }))
    .filter((row) => row.changes.length > 0);
}
