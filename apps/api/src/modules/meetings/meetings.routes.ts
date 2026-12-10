import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { account } from "../../core/auth.js";
import { param } from "../../core/security.js";
import type { ScopedAccessOptions } from "../../core/access-policy.js";
import { MeetingsService } from "./meetings.service.js";
import { meetingDetailQuery } from "./meetings.validation.js";

export function meetingsRoutes(
  db: PrismaClient,
  auth: RequestHandler,
  limit: RequestHandler,
  accessOptions: ScopedAccessOptions,
  enabled: boolean,
) {
  const router = Router();
  const service = new MeetingsService(db, accessOptions, enabled);
  const event = "/organizations/:organizationId/events/:eventId";
  const base = `${event}/meetings`;
  const args = (req: Parameters<RequestHandler>[0]) =>
    [
      account(req).id,
      param(req, "organizationId"),
      param(req, "eventId"),
    ] as const;
  const detailMode = (req: Parameters<RequestHandler>[0]) =>
    meetingDetailQuery.parse(req.query).attendance;
  router.get(`${event}/meeting-options`, auth, async (req, res) =>
    res.json(await service.options(...args(req))),
  );
  router.get(`${event}/meeting-options/candidates`, auth, async (req, res) =>
    res.json(await service.candidateOptions(...args(req), req.query)),
  );
  router.get(base, auth, async (req, res) =>
    res.json(await service.list(...args(req), req.query)),
  );
  router.post(base, auth, limit, async (req, res) =>
    res
      .status(201)
      .json(await service.create(...args(req), req.body, detailMode(req))),
  );
  router.get(`${base}/:meetingId`, auth, async (req, res) =>
    res.json(
      await service.get(...args(req), param(req, "meetingId"), detailMode(req)),
    ),
  );
  router.get(`${base}/:meetingId/attendees`, auth, async (req, res) =>
    res.json(
      await service.attendance(
        ...args(req),
        param(req, "meetingId"),
        req.query,
      ),
    ),
  );
  router.patch(`${base}/:meetingId`, auth, limit, async (req, res) =>
    res.json(
      await service.update(
        ...args(req),
        param(req, "meetingId"),
        req.body,
        detailMode(req),
      ),
    ),
  );
  router.patch(
    `${base}/:meetingId/attendees/:attendeeId`,
    auth,
    limit,
    async (req, res) =>
      res.json(
        await service.updateAttendee(
          ...args(req),
          param(req, "meetingId"),
          param(req, "attendeeId"),
          req.body,
          detailMode(req),
        ),
      ),
  );
  router.post(`${base}/:meetingId/lifecycle`, auth, limit, async (req, res) =>
    res.json(
      await service.lifecycle(
        ...args(req),
        param(req, "meetingId"),
        req.body,
        detailMode(req),
      ),
    ),
  );
  router.post(
    `${base}/:meetingId/roster-preview`,
    auth,
    limit,
    async (req, res) =>
      res.json(
        await service.rosterPreview(
          ...args(req),
          param(req, "meetingId"),
          req.body,
        ),
      ),
  );
  router.post(`${base}/:meetingId/roster`, auth, limit, async (req, res) =>
    res.json(
      await service.roster(
        ...args(req),
        param(req, "meetingId"),
        req.body,
        detailMode(req),
      ),
    ),
  );
  return router;
}
