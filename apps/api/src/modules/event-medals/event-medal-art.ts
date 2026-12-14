import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { AppError, assert } from "../../core/errors.js";
import { logOperationalEvent } from "../../core/operational-log.js";
import type { PrivateStorage } from "../../core/supabase.js";

export const eventMedalImageLimit = 10 * 1024 * 1024;
export const eventMedalProposalLimit = 4;

async function optimize(file: Express.Multer.File) {
  assert(
    file.size <= eventMedalImageLimit,
    413,
    "Escolha uma imagem com até 10 MB.",
  );
  try {
    const image = sharp(file.buffer, { limitInputPixels: 25_000_000 });
    const metadata = await image.metadata();
    assert(
      ["jpeg", "png", "webp"].includes(metadata.format ?? "") &&
        (metadata.pages ?? 1) === 1,
      422,
      "Use uma imagem JPEG, PNG ou WebP sem animação.",
    );
    return await image
      .autoOrient()
      .resize(768, 768, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 90 })
      .toBuffer();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      422,
      "A imagem da medalha não pôde ser lida. Escolha outro arquivo.",
    );
  }
}

export async function medalImageUrl(
  storage: PrivateStorage,
  storageKey: string,
) {
  return storage.signedUrl(storageKey).catch(() => null);
}

export async function medalImageUrls(
  storage: PrivateStorage,
  storageKeys: string[],
) {
  const keys = [...new Set(storageKeys)];
  if (!keys.length) return new Map<string, string | null>();
  if (storage.signedUrls)
    return storage.signedUrls(keys).catch(() => new Map<string, string>());
  const urls = await Promise.all(
    keys.map(async (key) => [key, await medalImageUrl(storage, key)] as const),
  );
  return new Map(urls);
}

export async function storeMedalArt<T>(
  storage: PrivateStorage,
  organizationId: string,
  eventId: string,
  files: readonly Express.Multer.File[],
  save: (keys: string[]) => Promise<T>,
) {
  return storeMedalImages(
    storage,
    `organizations/${organizationId}/events/${eventId}/medals`,
    files,
    save,
  );
}

export async function storeMedalImages<T>(
  storage: PrivateStorage,
  path: string,
  files: readonly Express.Multer.File[],
  save: (keys: string[]) => Promise<T>,
) {
  const keys: string[] = [];
  try {
    for (const file of files) {
      const buffer = await optimize(file);
      const key = `${path}/${randomUUID()}.webp`;
      keys.push(key);
      await storage.upload(key, buffer);
    }
    return await save(keys);
  } catch (error) {
    await Promise.all(
      keys.map((key) =>
        storage.remove(key).catch(() =>
          logOperationalEvent({
            level: "warn",
            event: "event_medal_art_cleanup_pending",
          }),
        ),
      ),
    );
    throw error;
  }
}
