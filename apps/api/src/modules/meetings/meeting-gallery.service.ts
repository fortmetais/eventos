import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { AppError, assert } from "../../core/errors.js";
import { logOperationalEvent } from "../../core/operational-log.js";
import type { PrivateStorage } from "../../core/supabase.js";
import type {
  MeetingGalleryScope,
  MeetingsService,
} from "./meetings.service.js";

export const meetingPhotoMaxBytes = 10 * 1024 * 1024;
const maxStoredBytes = 2 * 1024 * 1024;
const maxPhotosPerMeeting = 50;
const photoMetadata = { id: true, createdAt: true } as const;

async function optimizeMeetingPhoto(file: Express.Multer.File | undefined) {
  assert(file, 422, "Escolha uma foto.");
  assert(
    file.buffer.length <= meetingPhotoMaxBytes,
    413,
    "A foto deve ter até 10 MB.",
  );
  try {
    const source = sharp(file.buffer, { limitInputPixels: 40_000_000 });
    const { format, pages } = await source.metadata();
    assert(
      (format === "jpeg" || format === "png" || format === "webp") &&
        (pages ?? 1) === 1,
      422,
      "Escolha uma foto JPEG, PNG ou WebP estática.",
    );
    const fit = { fit: "inside", withoutEnlargement: true } as const;
    const photo = source.autoOrient();
    const buffer = await photo
      .clone()
      .resize(1600, 1600, fit)
      .webp({ quality: 82 })
      .toBuffer();
    if (buffer.length <= maxStoredBytes) return buffer;

    const smaller = await photo
      .resize(1200, 1200, fit)
      .webp({ quality: 74 })
      .toBuffer();
    assert(smaller.length <= maxStoredBytes, 422, "Escolha uma foto menor.");
    return smaller;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      422,
      "Não foi possível ler esta foto. Escolha outro arquivo.",
    );
  }
}

export class MeetingGalleryService {
  constructor(
    private db: PrismaClient,
    private meetings: MeetingsService,
    private storage: PrivateStorage,
  ) {}

  private async requireSchema() {
    const [row] = await this.db.$queryRaw<{ ready: boolean }[]>`
      SELECT to_regclass('eventos.fotos_reuniao') IS NOT NULL AS ready`;
    assert(
      row?.ready,
      503,
      "A galeria aguarda a atualização 36 do banco.",
      "MEETING_PHOTOS_SETUP_REQUIRED",
    );
  }

  private async requireEdit(scope: MeetingGalleryScope) {
    const { status, canManage } = await this.meetings.readGalleryScope(scope);
    assert(
      status === "OPEN",
      409,
      "Esta reunião está encerrada. Reabra para alterar.",
      "MEETING_CLOSED",
    );
    assert(
      canManage,
      403,
      "Somente quem pode editar a reunião pode alterar as fotos.",
      "MEETING_EDIT_DENIED",
    );
    await this.requireSchema();
  }

  async list(scope: MeetingGalleryScope) {
    const { canManage } = await this.meetings.readGalleryScope(scope);
    await this.requireSchema();
    const items = await this.db.meetingPhoto.findMany({
      where: { meetingId: scope[3], removedAt: null },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: photoMetadata,
      take: maxPhotosPerMeeting,
    });
    return { items, canManage };
  }

  async get(scope: MeetingGalleryScope, photoId: string) {
    await this.meetings.readGalleryScope(scope);
    await this.requireSchema();
    const photo = await this.db.meetingPhoto.findFirst({
      where: { meetingId: scope[3], id: photoId, removedAt: null },
      select: { objectKey: true },
    });
    assert(photo, 404, "Foto da reunião indisponível.");
    return { url: await this.storage.signedUrl(photo.objectKey) };
  }

  async upload(
    scope: MeetingGalleryScope,
    file: Express.Multer.File | undefined,
  ) {
    await this.requireEdit(scope);
    const [actorId, organizationId, eventId, meetingId] = scope;
    const buffer = await optimizeMeetingPhoto(file);
    const sha256 = createHash("sha256").update(buffer).digest("hex");
    const id = randomUUID();
    const objectKey = `organizations/${organizationId}/events/${eventId}/meetings/${meetingId}/${id}.webp`;

    await this.storage.upload(objectKey, buffer);
    try {
      // The meeting lock protects both the size limit and retries of the same file.
      const saved = await this.meetings.writeGallery(
        scope,
        async (tx, audit) => {
          const active = { meetingId, removedAt: null };
          const existing = await tx.meetingPhoto.findFirst({
            where: { ...active, sha256 },
            select: photoMetadata,
          });
          if (existing) return existing;
          assert(
            (await tx.meetingPhoto.count({ where: active })) <
              maxPhotosPerMeeting,
            409,
            "A reunião já tem 50 fotos.",
            "MEETING_PHOTOS_LIMIT",
          );
          const photo = await tx.meetingPhoto.create({
            data: { id, objectKey, sha256, meetingId, createdBy: actorId },
            select: photoMetadata,
          });
          await audit("MEETING_PHOTO_ADDED", id);
          return photo;
        },
      );
      if (saved.id !== id) await this.discardUpload(objectKey);
      return saved;
    } catch (error) {
      // Keep the object if the client lost the DB response after the commit.
      const saved = await this.db.meetingPhoto
        .findUnique({ where: { id }, select: photoMetadata })
        .catch(() => undefined);
      if (saved) return saved;
      if (saved === null) await this.discardUpload(objectKey);
      else this.logCleanupFailure();
      throw error;
    }
  }

  async remove(scope: MeetingGalleryScope, photoId: string) {
    await this.requireEdit(scope);
    const meetingId = scope[3];
    const photo = await this.meetings.writeGallery(scope, async (tx, audit) => {
      const existing = await tx.meetingPhoto.findFirst({
        where: { id: photoId, meetingId },
        select: { id: true, objectKey: true, removedAt: true },
      });
      assert(existing, 404, "Foto da reunião indisponível.");
      if (!existing.removedAt) {
        await tx.meetingPhoto.update({
          where: { id: photoId },
          data: { removedAt: new Date() },
        });
        await audit("MEETING_PHOTO_REMOVED", photoId);
      }
      return existing;
    });
    // It is already hidden. Keep its row for a retry if storage cannot remove it yet.
    try {
      await this.storage.remove(photo.objectKey);
      await this.db.meetingPhoto.deleteMany({
        where: { id: photoId, meetingId, removedAt: { not: null } },
      });
    } catch {
      this.logCleanupFailure();
      throw new AppError(
        503,
        "A foto foi retirada da galeria. Tente novamente para concluir a remoção do arquivo.",
        "MEETING_PHOTO_CLEANUP_PENDING",
      );
    }
  }

  private async discardUpload(objectKey: string) {
    try {
      await this.storage.remove(objectKey);
    } catch {
      this.logCleanupFailure();
    }
  }

  private logCleanupFailure() {
    logOperationalEvent({
      level: "warn",
      event: "meeting_photo_cleanup_pending",
    });
  }
}
