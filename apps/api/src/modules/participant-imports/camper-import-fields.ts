import { normalizeName, normalizePhone } from "./workbook.js";
import type { OriginalImportRow } from "./event-import-domain.js";

const protectedTargets = {
  allergies: "camper:allergies",
  medication: "camper:medication",
  condition: "camper:condition",
  receipt: "camper:receipt",
} as const;

export function camperProtectedTarget(header: string) {
  const name = normalizeName(header);
  if (/alergia/.test(name)) return protectedTargets.allergies;
  if (/medicacao|medicamento/.test(name)) return protectedTargets.medication;
  if (/problema de saude|condicao de saude/.test(name))
    return protectedTargets.condition;
  if (/^pagamento da inscricao|comprovante/.test(name))
    return protectedTargets.receipt;
}

export function camperGuardian(original: OriginalImportRow) {
  const column = original.headers.findIndex((header) =>
    /^nome e telefone.*(?:mae|pai|responsavel)/.test(normalizeName(header)),
  );
  const raw = original.cells[column]?.trim() ?? "";
  const phoneMatch = raw.match(
    /(?:\+?55\s*)?(?:\(\d{2}\)|\d{2})[ .-]*\d{4,5}[ .-]?\d{4}$/,
  );
  const phone = normalizePhone(phoneMatch?.[0] ?? "");
  const name = raw
    .slice(0, phoneMatch?.index ?? 0)
    .replace(/[\s,;:/|-]+$/, "")
    .trim();
  return phone && /\p{L}/u.test(name) && !/\d/.test(name) && name.length <= 150
    ? { name, phone }
    : null;
}

export function camperHealth(original: OriginalImportRow) {
  const data: Record<string, string | boolean> = {};
  for (const [flag, detail] of [
    ["hasAllergies", "allergies"],
    ["hasMedication", "medication"],
    ["hasCondition", "condition"],
  ] as const) {
    const column = original.headers.findIndex(
      (header) => camperProtectedTarget(header) === protectedTargets[detail],
    );
    const value = original.cells[column]?.trim();
    if (!value) continue;
    if (/^(nao|nenhum[a]?|negativo|n)[.! ]*$/.test(normalizeName(value))) {
      data[flag] = false;
    } else {
      data[flag] = true;
      data[detail] = value;
    }
  }
  return data;
}

export function camperSafeOriginal(
  original: OriginalImportRow,
): OriginalImportRow {
  return {
    headers: original.headers,
    cells: original.headers.map((header, column) =>
      camperProtectedTarget(header) ? "" : (original.cells[column] ?? ""),
    ),
  };
}

export function camperReceiptReferences(original: OriginalImportRow) {
  return original.cells.flatMap((cell, column) =>
    camperProtectedTarget(original.headers[column] ?? "") ===
    protectedTargets.receipt
      ? (cell.match(/https:\/\/[^\s),;]+/g) ?? [])
      : [],
  );
}
