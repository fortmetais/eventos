import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { account, organizationAccess } from "../../core/auth.js";
import type { ScopedAccessOptions } from "../../core/access-policy.js";
import { email, invitationTokenSchema, param } from "../../core/security.js";
import type { RegistrationAccountInvitationsService } from "./registration-account-invitations.service.js";

const tokenInput = z.object({ token: invitationTokenSchema }).strict();
const signupInput = tokenInput
  .extend({ password: z.string().min(12).max(128) })
  .strict();
const issueInput = z
  .object({ email: email.optional(), renew: z.boolean().optional() })
  .strict();

export function registrationAccountInvitationsRoutes(
  service: RegistrationAccountInvitationsService,
  db: PrismaClient,
  auth: RequestHandler,
  limit: RequestHandler,
  accountCreationLimit: RequestHandler,
  accessOptions?: ScopedAccessOptions,
) {
  const router = Router();
  const manage = organizationAccess(
    db,
    ["ORGANIZER"],
    true,
    "organization.manage",
    accessOptions,
  );
  router.post(
    "/organizations/:organizationId/registrations/:registrationId/account-invitation",
    auth,
    manage,
    limit,
    async (req, res) => {
      res.json(
        await service.issue(
          param(req, "organizationId"),
          param(req, "registrationId"),
          account(req).id,
          issueInput.parse(req.body ?? {}),
        ),
      );
    },
  );
  router.delete(
    "/organizations/:organizationId/registrations/:registrationId/account-invitation",
    auth,
    manage,
    limit,
    async (req, res) => {
      await service.revoke(
        param(req, "organizationId"),
        param(req, "registrationId"),
        account(req).id,
      );
      res.sendStatus(204);
    },
  );
  router.post(
    "/public/registration-account-invitations/:invitationId/read",
    limit,
    async (req, res) => {
      const { token } = tokenInput.parse(req.body);
      res.json(await service.read(param(req, "invitationId"), token));
    },
  );
  router.post(
    "/public/registration-account-invitations/:invitationId/signup",
    accountCreationLimit,
    async (req, res) => {
      const { token, password } = signupInput.parse(req.body);
      res
        .status(201)
        .json(
          await service.signup(param(req, "invitationId"), token, password),
        );
    },
  );
  router.post(
    "/me/registration-account-invitations/:invitationId/accept",
    auth,
    limit,
    async (req, res) => {
      const { token } = tokenInput.parse(req.body);
      res.json(
        await service.accept(param(req, "invitationId"), token, account(req)),
      );
    },
  );
  return router;
}
