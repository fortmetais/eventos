import type { PrismaClient } from "@prisma/client";

type ProbeDatabase = Pick<PrismaClient, "$queryRaw">;
const readiness = new WeakMap<object, { checkedAt: number; ready: boolean }>();

/** A failed query propagates: database errors must never bypass a known block. */
export async function accountSecurityReady(
  db: ProbeDatabase,
): Promise<boolean> {
  if (typeof db.$queryRaw !== "function") return false;
  const cached = readiness.get(db);
  // Missing columns are rechecked immediately so a newly applied migration
  // cannot leave a cached window in which a new block would be ignored.
  const ttl = cached?.ready ? 60_000 : 0;
  if (cached && Date.now() - cached.checkedAt < ttl) return cached.ready;
  const rows = await db.$queryRaw<{ ready: boolean }[]>`
    SELECT count(*) = 4 AS ready
    FROM information_schema.columns
    WHERE table_schema = 'acesso' AND table_name = 'contas'
      AND column_name IN ('bloqueado_em', 'motivo_bloqueio',
        'sessoes_validas_apos', 'sincronizacao_auth_pendente')`;
  const ready = rows?.[0]?.ready === true;
  readiness.set(db, { checkedAt: Date.now(), ready });
  return ready;
}

export function accountSessionIsValid(
  authenticatedAt: string | undefined,
  validAfter: Date | null | undefined,
) {
  if (validAfter == null) return true;
  const started = authenticatedAt ? Date.parse(authenticatedAt) : Number.NaN;
  return Number.isFinite(started) && started > validAfter.getTime();
}
