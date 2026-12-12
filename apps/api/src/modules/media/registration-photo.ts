import type { Prisma } from "@prisma/client";
import type {
  AccessDatabase,
  OrganizationAuthorization,
} from "../../core/access-policy.js";

export const registrationPhotoFields = {
  id: true,
  draftId: true,
  accountId: true,
  snapshot: true,
  updatedAt: true,
  account: { select: { profile: true } },
} satisfies Prisma.RegistrationSelect;

export const registrationPhotoTargetFields = {
  ...registrationPhotoFields,
  campaignId: true,
  personId: true,
  origin: true,
  status: true,
  teamId: true,
  importData: true,
  campaign: { select: { eventId: true } },
} satisfies Prisma.RegistrationSelect;
export type RegistrationPhotoTarget = Prisma.RegistrationGetPayload<{
  select: typeof registrationPhotoTargetFields;
}>;

export function canEditRegistrationPhoto(
  auth: OrganizationAuthorization,
  eventId: string,
  teamId: string | null,
) {
  return (
    auth.platformAdmin ||
    auth.organizer ||
    auth.generalEventIds.includes(eventId) ||
    auth.departmentScopes.some(
      (scope) => scope.eventId === eventId && scope.id === teamId,
    )
  );
}

type PhotoRegistration = Prisma.RegistrationGetPayload<{
  select: typeof registrationPhotoFields;
}>;

function photoId(value: Prisma.JsonValue | undefined) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return typeof value.photoAssetId === "string" ? value.photoAssetId : null;
}

export function registrationPhotoId(
  registration: Pick<PhotoRegistration, "snapshot"> & {
    account?: PhotoRegistration["account"];
  },
) {
  return (
    photoId(registration.snapshot) ?? photoId(registration.account?.profile)
  );
}

/** Only the already-authorized page is inspected; account profiles stay on the server. */
export async function registrationPhotoSummaries(
  db: AccessDatabase,
  registrations: (Pick<PhotoRegistration, "id" | "snapshot" | "accountId"> & {
    campaign?: { eventId: string };
    teamId?: string | null;
  })[],
  authorization?: OrganizationAuthorization,
) {
  const accountIds = [
    ...new Set(
      registrations.flatMap((registration) =>
        registration.accountId && !photoId(registration.snapshot)
          ? [registration.accountId]
          : [],
      ),
    ),
  ];
  const accounts = accountIds.length
    ? await db.account.findMany({
        where: { id: { in: accountIds } },
        select: { id: true, profile: true },
      })
    : [];
  const profiles = new Map(accounts.map((account) => [account.id, account]));
  return new Map(
    registrations.map((registration) => {
      const id = registrationPhotoId({
        snapshot: registration.snapshot,
        account: profiles.get(registration.accountId ?? "") ?? null,
      });
      return [
        registration.id,
        {
          available: Boolean(id),
          version: id ?? "none",
          ...(authorization && registration.campaign
            ? {
                editable: canEditRegistrationPhoto(
                  authorization,
                  registration.campaign.eventId,
                  registration.teamId ?? null,
                ),
              }
            : {}),
        },
      ];
    }),
  );
}

export function registrationPhotoAssetWhere(
  registration: PhotoRegistration,
  organizationId: string,
): Prisma.MediaAssetWhereInput {
  const id = photoId(registration.snapshot);
  if (!id)
    return {
      id: photoId(registration.account?.profile) ?? "",
      accountId: registration.accountId ?? "",
      purpose: "PROFILE",
    };
  return {
    id,
    organizationId,
    purpose: "REGISTRATION",
    OR: [
      ...(registration.draftId ? [{ draftId: registration.draftId }] : []),
      {
        draftId: null,
        objectKey: {
          startsWith: `organizations/${organizationId}/registrations/${registration.id}/`,
        },
      },
    ],
  };
}
