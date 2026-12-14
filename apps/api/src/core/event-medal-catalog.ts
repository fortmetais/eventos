import type { Prisma } from "@prisma/client";

export async function eventMedalCatalogReady(db: Prisma.TransactionClient) {
  const [result] = await db.$queryRaw<{ ready: boolean }[]>`
    SELECT to_regclass('eventos.fluxos_medalha') IS NOT NULL
      AND to_regclass('eventos.modelos_medalha') IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = to_regclass('eventos.conferencias_participantes')
          AND attname = 'modelo_medalha_id' AND NOT attisdropped
      ) AS ready`;
  return result?.ready === true;
}
