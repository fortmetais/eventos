import type { Request, RequestHandler } from "express";
import type {
  Account,
  MemberRole,
  Membership,
  PrismaClient,
} from "@prisma/client";
import { assert } from "./errors.js";
import { id } from "./security.js";
import {
  accountSecurityReady,
  accountSessionIsValid,
} from "./account-security-state.js";
import {
  assertAction,
  assertEventAccess,
  assertRegistrationAccess,
  registrationWhere,
  resolveOrganizationAuthorization,
  type OrganizationAuthorization,
  type ScopedAction,
  type ScopedAccessOptions,
} from "./access-policy.js";

export interface VerifiedIdentity {
  id: string;
  email: string;
  createdAt?: string;
  sessionExpiresAt?: string;
  emailVerificationPending?: boolean;
  signupInvitationId?: string;
  passwordChangeRequired?: boolean;
  passwordAuthenticatedAt?: string;
}
export type IdentityResolver = (
  token: string,
) => Promise<VerifiedIdentity | null>;
declare global {
  namespace Express {
    interface Request {
      account?: Account;
      identityCreatedAt?: string;
      sessionExpiresAt?: string;
      emailVerificationPending?: boolean;
      signupInvitationId?: string;
      membership?: Membership;
      authorization?: OrganizationAuthorization;
      passwordChangeRequired?: boolean;
    }
  }
}
export function authentication(
  db: PrismaClient,
  resolve: IdentityResolver,
): RequestHandler {
  return async (request, _response, next) => {
    const token = request.header("Authorization")?.match(/^Bearer (.+)$/)?.[1];
    assert(token, 401, "Entre na sua conta para continuar.");
    const identity = await resolve(token);
    assert(
      identity && id.safeParse(identity.id).success,
      401,
      "Sessão inválida ou expirada.",
    );
    request.passwordChangeRequired = identity.passwordChangeRequired === true;
    request.sessionExpiresAt = identity.sessionExpiresAt;
    request.identityCreatedAt = identity.createdAt;
    request.emailVerificationPending =
      identity.emailVerificationPending === true;
    request.signupInvitationId = identity.signupInvitationId;
    const path = request.originalUrl.split("?")[0];
    const passwordSetupRoute =
      (request.method === "GET" && path === "/api/v1/me/access") ||
      (request.method === "POST" && path === "/api/v1/me/first-password");
    assert(
      !request.passwordChangeRequired || passwordSetupRoute,
      403,
      "Defina uma nova senha para continuar.",
      "PASSWORD_CHANGE_REQUIRED",
    );
    const legacyAccount = await db.account.upsert({
      where: { id: identity.id },
      create: { id: identity.id, email: identity.email.toLowerCase() },
      update: { email: identity.email.toLowerCase() },
      select: {
        id: true,
        email: true,
        profile: true,
        platformAdmin: true,
        createdAt: true,
      },
    });
    request.account = {
      ...legacyAccount,
      blockedAt: null,
      blockedReason: null,
      sessionsValidAfter: null,
      authSyncPending: false,
    };
    if (await accountSecurityReady(db)) {
      const security = await db.account.findUnique({
        where: { id: identity.id },
        select: {
          blockedAt: true,
          blockedReason: true,
          sessionsValidAfter: true,
          authSyncPending: true,
        },
      });
      assert(security, 401, "Conta não encontrada.");
      request.account = { ...request.account, ...security };
      assert(
        !security.blockedAt,
        403,
        "Sua conta está bloqueada. Entre em contato com a administração.",
        "ACCOUNT_BLOCKED",
      );
      assert(
        accountSessionIsValid(
          identity.passwordAuthenticatedAt,
          security.sessionsValidAfter,
        ),
        401,
        "Esta sessão foi encerrada pela administração. Entre novamente para continuar.",
        "SESSION_REVOKED",
      );
    }
    next();
  };
}
export const requireVerifiedAccountEmail: RequestHandler = (
  request,
  _response,
  next,
) => {
  assert(
    !request.emailVerificationPending,
    403,
    "Confirme sua identidade com a organização antes de vincular um acesso ou uma inscrição existente.",
    "ACCOUNT_EMAIL_VERIFICATION_REQUIRED",
  );
  next();
};
export const platformAdmin: RequestHandler = (request, _response, next) => {
  assert(
    request.account?.platformAdmin && !request.account.blockedAt,
    403,
    "Acesso restrito ao administrador da plataforma.",
  );
  next();
};
export function organizationAccess(
  db: PrismaClient,
  roles: MemberRole[],
  allowPlatformAdmin = false,
  action?: ScopedAction,
  options?: ScopedAccessOptions,
): RequestHandler {
  return async (request, _response, next) => {
    const organizationId = id.parse(request.params.organizationId);
    if (options?.enabled) {
      const authorization = await resolveOrganizationAuthorization(
        db,
        request.account!.id,
        organizationId,
        options,
      );
      let eventId = request.params.eventId
        ? id.parse(request.params.eventId)
        : undefined;
      if (request.params.registrationId) {
        const registration = await db.registration.findFirst({
          where: {
            AND: [
              action === "health.read" ? {} : registrationWhere(authorization),
              {
                id: id.parse(request.params.registrationId),
                campaign: { event: { organizationId } },
              },
            ],
          },
          select: {
            accountId: true,
            teamId: true,
            camperTeamId: true,
            campaign: { select: { eventId: true, kind: true } },
          },
        });
        assert(registration, 404, "Inscrição não encontrada.");
        if (action !== "health.read")
          assertRegistrationAccess(authorization, registration);
        eventId = registration.campaign.eventId;
      } else if (request.params.campaignId) {
        const campaign = await db.campaign.findFirst({
          where: {
            id: id.parse(request.params.campaignId),
            event: { organizationId },
          },
          select: { eventId: true },
        });
        assert(campaign, 404, "Campanha não encontrada.");
        eventId = campaign.eventId;
      }
      if (eventId) assertEventAccess(authorization, eventId);
      authorization.boundEventId = eventId;
      assertAction(
        authorization,
        action ??
          (roles.length === 1 && roles[0] === "ORGANIZER"
            ? "organization.manage"
            : "event.read"),
        eventId,
      );
      request.authorization = authorization;
      request.membership = authorization.membership ?? undefined;
      next();
      return;
    }
    const organization = await db.organization.findUnique({
      where: { id: organizationId },
    });
    assert(organization?.active, 404, "Organização indisponível.");
    if (allowPlatformAdmin && request.account?.platformAdmin) {
      next();
      return;
    }
    const membership = await db.membership.findUnique({
      where: {
        organizationId_accountId: {
          organizationId,
          accountId: request.account!.id,
        },
      },
    });
    assert(
      membership?.active && roles.includes(membership.role),
      403,
      "Você não tem permissão para esta organização.",
    );
    request.membership = membership;
    next();
  };
}
export function account(request: Request) {
  assert(request.account, 401, "Entre na sua conta.");
  return request.account;
}
