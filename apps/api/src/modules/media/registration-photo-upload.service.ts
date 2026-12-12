import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { config } from "../../config.js";
import { assert } from "../../core/errors.js";
import { json } from "../../core/security.js";
import type { PrivateStorage } from "../../core/supabase.js";
import {
  registrationPhotoId,
  type RegistrationPhotoTarget,
} from "./registration-photo.js";
import { asCorrectionObject } from "../registrations/registration-corrections.validation.js";
import type { AccessDatabase } from "../../core/access-policy.js";

type PhotoContext = {
  actorId: string;
  organizationId: string;
  meetingId?: string;
  attendeeId?: string;
};
type AuthorizePhoto = (
  db: AccessDatabase,
) => Promise<{ registration: RegistrationPhotoTarget }>;
const photoVersion = z.union([z.uuid(), z.literal("none")]);

export class RegistrationPhotoUpload {
  constructor(
    private db: PrismaClient,
    private storage: PrivateStorage,
    private optimize: (
      file: Express.Multer.File | undefined,
      crop: unknown,
    ) => Promise<Buffer>,
  ) {}

  async upload(
    context: PhotoContext,
    authorize: AuthorizePhoto,
    version: unknown,
    file: Express.Multer.File | undefined,
    crop: unknown,
  ) {
    const expected = photoVersion.parse(version);
    const { registration: initial } = await authorize(this.db);
    const checkVersion = (value: string | null) =>
      assert(
        (value ?? "none") === expected,
        409,
        "A foto foi alterada em outra tela. Atualize a lista antes de substituir.",
        "REGISTRATION_PHOTO_CONFLICT",
      );
    checkVersion(registrationPhotoId(initial));
    const buffer = await this.optimize(file, crop);
    const id = randomUUID();
    const { actorId, organizationId, meetingId, attendeeId } = context;
    const eventId = initial.campaign.eventId;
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
          const { registration } = await authorize(tx);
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
          const reason = meetingId
            ? "Foto do participante atualizada pela coordenação na lista de presença da reunião."
            : "Foto do participante atualizada pela coordenação na lista de inscrições.";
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
                ...(meetingId
                  ? { meetingId, attendeeId }
                  : { source: "REGISTRATION_LIST" }),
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
