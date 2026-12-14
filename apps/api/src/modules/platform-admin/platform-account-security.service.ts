import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { assert } from "../../core/errors.js";
import { accountSecurityReady } from "../../core/account-security-state.js";
import { supabaseAdmin } from "../../core/supabase.js";
import { logOperationalEvent } from "../../core/operational-log.js";
import { writeAccessAudit } from "../access-management/access-management.service.js";

export interface PlatformAccountSecurityProvider {
  setBlocked(accountId: string, blocked: boolean): Promise<void>;
}

export const platformAccountSecurityProvider: PlatformAccountSecurityProvider =
  {
    async setBlocked(accountId, blocked) {
      const { error } = await supabaseAdmin().auth.admin.updateUserById(
        accountId,
        {
          ban_duration: blocked ? "876000h" : "none",
        },
      );
      if (error)
        throw new Error("Não foi possível sincronizar o bloqueio da conta.");
    },
  };

export const platformAccountSecuritySchema = z
  .object({
    action: z.enum(["block", "unblock", "revoke_sessions", "retry_provider"]),
    reason: z.string().trim().min(3).max(500),
    revision: z.number().int().min(0),
  })
  .strict();

export interface PlatformAccountSecurityResult {
  id: string;
  blockedAt: string | null;
  blockedReason: string | null;
  sessionsValidAfter: string | null;
  authSyncPending: boolean;
  revision: number;
}

const select = {
  id: true,
  platformAdmin: true,
  blockedAt: true,
  blockedReason: true,
  sessionsValidAfter: true,
  authSyncPending: true,
  accessRevisionRecord: { select: { revision: true } },
} as const;

type SecurityAccount = Prisma.AccountGetPayload<{ select: typeof select }>;
type Transaction = Prisma.TransactionClient;

function result(account: SecurityAccount): PlatformAccountSecurityResult {
  return {
    id: account.id,
    blockedAt: account.blockedAt?.toISOString() ?? null,
    blockedReason: account.blockedReason,
    sessionsValidAfter: account.sessionsValidAfter?.toISOString() ?? null,
    authSyncPending: account.authSyncPending,
    revision: account.accessRevisionRecord?.revision ?? 0,
  };
}

