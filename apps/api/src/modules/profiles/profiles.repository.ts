import type { Prisma, PrismaClient } from "@prisma/client";
import { assert } from "../../core/errors.js";
import { organizationSlugs } from "../../core/organization-addresses.js";
import { eventThumbnail } from "../../core/image-thumbnails.js";
import { normalizeRegistrationTeam } from "../registrations/registration-team.js";

const ownProfileFields = {
  id: true,
  email: true,
  profile: true,
  createdAt: true,
} satisfies Prisma.AccountSelect;

export class ProfilesRepository {
  constructor(public db: PrismaClient) {}
  get(accountId: string) {
    return this.db.account.findUniqueOrThrow({
      where: { id: accountId },
      select: ownProfileFields,
    });
  }
  update(accountId: string, profile: Prisma.InputJsonObject) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT conta_id FROM acesso.contas WHERE conta_id = ${accountId}::uuid FOR UPDATE`;
      if (typeof profile.photoAssetId === "string")
        assert(
          await tx.mediaAsset.findFirst({
            where: { id: profile.photoAssetId, accountId, purpose: "PROFILE" },
          }),
          422,
          "Foto inválida para este perfil.",
        );
      const account = await tx.account.findUniqueOrThrow({
        where: { id: accountId },
        select: { profile: true },
      });
      const current =
        account.profile &&
        typeof account.profile === "object" &&
        !Array.isArray(account.profile)
          ? account.profile
          : {};
      return tx.account.update({
        where: { id: accountId },
        data: { profile: { ...current, ...profile } },
        select: ownProfileFields,
      });
    });
  }
  async registrations(accountId: string) {
    const registrations = await this.db.registration.findMany({
      where: { accountId },
      select: {
        id: true,
        protocol: true,
        status: true,
        createdAt: true,
        snapshot: true,
        team: { select: { name: true } },
        camperTeam: { select: { name: true } },
        campaign: {
          select: {
            kind: true,
            event: {
              select: {
                id: true,
                slug: true,
                name: true,
                imageUrl: true,
                imageKey: true,
                imageThumbnailKey: true,
                mobileImageUrl: true,
                startsAt: true,
                endsAt: true,
                organization: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    const organizations = [
      ...new Set(
        registrations.map((item) => item.campaign.event.organization.id),
      ),
    ];
    const slugs = await organizationSlugs(this.db, organizations);
    return registrations.map((item) => {
      const event = item.campaign.event;
      const { imageKey, imageThumbnailKey, ...eventData } = event;
      const { imageThumbnailUrl } = eventThumbnail({
        imageUrl: event.imageUrl,
        imageKey,
        imageThumbnailKey,
      });
      return normalizeRegistrationTeam({
        ...item,
        campaign: {
          ...item.campaign,
          event: {
            ...eventData,
            imageThumbnailUrl,
            organization: {
              ...event.organization,
              slug: slugs.get(event.organization.id) ?? null,
            },
          },
        },
      });
    });
  }
}
