import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import type { OrganizationAuthorization } from "../src/core/access-policy.js";
import {
  AccessManagementService,
  type DepartmentCoordinationRegistration,
} from "../src/modules/access-management/access-management.service.js";
import { departmentCoordinationSchema } from "../src/modules/access-management/access-management.validation.js";

function authorization(eventId = "event"): OrganizationAuthorization {
  return {
    actorId: "manager",
    organizationId: "org",
    options: { enabled: true },
    membership: null,
    platformAdmin: false,
    organizer: false,
    generalEventIds: [eventId],
    departmentIds: [],
    camperTeamIds: [],
    departmentScopes: [],
    camperTeamScopes: [],
    healthEventIds: [],
    grantEventIds: [eventId],
    visibleEventIds: [eventId],
    fullRegistrationEventIds: [eventId],
  };
}
function registration(
  index = 0,
  changes: Partial<DepartmentCoordinationRegistration> = {},
): DepartmentCoordinationRegistration {
  return {
    id: `registration-${index}`,
    accountId: `account-${index}`,
    teamId: "kitchen",
    status: "RECEIVED",
    campaign: {
      eventId: "event",
      kind: "VOLUNTEER",
      event: { organizationId: "org" },
    },
    ...changes,
  };
}
function grant(changes: Record<string, unknown> = {}) {
  return {
    id: "grant",
    organizationId: "org",
    eventId: "event",
    accountId: "account-0",
    sourceRegistrationId: "registration-0",
    departmentId: "kitchen",
    camperTeamId: null,
    role: "DEPARTMENT_COORDINATOR",
    status: "ACTIVE",
    revision: 2,
    event: { organizationId: "org", accessSettings: null },
    department: { eventId: "event" },
    camperTeam: null,
    sourceRegistration: {
      accountId: "account-0",
      teamId: "kitchen",
      status: "RECEIVED",
      campaign: { eventId: "event", kind: "VOLUNTEER" },
    },
    updatedAt: new Date("2026-12-09T10:00:00Z"),
    ...changes,
  };
}
function harness(
  grants: ReturnType<typeof grant>[] = [],
  ready = true,
  enabled = true,
) {
  const db = {
    $queryRaw: vi.fn().mockResolvedValue([{ ready }]),
    eventAccessGrant: { findMany: vi.fn().mockResolvedValue(grants) },
  };
  return {
    db,
    service: new AccessManagementService(db as unknown as PrismaClient, {
      enabled,
    }),
  };
}

