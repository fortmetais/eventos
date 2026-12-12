import { randomUUID } from "node:crypto";
import type { Membership, PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
  assertAction,
  assertEventAccess,
  assertRegistrationAccess,
  authorizationSummary,
  canAction,
  registrationSql,
  registrationWhere,
  reauthorize,
  resolveOrganizationAuthorization,
  type EffectiveGrantInput,
  type OrganizationAuthorization,
  type ScopedAction,
} from "../src/core/access-policy.js";

function context(
  overrides: Partial<OrganizationAuthorization> = {},
): OrganizationAuthorization {
  return {
    actorId: randomUUID(),
    organizationId: randomUUID(),
    options: { enabled: true },
    membership: null,
    platformAdmin: false,
    organizer: false,
    generalEventIds: [],
    departmentIds: [],
    camperTeamIds: [],
    departmentScopes: [],
    camperTeamScopes: [],
    healthEventIds: [],
    grantEventIds: [],
    visibleEventIds: [],
    fullRegistrationEventIds: [],
    ...overrides,
  };
}
function membership(
  auth: OrganizationAuthorization,
  role: Membership["role"],
  extra: Partial<Membership> = {},
): Membership {
  return {
    id: randomUUID(),
    accountId: auth.actorId,
    organizationId: auth.organizationId,
    role,
    active: true,
    functionId: null,
    healthEventIds: [],
    ...extra,
  };
}
function general(
  auth: OrganizationAuthorization,
  eventId = randomUUID(),
): OrganizationAuthorization {
  return {
    ...auth,
    generalEventIds: [eventId],
    grantEventIds: [eventId],
    visibleEventIds: [eventId],
    fullRegistrationEventIds: [eventId],
  };
}
function grant(
  auth: OrganizationAuthorization,
  eventId: string,
): EffectiveGrantInput {
  return {
    organizationId: auth.organizationId,
    eventId,
    accountId: auth.actorId,
    role: "GENERAL_COORDINATOR",
    status: "ACTIVE",
    departmentId: null,
    camperTeamId: null,
    event: { organizationId: auth.organizationId, accessSettings: null },
    sourceRegistration: null,
  };
}
function database(
  auth: OrganizationAuthorization,
  stored: Membership | null = null,
  grants: EffectiveGrantInput[] = [],
) {
  return {
    organization: { findUnique: vi.fn().mockResolvedValue({ active: true }) },
    account: {
      findUnique: vi.fn().mockResolvedValue({ platformAdmin: false }),
    },
    membership: { findUnique: vi.fn().mockResolvedValue(stored) },
    eventAccessGrant: { findMany: vi.fn().mockResolvedValue(grants) },
    $queryRaw: vi.fn().mockResolvedValue([{ ready: true }]),
  };
}