async function lock(tx: Transaction) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('fac.platform.access',0))::text AS locked`;
}

async function audit(
  tx: Transaction,
  actorId: string,
  action: string,
  before: PlatformAccountSecurityResult,
  after: PlatformAccountSecurityResult,
  reason: string,
) {
  await writeAccessAudit(tx, {
    actorId,
    targetAccountId: after.id,
    action,
    before: { ...before },
    after: { ...after, reason },
  });
}

/** Provider changes happen outside DB transactions; the API guard always owns access. */
export class PlatformAccountSecurityService {
  constructor(
    private db: PrismaClient,
    private provider: PlatformAccountSecurityProvider = platformAccountSecurityProvider,
  ) {}

  async change(
    actorId: string,
    accountId: string,
    input: unknown,
  ): Promise<PlatformAccountSecurityResult> {
    const data = platformAccountSecuritySchema.parse(input);
    assert(
      await accountSecurityReady(this.db),
      503,
      "Aplique a atualização da Administração antes de gerenciar a segurança das contas.",
      "PLATFORM_ADMIN_NOT_READY",
    );
    const tables = await this.db.$queryRaw<{ ready: boolean }[]>`
      SELECT to_regclass('acesso.revisoes_permissoes_conta') IS NOT NULL
        AND to_regclass('acesso.historico_permissoes') IS NOT NULL AS ready`;
    assert(
      tables?.[0]?.ready === true,
      503,
      "Aplique a atualização de segurança e auditoria antes de gerenciar contas.",
      "PLATFORM_ADMIN_NOT_READY",
    );
    const prepared = await this.db.$transaction(
      async (tx) => {
        await lock(tx);
        const actor = await tx.account.findUnique({
          where: { id: actorId },
          select,
        });
        assert(
          actor?.platformAdmin && !actor.blockedAt,
          403,
          "Acesso restrito ao administrador ativo da plataforma.",
          "PLATFORM_ADMIN_REQUIRED",
        );
        const target = await tx.account.findUnique({
          where: { id: accountId },
          select,
        });
        assert(target, 404, "Conta não encontrada.");
        const before = result(target);
        assert(
          before.revision === data.revision,
          409,
          "Esta conta foi alterada. Atualize os dados antes de continuar.",
          "ACCESS_REVISION_CONFLICT",
        );
        assert(
          data.action !== "block" || actorId !== accountId,
          409,
          "Você não pode bloquear a própria conta.",
          "SELF_ACCOUNT_BLOCK",
        );
        assert(
          !target.authSyncPending || data.action === "retry_provider",
          409,
          "Sincronize o bloqueio pendente antes de executar outra ação.",
          "ACCOUNT_AUTH_SYNC_PENDING",
        );
        if (
          (data.action === "block" && target.blockedAt) ||
          (data.action === "unblock" && !target.blockedAt) ||
          (data.action === "retry_provider" && !target.authSyncPending)
        ) {
          return {
            account: before,
            synchronize: false,
            desiredBlocked: Boolean(target.blockedAt),
          };
        }
        if (data.action === "block" && target.platformAdmin) {
          const others = await tx.account.count({
            where: {
              platformAdmin: true,
              blockedAt: null,
              id: { not: accountId },
            },
          });
          assert(
            others > 0,
            409,
            "Mantenha pelo menos um administrador ativo da plataforma.",
            "LAST_PLATFORM_ADMIN",
          );
        }
        const now = new Date();
        const revoke =
          data.action === "block" || data.action === "revoke_sessions";
        const account = await tx.account.update({
          where: { id: accountId },
          data: {
            ...(data.action === "block"
              ? { blockedAt: now, blockedReason: data.reason }
              : {}),
            ...(revoke ? { sessionsValidAfter: now } : {}),
            ...(data.action !== "revoke_sessions"
              ? { authSyncPending: true }
              : {}),
          },
          select,
        });
        const revision = await tx.accessAccountRevision.upsert({
          where: { accountId },
          create: { accountId, revision: 1 },
          update: { revision: { increment: 1 } },
        });
        const after = { ...result(account), revision: revision.revision };
        await audit(
          tx,
          actorId,
          data.action === "block"
            ? "ACCOUNT_BLOCKED"
            : data.action === "unblock"
              ? "ACCOUNT_UNBLOCK_REQUESTED"
              : data.action === "revoke_sessions"
                ? "ACCOUNT_SESSIONS_REVOKED"
                : "ACCOUNT_AUTH_SYNC_RETRIED",
          before,
          after,
          data.reason,
        );
        return {
          account: after,
          synchronize: data.action !== "revoke_sessions",
          desiredBlocked:
            data.action === "unblock" ? false : Boolean(account.blockedAt),
        };
      },
      { timeout: 20000 },
    );
    if (!prepared.synchronize) return prepared.account;

    let synchronized = false;
    try {
      await this.provider.setBlocked(accountId, prepared.desiredBlocked);
      synchronized = true;
    } catch {
      // Keep the local block effective and report pending synchronization explicitly.
    }
    return this.db
      .$transaction(
        async (tx) => {
          await lock(tx);
          const current = await tx.account.findUnique({
            where: { id: accountId },
            select,
          });
          assert(current, 404, "Conta não encontrada.");
          if (
            (current.accessRevisionRecord?.revision ?? 0) !==
            prepared.account.revision
          )
            return result(current);
          const before = result(current);
          if (!synchronized) {
            await audit(
              tx,
              actorId,
              "ACCOUNT_AUTH_SYNC_PENDING",
              before,
              before,
              data.reason,
            );
            return before;
          }
          const updated = await tx.account.update({
            where: { id: accountId },
            data: {
              authSyncPending: false,
              ...(!prepared.desiredBlocked
                ? { blockedAt: null, blockedReason: null }
                : {}),
            },
            select,
          });
          const after = result(updated);
          await audit(
            tx,
            actorId,
            !prepared.desiredBlocked
              ? "ACCOUNT_UNBLOCKED"
              : "ACCOUNT_AUTH_SYNCED",
            before,
            after,
            data.reason,
          );
          return after;
        },
        { timeout: 20000 },
      )
      .catch(() => {
        logOperationalEvent({
          level: "error",
          event: "account_security_sync_persist_failed",
        });
        return prepared.account;
      });
  }
}
