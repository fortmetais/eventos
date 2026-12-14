import type { PrismaClient } from "@prisma/client";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi, afterEach } from "vitest";
import { authentication } from "../src/core/auth.js";
import {
  accountSecurityReady,
  accountSessionIsValid,
} from "../src/core/account-security-state.js";
import { errorHandler } from "../src/core/errors.js";
import {
  passwordAuthenticationTime,
  passwordSessionDeadline,
} from "../src/core/password-session.js";
import {
  PlatformAccountSecurityService,
  platformAccountSecuritySchema,
} from "../src/modules/platform-admin/platform-account-security.service.js";
import { platformAccountSecurityRoutes } from "../src/modules/platform-admin/platform-account-security.routes.js";

const actorId = "10000000-0000-4000-8000-000000000001";
const targetId = "10000000-0000-4000-8000-000000000002";
const fixed = new Date("2026-12-14T12:00:00.000Z");
interface Row {
  id: string;
  email: string;
  profile: Record<string, unknown>;
  createdAt: Date;
  platformAdmin: boolean;
  blockedAt: Date | null;
  blockedReason: string | null;
  sessionsValidAfter: Date | null;
  authSyncPending: boolean;
}
interface Call {
  where: { id: string };
  data?: Partial<Row>;
  select?: unknown;
}

function fixture() {
  const rows = new Map<string, Row>(
    [actorId, targetId].map((id) => [
      id,
      {
        id,
        email: `${id === actorId ? "admin" : "pessoa"}@example.test`,
        profile: {},
        createdAt: fixed,
        platformAdmin: id === actorId,
        blockedAt: null,
        blockedReason: null,
        sessionsValidAfter: null,
        authSyncPending: false,
      },
    ]),
  );
  const revisions = new Map<string, number>();
  const view = (id: string) => {
    const row = rows.get(id);
    return row
      ? { ...row, accessRevisionRecord: { revision: revisions.get(id) ?? 0 } }
      : null;
  };
  let ready = true;
  const raw = vi.fn(async () => [{ ready }]);
  const count = vi.fn(
    async ({ where }: { where: { id: { not: string }; blockedAt?: null } }) =>
      [...rows.values()].filter(
        (row) => row.platformAdmin && !row.blockedAt && row.id !== where.id.not,
      ).length,
  );
  const findUnique = vi.fn(async (args: Call) => view(args.where.id));
  const update = vi.fn(async (args: Call) => {
    const row = rows.get(args.where.id)!;
    Object.assign(row, args.data);
    return view(row.id)!;
  });
  const upsert = vi.fn(async (args: Call) => rows.get(args.where.id));
  const audit = vi.fn(async (data: unknown) => data);
  const tx = {
    $queryRaw: raw,
    account: { findUnique, update, count, upsert },
    accessAccountRevision: {
      upsert: vi.fn(async ({ where }: { where: { accountId: string } }) => {
        const revision = (revisions.get(where.accountId) ?? 0) + 1;
        revisions.set(where.accountId, revision);
        return { accountId: where.accountId, revision };
      }),
    },
    accessAudit: { create: audit },
  };
  let tail = Promise.resolve();
  let transactionCount = 0;
  let failCompletion = false;
  const db = {
    ...tx,
    $transaction: async (fn: (value: typeof tx) => Promise<unknown>) => {
      if (++transactionCount === 2 && failCompletion)
        throw new Error("private persistence error");
      const prior = tail;
      let release!: () => void;
      tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prior;
      try {
        return await fn(tx);
      } finally {
        release();
      }
    },
  } as unknown as PrismaClient;
  const provider = {
    setBlocked: vi.fn(async (_id: string, _blocked: boolean) => {}),
  };
  const service = new PlatformAccountSecurityService(db, provider);
  const change = (action: string, revision = revisions.get(targetId) ?? 0) =>
    service.change(actorId, targetId, {
      action,
      revision,
      reason: "Conferência de segurança",
    });
  return {
    db,
    tx,
    rows,
    revisions,
    provider,
    service,
    change,
    audit,
    count,
    findUnique,
    upsert,
    setReady: (value: boolean) => {
      ready = value;
    },
    failCompletion: () => {
      failCompletion = true;
    },
  };
}
afterEach(() => vi.restoreAllMocks());

