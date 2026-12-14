import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { account, platformAdmin } from "../../core/auth.js";
import { id } from "../../core/security.js";
import {
  PlatformAccountSecurityService,
  type PlatformAccountSecurityProvider,
} from "./platform-account-security.service.js";

export function platformAccountSecurityRoutes(
  db: PrismaClient,
  auth: RequestHandler,
  limit: RequestHandler,
  provider?: PlatformAccountSecurityProvider,
) {
  const router = Router();
  const service = new PlatformAccountSecurityService(db, provider);
  router.patch(
    "/admin/accounts/:accountId/security",
    auth,
    platformAdmin,
    limit,
    async (req, res) => {
      const response = await service.change(
        account(req).id,
        id.parse(req.params.accountId),
        req.body,
      );
      res.status(response.authSyncPending ? 202 : 200).json(response);
    },
  );
  return router;
}
