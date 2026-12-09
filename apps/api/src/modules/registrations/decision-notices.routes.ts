import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { account, organizationAccess } from "../../core/auth.js";
import type { ScopedAccessOptions } from "../../core/access-policy.js";
import { param } from "../../core/security.js";
import type { DecisionNoticesService } from "./decision-notices.service.js";
import { EventMessagesService } from "./event-messages.service.js";

const credential = z
  .object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
  .strict();
const responseCredential = credential.extend({
  resposta: z.enum(["VOU", "NAO_IREI"]).optional(),
});
const spiritualityCredential = credential.extend({ response: z.boolean() });
export function decisionNoticesRoutes(
  service: DecisionNoticesService,
  db: PrismaClient,
  auth: RequestHandler,
  limit: RequestHandler,
  accessOptions?: ScopedAccessOptions,
) {
  const routes = Router(),
    organizer = organizationAccess(
      db,
      ["ORGANIZER"],
      false,
      "message.manage",
      accessOptions,
    );
  const noticeAccess = organizationAccess(
    db,
    ["ORGANIZER"],
    false,
    "notice.manage",
    accessOptions,
  );
  const messages = new EventMessagesService(db);
  const messagePath =
    "/organizations/:organizationId/events/:eventId/accept-message";
  routes.get(messagePath, auth, organizer, async (req, res) =>
    res.json(
      await messages.page(param(req, "organizationId"), param(req, "eventId")),
    ),
  );
  routes.put(messagePath, auth, organizer, limit, async (req, res) =>
    res.json(
      await messages.save(
        param(req, "organizationId"),
        param(req, "eventId"),
        account(req).id,
        req.body,
        req.authorization,
      ),
    ),
  );
  const campaignMessagePath =
    "/organizations/:organizationId/campaigns/:campaignId/accept-message";
  routes.get(campaignMessagePath, auth, organizer, async (req, res) =>
    res.json(
      await messages.campaignPage(
        param(req, "organizationId"),
        param(req, "campaignId"),
      ),
    ),
  );
  routes.put(campaignMessagePath, auth, organizer, limit, async (req, res) =>
    res.json(
      await messages.saveCampaign(
        param(req, "organizationId"),
        param(req, "campaignId"),
        account(req).id,
        req.body,
        req.authorization,
      ),
    ),
  );
  const base =
    "/organizations/:organizationId/registrations/:registrationId/decision-notice";
  routes.get(base, auth, noticeAccess, async (req, res) =>
    res.json(
      await service.state(
        param(req, "organizationId"),
        param(req, "registrationId"),
        req.authorization,
      ),
    ),
  );
  routes.post(`${base}/email`, auth, noticeAccess, limit, async (req, res) =>
    res.json(
      await service.sendEmail(
        param(req, "organizationId"),
        param(req, "registrationId"),
        req.authorization,
      ),
    ),
  );
  routes.post(
    `${base}/whatsapp-sent`,
    auth,
    noticeAccess,
    limit,
    async (req, res) =>
      res.json(
        await service.whatsappSent(
          param(req, "organizationId"),
          param(req, "registrationId"),
          account(req).id,
          req.authorization,
        ),
      ),
  );
  routes.post(`${base}/renew`, auth, noticeAccess, limit, async (req, res) =>
    res.json(
      await service.renew(
        param(req, "organizationId"),
        param(req, "registrationId"),
        account(req).id,
        req.authorization,
      ),
    ),
  );
  routes.post(
    "/public/decision-responses/:noticeId/view",
    limit,
    async (req, res) =>
      res.json(
        await service.view(
          param(req, "noticeId"),
          credential.parse(req.body).token,
        ),
      ),
  );
  routes.post("/public/decision-responses/:noticeId", limit, async (req, res) =>
    res.json(
      await service.confirm(
        param(req, "noticeId"),
        responseCredential.parse(req.body).token,
        responseCredential.parse(req.body).resposta,
      ),
    ),
  );
  routes.post(
    "/public/decision-responses/:noticeId/spirituality",
    limit,
    async (req, res) => {
      const data = spiritualityCredential.parse(req.body);
      res.json(
        await service.respondSpirituality(
          param(req, "noticeId"),
          data.token,
          data.response,
        ),
      );
    },
  );
  return routes;
}
