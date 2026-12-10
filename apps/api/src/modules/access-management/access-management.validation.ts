import { z } from "zod";
import { id } from "../../core/security.js";
import { eventReference } from "../events/event-slug.js";
import { coordinationRoles } from "./access-management.types.js";

const role = z.enum(coordinationRoles);
export const accessQuerySchema = z
  .object({
    organizationId: id.optional(),
    eventId: id.optional(),
    eventReference: eventReference.optional(),
    q: z.string().trim().max(120).optional(),
    includeRegistrations: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .default(true),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine(
    (value) => !value.eventId || !value.eventReference,
    "Informe apenas uma referência de evento.",
  );
export const coordinationOptionsSchema = z
  .object({
    role: z.enum(["GENERAL_COORDINATOR", "TEAM_COORDINATOR"]),
    camperTeamId: id.optional(),
    q: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
  .refine(
    (value) => value.role === "TEAM_COORDINATOR" || !value.camperTeamId,
    "A coordenação geral pertence ao evento, sem equipe.",
  );
export const revisionSchema = z
  .object({ revision: z.number().int().min(0) })
  .strict();
export const departmentCoordinationSchema = z
  .object({
    enabled: z.boolean(),
    departmentId: id,
    grantId: id.nullable(),
    revision: z.number().int().min(0).nullable(),
  })
  .strict()
  .refine(
    (value) => (value.grantId === null) === (value.revision === null),
    "Informe o vínculo e a revisão atuais, ou ambos vazios.",
  );
export const createGrantSchema = z
  .object({
    role,
    accountId: id.optional(),
    sourceRegistrationId: id.optional(),
    departmentId: id.nullable().optional(),
    camperTeamId: id.nullable().optional(),
    status: z.enum(["PENDING_ACCOUNT", "ACTIVE"]).optional(),
  })
  .strict()
  .refine(
    (value) => Boolean(value.accountId || value.sourceRegistrationId),
    "Selecione uma conta ou inscrição de origem.",
  );
export const updateGrantSchema = z
  .object({
    revision: z.number().int().min(0),
    role: role.optional(),
    departmentId: id.nullable().optional(),
    camperTeamId: id.nullable().optional(),
  })
  .strict();
export const accessSettingsSchema = z
  .object({
    angelsDepartmentId: id.nullable(),
    revision: z.number().int().min(0),
  })
  .strict();
export const platformAccessSchema = z
  .object({
    platformAdmin: z.boolean(),
    revision: z.number().int().min(0),
    confirmed: z.literal(true),
  })
  .strict();
