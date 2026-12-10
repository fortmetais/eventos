import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { id } from "./security.js";

type Database = PrismaClient | Prisma.TransactionClient;

export const organizationSlug = z
  .string()
  .trim()
  .min(3)
  .max(80)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use letras minúsculas, números e hífens entre palavras.",
  )
  .refine(
    (value) => !id.safeParse(value).success,
    "Escolha um endereço diferente do identificador da organização.",
  );
export const organizationAddressInput = z
  .object({
    slug: organizationSlug,
    expectedSlug: organizationSlug.nullable(),
  })
  .strict();

export async function organizationAddressesReady(db: Database) {
  const [row] = await db.$queryRaw<{ ready: boolean }[]>`
    SELECT to_regclass('organizacoes.enderecos') IS NOT NULL AS ready`;
  return row?.ready === true;
}

export async function organizationSlugs(db: Database, ids: readonly string[]) {
  if (!ids.length || !(await organizationAddressesReady(db)))
    return new Map<string, string>();
  const rows = await db.$queryRaw<{ id: string; slug: string }[]>`
    SELECT organizacao_id::text AS id, slug FROM organizacoes.enderecos
    WHERE atual AND organizacao_id IN (${Prisma.join([...new Set(ids)].map((value) => Prisma.sql`${value}::uuid`))})`;
  return new Map(rows.map(({ id, slug }) => [id, slug]));
}
