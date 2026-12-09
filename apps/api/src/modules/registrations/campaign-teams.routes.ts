import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { account, organizationAccess } from "../../core/auth.js";
import type { ScopedAccessOptions } from "../../core/access-policy.js";
import { param } from "../../core/security.js";
import { CampaignTeamsService } from "./campaign-teams.service.js";

export function campaignTeamsRoutes(
  db: PrismaClient,
  auth: RequestHandler,
  limit: RequestHandler,
  volunteersOnly: boolean,
  accessOptions?: ScopedAccessOptions,
) {
  const router = Router();
  const service = new CampaignTeamsService(db, volunteersOnly);
  const read = organizationAccess(
    db,
    ["ORGANIZER", "SECRETARY"],
    false,
    "registration.read",
    accessOptions,
  );
  const write = organizationAccess(
    db,
    ["ORGANIZER"],
    false,
    "team.manage",
    accessOptions,
  );
  const base = "/organizations/:organizationId/campaigns/:campaignId/teams";
  router.get(base, auth, read, async (req, res) =>
    res.json(
      await service.list(
        param(req, "organizationId"),
        param(req, "campaignId"),
        req.authorization,
      ),
    ),
  );
  router.post(base, auth, write, limit, async (req, res) =>
    res
      .status(201)
      .json(
        await service.create(
          param(req, "organizationId"),
          param(req, "campaignId"),
          account(req).id,
          req.body,
          req.authorization,
        ),
      ),
  );
  router.put(`${base}/:teamId`, auth, write, limit, async (req, res) =>
    res.json(
      await service.capacity(
        param(req, "organizationId"),
        param(req, "campaignId"),
        param(req, "teamId"),
        account(req).id,
        req.body,
        req.authorization,
      ),
    ),
  );
  router.delete(`${base}/:teamId`, auth, write, limit, async (req, res) =>
    res.json(
      await service.remove(
        param(req, "organizationId"),
        param(req, "campaignId"),
        param(req, "teamId"),
        account(req).id,
        req.authorization,
      ),
    ),
  );
  return router;
}
