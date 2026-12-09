import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { account } from "../../core/auth.js";
import { id, param } from "../../core/security.js";
import {
  AccessManagementService,
  type AccessManagementOptions,
} from "./access-management.service.js";

export function accessManagementRoutes(
  db: PrismaClient,
  auth: RequestHandler,
  limit: RequestHandler,
  options: AccessManagementOptions,
) {
  const router = Router();
  const service = new AccessManagementService(db, options);
  router.get("/access-management", auth, async (req, res) =>
    res.json(await service.read(account(req).id, req.query)),
  );
  router.get(
    "/access-management/subjects/:kind/:subjectId",
    auth,
    async (req, res) =>
      res.json(
        await service.subject(
          account(req).id,
          z.enum(["ACCOUNT", "REGISTRATION"]).parse(req.params.kind),
          id.parse(req.params.subjectId),
          req.query,
        ),
      ),
  );
  const path = "/organizations/:organizationId/events/:eventId/access-grants";
  router.get(
    "/organizations/:organizationId/events/:eventId/coordination-options",
    auth,
    async (req, res) =>
      res.json(
        await service.coordinationOptions(
          account(req).id,
          param(req, "organizationId"),
          param(req, "eventId"),
          req.query,
        ),
      ),
  );
  router.put(
    "/organizations/:organizationId/registrations/:registrationId/department-coordination",
    auth,
    limit,
    async (req, res) =>
      res.json(
        await service.setDepartmentCoordination(
          account(req).id,
          param(req, "organizationId"),
          param(req, "registrationId"),
          req.body,
        ),
      ),
  );
  router.post(path, auth, limit, async (req, res) =>
    res
      .status(201)
      .json(
        await service.create(
          account(req).id,
          param(req, "organizationId"),
          param(req, "eventId"),
          req.body,
        ),
      ),
  );
  router.patch(path + "/:grantId", auth, limit, async (req, res) =>
    res.json(
      await service.change(
        account(req).id,
        param(req, "organizationId"),
        param(req, "eventId"),
        param(req, "grantId"),
        req.body,
        "update",
      ),
    ),
  );
  for (const operation of ["activate", "suspend"] as const)
    router.post(
      path + "/:grantId/" + operation,
      auth,
      limit,
      async (req, res) =>
        res.json(
          await service.change(
            account(req).id,
            param(req, "organizationId"),
            param(req, "eventId"),
            param(req, "grantId"),
            req.body,
            operation,
          ),
        ),
    );
  router.delete(path + "/:grantId", auth, limit, async (req, res) =>
    res.json(
      await service.change(
        account(req).id,
        param(req, "organizationId"),
        param(req, "eventId"),
        param(req, "grantId"),
        req.body,
        "revoke",
      ),
    ),
  );
  router.put(
    "/organizations/:organizationId/events/:eventId/access-settings",
    auth,
    limit,
    async (req, res) =>
      res.json(
        await service.settings(
          account(req).id,
          param(req, "organizationId"),
          param(req, "eventId"),
          req.body,
        ),
      ),
  );
  router.patch(
    "/admin/accounts/:accountId/platform-access",
    auth,
    limit,
    async (req, res) =>
      res.json(
        await service.platformAccess(
          account(req).id,
          param(req, "accountId"),
          req.body,
        ),
      ),
  );
  return router;
}