describe("Matriz de permissões por vínculo", () => {
  it("Secretaria e coordenação geral somam permissões sem promover o evento a poder global", () => {
    const auth = general(context());
    const eventId = auth.generalEventIds[0];
    const healthEventId = randomUUID();
    auth.membership = membership(auth, "SECRETARY", {
      healthEventIds: [healthEventId],
    });
    auth.visibleEventIds = null;
    auth.fullRegistrationEventIds = null;
    auth.healthEventIds = [healthEventId];
    const summary = authorizationSummary(auth);
    expect(summary.permissions).toEqual(
      expect.arrayContaining([
        "event.read",
        "registration.read",
        "registration.decide",
        "guardian.manage",
      ]),
    );
    for (const action of [
      "registration.correct",
      "registration.correctionHistory.read",
      "registration.paymentReceipts.read",
      "registration.paymentReceipts.upload",
      "registration.assign",
      "team.manage",
      "notice.manage",
      "access.manage",
    ] as ScopedAction[]) {
      expect(summary.permissions, action).not.toContain(action);
      expect(summary.eventPermissions[eventId], action).toContain(action);
      expect(summary.eventPermissions[healthEventId], action).not.toContain(
        action,
      );
      expect(canAction(auth, action, healthEventId), action).toBe(false);
    }
    expect(summary.eventPermissions[healthEventId]).toContain("health.read");
    expect(summary.eventPermissions[eventId]).not.toContain("health.read");
  });
  it("coordenação geral opera somente no evento atribuído e não altera a organização ou a configuração", () => {
    const auth = general(context()),
      eventId = auth.generalEventIds[0],
      otherEvent = randomUUID();
    const allowed: ScopedAction[] = [
      "event.read",
      "registration.read",
      "registration.paymentReceipts.read",
      "registration.paymentReceipts.upload",
      "registration.decide",
      "registration.correct",
      "registration.correctionHistory.read",
      "registration.assign",
      "team.manage",
      "notice.manage",
      "guardian.manage",
      "access.manage",
    ];
    for (const action of allowed) {
      expect(canAction(auth, action, eventId), action).toBe(true);
      expect(canAction(auth, action, otherEvent), action).toBe(false);
    }
    for (const action of [
      "event.configure",
      "form.manage",
      "message.manage",
      "organization.manage",
      "import.manage",
      "health.read",
      "registration.paymentReceipts.manage",
    ] as ScopedAction[])
      expect(() => assertAction(auth, action, eventId), action).toThrow();
    expect(() => assertEventAccess(auth, otherEvent)).toThrow();
  });

  it("coordenadores de departamento e equipe podem ler e anexar comprovantes sem poderes globais de organização", () => {
    const eventId = randomUUID(),
      departmentId = randomUUID(),
      teamId = randomUUID();
    for (const auth of [
      context({
        departmentIds: [departmentId],
        departmentScopes: [{ id: departmentId, eventId }],
        grantEventIds: [eventId],
        visibleEventIds: [eventId],
      }),
      context({
        camperTeamIds: [teamId],
        camperTeamScopes: [{ id: teamId, eventId }],
        grantEventIds: [eventId],
        visibleEventIds: [eventId],
      }),
    ]) {
      expect(canAction(auth, "registration.read", eventId)).toBe(true);
      for (const action of [
        "registration.paymentReceipts.read",
        "registration.paymentReceipts.upload",
      ] as ScopedAction[]) {
        expect(canAction(auth, action, eventId)).toBe(true);
        expect(canAction(auth, action, randomUUID())).toBe(false);
      }
      for (const action of [
        "registration.decide",
        "registration.correct",
        "registration.correctionHistory.read",
        "registration.paymentReceipts.manage",
        "registration.assign",
        "team.manage",
        "notice.manage",
        "guardian.manage",
        "health.read",
        "access.manage",
        "organization.manage",
      ] as ScopedAction[])
        expect(canAction(auth, action, eventId), action).toBe(false);
      expect(authorizationSummary(auth)).toMatchObject({
        permissions: [],
        canManageAccess: false,
      });
    }
  });

  it("preserva Secretaria restrita/irrestrita e mantém saúde como concessão independente", () => {
    const auth = context(),
      healthEvent = randomUUID(),
      otherEvent = randomUUID();
    const secretary = {
      ...auth,
      membership: membership(auth, "SECRETARY"),
      visibleEventIds: null,
      fullRegistrationEventIds: null,
    };
    expect(canAction(secretary, "registration.decide", otherEvent)).toBe(true);
    expect(
      canAction(
        { ...secretary, options: { enabled: true, restrictedDecisions: true } },
        "registration.decide",
        otherEvent,
      ),
    ).toBe(false);
    expect(canAction(secretary, "guardian.manage", otherEvent)).toBe(true);
    for (const action of [
      "registration.paymentReceipts.read",
      "registration.paymentReceipts.upload",
      "registration.paymentReceipts.manage",
    ] as ScopedAction[])
      expect(canAction(secretary, action, otherEvent), action).toBe(false);
    expect(
      canAction(secretary, "registration.correctionHistory.read", otherEvent),
    ).toBe(false);
    expect(canAction(secretary, "health.read", healthEvent)).toBe(false);
    const assigned = { ...general(secretary), healthEventIds: [healthEvent] };
    expect(canAction(assigned, "health.read", healthEvent)).toBe(true);
    expect(
      canAction(assigned, "health.read", assigned.generalEventIds[0]),
    ).toBe(false);
    expect(canAction(assigned, "registration.correct", healthEvent)).toBe(
      false,
    );
  });

  it("administrador e organizador mantêm ações completas dentro do contexto da organização", () => {
    for (const auth of [
      context({
        platformAdmin: true,
        visibleEventIds: null,
        fullRegistrationEventIds: null,
      }),
      context({
        organizer: true,
        visibleEventIds: null,
        fullRegistrationEventIds: null,
      }),
    ]) {
      const eventId = randomUUID();
      for (const action of [
        "health.read",
        "event.configure",
        "form.manage",
        "import.manage",
        "organization.manage",
        "access.manage",
        "registration.correctionHistory.read",
        "registration.paymentReceipts.manage",
      ] as ScopedAction[])
        expect(canAction(auth, action, eventId)).toBe(true);
      expect(() =>
        assertRegistrationAccess(auth, {
          campaign: {
            eventId,
            kind: "VOLUNTEER",
            event: { organizationId: randomUUID() },
          },
        }),
      ).toThrow();
    }
  });

  it("o resumo não transforma poderes de um evento em permissões globais", () => {
    const auth = general(context()),
      healthEvent = randomUUID();
    auth.healthEventIds = [healthEvent];
    auth.visibleEventIds = [...auth.grantEventIds, healthEvent];
    const summary = authorizationSummary(auth);
    expect(summary.permissions).toEqual([]);
    expect(summary.eventPermissions[auth.generalEventIds[0]]).toContain(
      "registration.decide",
    );
    expect(summary.eventPermissions[auth.generalEventIds[0]]).not.toContain(
      "health.read",
    );
    expect(summary.eventPermissions[healthEvent]).toContain("health.read");
    expect(summary.eventPermissions[healthEvent]).not.toContain(
      "registration.decide",
    );
    expect(summary.canManageAccess).toBe(true);
  });
});

