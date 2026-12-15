import express, { type RequestHandler } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { Account, PrismaClient } from "@prisma/client";
import { AppError, errorHandler } from "../src/core/errors.js";
import { platformAdminRoutes } from "../src/modules/platform-admin/platform-admin.routes.js";
import {
  adminQuery,
  settingsInput,
} from "../src/modules/platform-admin/platform-admin.validation.js";
import { adminAuditItem } from "../src/modules/platform-admin/platform-admin.audit.js";
import { PlatformAdminService } from "../src/modules/platform-admin/platform-admin.service.js";
import { adminMedalQuery } from "../src/modules/event-medals/event-medals.validation.js";

const account = (admin: boolean): Account => ({
  id: "00000000-0000-4000-8000-000000000001",
  email: "admin@example.test",
  profile: {},
  platformAdmin: admin,
  createdAt: new Date(),
  blockedAt: null,
  blockedReason: null,
  sessionsValidAfter: null,
  authSyncPending: false,
});
const auth: RequestHandler = (req, _res, next) => {
  const token = req.get("Authorization");
  if (!token) return next(new AppError(401, "Entre na sua conta."));
  req.account = account(token === "Bearer admin");
  next();
};
const limiter: RequestHandler = (_req, _res, next) => next();
function app(db = {} as PrismaClient) {
  const server = express();
  server.use(express.json());
  server.use("/api/v1", platformAdminRoutes(db, auth, limiter));
  server.use(errorHandler);
  return server;
}
describe("Administração global: contratos e limites", () => {
  it("limita paginação e rejeita filtros desconhecidos e períodos invertidos", () => {
    expect(adminQuery.parse({}).pageSize).toBe(50);
    expect(() => adminQuery.parse({ pageSize: 51 })).toThrow();
    expect(() =>
      adminQuery.parse({ from: "2026-12-15", to: "2026-12-14" }),
    ).toThrow();
    expect(() => adminQuery.parse({ from: "2026-02-31" })).toThrow();
    expect(() => adminQuery.parse({ infrastructureSecret: "value" })).toThrow();
  });
  it("aceita filtros de solicitação exata e evento, mantendo validação de identificadores", () => {
    const values = {
      eventId: "00000000-0000-4000-8000-000000000002",
      workflowId: "00000000-0000-4000-8000-000000000003",
    };
    expect(adminMedalQuery.parse(values)).toMatchObject(values);
    expect(() => adminMedalQuery.parse({ workflowId: "nao-e-uuid" })).toThrow();
  });
  it("permite apenas configurações funcionais e normaliza o e-mail", () => {
    expect(
      settingsInput.parse({
        name: "FAC",
        supportEmail: "CONTATO@EXAMPLE.TEST",
        supportPhone: null,
        revision: 0,
      }).supportEmail,
    ).toBe("contato@example.test");
    for (const field of [
      "SMTP_PASSWORD",
      "DATABASE_URL",
      "SUPABASE_SERVICE_ROLE_KEY",
      "eventsEnabled",
    ])
      expect(() =>
        settingsInput.parse({
          name: "FAC",
          supportEmail: "",
          supportPhone: null,
          revision: 0,
          [field]: "secret",
        }),
      ).toThrow();
  });
  it.each([
    "summary",
    "organization-directory",
    "accounts",
    "events",
    "audit",
    "requests",
    "settings",
    "diagnostics",
    "event-type-templates",
    "message-templates",
  ])("protege /admin/%s no servidor sem tocar no banco", async (path) => {
    await request(app())
      .get("/api/v1/admin/" + path)
      .expect(401);
    await request(app())
      .get("/api/v1/admin/" + path)
      .set("Authorization", "Bearer organizer")
      .expect(403);
  });
  it("não anuncia zero quando a estrutura do módulo está ausente", async () => {
    const read = vi.fn().mockResolvedValue([{ ready: false }]);
    const db = { $queryRaw: read } as unknown as PrismaClient;
    const response = await request(app(db))
      .get("/api/v1/admin/summary")
      .set("Authorization", "Bearer admin")
      .expect(503);
    expect(response.body.error.code).toBe("PLATFORM_ADMIN_SETUP_REQUIRED");
    expect(response.body.organizations).toBeUndefined();
  });
  it("oferece identidade funcional apenas a contas autenticadas e sem metadados de gestão", async () => {
    const read = vi.fn().mockResolvedValue([{ ready: true }]);
    const db = {
      $queryRaw: read,
      platformSettings: {
        findUnique: vi.fn().mockResolvedValue({
          id: "platform",
          name: "FAC comunidade",
          supportEmail: "contato@example.test",
          supportPhone: null,
          revision: 5,
          updatedAt: new Date(),
        }),
      },
    } as unknown as PrismaClient;
    await request(app(db)).get("/api/v1/platform-info").expect(401);
    expect(read).not.toHaveBeenCalled();
    const response = await request(app(db))
      .get("/api/v1/platform-info")
      .set("Authorization", "Bearer organizer")
      .expect(200);
    expect(response.body).toEqual({
      name: "FAC comunidade",
      supportEmail: "contato@example.test",
      supportPhone: null,
    });
  });
  it("retira valores, tokens e saúde do histórico global, mantendo origem e campos úteis", () => {
    const item = adminAuditItem({
      id: "fixture",
      source: "ACCESS",
      action: "TEST",
      created_at: new Date("2026-12-14T12:00:00Z"),
      actor_id: "actor",
      actor_name: "Responsável",
      target_name: "Participante",
      organization_id: "org",
      organization_name: "Comunidade",
      event_id: "event",
      event_name: "Encontro",
      fields: ["name", "token", "health", "cpf", "storageKey", "name", "role"],
    });
    expect(item.id).toBe("ACCESS:fixture");
    expect(item.changedFields).toEqual(["name", "role"]);
    expect(item).not.toHaveProperty("before");
    expect(item).not.toHaveProperty("after");
  });
  it("constrói indicadores a partir de agregados sem carregar fichas", async () => {
    const orgCount = vi.fn().mockResolvedValueOnce(3).mockResolvedValueOnce(2);
    const accountCount = vi
      .fn()
      .mockResolvedValueOnce(10)
      .mockResolvedValueOnce(1);
    const eventCount = vi
      .fn()
      .mockResolvedValueOnce(5)
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(1);
    const registrations = vi.fn().mockResolvedValue([
      { status: "APPROVED", _count: { _all: 11 } },
      { status: "CONFIRMED", _count: { _all: 4 } },
    ]);
    const db = {
      $queryRaw: vi.fn().mockResolvedValue([{ ready: true }]),
      organization: { count: orgCount },
      account: { count: accountCount },
      event: { count: eventCount },
      registration: { groupBy: registrations },
    } as unknown as PrismaClient;
    const service = new PlatformAdminService(db, {
      now: () => new Date("2026-12-14T01:00:00Z"),
    });
    const result = await service.summary({});
    expect(result.organizations).toEqual({ total: 3, active: 2, suspended: 1 });
    expect(result.registrations.total).toBe(15);
    expect(result.registrations.byStatus.REJECTED).toBe(0);
    expect(eventCount).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          startsAt: { lte: new Date("2026-12-13T00:00:00Z") },
        }),
      }),
    );
  });
  it.each([
    {
      imageUrl: "https://example.test/public/org/event.webp",
      imageKey: "org/event.webp",
      imageThumbnailKey: "org/event-thumb.webp",
      mobileImageUrl: "https://example.test/public/org/mobile.webp",
      expectedThumbnail: "https://example.test/public/org/event-thumb.webp",
    },
    {
      imageUrl: "https://example.test/legacy.webp",
      imageKey: null,
      imageThumbnailKey: null,
      mobileImageUrl: null,
      expectedThumbnail: null,
    },
    {
      imageUrl: null,
      imageKey: null,
      imageThumbnailKey: null,
      mobileImageUrl: "https://example.test/mobile-only.webp",
      expectedThumbnail: null,
    },
  ])(
    "lista capas sem expor suas chaves e mantém os filtros e a paginação ($imageUrl)",
    async (artwork) => {
      const organizationId = "00000000-0000-4000-8000-000000000002";
      const event = {
        id: "event",
        name: "Acampamento",
        slug: "acampamento-2027",
        status: "PUBLISHED",
        startsAt: new Date("2027-02-05T00:00:00Z"),
        endsAt: new Date("2027-02-09T00:00:00Z"),
        city: "Loanda",
        type: { name: "Jovens" },
        organization: { id: organizationId, name: "Esperança" },
        campaigns: [
          {
            id: "camper",
            kind: "CAMPER",
            paused: false,
            _count: { registrations: 5 },
          },
          {
            id: "volunteer",
            kind: "VOLUNTEER",
            paused: true,
            _count: { registrations: 3 },
          },
        ],
        ...artwork,
      };
      const findMany = vi.fn().mockResolvedValue([event]);
      const count = vi.fn().mockResolvedValue(26);
      const db = {
        $queryRaw: vi
          .fn()
          .mockResolvedValueOnce([{ ready: true }])
          .mockResolvedValueOnce([{ ready: false }]),
        $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
        event: { findMany, count },
      } as unknown as PrismaClient;
      const result = await new PlatformAdminService(db).events({
        organizationId,
        status: "PUBLISHED",
        from: "2027-01-01",
        to: "2027-12-31",
        page: 2,
        pageSize: 25,
      });
      expect(result).toMatchObject({ total: 26, page: 2, pageSize: 25 });
      expect(result.items[0]).toMatchObject({
        id: event.id,
        imageUrl: artwork.imageUrl,
        imageThumbnailUrl: artwork.expectedThumbnail,
        mobileImageUrl: artwork.mobileImageUrl,
        startDate: "2027-02-05",
        endDate: "2027-02-09",
        registrations: 8,
        typeName: "Jovens",
        campaigns: [
          { id: "camper", kind: "CAMPER", paused: false, registrations: 5 },
          {
            id: "volunteer",
            kind: "VOLUNTEER",
            paused: true,
            registrations: 3,
          },
        ],
      });
      expect(result.items[0]).not.toHaveProperty("imageKey");
      expect(result.items[0]).not.toHaveProperty("imageThumbnailKey");
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            organizationId,
            status: "PUBLISHED",
            endsAt: { gte: new Date("2027-01-01") },
            startsAt: { lte: new Date("2027-12-31") },
          },
          select: expect.objectContaining({
            imageUrl: true,
            imageKey: true,
            imageThumbnailKey: true,
            mobileImageUrl: true,
          }),
          orderBy: [{ startsAt: "desc" }, { id: "asc" }],
          skip: 25,
          take: 25,
        }),
      );
      expect(count).toHaveBeenCalledWith({
        where: findMany.mock.calls[0][0].where,
      });
    },
  );
});
