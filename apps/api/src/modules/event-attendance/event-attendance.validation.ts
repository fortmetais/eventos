import { z } from "zod";

export const attendanceKind = z.enum(["VOLUNTEER", "CAMPER"]);
const revision = z.number().int().min(0).max(2147483647);
const mode = z.enum(["TEST", "LIVE"]);
const note = z.string().trim().max(500).optional();

export const attendanceQuery = z.object({ kind: attendanceKind }).strict();
export const attendanceDate = z.iso.date();

export const markAttendanceInput = z
  .object({
    revision,
    mode,
    arrival: z.boolean(),
    participation: z.boolean(),
    absent: z.boolean(),
    evidence: note,
  })
  .strict()
  .refine(
    ({ absent, arrival, participation }) =>
      !absent || (!arrival && !participation),
    {
      message: "Marque ausência ou participação neste dia.",
      path: ["absent"],
    },
  );

export const reviewAttendanceInput = z
  .object({
    revision,
    mode,
    decision: z.enum(["APPROVED", "DENIED"]),
    reason: note,
  })
  .strict()
  .refine(
    ({ decision, reason }) =>
      decision !== "DENIED" || (reason?.length ?? 0) >= 3,
    {
      message: "Informe o motivo da decisão.",
      path: ["reason"],
    },
  );

export const releaseAttendanceInput = z
  .object({
    revision,
    mode,
    kind: attendanceKind,
    medalDesignId: z.uuid().nullish(),
  })
  .strict();
