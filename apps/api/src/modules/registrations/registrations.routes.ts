import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { account, organizationAccess } from "../../core/auth.js";
import type { ScopedAccessOptions } from "../../core/access-policy.js";
import { param } from "../../core/security.js";
import type { RegistrationsController } from "./registrations.controller.js";
import { RegistrationCorrectionsService } from "./registration-corrections.service.js";
import { RegistrationCorrectionFeed } from "./registration-correction-feed.js";
import { campaignTeamsRoutes } from "./campaign-teams.routes.js";
import {
  listRegistrationEmailDepartments,
  listRegistrationsWithoutEmail,
} from "./registrations-without-email.js";
export function registrationsRoutes(
  c: RegistrationsController,
  db: PrismaClient,
  auth: RequestHandler,
  limit: RequestHandler,
  restrictedDecisionPermissions = false,
  volunteersOnly = restrictedDecisionPermissions,
  accessOptions?: ScopedAccessOptions,
) {
  const r = Router();
  r.post("/public/campaigns/:campaignId/drafts", limit, c.create);
  r.get("/public/drafts/:draftId", c.draft);
  r.put("/public/drafts/:draftId", limit, c.save);
  r.post("/public/drafts/:draftId/submit", limit, c.submit);
  const read = organizationAccess(
    db,
    ["ORGANIZER", "SECRETARY"],
    false,
    "registration.read",
    accessOptions,
  );
  const write = organizationAccess(
    db,
    restrictedDecisionPermissions ? ["ORGANIZER"] : ["ORGANIZER", "SECRETARY"],
    false,
    "registration.decide",
    accessOptions,
  );
  const correct = organizationAccess(
    db,
    ["ORGANIZER"],
    false,
    "registration.correct",
    accessOptions,
  );
  const correctContactEmail = organizationAccess(
    db,
    ["ORGANIZER"],
    true,
    "registration.contactEmail.edit",
    accessOptions,
  );
  const readCorrections = organizationAccess(
    db,
    ["ORGANIZER"],
    true,
    "registration.correctionHistory.read",
    accessOptions,
  );
  const teams = organizationAccess(
    db,
    ["ORGANIZER"],
    false,
    "team.manage",
    accessOptions,
  );
  const assign = organizationAccess(
    db,
    ["ORGANIZER"],
    false,
    "registration.assign",
    accessOptions,
  );
  const organizer = organizationAccess(
    db,
    ["ORGANIZER"],
    false,
    "organization.manage",
    accessOptions,
  );
  const renameOrganizer = organizationAccess(
    db,
    ["ORGANIZER"],
    true,
    "organization.manage",
    accessOptions,
  );
  const corrections = new RegistrationCorrectionsService(db, volunteersOnly);
  const correctionFeed = new RegistrationCorrectionFeed(db, volunteersOnly);
  r.use(campaignTeamsRoutes(db, auth, limit, volunteersOnly, accessOptions));
  const withoutEmailPath =
    "/organizations/:organizationId/campaigns/:campaignId/registrations-without-email";
  r.get(withoutEmailPath, auth, correctContactEmail, async (req, res) => {
    res.json(
      await listRegistrationsWithoutEmail(
        db,
        param(req, "organizationId"),
        param(req, "campaignId"),
        req.query,
        req.authorization,
      ),
    );
  });
  r.get(
    `${withoutEmailPath}/departments`,
    auth,
    correctContactEmail,
    async (req, res) => {
      res.json(
        await listRegistrationEmailDepartments(
          db,
          param(req, "organizationId"),
          param(req, "campaignId"),
          req.authorization,
        ),
      );
    },
  );
  r.get(
    "/organizations/:organizationId/events/:eventId/registration-summary",
    auth,
    read,
    c.summary,
  );
  const correctionHistory =
    "/organizations/:organizationId/events/:eventId/registration-corrections";
  r.get(correctionHistory, auth, readCorrections, async (req, res) => {
    res.json(
      await correctionFeed.list(
        param(req, "organizationId"),
        param(req, "eventId"),
        req.query,
      ),
    );
  });
  r.get(
    `${correctionHistory}/actors`,
    auth,
    readCorrections,
    async (req, res) => {
      res.json(
        await correctionFeed.actors(
          param(req, "organizationId"),
          param(req, "eventId"),
          req.query,
        ),
      );
    },
  );
  r.get(
    `${correctionHistory}/:auditId`,
    auth,
    readCorrections,
    async (req, res) => {
      res.json(
        await correctionFeed.detail(
          param(req, "organizationId"),
          param(req, "eventId"),
          param(req, "auditId"),
          req.query,
        ),
      );
    },
  );
  r.patch(
    "/organizations/:organizationId/registrations/:registrationId/contact-email",
    auth,
    correctContactEmail,
    limit,
    async (req, res) =>
      res.json(
        await corrections.correctContactEmail(
          param(req, "organizationId"),
          param(req, "registrationId"),
          account(req).id,
          req.body,
          req.authorization,
        ),
      ),
  );
  r.patch(
    "/organizations/:organizationId/registrations/:registrationId/corrections",
    auth,
    correct,
    limit,
    async (req, res) =>
      res.json(
        await corrections.correct(
          param(req, "organizationId"),
          param(req, "registrationId"),
          account(req).id,
          req.body,
          false,
          req.authorization,
        ),
      ),
  );
  r.get("/organizations/:organizationId/registrations", auth, read, c.list);
  r.get(
    "/organizations/:organizationId/registrations/:registrationId",
    auth,
    read,
    c.detail,
  );
  r.patch(
    "/organizations/:organizationId/registrations/:registrationId/status",
    auth,
    write,
    c.status,
  );
  r.post(
    "/organizations/:organizationId/events/:eventId/teams",
    auth,
    teams,
    c.team,
  );
  r.put(
    "/organizations/:organizationId/events/:eventId/teams/:teamId",
    auth,
    teams,
    c.departmentCapacity,
  );
  r.patch(
    "/organizations/:organizationId/events/:eventId/teams/:teamId",
    auth,
    renameOrganizer,
    limit,
    c.renameDepartment,
  );
  r.delete(
    "/organizations/:organizationId/events/:eventId/teams/:teamId",
    auth,
    teams,
    limit,
    c.deleteDepartment,
  );
  r.put(
    "/organizations/:organizationId/registrations/:registrationId/team",
    auth,
    assign,
    c.assign,
  );
  r.post(
    "/organizations/:organizationId/registrations/:registrationId/link",
    auth,
    organizer,
    c.manualLink,
  );
  r.get(
    "/organizations/:organizationId/events/:eventId/health",
    auth,
    organizationAccess(
      db,
      ["HEALTH", "ORGANIZER", "SECRETARY"],
      false,
      "health.read",
      accessOptions,
    ),
    c.healthList,
  );
  r.get(
    "/organizations/:organizationId/registrations/:registrationId/health",
    auth,
    organizationAccess(
      db,
      ["HEALTH", "ORGANIZER", "SECRETARY"],
      false,
      "health.read",
      accessOptions,
    ),
    c.health,
  );
  return r;
}
