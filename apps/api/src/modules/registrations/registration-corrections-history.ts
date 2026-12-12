import type { PrismaClient } from "@prisma/client";
import { fieldVisible } from "@fac/form-layout";
import type { FormConfig } from "../events/events.validation.js";
import {
  asCorrectionObject,
  correctionBaseLabels,
} from "./registration-corrections.validation.js";
import {
  registrationHistorySource,
  registrationHistoryActorKindSql,
  type RegistrationHistoryActorKind,
  type RegistrationHistoryKind,
  type RegistrationHistorySource,
  type RegistrationHistoryType,
} from "./registration-history-source.js";

export type CorrectionHistoryValue =
  string | number | boolean | string[] | null;
export type RegistrationCorrectionHistory = {
  id: string;
  createdAt: Date;
  actor: { id: string | null; name: string; email: string | null };
  reason: string;
  kind: RegistrationHistoryKind;
  source: RegistrationHistorySource;
  key: string;
  actorKind: RegistrationHistoryActorKind;
  actorId: string | null;
  types: RegistrationHistoryType[];
  receiptName?: string;
  origin?: string;
  cause?: string;
  spiritualityAt?: string;
  changes: {
    field: string;
    label: string;
    before: CorrectionHistoryValue;
    after: CorrectionHistoryValue;
    beforeKnown?: boolean;
    afterKnown?: boolean;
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
    payload?: unknown;
  },
): RegistrationCorrectionHistory["changes"] {
  if (row.kind === "DATA_CORRECTION")
    return displayCorrectionChanges(config, row.changes);
  if (
    row.kind === "PAYMENT_RECEIPT_ADDED" ||
    row.kind === "PAYMENT_RECEIPT_REMOVED"
  )
    return !row.receiptName
      ? []
      : [
          {
            field: "paymentReceipt",
            label: "Comprovante de pagamento",
            before:
              row.kind === "PAYMENT_RECEIPT_REMOVED" ? row.receiptName : null,
            after:
              row.kind === "PAYMENT_RECEIPT_ADDED" ? row.receiptName : null,
          },
        ];
  const payload = asCorrectionObject(row.payload);
  if (row.kind === "ASSIGNMENT_CHANGED")
    return assignmentHistoryChanges(payload);
  if (row.kind === "DECISION_CHANGED") {
    const before = statusLabel(payload.fromStatus),
      after = statusLabel(payload.toStatus);
    if (!before || !after) return [];
    return [
      { field: "status", label: "Decisão", before, after },
      ...assignmentHistoryChanges(payload, true),
    ];
  }
  if (row.kind === "PRESENCE_RESPONDED") {
    const after = presenceLabel(payload.response);
    if (!after) return [];
    const before =
      payload.previousKnown === true ? presenceLabel(payload.previous) : null;
    return [
      {
        field: "presence",
        label: "Convite / presença",
        before,
        after,
        ...(before === null ? { beforeKnown: false } : {}),
      },
    ];
  }
  if (typeof payload.response !== "boolean") return [];
  const known =
    payload.previousKnown === true && typeof payload.previous === "boolean";
  return [
    {
      field: "spirituality",
      label: "Espiritualidade",
      before: known ? (payload.previous as boolean) : null,
      after: payload.response,
      ...(!known ? { beforeKnown: false } : {}),
    },
  ];
}

const statusLabels: Record<string, string> = {
  RECEBIDA: "Recebida",
  RECEIVED: "Recebida",
  EM_ANALISE: "Em análise",
  REVIEW: "Em análise",
  APROVADA: "Aceita",
  APPROVED: "Aceita",
  CONFIRMADA: "Confirmada",
  CONFIRMED: "Confirmada",
  LISTA_ESPERA: "Lista de espera",
  WAITLIST: "Lista de espera",
  RECUSADA: "Recusada",
  REJECTED: "Recusada",
  CANCELADA: "Cancelada",
  CANCELLED: "Cancelada",
};
function statusLabel(value: unknown) {
  return typeof value === "string" ? (statusLabels[value] ?? null) : null;
}
function presenceLabel(value: unknown) {
  return value === "VOU"
    ? "Vou participar"
    : value === "NAO_IREI"
      ? "Não irei"
      : null;
}
function assignmentValue(value: unknown) {
  const point = asCorrectionObject(value);
  if (point.id === null && point.name === null)
    return { value: null, known: true };
  if (
    typeof point.id === "string" &&
    typeof point.name === "string" &&
    point.name.trim() &&
    point.name.length <= 200
  )
    return { value: point.name, known: true };
  return { value: null, known: false };
}
function assignmentHistoryChanges(
  payload: Record<string, unknown>,
  optional = false,
): RegistrationCorrectionHistory["changes"] {
  const assignment = asCorrectionObject(payload.assignment);
  if (optional && !Object.keys(assignment).length) return [];
  const camper =
    assignment.kind === "CAMPER_TEAM" ||
    (typeof payload.action === "string" &&
      payload.action.startsWith("CAMPER_TEAM_"));
  const before = assignmentValue(assignment.before),
    after = assignmentValue(assignment.after);
  const changes: RegistrationCorrectionHistory["changes"] = [
    {
      field: camper ? "camperTeam" : "department",
      label: camper ? "Equipe" : "Departamento",
      before: before.value,
      after: after.value,
      ...(!before.known ? { beforeKnown: false } : {}),
      ...(!after.known ? { afterKnown: false } : {}),
    },
  ];
  const modes: Record<string, string> = {
    NONE: "Sem alocação",
    INDICATED: "Indicação",
    ALLOCATED: "Alocação",
  };
  if (
    typeof assignment.beforeMode === "string" &&
    typeof assignment.afterMode === "string" &&
    modes[assignment.beforeMode] &&
    modes[assignment.afterMode] &&
    assignment.beforeMode !== assignment.afterMode
  )
    changes.push({
      field: "allocationMode",
      label: "Situação da alocação",
      before: modes[assignment.beforeMode],
      after: modes[assignment.afterMode],
    });
  return changes;
}