describe("Filtros de registro e isolamento", () => {
  it("Prisma e SQL incluem organização, evento, público e própria inscrição sem ampliar o ramo", () => {
    const eventId = randomUUID(),
      departmentId = randomUUID(),
      teamId = randomUUID();
    const auth = context({
      departmentIds: [departmentId],
      departmentScopes: [{ id: departmentId, eventId }],
      camperTeamIds: [teamId],
      camperTeamScopes: [{ id: teamId, eventId }],
      grantEventIds: [eventId],
      visibleEventIds: [eventId],
    });
    const where = registrationWhere(auth);
    expect(where).toMatchObject({
      AND: [
        { campaign: { event: { organizationId: auth.organizationId } } },
        {
          OR: expect.arrayContaining([
            { teamId: departmentId, campaign: { eventId, kind: "VOLUNTEER" } },
            { camperTeamId: teamId, campaign: { eventId, kind: "CAMPER" } },
            {
              accountId: auth.actorId,
              campaign: { eventId: { in: [eventId] } },
            },
          ]),
        },
      ],
    });
    const sql = registrationSql(auth);
    expect(sql.sql).toContain("c.publico::text='SERVO'");
    expect(sql.sql).toContain("c.publico::text='CAMPISTA'");
    expect(sql.values).toEqual(
      expect.arrayContaining([auth.actorId, eventId, departmentId, teamId]),
    );
    expect(() => registrationSql(auth, "r; DROP TABLE x")).toThrow();
    expect(registrationSql(context()).sql).toBe("FALSE");
    expect(registrationSql(undefined).sql).toBe("TRUE");
  });

  it("não aceita vínculo de departamento no público errado, outro evento ou outra organização", () => {
    const eventId = randomUUID(),
      departmentId = randomUUID(),
      auth = context({
        departmentIds: [departmentId],
        departmentScopes: [{ id: departmentId, eventId }],
        grantEventIds: [eventId],
        visibleEventIds: [eventId],
      });
    const ficha = {
      teamId: departmentId,
      campaign: {
        eventId,
        kind: "VOLUNTEER",
        event: { organizationId: auth.organizationId },
      },
    };
    expect(() => assertRegistrationAccess(auth, ficha)).not.toThrow();
    expect(() =>
      assertRegistrationAccess(auth, {
        ...ficha,
        campaign: { ...ficha.campaign, kind: "CAMPER" },
      }),
    ).toThrow();
    expect(() =>
      assertRegistrationAccess(auth, {
        ...ficha,
        campaign: { ...ficha.campaign, kind: undefined },
      }),
    ).toThrow();
    expect(() =>
      assertRegistrationAccess(auth, {
        ...ficha,
        campaign: { ...ficha.campaign, eventId: randomUUID() },
      }),
    ).toThrow();
    expect(() =>
      assertRegistrationAccess(auth, {
        ...ficha,
        campaign: {
          ...ficha.campaign,
          event: { organizationId: randomUUID() },
        },
      }),
    ).toThrow();
    expect(() =>
      assertRegistrationAccess(auth, {
        accountId: auth.actorId,
        campaign: { eventId, kind: "VOLUNTEER" },
      }),
    ).not.toThrow();
    expect(() =>
      assertRegistrationAccess(auth, {
        accountId: auth.actorId,
        campaign: { eventId: randomUUID(), kind: "VOLUNTEER" },
      }),
    ).toThrow();
  });

  it("um vínculo de equipe de campistas não pode ser aplicado a ficha de servo", () => {
    const eventId = randomUUID(),
      teamId = randomUUID();
    const auth = context({
      camperTeamIds: [teamId],
      camperTeamScopes: [{ id: teamId, eventId }],
      grantEventIds: [eventId],
    });
    const ficha = {
      camperTeamId: teamId,
      campaign: { eventId, kind: "CAMPER" },
    };
    expect(() => assertRegistrationAccess(auth, ficha)).not.toThrow();
    expect(() =>
      assertRegistrationAccess(auth, {
        ...ficha,
        campaign: { eventId, kind: "VOLUNTEER" },
      }),
    ).toThrow();
    expect(() =>
      assertRegistrationAccess(auth, {
        ...ficha,
        campaign: { eventId: randomUUID(), kind: "CAMPER" },
      }),
    ).toThrow();
  });
});

