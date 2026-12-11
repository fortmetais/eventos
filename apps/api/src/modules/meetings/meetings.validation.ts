import { z } from "zod";
import { id, pageQuery } from "../../core/security.js";

export const groupKind = z.enum(["DEPARTMENT", "CAMPER_TEAM", "COORDINATORS"]);
export const meetingStatus = z.enum(["OPEN", "COMPLETED", "CANCELLED"]);
export const presence = z.enum(["NOT_MARKED", "PRESENT", "ABSENT"]);
const departmentIds = z
  .array(id.transform((value) => value.toLowerCase()))
  .min(1)
  .transform((values) => [...new Set(values)]);
const groupFields = {
  groupKind,
  departmentId: id.nullish(),
  departmentIds: departmentIds.optional(),
  camperTeamId: id.nullish(),
};
function validGroup(value: MeetingGroup) {
  if (value.groupKind === "DEPARTMENT") {
    return (
      !value.camperTeamId &&
      Boolean(value.departmentId) !== Boolean(value.departmentIds)
    );
  }
  return (
    !value.departmentId &&
    !value.departmentIds &&
    Boolean(value.camperTeamId) === (value.groupKind === "CAMPER_TEAM")
  );
}
export const groupSchema = z.object(groupFields).strict();
const invalidGroup = {
  message: "Selecione os departamentos ou um grupo para a reunião.",
};
export const groupInput = groupSchema.refine(validGroup, invalidGroup);
export const candidateGroupQuery = groupSchema
  .extend({
    departmentIds: z
      .string()
      .transform((value) => value.split(","))
      .pipe(departmentIds)
      .optional(),
  })
  .refine(validGroup, invalidGroup);
const startsAt = z.iso.datetime({ offset: true });
const notes = z.string().max(5000);
const revision = z.number().int().min(0);
const identityKey = z
  .string()
  .regex(/^(person|account|invitation):[a-f0-9-]{36}$/i);
export const meetingCreateInput = z
  .object({
    ...groupFields,
    title: z.string().trim().min(1).max(180),
    startsAt,
    timeZone: z.literal("America/Sao_Paulo").default("America/Sao_Paulo"),
    notes: notes.default(""),
    participantKeys: z.array(identityKey).max(10000).optional(),
  })
  .strict()
  .refine(validGroup, invalidGroup)
  .refine(
    (value) =>
      value.groupKind === "COORDINATORS" || value.participantKeys === undefined,
    {
      message:
        "Reuniões de departamento ou equipe incluem todos os membros elegíveis.",
    },
  );
export const meetingUpdateInput = z
  .object({
    revision,
    title: z.string().trim().min(1).max(180).optional(),
    startsAt: startsAt.optional(),
    notes: notes.optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.title !== undefined ||
      v.startsAt !== undefined ||
      v.notes !== undefined,
    { message: "Informe a alteração." },
  );
export const attendeeUpdateInput = z
  .object({ revision, presence: presence.optional(), notes: notes.optional() })
  .strict()
  .refine((v) => v.presence !== undefined || v.notes !== undefined, {
    message: "Informe a alteração.",
  });
export const lifecycleInput = z
  .object({ revision, action: z.enum(["complete", "reopen", "cancel"]) })
  .strict();
export const rosterPreviewInput = z.object({ revision }).strict();
export const rosterInput = z
  .object({
    revision,
    addKeys: z.array(identityKey).max(10000),
    removeIds: z.array(id).max(10000),
  })
  .strict();
const dateBoundary = (end: boolean) =>
  z
    .union([z.iso.date(), startsAt])
    .transform((value) =>
      value.length === 10
        ? `${value}T${end ? "23:59:59.999" : "00:00:00.000"}-03:00`
        : value,
    );
export const meetingQuery = pageQuery.extend({
  q: z.string().trim().max(180).optional(),
  status: meetingStatus.optional(),
  groupKey: z
    .string()
    .refine(
      (value) =>
        value === "COORDINATORS" ||
        (/^(DEPARTMENT|CAMPER_TEAM):/.test(value) &&
          value.split(":").length === 2 &&
          id.safeParse(value.split(":")[1]).success),
      { message: "Grupo inválido." },
    )
    .optional(),
  from: dateBoundary(false).optional(),
  to: dateBoundary(true).optional(),
});
export const meetingDetailQuery = z.object({
  attendance: z.literal("summary").optional(),
});
export const meetingAttendanceQuery = pageQuery.extend({
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  q: z.string().trim().max(180).optional(),
  presence: presence.optional(),
  departmentId: z
    .union([
      id.transform((value) => value.toLowerCase()),
      z.literal("unassigned"),
    ])
    .optional(),
});
export type MeetingAttendanceFilters = z.infer<typeof meetingAttendanceQuery>;
export type MeetingDetailMode = z.infer<
  typeof meetingDetailQuery
>["attendance"];
export type MeetingGroup = z.infer<typeof groupSchema>;