describe("Segurança administrativa das contas", () => {
  it("exige a migração sem chamar o provedor em uma base antiga", async () => {
    const f = fixture();
    f.setReady(false);
    await expect(f.change("block")).rejects.toMatchObject({
      status: 503,
      code: "PLATFORM_ADMIN_NOT_READY",
    });
    expect(f.provider.setBlocked).not.toHaveBeenCalled();
    expect(f.findUnique).not.toHaveBeenCalled();
  });
  it.each([false, true])(
    "revalida administrador e bloqueio no banco: bloqueado=%s",
    async (blocked) => {
      const f = fixture();
      f.rows.get(actorId)!.platformAdmin = blocked;
      f.rows.get(actorId)!.blockedAt = blocked ? fixed : null;
      await expect(f.change("block")).rejects.toMatchObject({ status: 403 });
      expect(f.provider.setBlocked).not.toHaveBeenCalled();
    },
  );
  it("não permite bloquear a própria conta", async () => {
    const f = fixture();
    await expect(
      f.service.change(actorId, actorId, {
        action: "block",
        revision: 0,
        reason: "Teste de proteção",
      }),
    ).rejects.toMatchObject({ code: "SELF_ACCOUNT_BLOCK" });
    expect(f.rows.get(actorId)!.blockedAt).toBeNull();
  });
  it("não aceita uma revisão antiga nem dados de privilégio no corpo", async () => {
    const f = fixture();
    await expect(f.change("block", 1)).rejects.toMatchObject({
      code: "ACCESS_REVISION_CONFLICT",
    });
    expect(
      platformAccountSecuritySchema.safeParse({
        action: "block",
        revision: 0,
        reason: "Teste",
        platformAdmin: true,
      }).success,
    ).toBe(false);
    expect(f.provider.setBlocked).not.toHaveBeenCalled();
  });
  it("conta somente administradores ativos na proteção de último administrador", async () => {
    const f = fixture();
    f.rows.get(targetId)!.platformAdmin = true;
    f.count.mockResolvedValueOnce(0);
    await expect(f.change("block")).rejects.toMatchObject({
      code: "LAST_PLATFORM_ADMIN",
    });
    expect(f.count).toHaveBeenCalledWith({
      where: { platformAdmin: true, blockedAt: null, id: { not: targetId } },
    });
  });
  it("o bloqueio já está persistido antes da sincronização externa", async () => {
    const f = fixture();
    f.provider.setBlocked.mockImplementation(async () => {
      expect(f.rows.get(targetId)!.blockedAt).toBeInstanceOf(Date);
      expect(f.rows.get(targetId)!.sessionsValidAfter).toBeInstanceOf(Date);
      expect(f.rows.get(targetId)!.authSyncPending).toBe(true);
    });
    const value = await f.change("block");
    expect(value).toMatchObject({
      id: targetId,
      revision: 1,
      authSyncPending: false,
    });
    expect(value.blockedAt).not.toBeNull();
    expect(f.provider.setBlocked).toHaveBeenCalledWith(targetId, true);
    expect(
      f.audit.mock.calls.map(
        ([entry]) => (entry as { data: { action: string } }).data.action,
      ),
    ).toEqual(["ACCOUNT_BLOCKED", "ACCOUNT_AUTH_SYNCED"]);
  });
  it("retorna bloqueio efetivo e pendência se o provedor falha, sem expor seu erro", async () => {
    const f = fixture();
    f.provider.setBlocked.mockRejectedValueOnce(
      new Error("provider-private-secret-token"),
    );
    const value = await f.change("block");
    expect(value.blockedAt).not.toBeNull();
    expect(value.authSyncPending).toBe(true);
    expect(JSON.stringify([value, f.audit.mock.calls])).not.toContain(
      "provider-private-secret-token",
    );
  });
  it("informa bloqueio aplicado mesmo quando a confirmação da sincronização não pode ser persistida", async () => {
    const f = fixture();
    f.failCompletion();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const value = await f.change("block");
    expect(value.blockedAt).not.toBeNull();
    expect(value.authSyncPending).toBe(true);
    expect(value.revision).toBe(1);
    expect(f.audit).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      JSON.stringify({
        level: "error",
        event: "account_security_sync_persist_failed",
      }),
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain(
      "private persistence error",
    );
  });
  it("repetir um bloqueio já concluído não duplica auditorias ou chamadas", async () => {
    const f = fixture();
    const first = await f.change("block");
    const before = f.audit.mock.calls.length;
    expect(await f.change("block", first.revision)).toEqual(first);
    expect(f.provider.setBlocked).toHaveBeenCalledTimes(1);
    expect(f.audit).toHaveBeenCalledTimes(before);
  });
  it("desbloqueia somente depois da confirmação externa e não revive sessões antigas", async () => {
    const f = fixture();
    await f.change("block");
    const cutoff = f.rows.get(targetId)!.sessionsValidAfter;
    f.provider.setBlocked.mockImplementation(async (_id, blocked) => {
      expect(blocked).toBe(false);
      expect(f.rows.get(targetId)!.blockedAt).not.toBeNull();
    });
    const value = await f.change("unblock");
    expect(value).toMatchObject({
      blockedAt: null,
      blockedReason: null,
      authSyncPending: false,
      revision: 2,
    });
    expect(f.rows.get(targetId)!.sessionsValidAfter).toEqual(cutoff);
    expect(accountSessionIsValid("2020-01-01T00:00:00Z", cutoff)).toBe(false);
  });
  it("mantém bloqueio quando desbloqueio falha; a repetição sincroniza o estado atual", async () => {
    const f = fixture();
    await f.change("block");
    f.provider.setBlocked.mockRejectedValueOnce(new Error("falha fictícia"));
    const pending = await f.change("unblock");
    expect(pending.blockedAt).not.toBeNull();
    expect(pending.authSyncPending).toBe(true);
    await expect(f.change("unblock")).rejects.toMatchObject({
      code: "ACCOUNT_AUTH_SYNC_PENDING",
    });
    const synced = await f.change("retry_provider");
    expect(synced.authSyncPending).toBe(false);
    expect(f.provider.setBlocked).toHaveBeenLastCalledWith(targetId, true);
    expect((await f.change("unblock")).blockedAt).toBeNull();
  });
  it("encerra sessões sem alterar cargo, vínculos ou chamar o provedor", async () => {
    const f = fixture();
    const value = await f.change("revoke_sessions");
    expect(value.sessionsValidAfter).not.toBeNull();
    expect(value.blockedAt).toBeNull();
    expect(f.rows.get(targetId)!.platformAdmin).toBe(false);
    expect(f.provider.setBlocked).not.toHaveBeenCalled();
    expect(Object.keys(f.tx)).not.toContain("registration");
  });
  it("impede uma operação concorrente enquanto sincroniza o bloqueio", async () => {
    const f = fixture();
    let release!: () => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    f.provider.setBlocked.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
          entered();
        }),
    );
    const blocking = f.change("block");
    await started;
    await expect(f.change("unblock", 1)).rejects.toMatchObject({
      code: "ACCOUNT_AUTH_SYNC_PENDING",
    });
    release();
    expect((await blocking).authSyncPending).toBe(false);
  });
  it("não sobrescreve uma revisão alterada durante a chamada do provedor", async () => {
    const f = fixture();
    f.provider.setBlocked.mockImplementation(async () => {
      f.revisions.set(targetId, 2);
    });
    const value = await f.change("block");
    expect(value.revision).toBe(2);
    expect(value.authSyncPending).toBe(true);
  });
  it.each([
    { action: "block", revision: -1, reason: "Teste" },
    { action: "delete", revision: 0, reason: "Teste" },
    { action: "block", revision: 0, reason: "  " },
  ])("rejeita operação inválida %j", (value) => {
    expect(platformAccountSecuritySchema.safeParse(value).success).toBe(false);
  });
});

