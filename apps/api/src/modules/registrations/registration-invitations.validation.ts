import { z } from "zod";
import { id, pageQuery } from "../../core/security.js";

const phone = z
  .string()
  .trim()
  .transform((value) => value.replace(/\D/g, ""))
  .pipe(z.string().regex(/^\d{10,13}$/, "Informe um telefone válido com DDD."));
export const createRegistrationInvitationSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2)
      .max(180)
      .transform((value) => value.replace(/\s+/g, " ")),
    teamId: id,
    phone: z.union([phone, z.literal("")]).optional(),
  })
  .strict();
export const invitationRevisionSchema = z
  .object({ revision: z.number().int().nonnegative() })
  .strict();
export const invitationDestinationSchema = invitationRevisionSchema.extend({
  teamId: id,
});
export const invitationCredentialSchema = z
  .object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
  .strict();
export const invitationListSchema = pageQuery.extend({
  q: z.string().trim().max(120).optional(),
});
