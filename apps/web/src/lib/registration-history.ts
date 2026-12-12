import {
  registrationDecisionLabel,
  statusLabels,
  type Campaign,
  type Registration,
  type RegistrationHistoryEntry,
  type RegistrationHistoryActorKind,
  type RegistrationHistoryKind,
  type RegistrationHistorySource,
  type RegistrationHistoryType,
  type RegistrationStatus,
} from "./types";

export const registrationHistoryTypes: {
  value: RegistrationHistoryType;
  label: string;
}[] = [
  { value: "DATA", label: "Dados da ficha" },
  { value: "PHOTO", label: "Foto" },
  { value: "RECEIPT", label: "Comprovantes" },
  { value: "ASSIGNMENT", label: "Departamento / equipe" },
  { value: "DECISION", label: "Decisão" },
  { value: "PRESENCE", label: "Participação no evento" },
  { value: "SPIRITUALITY", label: "Espiritualidade" },
];

export function registrationHistoryType(
  value: string | null,
): RegistrationHistoryType | "" {
  return registrationHistoryTypes.some((item) => item.value === value)
    ? (value as RegistrationHistoryType)
    : "";
}

export function correctionHistoryLabels(kind?: RegistrationHistoryKind) {
  switch (kind) {
    case "PAYMENT_RECEIPT_ADDED":
      return {
        action: "Comprovante adicionado",
        actor: "Adicionado por",
        receipt: true,
      };
    case "PAYMENT_RECEIPT_REMOVED":
      return {
        action: "Comprovante removido",
        actor: "Removido por",
        receipt: true,
      };
    case "ASSIGNMENT_CHANGED":
      return {
        action: "Departamento / equipe alterado",
        actor: "Alterado por",
        receipt: false,
      };
    case "DECISION_CHANGED":
      return {
        action: "Decisão alterada",
        actor: "Alterada por",
        receipt: false,
      };
    case "PRESENCE_RESPONDED":
      return {
        action: "Resposta de participação",
        actor: "Respondido por",
        receipt: false,
      };
    case "SPIRITUALITY_RESPONDED":
      return {
        action: "Resposta da espiritualidade",
        actor: "Respondido por",
        receipt: false,
      };
    default:
      return {
        action: "Dados corrigidos",
        actor: "Editado por",
        receipt: false,
      };
  }
}

export function correctionReceiptName(record: {
  receiptName?: string;
  changes?: { field: string; before: unknown; after: unknown }[];
}) {
  const change = record.changes?.find(
    (item) => item.field === "paymentReceipt",
  );
  const name = record.receiptName || change?.after || change?.before;
  return typeof name === "string" && name.trim()
    ? name
    : "Nome do arquivo não informado";
}

export function correctionFieldValue(value: unknown, known = true) {
  if (!known) return "Não registrado";
  if (value == null || value === "" || (Array.isArray(value) && !value.length))
    return "Não informado";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (Array.isArray(value)) return value.join("; ");
  return String(value);
}

export function historyChangeValue(
  change: {
    field: string;
    label: string;
    beforeKnown?: boolean;
    afterKnown?: boolean;
  },
  value: unknown,
  side: "before" | "after",
  campaignKind?: Campaign["kind"],
) {
  if (change[side === "before" ? "beforeKnown" : "afterKnown"] === false)
    return "Não registrado";
  if (value == null && change.field === "department") return "Sem departamento";
  if (value == null && change.field === "camperTeam") return "Sem equipe";
  if (
    change.field === "status" &&
    typeof value === "string" &&
    Object.hasOwn(statusLabels, value)
  )
    return registrationDecisionLabel(
      value as RegistrationStatus,
      campaignKind ?? "VOLUNTEER",
    );
  if (change.field === "presence" || change.field === "presenceResponse") {
    if (value === "VOU") return "Vou participar";
    if (value === "NAO_IREI") return "Não irei";
    if (value == null) return "Não respondeu";
  }
  if (
    change.field === "spirituality" ||
    change.field === "spiritualityResponse"
  ) {
    if (value == null) return "Não respondeu";
  }
  return correctionFieldValue(value);
}

export function historyActorName(
  kind: RegistrationHistoryActorKind | undefined,
  name?: string | null,
) {
  if (kind === "SYSTEM") return "Sistema";
  if (kind === "PARTICIPANT_LINK") return "Participante pelo link";
  if (kind === "UNKNOWN") return "Responsável não registrado";
  return name?.trim() || "Responsável não identificado";
}

export function historyEntryKey(entry: {
  id: string;
  key?: string;
  source?: RegistrationHistorySource;
}) {
  return entry.key ?? `${entry.source ?? "AUDIT"}:${entry.id}`;
}

export function historyActorFilter(value: string | undefined) {
  if (!value) return {};
  const [actorKind, actorId] = value.split(":");
  if (!["USER", "SYSTEM", "PARTICIPANT_LINK", "UNKNOWN"].includes(actorKind))
    return {};
  return { actorKind, ...(actorKind === "USER" && actorId ? { actorId } : {}) };
}

export function historyEventContext(origin?: string, cause?: string) {
  if (origin !== "AUTOMATIC") return "";
  if (cause === "PRESENCE_RESPONSE")
    return "Confirmação automática após a resposta Vou participar.";
  if (cause === "ALLOCATION_AFTER_RESPONSE")
    return "Confirmação automática após a alocação de quem respondeu Vou participar.";
  return "Atualização automática do sistema.";
}

export function registrationHistoryTimeline(
  registration: Pick<Registration, "history" | "corrections">,
): RegistrationHistoryEntry[] {
  const entries = registration.corrections ?? [];
  const representedStatuses = new Set(
    entries
      .filter((entry) => entry.source === "STATUS")
      .map((entry) => entry.id),
  );
  const legacy: RegistrationHistoryEntry[] = registration.history
    .filter((entry) => !representedStatuses.has(entry.id))
    .map((entry) => ({
      id: entry.id,
      key: `STATUS:${entry.id}`,
      source: "STATUS",
      kind:
        entry.fromStatus === entry.toStatus
          ? "DATA_CORRECTION"
          : "DECISION_CHANGED",
      types: entry.fromStatus === entry.toStatus ? undefined : ["DECISION"],
      actorKind: "UNKNOWN",
      actorId: null,
      actor: { id: null, name: null, email: null },
      reason: entry.reason,
      createdAt: entry.createdAt,
      changes:
        entry.fromStatus === entry.toStatus
          ? []
          : [
              {
                field: "status",
                label: "Decisão",
                before: entry.fromStatus,
                after: entry.toStatus,
              },
            ],
    }));
  return [...entries, ...legacy].sort(
    (a, b) =>
      b.createdAt.localeCompare(a.createdAt) ||
      historyEntryKey(b).localeCompare(historyEntryKey(a)),
  );
}
