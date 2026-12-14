import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { account, organizationAccess, platformAdmin } from "../../core/auth.js";
import type { ScopedAccessOptions } from "../../core/access-policy.js";
import { param } from "../../core/security.js";
import {
  PlatformAdminService,
  type PlatformAdminOptions,
} from "./platform-admin.service.js";

export function platformAdminRoutes(
  db: PrismaClient,
  auth: RequestHandler,
  limit: RequestHandler,
  options: PlatformAdminOptions & { accessOptions?: ScopedAccessOptions } = {},
) {
  const router = Router();
  const service = new PlatformAdminService(db, options);
  const admin = [auth, platformAdmin, limit];
  router.get("/platform-info", auth, limit, async (_req, res) =>
    res.json(await service.platformInfo()),
  );
  router.get("/admin/summary", ...admin, async (req, res) =>
    res.json(await service.summary(req.query)),
  );
  router.get("/admin/organization-directory", ...admin, async (req, res) =>
    res.json(await service.organizations(req.query)),
  );
  router.get("/admin/accounts", ...admin, async (req, res) =>
    res.json(await service.accounts(req.query)),
  );
  router.get("/admin/accounts/:accountId", ...admin, async (req, res) =>
    res.json(await service.account(param(req, "accountId"))),
  );
  router.get("/admin/events", ...admin, async (req, res) =>
    res.json(await service.events(req.query)),
  );
  router.get("/admin/audit", ...admin, async (req, res) =>
    res.json(await service.audit(req.query)),
  );
  router.get("/admin/requests", ...admin, async (req, res) =>
    res.json(await service.requests(req.query)),
  );
  router.get("/admin/settings", ...admin, async (_req, res) =>
    res.json(await service.settings()),
  );
  router.patch("/admin/settings", ...admin, async (req, res) =>
    res.json(await service.saveSettings(account(req).id, req.body)),
  );
  router.get("/admin/diagnostics", ...admin, async (_req, res) =>
    res.json(await service.diagnostics()),
  );
  router.get("/admin/event-type-templates", ...admin, async (req, res) =>
    res.json(await service.eventTypes(req.query)),
  );
  router.post("/admin/event-type-templates", ...admin, async (req, res) =>
    res
      .status(201)
      .json(await service.saveEventType(account(req).id, req.body)),
  );
  router.patch(
    "/admin/event-type-templates/:templateId",
    ...admin,
    async (req, res) =>
      res.json(
        await service.saveEventType(
          account(req).id,
          req.body,
          param(req, "templateId"),
        ),
      ),
  );
  router.get("/admin/message-templates", ...admin, async (req, res) =>
    res.json(await service.messageTemplates(req.query)),
  );
  router.post("/admin/message-templates", ...admin, async (req, res) =>
    res.status(201).json(await service.saveMessage(account(req).id, req.body)),
  );
  router.patch(
    "/admin/message-templates/:templateId",
    ...admin,
    async (req, res) =>
      res.json(
        await service.saveMessage(
          account(req).id,
          req.body,
          param(req, "templateId"),
        ),
      ),
  );
  const manager = organizationAccess(
    db,
    ["ORGANIZER"],
    true,
    "organization.manage",
    options.accessOptions,
  );
  router.get(
    "/organizations/:organizationId/platform-templates",
    auth,
    manager,
    limit,
    async (_req, res) => res.json(await service.organizationTemplates()),
  );
  router.post(
    "/organizations/:organizationId/platform-event-types/:templateId/copy",
    auth,
    manager,
    limit,
    async (req, res) =>
      res.json(
        await service.copyEventType(
          account(req).id,
          param(req, "organizationId"),
          param(req, "templateId"),
        ),
      ),
  );
  return router;
}
