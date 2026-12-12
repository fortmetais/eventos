import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { config } from "../../config.js";
import { assert } from "../../core/errors.js";
import { json } from "../../core/security.js";
import type { PrivateStorage } from "../../core/supabase.js";
import { MediaRepository } from "../media/media.repository.js";
import { MediaService } from "../media/media.service.js";
import { registrationPhotoId } from "../media/registration-photo.js";
import { asCorrectionObject } from "../registrations/registration-corrections.validation.js";
import type { MeetingsService } from "./meetings.service.js";

type PhotoTarget = [
  actorId: string,
  organizationId: string,
  eventId: string,
  meetingId: string,
  attendeeId: string,
];
const photoVersion = z.union([z.uuid(), z.literal("none")]);

export class MeetingPhotosService {
  private media: MediaService;
  constructor(
    private db: PrismaClient,
    private meetings: MeetingsService,
    private storage: PrivateStorage,
  ) {
    this.media = new MediaService(new MediaRepository(db), storage);
  }

  async get(...target: PhotoTarget) {
    const { registration, auth } = await this.meetings.photoRegistration(
      this.db,
      ...target,
    );
    return this.media.registrationPhoto(
      registration.id,
      { organizationId: target[1] },
      auth,
    );
  }

  async upload(
    target: PhotoTarget,
    version: unknown,
    file: Express.Multer.File | undefined,
    crop: unknown,
  ) {
    const expected = photoVersion.parse(version);
    const { registration: initial } = await this.meetings.photoRegistration(
      this.db,
      ...target,
      true,
    );
    const checkVersion = (value: string | null) =>
      assert(
        (value ?? "none") === expected,
        409,
        "A foto foi alterada em outra tela. Atualize a lista antes de substituir.",
        "REGISTRATION_PHOTO_CONFLICT",
      );
    checkVersion(registrationPhotoId(initial));
    const buffer = await this.media.optimize(file, crop);
    const id = randomUUID();
    const [actorId, organizationId, eventId, meetingId, attendeeId] = target;
    const objectKey = `organizations/${organizationId}/registrations/${initial.id}/${id}.webp`;
    let committed = false;
    try {
      await this.storage.upload(objectKey, buffer);
      const url = await this.storage.signedUrl(objectKey);
      await this.db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT organizacao_id FROM organizacoes.organizacoes WHERE organizacao_id=${organizationId}::uuid FOR UPDATE`;
          await tx.$queryRaw`SELECT evento_id FROM eventos.eventos WHERE evento_id=${eventId}::uuid AND organizacao_id=${organizationId}::uuid FOR UPDATE`;
          await tx.$queryRaw`SELECT campanha_id FROM eventos.campanhas WHERE campanha_id=${initial.campaignId}::uuid FOR UPDATE`;
          await tx.$queryRaw`SELECT inscricao_id FROM inscricoes.inscricoes WHERE inscricao_id=${initial.id}::uuid FOR UPDATE`;
          const { registration } = await this.meetings.photoRegistration(
            tx,
            ...target,
            true,
          );
          assert(
            registration.id === initial.id,
            409,
            "O vínculo do participante mudou. Atualize a lista.",
          );
          checkVersion(registrationPhotoId(registration));
          const before = asCorrectionObject(registration.snapshot);
          const snapshot = { ...before, photoAssetId: id };
          const now = new Date(
            Math.max(Date.now(), registration.updatedAt.getTime() + 1),
          );
          let importData = registration.importData;
          if (registration.origin === "IMPORT") {
            const current = asCorrectionObject(importData);
            importData = json({
              ...current,
              ...(Array.isArray(current.pending)
                ? {
                    pending: current.pending.filter(
                      (value) => value !== "Adicionar foto do participante.",
                    ),
                  }
                : {}),
            });
          }
          await tx.mediaAsset.create({
            data: {
              id,
              organizationId,
              objectKey,
              bucket: config.SUPABASE_PRIVATE_BUCKET,
              purpose: "REGISTRATION",
              mimeType: "image/webp",
              size: buffer.length,
            },
          });
          const auditId = randomUUID();
          const reason =
            "Foto do participante atualizada pela coordenação na lista de presença da reunião.";
          await tx.auditLog.create({
            data: {
              id: auditId,
              organizationId,
              actorId,
              entityId: registration.id,
              action: "REGISTRATION_DATA_CORRECTED",
              details: json({
                actorId,
                reason,
                origin: registration.origin,
                meetingId,
                attendeeId,
                changes: {
                  photo: {
                    before: registrationPhotoId(registration)
                      ? "Foto cadastrada"
                      : null,
                    after: "Foto atualizada",
                  },
                },
                before: {
                  snapshot: registration.snapshot,
                  personId: registration.personId,
                  importData: registration.importData,
                },
                after: {
                  snapshot,
                  personId: registration.personId,
                  importData,
                },
              }),
            },
          });
          await tx.$queryRaw`SELECT set_config('fac.registration_correction', ${auditId}, true)`;
          await tx.registration.update({
            where: { id: registration.id },
            data: {
              snapshot: json(snapshot),
              updatedAt: now,
              ...(registration.origin === "IMPORT"
                ? { importData: json(importData) }
                : {}),
            },
          });
          await tx.statusHistory.create({
            data: {
              registrationId: registration.id,
              actorId,
              fromStatus: registration.status,
              toStatus: registration.status,
              reason,
            },
          });
        },
        { timeout: 20_000 },
      );
      committed = true;
      return { id, url };
    } catch (error) {
      if (!committed) await this.storage.remove(objectKey).catch(() => {});
      throw error;
    }
  }
}
