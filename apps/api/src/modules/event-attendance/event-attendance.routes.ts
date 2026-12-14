import { Router, type Request, type RequestHandler } from "express";
import { account, platformAdmin } from "../../core/auth.js";
import { param } from "../../core/security.js";
import type { EventAttendanceService } from "./event-attendance.service.js";

function target(req: Request) {
  return {
    organizationId: param(req, "organizationId"),
    eventId: param(req, "eventId"),
  };
}

export function eventAttendanceRoutes(
  service: EventAttendanceService,
  auth: RequestHandler,
  limit: RequestHandler,
) {
  const router = Router();
  const base = "/organizations/:organizationId/events/:eventId/attendance";
  const admin = [limit, auth, platformAdmin];

  router.get(base, ...admin, async (req, res) => {
    res.json(await service.list(target(req), req.query));
  });
  router.put(
    `${base}/:registrationId/days/:date`,
    ...admin,
    async (req, res) => {
      res.json(
        await service.mark(
          target(req),
          account(req).id,
          param(req, "registrationId"),
          req.params.date,
          req.body,
        ),
      );
    },
  );
  router.put(`${base}/:registrationId/review`, ...admin, async (req, res) => {
    res.json(
      await service.review(
        target(req),
        account(req).id,
        param(req, "registrationId"),
        req.body,
      ),
    );
  });
  router.post(`${base}/release`, ...admin, async (req, res) => {
    res.json(await service.release(target(req), account(req).id, req.body));
  });
  router.get("/me/event-medals", limit, auth, async (req, res) => {
    const viewer = account(req);
    res.json(await service.medals(viewer.id, viewer.platformAdmin));
  });

  return router;
}