export interface RegistrationHistoryRecord {
  id: string;
  createdAt: Date;
  actorId: string | null;
  actorKind: RegistrationHistoryActorKind;
  actorName: string | null;
  actorEmail: string | null;
  reason: string | null;
  changes: unknown;
  kind: RegistrationHistoryKind;
  source: RegistrationHistorySource;
  receiptName: string | null;
  payload: unknown;
}
export function registrationHistoryActor(row: RegistrationHistoryRecord) {
  if (row.actorKind === "SYSTEM")
    return { id: row.actorId, name: "Sistema FAC", email: null };
  if (row.actorKind === "PARTICIPANT_LINK")
    return { id: null, name: "Resposta pelo link pessoal", email: null };
  if (row.actorKind === "UNKNOWN")
    return { id: null, name: "Responsável não registrado", email: null };
  return {
    id: row.actorId,
    name:
      row.actorName?.trim().slice(0, 150) ||
      row.actorEmail ||
      "Conta da organização",
    email: row.actorEmail,
  };
}
export function registrationHistoryMetadata(
  row: RegistrationHistoryRecord,
  changes: RegistrationCorrectionHistory["changes"],
) {
  const types: RegistrationHistoryType[] = [];
  if (row.kind === "DATA_CORRECTION") {
    if (changes.some((change) => change.field !== "photo")) types.push("DATA");
    if (changes.some((change) => change.field === "photo")) types.push("PHOTO");
  } else if (
    row.kind === "PAYMENT_RECEIPT_ADDED" ||
    row.kind === "PAYMENT_RECEIPT_REMOVED"
  )
    types.push("RECEIPT");
  else if (row.kind === "ASSIGNMENT_CHANGED") types.push("ASSIGNMENT");
  else if (row.kind === "DECISION_CHANGED") {
    types.push("DECISION");
    if (
      changes.some((change) =>
        ["department", "camperTeam"].includes(change.field),
      )
    )
      types.push("ASSIGNMENT");
  } else
    types.push(row.kind === "PRESENCE_RESPONDED" ? "PRESENCE" : "SPIRITUALITY");
  const payload = asCorrectionObject(row.payload);
  let spiritualityAt: string | undefined;
  if (
    row.kind === "SPIRITUALITY_RESPONDED" &&
    typeof payload.spiritualityAt === "string"
  ) {
    const date = new Date(
      /[zZ]|[+-]\d\d:\d\d$/.test(payload.spiritualityAt)
        ? payload.spiritualityAt
        : `${payload.spiritualityAt}Z`,
    );
    if (Number.isFinite(date.getTime())) spiritualityAt = date.toISOString();
  }
  return {
    kind: row.kind,
    source: row.source,
    key: `${row.source}:${row.id}`,
    actorKind: row.actorKind,
    actorId: registrationHistoryActor(row).id,
    types,
    ...(row.kind === "PAYMENT_RECEIPT_ADDED" ||
    row.kind === "PAYMENT_RECEIPT_REMOVED"
      ? { receiptName: row.receiptName! }
      : {}),
    ...(["MANUAL", "AUTOMATIC"].includes(String(payload.origin))
      ? { origin: String(payload.origin) }
      : {}),
    ...(typeof payload.cause === "string" &&
    /^[A-Z_]{1,80}$/.test(payload.cause)
      ? { cause: payload.cause }
      : {}),
    ...(spiritualityAt ? { spiritualityAt } : {}),
  };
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
  const rows = await db.$queryRaw<RegistrationHistoryRecord[]>`
    SELECT a.entry_id::text AS id, a.criado_em AS "createdAt",
      a.autor_id::text AS "actorId", actor.email AS "actorEmail",
      CASE WHEN jsonb_typeof(actor.perfil->'name')='string' THEN actor.perfil->>'name' ELSE NULL END AS "actorName",
      ${registrationHistoryActorKindSql} AS "actorKind",
      a.reason, a.changes, a.kind, a.source, a.receipt_name AS "receiptName",a.payload
    FROM ${source}
    LEFT JOIN acesso.contas actor ON actor.conta_id=a.autor_id
    WHERE a.organizacao_id=${organizationId}::uuid
      AND a.inscricao_id=${registrationId}
      AND EXISTS (SELECT 1 FROM inscricoes.inscricoes r
        JOIN eventos.campanhas p ON p.campanha_id=r.campanha_id
        JOIN eventos.eventos e ON e.evento_id=p.evento_id
        WHERE r.inscricao_id=${registrationId}::uuid AND e.organizacao_id=${organizationId}::uuid)
    ORDER BY a.criado_em DESC, a.source COLLATE "C" DESC, a.entry_id DESC`;
  return rows
    .map((row) => {
      const changes = displayRegistrationHistoryChanges(config, row);
      return {
        id: row.id,
        createdAt: row.createdAt,
        actor: registrationHistoryActor(row),
        reason: row.reason?.slice(0, 1000) ?? "",
        ...registrationHistoryMetadata(row, changes),
        changes,
      };
    })
    .filter((row) => row.changes.length > 0);
}