describe("Sessões e autenticação após ações administrativas", () => {
  function guarded(f: ReturnType<typeof fixture>, authenticatedAt?: string) {
    const app = express();
    app.use(express.json());
    const auth = authentication(f.db, async () => ({
      id: targetId,
      email: "pessoa@example.test",
      passwordAuthenticatedAt: authenticatedAt,
    }));
    app.get("/protected", auth, (_req, res) => res.json({ ok: true }));
    app.use(
      platformAccountSecurityRoutes(
        f.db,
        auth,
        (_req, _res, next) => next(),
        f.provider,
      ),
    );
    app.use(errorHandler);
    return app;
  }
  it("nega conta bloqueada mesmo com identidade válida", async () => {
    const f = fixture();
    f.rows.get(targetId)!.blockedAt = fixed;
    const response = await request(guarded(f))
      .get("/protected")
      .set("Authorization", "Bearer fixture")
      .expect(403);
    expect(response.body.error.code).toBe("ACCOUNT_BLOCKED");
  });
  it("nega a sessão anterior e também tokens sem data de autenticação original", async () => {
    const f = fixture();
    f.rows.get(targetId)!.sessionsValidAfter = fixed;
    for (const time of [undefined, "2026-12-14T11:59:59Z", "invalid"]) {
      const response = await request(guarded(f, time))
        .get("/protected")
        .set("Authorization", "Bearer fixture")
        .expect(401);
      expect(response.body.error.code).toBe("SESSION_REVOKED");
    }
  });
  it("permite novo login e mantém compatibilidade quando não há revogação", async () => {
    const f = fixture();
    await request(guarded(f))
      .get("/protected")
      .set("Authorization", "Bearer fixture")
      .expect(200);
    f.rows.get(targetId)!.sessionsValidAfter = fixed;
    await request(guarded(f, "2026-12-14T12:00:02Z"))
      .get("/protected")
      .set("Authorization", "Bearer fixture")
      .expect(200);
  });
  it("não força as colunas novas no upsert de uma base anterior", async () => {
    const f = fixture();
    f.setReady(false);
    await request(guarded(f))
      .get("/protected")
      .set("Authorization", "Bearer fixture")
      .expect(200);
    expect(f.upsert.mock.calls[0][0].select).toEqual({
      id: true,
      email: true,
      profile: true,
      platformAdmin: true,
      createdAt: true,
    });
    expect(f.findUnique).not.toHaveBeenCalled();
  });
  it("não converte uma falha da sondagem de segurança em autorização", async () => {
    const f = fixture();
    f.tx.$queryRaw.mockRejectedValueOnce(new Error("private database failure"));
    const response = await request(guarded(f))
      .get("/protected")
      .set("Authorization", "Bearer fixture")
      .expect(500);
    expect(response.text).not.toContain("private database failure");
  });
  it("a rota administrativa exige o cargo de plataforma no servidor", async () => {
    const f = fixture();
    const response = await request(guarded(f))
      .patch(`/admin/accounts/${targetId}/security`)
      .set("Authorization", "Bearer fixture")
      .send({ action: "block", revision: 0, reason: "Teste de acesso" })
      .expect(403);
    expect(f.provider.setBlocked).not.toHaveBeenCalled();
    expect(response.body.error.message).toContain("administrador");
  });
  it("utiliza AMR original e não a emissão de um token renovado", () => {
    const original = 1_797_249_600;
    const token = `fixture.${Buffer.from(JSON.stringify({ iat: original + 2000, amr: [{ method: "password", timestamp: original }] })).toString("base64url")}.fixture`;
    const started = passwordAuthenticationTime(token)!;
    expect(started.getTime()).toBe(original * 1000);
    expect(passwordSessionDeadline(token)!.getTime() - started.getTime()).toBe(
      5 * 60 * 60 * 1000,
    );
    expect(
      accountSessionIsValid(
        started.toISOString(),
        new Date((original + 1000) * 1000),
      ),
    ).toBe(false);
  });
  it("a sondagem negativa expira para reconhecer uma migração recém-aplicada", async () => {
    const f = fixture();
    f.setReady(false);
    const clock = vi.spyOn(Date, "now").mockReturnValue(10_000);
    expect(await accountSecurityReady(f.db)).toBe(false);
    f.setReady(true);
    clock.mockReturnValue(11_001);
    expect(await accountSecurityReady(f.db)).toBe(true);
  });
});
