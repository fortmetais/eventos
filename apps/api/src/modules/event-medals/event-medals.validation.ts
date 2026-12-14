import { z } from "zod";
import { id, pageQuery } from "../../core/security.js";

export const medalKind = z.enum(["VOLUNTEER", "CAMPER"]);
export const medalWorkflowStatus = z.enum([
  "ADMIN_REVIEW",
  "ORG_REVIEW",
  "ORG_CHANGES",
  "ADMIN_CHANGES",
  "APPROVED",
]);

const revision = z.number().int().min(0).max(2147483647);
const note = z.string().trim().min(3).max(1000).optional();
const approve = z
  .object({ action: z.literal("APPROVE"), designId: id, note, revision })
  .strict();
const changes = z
  .object({
    action: z.literal("REQUEST_CHANGES"),
    note: z.string().trim().min(3).max(1000),
    revision,
  })
  .strict();
const propose = z
  .object({
    action: z.literal("PROPOSE"),
    note,
    revision,
    labels: z.array(z.string().trim().min(1).max(80)).min(1).max(4).optional(),
  })
  .strict();

export const medalSubmission = z
  .object({
    eventId: id,
    kind: medalKind,
    requestType: z.enum(["SUBMIT", "CREATE"]),
    title: z.string().trim().min(3).max(100),
    brief: z.string().trim().min(10).max(2500),
    revision: revision.optional(),
  })
  .strict();

export const organizationMedalDecision = z.discriminatedUnion("action", [
  approve,
  changes,
]);
export const adminMedalDecision = z.discriminatedUnion("action", [
  approve,
  changes,
  propose,
]);
export const adminMedalQuery = pageQuery
  .extend({
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    organizationId: id.optional(),
    eventId: id.optional(),
    workflowId: id.optional(),
    kind: medalKind.optional(),
    status: medalWorkflowStatus.optional(),
  })
  .strict();
