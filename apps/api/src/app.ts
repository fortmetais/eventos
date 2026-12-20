import express from "express";
import helmet from "helmet";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import type { PrismaClient } from "@prisma/client";
import { config } from "./config.js";
import { database } from "./core/database.js";
import { account, authentication, type IdentityResolver } from "./core/auth.js";
import { assert, errorHandler } from "./core/errors.js";
import { email, id, invitationTokenSchema } from "./core/security.js";
import { z } from "zod";
import {
  createPasswordAccount,
  type PasswordAccountCreator,
} from "./core/password-account.js";
import {
  updateFirstPassword,
  type FirstPasswordUpdater,
} from "./core/first-password.js";
import {
  privateStorage,
  resolveSupabaseIdentity,
  type PrivateStorage,
} from "./core/supabase.js";
import { mailer, type InvitationMailer } from "./core/mail.js";
import { OrganizationsRepository } from "./modules/organizations/organizations.repository.js";
import { OrganizationsService } from "./modules/organizations/organizations.service.js";
import { OrganizationsController } from "./modules/organizations/organizations.controller.js";
import { organizationsRoutes } from "./modules/organizations/organizations.routes.js";
import { organizationFunctionsRoutes } from "./modules/organizations/organization-functions.routes.js";
import { EventsRepository } from "./modules/events/events.repository.js";
import { EventsService } from "./modules/events/events.service.js";
import { EventsController } from "./modules/events/events.controller.js";
import { eventsRoutes } from "./modules/events/events.routes.js";
import { RegistrationsRepository } from "./modules/registrations/registrations.repository.js";
import { RegistrationsService } from "./modules/registrations/registrations.service.js";
import { RegistrationsController } from "./modules/registrations/registrations.controller.js";
import { registrationsRoutes } from "./modules/registrations/registrations.routes.js";
import { paymentReceiptRoutes } from "./modules/registrations/payment-receipts.routes.js";
import type { PaymentReceiptStorage } from "./modules/registrations/payment-receipt-storage.js";
import { MediaRepository } from "./modules/media/media.repository.js";
import { MediaService } from "./modules/media/media.service.js";
import { MediaController } from "./modules/media/media.controller.js";
import { mediaRoutes } from "./modules/media/media.routes.js";
import { ProfilesRepository } from "./modules/profiles/profiles.repository.js";
import { ProfilesService } from "./modules/profiles/profiles.service.js";
import { ProfilesController } from "./modules/profiles/profiles.controller.js";
import { profilesRoutes } from "./modules/profiles/profiles.routes.js";
import { openapi } from "./openapi.js";
import { artworkStorage, type ArtworkStorage } from "./core/artwork-storage.js";
import { EventSetupsRepository } from "./modules/events/event-setups.repository.js";
import { EventSetupsService } from "./modules/events/event-setups.service.js";
import { EventSetupsController } from "./modules/events/event-setups.controller.js";
import { eventSetupsRoutes } from "./modules/events/event-setups.routes.js";
import { RegistrationStage } from "./core/registration-stage.js";
import { DepartmentsRepository } from "./modules/events/departments.repository.js";
import {
  decisionEmailSender,
  registrationSignupMailer,
  smtpMailConfigured,
  type DecisionEmailSender,
  type RegistrationSignupMailer,
} from "./core/decision-mail.js";
import { DecisionNoticesService } from "./modules/registrations/decision-notices.service.js";
import { decisionNoticesRoutes } from "./modules/registrations/decision-notices.routes.js";
import { GuardianService } from "./modules/registrations/guardian.service.js";
import { guardianRoutes } from "./modules/registrations/guardian.routes.js";
import { ParticipantImportsService } from "./modules/participant-imports/participant-imports.service.js";
import { participantImportsRoutes } from "./modules/participant-imports/participant-imports.routes.js";
import { siteVisitsRoutes } from "./modules/site-visits/site-visits.routes.js";
import {
  temporaryAccessAuth,
  type TemporaryAccessAuth,
} from "./modules/organizations/temporary-access-auth.js";
import { TemporaryAccessService } from "./modules/organizations/temporary-access.service.js";
import { temporaryAccessRoutes } from "./modules/organizations/temporary-access.routes.js";
import { requireResolvedTemporaryAccess } from "./core/temporary-access-operations.js";
import { accessManagementRoutes } from "./modules/access-management/access-management.routes.js";
import { AccessManagementService } from "./modules/access-management/access-management.service.js";
import {
  authorizationSummary,
  resolveOrganizationAuthorization,
  scopedAccessReady,
  type ScopedAccessOptions,
} from "./core/access-policy.js";
import { organizationThumbnail } from "./core/image-thumbnails.js";
import { organizationSlugs } from "./core/organization-addresses.js";
import { meetingsRoutes } from "./modules/meetings/meetings.routes.js";
import { MeetingsService } from "./modules/meetings/meetings.service.js";
import { RegistrationInvitationsService } from "./modules/registrations/registration-invitations.service.js";
import { registrationInvitationsRoutes } from "./modules/registrations/registration-invitations.routes.js";
import { RegistrationAccountInvitationsService } from "./modules/registrations/registration-account-invitations.service.js";
import { registrationAccountInvitationsRoutes } from "./modules/registrations/registration-account-invitations.routes.js";
import { EventAttendanceService } from "./modules/event-attendance/event-attendance.service.js";
import { eventAttendanceRoutes } from "./modules/event-attendance/event-attendance.routes.js";
import { EventMedalsService } from "./modules/event-medals/event-medals.service.js";
import { eventMedalsRoutes } from "./modules/event-medals/event-medals.routes.js";
import { platformAchievementsRoutes } from "./modules/platform-achievements/platform-achievements.routes.js";

