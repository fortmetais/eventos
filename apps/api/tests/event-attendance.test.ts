import type { PrismaClient } from "@prisma/client";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import {
  attendanceEligibility,
  facAttendanceEventId,
} from "../src/modules/event-attendance/event-attendance.service.js";
import {
  markAttendanceInput,
  reviewAttendanceInput,
} from "../src/modules/event-attendance/event-attendance.validation.js";

const organizationId = "63b738e5-8a03-4a3b-a749-752f9f26c2ca";
const accountId = "f0a616dd-7650-4a0e-9279-6b4af114c659";
const registrationId = "548b866d-404d-4d40-8d90-96c1e4f7dbf2";
const path = `/api/v1/organizations/${organizationId}/events/${facAttendanceEventId}/attendance`;
const dates = ["2027-02-05", "2027-02-06"];
const day = (date: string, marks = {}) => ({
  date: new Date(date),
  arrival: false,
  participation: false,
  absent: false,
  ...marks,
});

describe("Validação da conferência de presença", () => {
  it("exige chegada antes da atividade para campistas e tarefa realizada para servos", () => {
    const arrival = day(dates[0], { arrival: true });
    const activity = day(dates[1], { participation: true });
    const reversedArrival = day(dates[1], { arrival: true });
    const reversedActivity = day(dates[0], { participation: true });
    expect(attendanceEligibility("CAMPER", [arrival], dates)).toBe(
      "INCOMPLETE",
    );
    expect(attendanceEligibility("CAMPER", [arrival, activity], dates)).toBe(
      "ELIGIBLE",
    );
    expect(
      attendanceEligibility(
        "CAMPER",
        [reversedArrival, reversedActivity],
        dates,
      ),
    ).toBe("INCOMPLETE");
    expect(attendanceEligibility("VOLUNTEER", [arrival], dates)).toBe(
      "INCOMPLETE",
    );
    expect(attendanceEligibility("VOLUNTEER", [activity], dates)).toBe(
      "ELIGIBLE",
    );
  });

  it("distingue ausência registrada de dias sem conferência", () => {
    const absences = dates.map((date) => day(date, { absent: true }));
    expect(attendanceEligibility("CAMPER", [absences[0]], dates)).toBe(
      "INCOMPLETE",
    );
    expect(attendanceEligibility("CAMPER", absences, dates)).toBe("ABSENT");
    const after = day("2027-02-07", { participation: true });
    expect(attendanceEligibility("VOLUNTEER", [after], dates)).toBe(
      "INCOMPLETE",
    );
  });

  it("rejeita ausência contraditória e requer justificativa para negar", () => {
    expect(
      markAttendanceInput.safeParse({
        revision: 1,
        mode: "TEST",
        arrival: true,
        participation: false,
        absent: true,
      }).success,
    ).toBe(false);
    expect(
      reviewAttendanceInput.safeParse({
        revision: 1,
        mode: "TEST",
        decision: "DENIED",
        reason: "  ",
      }).success,
    ).toBe(false);
  });
});

describe("Acesso ao piloto de conferência", () => {
  function expectOnlyInstallationChecks(queryRaw: ReturnType<typeof vi.fn>) {
    const statements = queryRaw.mock.calls.map(([parts]) =>
      (parts as TemplateStringsArray).join(""),
    );
    expect(statements).toEqual([
      expect.stringContaining("FROM information_schema.columns"),
      expect.stringContaining("to_regclass('eventos.conferencias_presenca')"),
    ]);
    expect(statements[0]).toContain(
      "table_schema = 'acesso' AND table_name = 'contas'",
    );
    expect(statements[0]).toContain("'sessoes_validas_apos'");
    expect(statements[0]).toContain("'bloqueado_em'");
    expect(statements[1]).toContain(
      "to_regclass('eventos.conferencias_participantes')",
    );
    expect(statements[1]).toContain("to_regclass('eventos.conferencias_dias')");
  }
  function testApp(platformAdmin = false) {
    const email = "participante@example.test";
    const transaction = vi.fn();
    const queryRaw = vi.fn().mockResolvedValue([{ ready: false }]);
    const app = createApp({
      db: {
        account: {
          upsert: vi
            .fn()
            .mockResolvedValue({ id: accountId, email, platformAdmin }),
        },
        $transaction: transaction,
        $queryRaw: queryRaw,
      } as unknown as PrismaClient,
      eventAttendance: { live: false },
      resolveIdentity: async () => ({ id: accountId, email }),
      rateLimits: false,
    });
    return { server: request(app), transaction, queryRaw };
  }

  it("exige administrador da plataforma para consultar e registrar presença, revisar ou simular", async () => {
    const { server, transaction } = testApp();
    const bearer = "Bearer teste";
    await server.get(`${path}?kind=VOLUNTEER`).expect(401);
    await server
      .get(`${path}?kind=VOLUNTEER`)
      .set("Authorization", bearer)
      .expect(403);
    await server
      .put(`${path}/${registrationId}/days/2027-02-05`)
      .set("Authorization", bearer)
      .expect(403);
    await server
      .put(`${path}/${registrationId}/review`)
      .set("Authorization", bearer)
      .expect(403);
    await server
      .post(`${path}/release`)
      .set("Authorization", bearer)
      .expect(403);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("mantém a consulta do perfil disponível durante a instalação para uma conta comum", async () => {
    const { server, queryRaw, transaction } = testApp();
    await server.get("/api/v1/me/event-medals").expect(401);
    await server
      .get("/api/v1/me/event-medals")
      .set("Authorization", "Bearer teste")
      .expect(200, []);
    expectOnlyInstallationChecks(queryRaw);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("mantém a consulta do perfil disponível para administrador durante a instalação", async () => {
    const { server, queryRaw, transaction } = testApp(true);
    await server
      .get("/api/v1/me/event-medals")
      .set("Authorization", "Bearer teste")
      .expect(200, []);
    expectOnlyInstallationChecks(queryRaw);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("bloqueia gravação de uma aba aberta em outro modo, mesmo com a mesma revisão", async () => {
    const { server, transaction } = testApp(true);
    const result = await server
      .post(`${path}/release`)
      .set("Authorization", "Bearer teste")
      .send({ mode: "LIVE", revision: 0, kind: "VOLUNTEER" })
      .expect(409);
    expect(result.body.error.code).toBe("ATTENDANCE_REVISION_CONFLICT");
    expect(transaction).not.toHaveBeenCalled();
  });
});
