import { z } from "zod";
import { id } from "../../core/security.js";

const revision = z.number().int().min(0).max(2147483647);
const name = z.string().trim().min(2).max(120);
export const adminQuery = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(50),
    q: z.string().trim().max(120).default(""),
    organizationId: id.optional(),
    eventId: id.optional(),
    actorId: id.optional(),
    status: z.string().trim().max(50).optional(),
    source: z.enum(["ORGANIZATION", "ACCESS", "PLATFORM"]).optional(),
    type: z.string().trim().max(80).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    active: z.enum(["true", "false", "all"]).optional(),
    kind: z.enum(["VOLUNTEER", "CAMPER"]).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.from && value.to && value.from > value.to)
      ctx.addIssue({
        code: "custom",
        path: ["to"],
        message: "A data final deve ser posterior à inicial.",
      });
  });
export type AdminQuery = z.infer<typeof adminQuery>;
export const settingsInput = z
  .object({
    name,
    supportEmail: z
      .union([z.literal(""), z.email().max(254)])
      .transform((value) => value.toLowerCase()),
    supportPhone: z
      .string()
      .trim()
      .max(30)
      .regex(/^[+\d ()-]*$/)
      .nullable(),
    revision,
  })
  .strict();
export const eventTypeInput = z
  .object({
    name,
    description: z.string().trim().max(1000).nullable().optional(),
    active: z.boolean().optional(),
  })
  .strict();
export const eventTypePatch = eventTypeInput
  .partial()
  .extend({ revision })
  .strict();
export const messageInput = z
  .object({
    name,
    kind: z.enum(["VOLUNTEER", "CAMPER"]),
    body: z.string().min(20).max(5000),
    active: z.boolean().optional(),
  })
  .strict();
export const messagePatch = messageInput
  .partial()
  .extend({ revision })
  .strict();
