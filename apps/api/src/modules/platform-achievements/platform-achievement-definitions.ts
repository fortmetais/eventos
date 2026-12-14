import { randomUUID } from "node:crypto";
import type { PlatformAchievement, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { assert } from "../../core/errors.js";
import { logOperationalEvent } from "../../core/operational-log.js";
import type { PrivateStorage } from "../../core/supabase.js";
import {
  medalImageUrls,
  storeMedalImages,
} from "../event-medals/event-medal-art.js";

const date = z.iso.date().nullish();
const achievementInput = z
  .object({
    title: z.string().trim().min(3).max(100),
    description: z.string().trim().min(3).max(1000),
    kind: z.enum(["ACCOUNT_CREATED", "VOLUNTEER_EVENTS", "CAMPER_EVENTS"]),
    startsOn: date,
    endsOn: date,
    milestones: z
      .array(z.number().int().min(1).max(10_000))
      .max(10)
      .default([]),
    active: z.boolean(),
    revision: z.number().int().min(0).max(2_147_483_646).optional(),
    removeImage: z.boolean().optional(),
  })
  .strict()
  .superRefine(({ kind, startsOn, endsOn, milestones }, ctx) => {
    if (kind === "ACCOUNT_CREATED") {
      if (!startsOn && !endsOn)
        ctx.addIssue({
          code: "custom",
          path: ["startsOn"],
          message: "Informe pelo menos uma data.",
        });
      if (startsOn && endsOn && startsOn > endsOn)
        ctx.addIssue({
          code: "custom",
          path: ["endsOn"],
          message: "A data final deve ser igual ou posterior à inicial.",
        });
      if (milestones.length)
        ctx.addIssue({
          code: "custom",
          path: ["milestones"],
          message: "Esta conquista usa datas de criação da conta.",
        });
    } else {
      if (startsOn || endsOn)
        ctx.addIssue({
          code: "custom",
          path: ["startsOn"],
          message: "Esta conquista usa o número de eventos participados.",
        });
      if (!milestones.length || new Set(milestones).size !== milestones.length)
        ctx.addIssue({
          code: "custom",
          path: ["milestones"],
          message: "Informe uma ou mais metas diferentes.",
        });
    }
  });

function dateFromText(text: string | null | undefined) {
  return text ? new Date(`${text}T00:00:00.000Z`) : null;
}

export function achievementDate(value: Date | null) {
  return value?.toISOString().slice(0, 10) ?? null;
}

export async function platformAchievementsReady(db: PrismaClient) {
  const [row] = await db.$queryRaw<{ ready: boolean }[]>`
    SELECT to_regclass('acesso.conquistas_plataforma') IS NOT NULL AS ready`;
  return row?.ready === true;
}

async function requirePlatformAchievements(db: PrismaClient) {
  assert(
    await platformAchievementsReady(db),
    503,
    "A gestão de medalhas da plataforma ainda não está disponível.",
    "PLATFORM_ACHIEVEMENTS_NOT_READY",
  );
}

export async function achievementImages(
  storage: PrivateStorage,
  items: { storageKey: string | null }[],
) {
  return medalImageUrls(
    storage,
    items.flatMap(({ storageKey }) => (storageKey ? [storageKey] : [])),
  );
}

function adminItem(
  row: PlatformAchievement,
  images: Map<string, string | null>,
) {
  const {
    id,
    key,
    title,
    description,
    kind,
    startsOn,
    endsOn,
    milestones,
    active,
    storageKey,
    revision,
  } = row;
  return {
    id,
    key,
    title,
    description,
    kind,
    startsOn: achievementDate(startsOn),
    endsOn: achievementDate(endsOn),
    milestones,
    active,
    hasImage: Boolean(storageKey),
    revision,
    imageUrl: storageKey ? (images.get(storageKey) ?? null) : null,
  };
}

export async function listPlatformAchievementDefinitions(
  db: PrismaClient,
  storage: PrivateStorage,
) {
  await requirePlatformAchievements(db);
  const rows = await db.platformAchievement.findMany({
    orderBy: [{ createdAt: "asc" }, { title: "asc" }],
  });
  const images = await achievementImages(storage, rows);
  return { items: rows.map((row) => adminItem(row, images)) };
}

function assertCurrent(revisionMatches: boolean) {
  assert(
    revisionMatches,
    409,
    "A medalha foi atualizada. Recarregue a lista para continuar.",
    "PLATFORM_ACHIEVEMENT_REVISION_CONFLICT",
  );
}

export async function savePlatformAchievementDefinition(
  db: PrismaClient,
  storage: PrivateStorage,
  raw: unknown,
  upload?: Express.Multer.File,
  currentId?: string,
) {
  const input = achievementInput.parse(raw);
  assert(
    !upload || !input.removeImage,
    422,
    "Escolha uma nova imagem ou remova a arte atual.",
  );
  assert(
    currentId
      ? input.revision !== undefined
      : input.revision === undefined && !input.removeImage,
    422,
    currentId
      ? "Informe a versão da medalha ao editá-la."
      : "Envie os dados da nova medalha.",
  );
  await requirePlatformAchievements(db);
  const id = currentId ?? randomUUID();
  const current = currentId
    ? await db.platformAchievement.findUnique({
        where: { id },
        select: { revision: true, storageKey: true },
      })
    : null;
  if (currentId) {
    assert(current, 404, "Medalha da plataforma não encontrada.");
    assertCurrent(input.revision === current.revision);
  }
  const data = {
    title: input.title,
    description: input.description,
    kind: input.kind,
    startsOn: dateFromText(input.startsOn),
    endsOn: dateFromText(input.endsOn),
    milestones: [...input.milestones].sort((left, right) => left - right),
    active: input.active,
  };
  const row = await storeMedalImages(
    storage,
    `platform/achievements/${id}`,
    upload ? [upload] : [],
    async ([uploadedKey]) => {
      const storageKey =
        uploadedKey ??
        (input.removeImage ? null : (current?.storageKey ?? null));
      if (!current)
        return db.platformAchievement.create({
          data: { ...data, id, key: id, storageKey },
        });
      const [updated] = await db.platformAchievement.updateManyAndReturn({
        where: { id, revision: current.revision },
        data: { ...data, storageKey, revision: { increment: 1 } },
      });
      assertCurrent(Boolean(updated));
      return updated;
    },
  );
  if (current?.storageKey && current.storageKey !== row.storageKey) {
    await storage.remove(current.storageKey).catch(() => {
      logOperationalEvent({
        level: "warn",
        event: "platform_achievement_art_cleanup_pending",
      });
    });
  }
  return adminItem(row, await achievementImages(storage, [row]));
}
