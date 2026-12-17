import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { account, organizationAccess } from "../../core/auth.js";
import type { ScopedAccessOptions } from "../../core/access-policy.js";
import { param } from "../../core/security.js";
import { invitationCredentialSchema } from "./registration-invitations.validation.js";
import type { RegistrationInvitationsService } from "./registration-invitations.service.js";

export function registrationInvitationsRoutes(
  service: RegistrationInvitationsService,
  db: PrismaClient,
  auth: RequestHandler,
  limit: RequestHandler,
  accessOptions?: ScopedAccessOptions,
) {
  const routes = Router();
  const manager = organizationAccess(
    db,
    ["ORGANIZER"],
    true,
    "organization.manage",
    accessOptions,
  );
  const base =
    "/organizations/:organizationId/campaigns/:campaignId/registration-invitations";
  routes.get(base, auth, manager, async (req, res) =>
    res.json(
      await service.list(
        param(req, "organizationId"),
        param(req, "campaignId"),
        account(req).id,
        req.query,
      ),
    ),
  );
  routes.post(base, auth, manager, limit, async (req, res) =>
    res
      .status(201)
      .json(
        await service.create(
          param(req, "organizationId"),
          param(req, "campaignId"),
          account(req).id,
          req.body,
        ),
      ),
  );
  routes.patch(
    `${base}/:invitationId`,
    auth,
    manager,
    limit,
    async (req, res) =>
      res.json(
        await service.change(
          param(req, "organizationId"),
          param(req, "campaignId"),
          param(req, "invitationId"),
          account(req).id,
          "destination",
          req.body,
        ),
      ),
  );
  for (const action of ["renew", "revoke"] as const)
    routes.post(
      `${base}/:invitationId/${action}`,
      auth,
      manager,
      limit,
      async (req, res) =>
        res.json(
          await service.change(
            param(req, "organizationId"),
            param(req, "campaignId"),
            param(req, "invitationId"),
            account(req).id,
            action,
            req.body,
          ),
        ),
    );
  routes.post(
    `${base}/:invitationId/copy-link`,
    auth,
    limit,
    async (req, res) =>
      res
        .set("Cache-Control", "no-store")
        .json(
          await service.copyLink(
            param(req, "organizationId"),
            param(req, "campaignId"),
            param(req, "invitationId"),
            account(req).id,
            accessOptions,
          ),
        ),
  );
  routes.post(
    `${base}/:invitationId/share`,
    auth,
    manager,
    limit,
    async (req, res) =>
      res.json(
        await service.share(
          param(req, "organizationId"),
          param(req, "campaignId"),
          param(req, "invitationId"),
          account(req).id,
        ),
      ),
  );
  routes.post(
    "/public/registration-invitations/:invitationId/open",
    limit,
    async (req, res) =>
      res.json(
        await service.open(
          param(req, "invitationId"),
          invitationCredentialSchema.parse(req.body).token,
        ),
      ),
  );
  return routes;
}