describe("Resolução e revalidação da autoridade", () => {
  it("combina eventos de saúde e coordenação sem transformar Saúde em Organizador", async () => {
    const auth = context(),
      eventId = randomUUID(),
      healthEvent = randomUUID();
    const db = database(
      auth,
      membership(auth, "HEALTH", { healthEventIds: [healthEvent] }),
      [grant(auth, eventId)],
    );
    const resolved = await resolveOrganizationAuthorization(
      db as unknown as PrismaClient,
      auth.actorId,
      auth.organizationId,
      { enabled: true },
    );
    expect(resolved.visibleEventIds).toEqual(
      expect.arrayContaining([eventId, healthEvent]),
    );
    expect(resolved.fullRegistrationEventIds).toEqual([eventId]);
    expect(resolved.organizer).toBe(false);
    expect(db.eventAccessGrant.findMany.mock.calls[0][0].where).toEqual({
      organizationId: auth.organizationId,
      accountId: auth.actorId,
      status: "ACTIVE",
    });
  });

  it("a flag desligada não consulta estruturas novas e a infraestrutura ausente falha de modo fechado", async () => {
    const auth = context(),
      db = database(auth, membership(auth, "ORGANIZER"));
    await resolveOrganizationAuthorization(
      db as unknown as PrismaClient,
      auth.actorId,
      auth.organizationId,
      { enabled: false },
    );
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(db.eventAccessGrant.findMany).not.toHaveBeenCalled();
    db.$queryRaw.mockResolvedValue([{ ready: false }]);
    await expect(
      resolveOrganizationAuthorization(
        db as unknown as PrismaClient,
        auth.actorId,
        auth.organizationId,
        { enabled: true },
      ),
    ).rejects.toMatchObject({ status: 503, code: "SCOPED_ACCESS_NOT_READY" });
    expect(db.eventAccessGrant.findMany).not.toHaveBeenCalled();
  });

  it("ignora associação inativa e concessões sem conta ativa válida", async () => {
    const auth = context(),
      eventId = randomUUID();
    const db = database(
      auth,
      membership(auth, "ORGANIZER", { active: false }),
      [{ ...grant(auth, eventId), status: "SUSPENDED" }],
    );
    await expect(
      resolveOrganizationAuthorization(
        db as unknown as PrismaClient,
        auth.actorId,
        auth.organizationId,
        { enabled: true },
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("revalida o evento vinculado após bloquear organização e nega contexto antigo apesar de outro evento autorizado", async () => {
    const old = general(context()),
      oldEvent = old.generalEventIds[0],
      otherEvent = randomUUID();
    old.boundEventId = oldEvent;
    const db = database(old, null, [grant(old, otherEvent)]);
    await expect(
      reauthorize(db as unknown as PrismaClient, old, "registration.decide"),
    ).rejects.toMatchObject({ status: 404 });
    expect(db.$queryRaw.mock.calls[0][0].join("")).toContain("FOR UPDATE");
    expect(db.eventAccessGrant.findMany).toHaveBeenCalledTimes(1);
    const fresh = await reauthorize(
      db as unknown as PrismaClient,
      old,
      "registration.decide",
      otherEvent,
    );
    expect(fresh.boundEventId).toBe(otherEvent);
    expect(fresh.generalEventIds).toEqual([otherEvent]);
  });

  it("revogação para Secretaria restrita não mantém a decisão de um contexto de coordenação antigo", async () => {
    const old = general(context());
    old.options.restrictedDecisions = true;
    old.boundEventId = old.generalEventIds[0];
    const db = database(old, membership(old, "SECRETARY"));
    await expect(
      reauthorize(db as unknown as PrismaClient, old, "registration.decide"),
    ).rejects.toMatchObject({ status: 403, code: "SCOPED_ACCESS_DENIED" });
  });
});
