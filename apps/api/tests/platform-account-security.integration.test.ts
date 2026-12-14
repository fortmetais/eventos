import { randomUUID } from "node:crypto";
import express from "express";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { authentication } from "../src/core/auth.js";
import { errorHandler } from "../src/core/errors.js";
import { PlatformAccountSecurityService } from "../src/modules/platform-admin/platform-account-security.service.js";

const url = process.env.TEST_PLATFORM_ADMIN_DATABASE_URL;
if (
  url &&
  (!["localhost", "127.0.0.1"].includes(new URL(url).hostname) ||
    new URL(url).pathname !== "/fac_platform_admin_tests")
)
  throw new Error(
    "Use somente o banco descartável fac_platform_admin_tests local para estes testes.",
  );

(url ? describe : describe.skip)(
  "Segurança de contas em PostgreSQL descartável",
  () => {
    const db = new PrismaClient({
      datasourceUrl:
        url ?? "postgresql://test@127.0.0.1:1/fac_platform_admin_tests",
    });
    const first = randomUUID(),
      second = randomUUID(),
      participant = randomUUID();
    const accountIds = [first, second, participant];
    const prefix = "security-" + randomUUID();
    const provider = {
      setBlocked: vi.fn(async (_id: string, _blocked: boolean) => {}),
    };
    const service = new PlatformAccountSecurityService(db, provider);
    const input = (action: string, revision = 0) => ({
      action,
      revision,
      reason: "Conferência local de segurança",
    });
    const app = express();
    app.get(
      "/protected",
      authentication(db, async (token) => {
        if (!["old", "refreshed", "new"].includes(token)) return null;
        return {
          id: participant,
          email: `${prefix}-participant@example.test`,
          passwordAuthenticatedAt:
            token === "new"
              ? new Date(Date.now() + 2000).toISOString()
              : "2020-01-01T00:00:00Z",
        };
      }),
      (_req, res) => res.json({ ok: true }),
    );
    app.use(errorHandler);

    beforeAll(async () => {
      await db.account.createMany({
        data: accountIds.map((id, index) => ({
          id,
          email: `${prefix}-${index}@example.test`,
          platformAdmin: index < 2,
        })),
      });
    });
    beforeEach(async () => {
      provider.setBlocked.mockReset();
      provider.setBlocked.mockResolvedValue();
      await db.accessAudit.deleteMany({
        where: {
          OR: [
            { actorId: { in: accountIds } },
            { targetAccountId: { in: accountIds } },
          ],
        },
      });
      await db.accessAccountRevision.deleteMany({
        where: { accountId: { in: accountIds } },
      });
      await db.account.updateMany({
        where: { id: { in: accountIds } },
        data: {
          blockedAt: null,
          blockedReason: null,
          sessionsValidAfter: null,
          authSyncPending: false,
        },
      });
    });
    afterAll(async () => {
      await db.accessAudit.deleteMany({
        where: {
          OR: [
            { actorId: { in: accountIds } },
            { targetAccountId: { in: accountIds } },
          ],
        },
      });
      await db.accessAccountRevision.deleteMany({
        where: { accountId: { in: accountIds } },
      });
      await db.account.deleteMany({ where: { id: { in: accountIds } } });
      await db.$disconnect();
    });

    it("persiste bloqueio e auditoria juntos mesmo quando o provedor não responde", async () => {
      provider.setBlocked.mockRejectedValueOnce(
        new Error("provider-private-fixture"),
      );
      const response = await service.change(first, participant, input("block"));
      expect(response.authSyncPending).toBe(true);
      const record = await db.account.findUniqueOrThrow({
        where: { id: participant },
      });
      expect(record.blockedAt).not.toBeNull();
      expect(record.sessionsValidAfter).not.toBeNull();
      const audit = await db.accessAudit.findMany({
        where: { targetAccountId: participant },
        orderBy: { createdAt: "asc" },
      });
      expect(audit.map((item) => item.action)).toContain("ACCOUNT_BLOCKED");
      expect(audit.every((item) => item.actorId === first)).toBe(true);
      expect(JSON.stringify(audit)).not.toContain("provider-private-fixture");
      const denied = await request(app)
        .get("/protected")
        .set("Authorization", "Bearer new")
        .expect(403);
      expect(denied.body.error.code).toBe("ACCOUNT_BLOCKED");
    });
    it("não duplica bloqueio com duas solicitações concorrentes da mesma revisão", async () => {
      const results = await Promise.allSettled([
        service.change(first, participant, input("block")),
        service.change(first, participant, input("block")),
      ]);
      expect(
        results.filter((entry) => entry.status === "fulfilled"),
      ).toHaveLength(1);
      const failure = results.find((entry) => entry.status === "rejected");
      expect(failure?.status === "rejected" && failure.reason.code).toBe(
        "ACCESS_REVISION_CONFLICT",
      );
      expect(
        await db.accessAudit.count({
          where: { targetAccountId: participant, action: "ACCOUNT_BLOCKED" },
        }),
      ).toBe(1);
      expect(provider.setBlocked).toHaveBeenCalledTimes(1);
    });
    it("serializa dois administradores tentando bloquear um ao outro", async () => {
      const results = await Promise.allSettled([
        service.change(first, second, input("block")),
        service.change(second, first, input("block")),
      ]);
      expect(
        results.filter((entry) => entry.status === "fulfilled"),
      ).toHaveLength(1);
      const active = await db.account.count({
        where: {
          id: { in: [first, second] },
          platformAdmin: true,
          blockedAt: null,
        },
      });
      expect(active).toBe(1);
      expect(provider.setBlocked).toHaveBeenCalledTimes(1);
    });
    it("bloqueia os tokens anteriores mesmo renovados e permite nova autenticação", async () => {
      await request(app)
        .get("/protected")
        .set("Authorization", "Bearer old")
        .expect(200);
      await service.change(first, participant, input("revoke_sessions"));
      for (const token of ["old", "refreshed"]) {
        const response = await request(app)
          .get("/protected")
          .set("Authorization", `Bearer ${token}`)
          .expect(401);
        expect(response.body.error.code).toBe("SESSION_REVOKED");
      }
      await request(app)
        .get("/protected")
        .set("Authorization", "Bearer new")
        .expect(200);
      expect(provider.setBlocked).not.toHaveBeenCalled();
    });
  },
);
