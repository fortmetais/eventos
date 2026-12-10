import type { Prisma, PrismaClient } from "@prisma/client";

export const registrationAccountInvitationAction =
  "REGISTRATION_ACCOUNT_INVITATION";

export async function hasAcceptedRegistrationAccountInvitation(
  db: PrismaClient | Prisma.TransactionClient,
  organizationId: string,
  registrationId: string,
  accountId: string,
) {
  return Boolean(
    await db.auditLog.findFirst({
      where: {
        action: registrationAccountInvitationAction,
        organizationId,
        entityId: registrationId,
        AND: [
          { details: { path: ["state"], equals: "ACCEPTED" } },
          { details: { path: ["acceptedAccountId"], equals: accountId } },
        ],
      },
      select: { id: true },
    }),
  );
}
