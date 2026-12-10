import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import {
  account,
  organizationAccess,
  platformAdmin,
  requireVerifiedAccountEmail,
} from "../../core/auth.js";
import { param } from "../../core/security.js";
import { OrganizationAddressService } from "./organization-address.service.js";
import type { OrganizationsController } from "./organizations.controller.js";
import multer from "multer";
import { AppError } from "../../core/errors.js";
import type { ScopedAccessOptions } from "../../core/access-policy.js";
export function organizationsRoutes(
  controller: OrganizationsController,
  db: PrismaClient,
  auth: RequestHandler,
  limit: RequestHandler,
  accessOptions?: ScopedAccessOptions,
) {
  const router = Router();
  const addresses = new OrganizationAddressService(db, accessOptions);
  router.get("/public/parishes", limit, controller.publicParishes);
  const uploadLogo = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 10 * 1024 * 1024,
      files: 1,
      fields: 1,
      fieldSize: 150_000,
    },
  }).single("logo");
  const upload: RequestHandler = (req, res, next) =>
    uploadLogo(req, res, (error) => {
      if (error && error.code !== "LIMIT_FILE_SIZE")
        return next(
          new AppError(
            400,
            "Envie os dados da organização e somente um logotipo.",
          ),
        );
      next(error);
    });
  router.get("/me/access", auth, controller.mine);
  router.get(
    "/organizations/resolve/:reference",
    auth,
    limit,
    async (req, res) =>
      res.json(await addresses.resolve(account(req), req.params.reference)),
  );
  router.get("/admin/organizations", auth, platformAdmin, controller.list);
  router.post(
    "/admin/organizations",
    auth,
    platformAdmin,
    limit,
    upload,
    controller.create,
  );
  router.put(
    "/admin/organizations/:organizationId",
    auth,
    platformAdmin,
    limit,
    upload,
    controller.updateOrganization,
  );
  const members = organizationAccess(
    db,
    ["ORGANIZER"],
    true,
    "organization.manage",
    accessOptions,
  );
  router.put(
    "/organizations/:organizationId/url",
    auth,
    limit,
    async (req, res) =>
      res.json(
        await addresses.update(
          account(req),
          param(req, "organizationId"),
          req.body,
        ),
      ),
  );
  router.put(
    "/organizations/:organizationId",
    auth,
    members,
    limit,
    upload,
    controller.updateManagedOrganization,
  );
  router.get(
    "/organizations/:organizationId/members",
    auth,
    members,
    controller.members,
  );
  router.post(
    "/organizations/:organizationId/invitations",
    auth,
    members,
    controller.invite,
  );
  router.delete(
    "/organizations/:organizationId/invitations/:invitationId",
    auth,
    members,
    controller.revoke,
  );
  router.post(
    "/organizations/:organizationId/invitations/:invitationId/link",
    auth,
    members,
    limit,
    controller.invitationLink,
  );
  router.patch(
    "/organizations/:organizationId/members/:memberId",
    auth,
    members,
    controller.updateMember,
  );
  router.post(
    "/invitations/:token/accept",
    auth,
    (req, res, next) =>
      req.signupInvitationId
        ? next()
        : requireVerifiedAccountEmail(req, res, next),
    controller.accept,
  );
  return router;
}