describe("resumo de coordenação na listagem", () => {
  it("não acessa tabelas novas com flag desligada ou campanha de campistas", async () => {
    const off = harness([], true, false);
    expect(
      (
        await off.service.departmentCoordinationSummaries(
          "org",
          [registration()],
          authorization(),
        )
      ).size,
    ).toBe(0);
    expect(off.db.$queryRaw).not.toHaveBeenCalled();
    const camper = harness();
    expect(
      (
        await camper.service.departmentCoordinationSummaries(
          "org",
          [registration(0, { campaign: { eventId: "event", kind: "CAMPER" } })],
          authorization(),
        )
      ).size,
    ).toBe(0);
    expect(camper.db.$queryRaw).not.toHaveBeenCalled();
  });
  it("carrega concessões em lote para a página e entrega apenas o resumo operacional", async () => {
    const h = harness([grant()]);
    const result = await h.service.departmentCoordinationSummaries(
      "org",
      Array.from({ length: 20 }, (_, i) => registration(i)),
      authorization(),
    );
    expect(result.size).toBe(20);
    expect(result.get("registration-0")).toEqual({
      ready: true,
      canManage: true,
      checked: true,
      status: "ACTIVE",
      grantId: "grant",
      revision: 2,
      departmentId: "kitchen",
    });
    expect(result.get("registration-19")).toMatchObject({
      checked: false,
      status: null,
      grantId: null,
      revision: null,
    });
    expect(h.db.eventAccessGrant.findMany).toHaveBeenCalledTimes(1);
    expect(h.db.eventAccessGrant.findMany.mock.calls[0][0].where).toMatchObject(
      {
        organizationId: "org",
        role: "DEPARTMENT_COORDINATOR",
        eventId: { in: ["event"] },
        departmentId: { in: ["kitchen"] },
      },
    );
    expect(Object.keys(result.get("registration-0")!)).not.toContain(
      "accountId",
    );
  });
  it("reconhece concessão da mesma conta em outra inscrição sem misturar departamento ou papel", async () => {
    const h = harness([
      grant({ sourceRegistrationId: "another-registration" }),
      grant({ id: "other-department", departmentId: "other" }),
      grant({ id: "general", role: "GENERAL_COORDINATOR" }),
    ]);
    const result = await h.service.departmentCoordinationSummaries(
      "org",
      [registration()],
      authorization(),
    );
    expect(result.get("registration-0")).toMatchObject({
      checked: true,
      grantId: "grant",
    });
  });
  it("reserva sem conta aparece marcada sem virar acesso ativo e prevalece sobre histórico", async () => {
    const h = harness([
      grant({
        id: "revoked",
        status: "REVOKED",
        updatedAt: new Date("2026-12-10T10:00:00Z"),
      }),
      grant({
        accountId: null,
        status: "PENDING_ACCOUNT",
        sourceRegistration: {
          accountId: null,
          teamId: "kitchen",
          status: "RECEIVED",
          campaign: { eventId: "event", kind: "VOLUNTEER" },
        },
      }),
    ]);
    const result = await h.service.departmentCoordinationSummaries(
      "org",
      [registration(0, { accountId: null })],
      authorization(),
    );
    expect(result.get("registration-0")).toMatchObject({
      checked: true,
      status: "PENDING_ACCOUNT",
      grantId: "grant",
    });
  });
  it("papéis de leitura e gestão em outro evento não recebem poder de marcar", async () => {
    const h = harness([grant()]);
    const reader = { ...authorization(), generalEventIds: [] };
    expect(
      (
        await h.service.departmentCoordinationSummaries(
          "org",
          [registration()],
          reader,
        )
      ).get("registration-0"),
    ).toMatchObject({ checked: true, canManage: false });
    expect(
      (
        await h.service.departmentCoordinationSummaries(
          "org",
          [registration()],
          authorization("other-event"),
        )
      ).get("registration-0"),
    ).toMatchObject({ canManage: false });
  });
  it("origem suspensa ou inelegível fica desmarcada com revisão disponível para correção explícita", async () => {
    const h = harness([grant({ status: "SUSPENDED" })]);
    expect(
      (
        await h.service.departmentCoordinationSummaries(
          "org",
          [registration()],
          authorization(),
        )
      ).get("registration-0"),
    ).toMatchObject({
      checked: false,
      status: "SUSPENDED",
      grantId: "grant",
      revision: 2,
    });
  });
  it("falha fechada se a estrutura está ausente e não consulta concessões", async () => {
    const h = harness([], false);
    await expect(
      h.service.departmentCoordinationSummaries(
        "org",
        [registration()],
        authorization(),
      ),
    ).rejects.toMatchObject({ status: 503, code: "SCOPED_ACCESS_NOT_READY" });
    expect(h.db.eventAccessGrant.findMany).not.toHaveBeenCalled();
  });
});

describe("contrato do checkbox de coordenação", () => {
  const id = "10000000-0000-4000-8000-000000000001";
  it("exige estado esperado completo e não aceita promoção ou conta por parâmetro", () => {
    const input = {
      enabled: true,
      departmentId: id,
      grantId: null,
      revision: null,
    };
    expect(departmentCoordinationSchema.safeParse(input).success).toBe(true);
    expect(
      departmentCoordinationSchema.safeParse({ ...input, grantId: id }).success,
    ).toBe(false);
    expect(
      departmentCoordinationSchema.safeParse({ ...input, revision: 0 }).success,
    ).toBe(false);
    expect(
      departmentCoordinationSchema.safeParse({
        ...input,
        role: "GENERAL_COORDINATOR",
      }).success,
    ).toBe(false);
    expect(
      departmentCoordinationSchema.safeParse({ ...input, accountId: id })
        .success,
    ).toBe(false);
  });
});