import { platformAdminRoutes } from './modules/platform-admin/platform-admin.routes.js';
import { platformAccountSecurityRoutes } from './modules/platform-admin/platform-account-security.routes.js';
import type { PlatformAccountSecurityProvider } from './modules/platform-admin/platform-account-security.service.js';

export function createApp(
  dependencies: {
    db?: PrismaClient;
    platformSecurityProvider?: PlatformAccountSecurityProvider;
    platformAdminLocalMode?: boolean;
    resolveIdentity?: IdentityResolver;
    storage?: PrivateStorage;
    receiptStorage?: PaymentReceiptStorage;
    mail?: InvitationMailer;
    rateLimits?: boolean;
    eventsEnabled?: boolean;
    eventManagementEnabled?: boolean;
    siteVisitTrackingEnabled?: boolean;
    artworkStorage?: ArtworkStorage;
    volunteerRegistrationsEnabled?: boolean;
    camperRegistrationsEnabled?: boolean;
    registrationPrefillEnabled?: boolean;
    decisionEmail?: DecisionEmailSender;
    registrationSignupMailer?: RegistrationSignupMailer;
    decisionLinkSecret?: string;
    invitationLinkSecret?: string;
    decisionNotificationsEnabled?: boolean;
    firstPasswordUpdater?: FirstPasswordUpdater;
    passwordAccountCreator?: PasswordAccountCreator;
    temporaryAccessAuth?: TemporaryAccessAuth;
    scopedAccessEnabled?: boolean;
    meetingsEnabled?: boolean;
    eventAttendance?: ConstructorParameters<typeof EventAttendanceService>[1];
    platformAchievementsNow?: () => Date;
    accessAccountVerifier?: (
      accountId: string,
      expectedEmail?: string,
    ) => Promise<boolean>;
  } = {},
) {
  const db = dependencies.db ?? database;
  const eventsEnabled = dependencies.eventsEnabled ?? config.EVENTS_ENABLED;
  const accessOptions: ScopedAccessOptions = {
    enabled: dependencies.scopedAccessEnabled ?? config.SCOPED_ACCESS_ENABLED,
    restrictedDecisions: !eventsEnabled,
  };
  const accessManagement = new AccessManagementService(db, {
    enabled: accessOptions.enabled,
    restrictedDecisions: accessOptions.restrictedDecisions,
    verifyAccount: dependencies.accessAccountVerifier,
  });
  const meetingsEnabled =
    dependencies.meetingsEnabled ?? config.MEETINGS_ENABLED;
  const meetings = new MeetingsService(db, accessOptions, meetingsEnabled);
  const eventAttendance = new EventAttendanceService(db, {
    ...dependencies.eventAttendance,
    live: dependencies.eventAttendance?.live ?? config.EVENT_ATTENDANCE_LIVE,
    storage: dependencies.storage ?? privateStorage,
  });
  const eventManagementEnabled =
    dependencies.eventManagementEnabled ?? config.EVENT_MANAGEMENT_ENABLED;
  const setupsRepo = new EventSetupsRepository(db);
  const volunteerRegistrationsEnabled =
    dependencies.volunteerRegistrationsEnabled ??
    config.VOLUNTEER_REGISTRATIONS_ENABLED;
  const registrationStage = new RegistrationStage(db);
  const camperRegistrationsEnabled =
    dependencies.camperRegistrationsEnabled ??
    config.CAMPER_REGISTRATIONS_ENABLED;
  const volunteersOnly = !eventsEnabled && !camperRegistrationsEnabled;
  const participantImports = new ParticipantImportsService(
    db,
    new RegistrationsService(new RegistrationsRepository(db), volunteersOnly),
    dependencies.registrationPrefillEnabled ??
      config.REGISTRATION_PREFILL_ENABLED,
  );
  const guardians = new GuardianService(
    db,
    dependencies.decisionEmail ?? decisionEmailSender,
    dependencies.decisionLinkSecret ?? config.REGISTRATION_LINK_SECRET,
    config.WEB_URL,
  );
  const notices = new DecisionNoticesService(
    db,
    dependencies.decisionEmail ?? decisionEmailSender,
    (dependencies.decisionNotificationsEnabled ?? config.NODE_ENV !== "test")
      ? (dependencies.decisionLinkSecret ?? config.REGISTRATION_LINK_SECRET)
      : undefined,
    config.WEB_URL,
    guardians,
  );
  const app = express();
  const registrationInvitations = new RegistrationInvitationsService(
    db,
    dependencies.decisionLinkSecret ?? config.REGISTRATION_LINK_SECRET,
    config.WEB_URL,
    volunteersOnly,
    guardians,
  );
  const organizations = new OrganizationsService(
    new OrganizationsRepository(
      db,
      async () =>
        eventsEnabled || (eventManagementEnabled && (await setupsRepo.ready())),
    ),
    dependencies.mail ?? mailer,
    dependencies.artworkStorage ?? artworkStorage,
    dependencies.invitationLinkSecret ?? config.REGISTRATION_LINK_SECRET,
    accessOptions.enabled,
  );
  app.disable("x-powered-by");
  app.set("trust proxy", config.TRUST_PROXY);
  app.use(helmet());
  app.use(
    cors({
      origin: config.WEB_URL,
      allowedHeaders: ["Authorization", "Content-Type", "X-Draft-Token"],
    }),
  );
  app.use(express.json({ limit: "150kb" }));
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  const auth = authentication(
    db,
    dependencies.resolveIdentity ?? resolveSupabaseIdentity,
  );
  const limit =
    dependencies.rateLimits === false
      ? (
          _req: express.Request,
          _res: express.Response,
          next: express.NextFunction,
        ) => next()
      : rateLimit({
          windowMs: 60000,
          limit: 120,
          standardHeaders: "draft-8",
          legacyHeaders: false,
          message: {
            error: {
              code: "RATE_LIMIT",
              message: "Aguarde um minuto e tente novamente.",
            },
          },
        });
  const anonymousLimit =
    dependencies.rateLimits === false
      ? limit
      : rateLimit({
          windowMs: 3600000,
          limit: 15,
          standardHeaders: "draft-8",
          legacyHeaders: false,
          message: {
            error: {
              code: "RATE_LIMIT",
              message:
                "Muitas inscrições iniciadas. Aguarde antes de tentar novamente.",
            },
          },
        });
  const accountCreationLimit =
    dependencies.rateLimits === false
      ? limit
      : rateLimit({
          windowMs: 10 * 60 * 1000,
          limit: 10,
          standardHeaders: "draft-8",
          legacyHeaders: false,
          message: {
            error: {
              code: "RATE_LIMIT",
              message: "Aguarde antes de tentar criar a conta novamente.",
            },
          },
        });
  const passwordAccountSchema = z
    .object({
      email,
      password: z.string().min(12).max(128),
      invitationToken: invitationTokenSchema,
    })
    .strict();
  app.post(
    "/api/v1/public/accounts",
    accountCreationLimit,
    async (req, res) => {
      const input = passwordAccountSchema.parse(req.body);
      const createAccount =
        dependencies.passwordAccountCreator ?? createPasswordAccount;
      const membership = await organizations.createInvitedAccount(
        input.invitationToken,
        input.email,
        input.password,
        createAccount,
      );
      res.status(201).json({
        email: input.email,
        ...(membership && { organizationId: membership.organizationId }),
      });
    },
  );
  const accountInvitationSecret =
    dependencies.invitationLinkSecret ?? config.REGISTRATION_LINK_SECRET;
  const sendPublicSignup = accountInvitationSecret
    ? (dependencies.registrationSignupMailer ??
      (smtpMailConfigured() ? registrationSignupMailer : undefined))
    : undefined;
  app.use(
    "/api/v1",
    registrationAccountInvitationsRoutes(
      new RegistrationAccountInvitationsService(
        db,
        accountInvitationSecret,
        config.WEB_URL,
        dependencies.passwordAccountCreator,
      ),
      db,
      auth,
      limit,
      accountCreationLimit,
      accessOptions,
      sendPublicSignup,
    ),
  );
  app.post("/api/v1/me/first-password", auth, limit, async (req, res) => {
    assert(
      req.passwordChangeRequired,
      403,
      "Esta conta não exige troca de senha temporária.",
      "PASSWORD_CHANGE_NOT_REQUIRED",
    );
    const { password } = z
      .object({ password: z.string().min(12).max(128) })
      .strict()
      .parse(req.body);
    const updater = dependencies.firstPasswordUpdater ?? updateFirstPassword;
    await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${account(req).email.toLowerCase()}, 0))::text AS locked`;
        await requireResolvedTemporaryAccess(tx, account(req).email);
        await tx.$queryRaw`SELECT conta_id FROM acesso.contas WHERE conta_id=${account(req).id}::uuid FOR UPDATE`;
        await updater(account(req).id, password);
      },
      { timeout: 30000 },
    );
    res.json({ passwordChanged: true, signInAgain: true });
  });
  app.get("/api/v1/health", (_req, res) =>
    res.json({ status: "ok", service: "fac-api" }),
  );
  app.get("/api/v1/openapi", (_req, res) => res.json(openapi));
  if (
    dependencies.siteVisitTrackingEnabled ??
    config.SITE_VISIT_TRACKING_ENABLED
  ) {
    app.use(
      "/api/v1",
      siteVisitsRoutes(db, {
        origin: config.WEB_URL,
        rateLimits: dependencies.rateLimits,
      }),
    );
  }
  app.use("/api/v1", platformAdminRoutes(db, auth, limit, {
    accessOptions,
    localMode: dependencies.platformAdminLocalMode ?? false,
    diagnosticFlags: {
      events: eventsEnabled,
      eventManagement: eventManagementEnabled,
      volunteerRegistrations: volunteerRegistrationsEnabled,
      camperRegistrations: camperRegistrationsEnabled,
      scopedAccess: accessOptions.enabled,
      meetings: meetingsEnabled,
    },
  }));
  app.use("/api/v1", platformAccountSecurityRoutes(db, auth, limit, dependencies.platformSecurityProvider));
  app.use(
    "/api/v1",
    organizationFunctionsRoutes(db, auth, limit, accessOptions),
  );
  app.use(
    "/api/v1",
    accessManagementRoutes(db, auth, limit, {
      enabled: accessOptions.enabled,
      restrictedDecisions: accessOptions.restrictedDecisions,
      verifyAccount: dependencies.accessAccountVerifier,
    }),
  );
  app.use(
    "/api/v1",
    meetingsRoutes(
      db,
      auth,
      limit,
      accessOptions,
      meetingsEnabled,
      dependencies.storage ?? privateStorage,
    ),
  );
  app.get(
    "/api/v1/organizations/:organizationId/authorization-context",
    auth,
    async (req, res) => {
      assert(accessOptions.enabled, 404, "Recurso indisponível.");
      const authorization = await resolveOrganizationAuthorization(
        db,
        account(req).id,
        id.parse(req.params.organizationId),
        accessOptions,
      );
      const organization = await db.organization.findUniqueOrThrow({
        where: { id: authorization.organizationId },
      });
      const slugs = await organizationSlugs(db, [organization.id]);
      res.json({
        organizationId: organization.id,
        organization: {
          ...organizationThumbnail(organization),
          slug: slugs.get(organization.id) ?? null,
        },
        membership: authorization.membership,
        authorization: authorizationSummary(authorization),
      });
    },
  );
  app.use(
    "/api/v1",
    temporaryAccessRoutes(
      new TemporaryAccessService(
        db,
        dependencies.temporaryAccessAuth ?? temporaryAccessAuth(),
        config.WEB_URL,
      ),
      auth,
      dependencies.rateLimits !== false,
    ),
  );
  const prefillLimit =
    dependencies.rateLimits === false
      ? limit
      : rateLimit({
          windowMs: 60000,
          limit: 20,
          standardHeaders: "draft-8",
          legacyHeaders: false,
          message: {
            error: {
              code: "RATE_LIMIT",
              message: "Aguarde um minuto antes de consultar novamente.",
            },
          },
        });
  app.use(
    "/api/v1",
    participantImportsRoutes(
      participantImports,
      db,
      auth,
      limit,
      prefillLimit,
      accessOptions,
      !volunteersOnly,
      dependencies.receiptStorage,
    ),
  );
  app.use("/api/v1", eventAttendanceRoutes(eventAttendance, auth, limit));
  app.use(
    "/api/v1",
    platformAchievementsRoutes(
      db,
      dependencies.storage ?? privateStorage,
      auth,
      limit,
      dependencies.platformAchievementsNow,
    ),
  );
  app.use(
    "/api/v1",
    eventMedalsRoutes(
      new EventMedalsService(db, dependencies.storage ?? privateStorage),
      auth,
      limit,
    ),
  );
  app.get("/api/v1/readiness", async (_req, res) => {
    try {
      await Promise.all([
        db.account.count(),
        db.organization.count(),
        db.membership.count(),
        db.invitation.count(),
        db.auditLog.count(),
        db.person.count(),
      ]);
      res.json({
        status: "ready",
        eventsEnabled,
        eventManagementEnabled,
        eventManagementReady: eventManagementEnabled
          ? await setupsRepo.ready()
          : false,
        volunteerRegistrationsReady: volunteerRegistrationsEnabled
          ? await registrationStage.ready()
          : false,
        camperRegistrationsReady: camperRegistrationsEnabled
          ? await registrationStage.ready()
          : false,
        decisionNoticesReady: await notices.ready(),
        guardianAuthorizationsReady: await guardians.ready(),
        registrationInvitationsReady: await registrationInvitations.ready(),
        departmentsReady: await new DepartmentsRepository(db).ready(),
        scopedAccessEnabled: accessOptions.enabled,
        meetingsEnabled,
        meetingsReady: meetingsEnabled ? await meetings.ready() : false,
        scopedAccessReady: accessOptions.enabled
          ? await scopedAccessReady(db)
          : false,
        authConfigured: Boolean(
          config.SUPABASE_URL &&
          config.SUPABASE_ANON_KEY &&
          config.SUPABASE_SERVICE_ROLE_KEY,
        ),
      });
    } catch {
      res.status(503).json({ status: "database_unavailable" });
    }
  });
  app.get("/api/v1/config", async (_req, res) =>
    res.json({
      supabaseUrl: config.SUPABASE_URL ?? null,
      supabaseAnonKey: config.SUPABASE_ANON_KEY ?? null,
      timeZone: "America/Sao_Paulo",
      eventsEnabled,
      eventManagementEnabled,
      scopedAccessEnabled: accessOptions.enabled,
      meetingsEnabled,
      meetingsReady: meetingsEnabled
        ? await meetings.ready().catch(() => false)
        : false,
      volunteerRegistrationsEnabled,
      camperRegistrationsEnabled,
      registrationInvitationsReady: await registrationInvitations
        .ready()
        .catch(() => false),
      camperRegistrationsReady: camperRegistrationsEnabled
        ? await registrationStage.ready().catch(() => false)
        : false,
      registrationPrefillEnabled:
        participantImports.prefillEnabled &&
        (await participantImports.ready().catch(() => false)),
      volunteerRegistrationsReady: volunteerRegistrationsEnabled
        ? await registrationStage.ready().catch(() => false)
        : false,
    }),
  );
  app.use(
    "/api/v1",
    organizationsRoutes(
      new OrganizationsController(organizations, {
        db,
        options: accessOptions,
        management: accessManagement,
      }),
      db,
      auth,
      limit,
      accessOptions,
    ),
  );
  if (eventManagementEnabled) {
    app.use(
      "/api/v1",
      eventSetupsRoutes(
        new EventSetupsController(
          new EventSetupsService(
            setupsRepo,
            dependencies.artworkStorage ?? artworkStorage,
          ),
        ),
        db,
        auth,
        limit,
        accessOptions,
      ),
    );
  }
  if (
    eventsEnabled ||
    volunteerRegistrationsEnabled ||
    camperRegistrationsEnabled
  ) {
    const registrations = express.Router();
    registrations.use((req, _res, next) => {
      const managed =
        /^\/public\/(events|campaigns|drafts)(\/|$)/.test(req.path) ||
        /^\/public\/decision-responses(\/|$)/.test(req.path) ||
        /^\/public\/guardian-authorizations(\/|$)/.test(req.path) ||
        /^\/public\/registration-invitations(\/|$)/.test(req.path) ||
        /^\/organizations\/[^/]+\/(events|campaigns|registrations)(\/|$)/.test(
          req.path,
        ) ||
        /^\/me\/(photo|photos)(\/|$)/.test(req.path) ||
        /^\/me\/registrations\/[^/]+\/photo$/.test(req.path);
      next(managed ? undefined : "router");
    });
    if (!eventsEnabled)
      registrations.use(async (req, _res, next) => {
        if (!(await registrationStage.ready())) {
          if (req.path.startsWith("/public/")) {
            next("router");
            return;
          }
          await registrationStage.requireReady();
        }
        next();
      });
    registrations.use(
      decisionNoticesRoutes(notices, db, auth, limit, accessOptions),
    );
    registrations.use(
      guardianRoutes(guardians, db, auth, limit, accessOptions),
    );
    registrations.use(
      registrationInvitationsRoutes(
        registrationInvitations,
        db,
        auth,
        limit,
        accessOptions,
      ),
    );
    registrations.use(
      eventsRoutes(
        new EventsController(
          new EventsService(
            new EventsRepository(db, volunteersOnly),
            volunteersOnly,
            dependencies.artworkStorage ?? artworkStorage,
          ),
        ),
        db,
        auth,
        !eventsEnabled,
        limit,
        eventsEnabled || camperRegistrationsEnabled,
        accessOptions,
      ),
    );
    registrations.post(
      "/public/campaigns/:campaignId/drafts",
      anonymousLimit,
      (_req, _res, next) => next(),
    );
    registrations.use(
      registrationsRoutes(
        new RegistrationsController(
          new RegistrationsService(
            new RegistrationsRepository(db),
            volunteersOnly,
            notices,
            guardians,
            accessManagement,
            registrationInvitations,
            dependencies.accessAccountVerifier,
          ),
        ),
        db,
        auth,
        limit,
        !eventsEnabled,
        volunteersOnly,
        accessOptions,
      ),
    );
    registrations.use(
      mediaRoutes(
        new MediaController(
          new MediaService(
            new MediaRepository(db),
            dependencies.storage ?? privateStorage,
          ),
        ),
        db,
        auth,
        limit,
        accessOptions,
      ),
    );
    registrations.use(
      paymentReceiptRoutes(
        db,
        auth,
        limit,
        volunteersOnly,
        accessOptions,
        dependencies.receiptStorage,
      ),
    );
    app.use("/api/v1", registrations);
  }
  app.use(
    "/api/v1",
    profilesRoutes(
      new ProfilesController(
        new ProfilesService(
          new ProfilesRepository(db),
          async () =>
            eventsEnabled ||
            ((volunteerRegistrationsEnabled || camperRegistrationsEnabled) &&
              (await registrationStage.ready())),
        ),
      ),
      auth,
      limit,
    ),
  );
  app.use((_req, res) =>
    res.status(404).json({
      error: { code: "NOT_FOUND", message: "Recurso não encontrado." },
    }),
  );
  app.use(errorHandler);
  return app;
}
