import {
  Prisma,
  type PlatformAchievement,
  type PrismaClient,
} from "@prisma/client";
import { Router, type RequestHandler } from "express";
import { account, platformAdmin } from "../../core/auth.js";
import { parseMultipartBody } from "../../core/http-input.js";
import { param } from "../../core/security.js";
import type { PrivateStorage } from "../../core/supabase.js";
import {
  attendanceDates,
  attendanceEligibility,
  dayInBrazil,
  eventAttendanceReady,
} from "../event-attendance/event-attendance.service.js";
import { medalImageUpload } from "../event-medals/event-medals.routes.js";
import {
  achievementDate,
  achievementImages,
  listPlatformAchievementDefinitions,
  platformAchievementsReady,
  savePlatformAchievementDefinition,
} from "./platform-achievement-definitions.js";

const pioneerStart = "2026-01-01";
const pioneerEnd = "2026-12-31";

async function participationTotals(
  db: PrismaClient,
  viewerId: string,
  now: Date,
) {
  if (!(await eventAttendanceReady(db))) {
    return { volunteerEvents: 0, camperEvents: 0 };
  }

  const lastValidDay = new Date(`${dayInBrazil.format(now)}T00:00:00Z`);
  const records = await db.$transaction(
    (tx) =>
      tx.attendanceRecord.findMany({
        where: {
          review: "APPROVED",
          reviewedAt: { not: null },
          registration: { accountId: viewerId },
          edition: {
            mode: "LIVE",
            event: {
              endsAt: { lt: lastValidDay },
              status: { in: ["PUBLISHED", "COMPLETED"] },
            },
          },
        },
        select: {
          edition: {
            select: {
              event: {
                select: {
                  id: true,
                  organizationId: true,
                  startsAt: true,
                  endsAt: true,
                },
              },
            },
          },
          registration: {
            select: {
              campaign: { select: { eventId: true, kind: true } },
              person: { select: { organizationId: true } },
            },
          },
          days: {
            select: {
              date: true,
              arrival: true,
              participation: true,
              absent: true,
            },
          },
        },
      }),
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
  const events = { VOLUNTEER: new Set<string>(), CAMPER: new Set<string>() };
  for (const {
    edition: { event },
    registration: { campaign, person },
    days,
  } of records) {
    if (
      campaign.eventId !== event.id ||
      person.organizationId !== event.organizationId
    )
      continue;
    const dates = attendanceDates(event.startsAt, event.endsAt);
    if (attendanceEligibility(campaign.kind, days, dates) === "ELIGIBLE") {
      events[campaign.kind].add(event.id);
    }
  }
  return {
    volunteerEvents: events.VOLUNTEER.size,
    camperEvents: events.CAMPER.size,
  };
}

async function readPlatformAchievements(
  db: PrismaClient,
  storage: PrivateStorage,
  viewer: { id: string; createdAt: Date },
  identityCreatedAt: string | undefined,
  now: Date,
) {
  const identityCreated = identityCreatedAt
    ? Date.parse(identityCreatedAt)
    : NaN;
  const createdAt = Number.isFinite(identityCreated)
    ? identityCreated
    : viewer.createdAt?.getTime();
  const creationDay = Number.isFinite(createdAt)
    ? dayInBrazil.format(createdAt)
    : null;
  const [{ volunteerEvents, camperEvents }, definitions] = await Promise.all([
    participationTotals(db, viewer.id, now),
    platformAchievementsReady(db).then((ready) =>
      ready
        ? db.platformAchievement.findMany({
            where: { active: true },
            orderBy: [{ createdAt: "asc" }, { title: "asc" }],
          })
        : null,
    ),
  ]);
  const previousData = {
    pioneer: Boolean(
      creationDay && creationDay >= pioneerStart && creationDay <= pioneerEnd,
    ),
    volunteerEvents,
    camperEvents,
  };
  if (!definitions) return previousData;

  const progress = definitions.flatMap<{
    definition: PlatformAchievement;
    count: number | null;
    earned: boolean;
  }>((definition) => {
    const { kind, startsOn, endsOn, milestones } = definition;
    if (kind === "ACCOUNT_CREATED") {
      const start = achievementDate(startsOn);
      const end = achievementDate(endsOn);
      return creationDay &&
        (!start || creationDay >= start) &&
        (!end || creationDay <= end)
        ? [{ definition, count: null, earned: true }]
        : [];
    }
    const count = kind === "VOLUNTEER_EVENTS" ? volunteerEvents : camperEvents;
    return [
      { definition, count, earned: milestones.some((goal) => count >= goal) },
    ];
  });
  const images = await achievementImages(
    storage,
    progress.map(({ definition }) => definition),
  );
  return {
    ...previousData,
    items: progress.map(({ definition, count, earned }) => {
      const { id, key, title, description, kind, milestones, storageKey } =
        definition;
      return {
        id,
        key,
        title,
        description,
        kind,
        milestones,
        count,
        earned,
        imageUrl: storageKey ? (images.get(storageKey) ?? null) : null,
      };
    }),
  };
}

export function platformAchievementsRoutes(
  db: PrismaClient,
  storage: PrivateStorage,
  auth: RequestHandler,
  limit: RequestHandler,
  clock: () => Date = () => new Date(),
) {
  const router = Router();
  router.get("/me/platform-achievements", limit, auth, async (req, res) => {
    res.json(
      await readPlatformAchievements(
        db,
        storage,
        account(req),
        req.identityCreatedAt,
        clock(),
      ),
    );
  });
  const adminPath = "/admin/platform-achievements";
  const admin = [limit, auth, platformAdmin];
  const upload = medalImageUpload("image", 1);
  router.get(adminPath, ...admin, async (_req, res) => {
    res.json(await listPlatformAchievementDefinitions(db, storage));
  });
  router.post(adminPath, ...admin, upload, async (req, res) => {
    res
      .status(201)
      .json(
        await savePlatformAchievementDefinition(
          db,
          storage,
          parseMultipartBody(req, "Os dados da medalha não puderam ser lidos."),
          (req.files as Express.Multer.File[] | undefined)?.[0],
        ),
      );
  });
  router.put(
    `${adminPath}/:achievementId`,
    ...admin,
    upload,
    async (req, res) => {
      res.json(
        await savePlatformAchievementDefinition(
          db,
          storage,
          parseMultipartBody(req, "Os dados da medalha não puderam ser lidos."),
          (req.files as Express.Multer.File[] | undefined)?.[0],
          param(req, "achievementId"),
        ),
      );
    },
  );
  return router;
}
