import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { OrganizationAuthorization } from "../src/core/access-policy.js";
import { authorizationSummary, canAction } from "../src/core/access-policy.js";
import {
  managesMeetingGroup,
  meetingScope,
} from "../src/modules/meetings/meetings.policy.js";
import {
  attendeeUpdateInput,
  groupInput,
  meetingCreateInput,
  meetingQuery,
  meetingUpdateInput,
} from "../src/modules/meetings/meetings.validation.js";

const eventId = randomUUID(),
  departmentId = randomUUID(),
  camperTeamId = randomUUID();
const context = (
  extra: Partial<OrganizationAuthorization> = {},
): OrganizationAuthorization => ({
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
  ...extra,
});
describe("Reuniões: escopo e contratos", () => {
  it("não transforma participação, Secretaria ou Saúde em gestão de reuniões", () => {
    for (const role of ["SECRETARY", "HEALTH"] as const) {
      const auth = context();
      auth.membership = {
        id: randomUUID(),
        organizationId: auth.organizationId,
        accountId: auth.actorId,
        role,
        active: true,
        functionId: null,
        healthEventIds: [eventId],
      };
      expect(canAction(auth, "meeting.manage", eventId)).toBe(false);
      expect(
        managesMeetingGroup(auth, eventId, { groupKind: "COORDINATORS" }),
      ).toBe(false);
    }
  });
  it("autoriza cada coordenador somente no grupo atribuído do mesmo evento", () => {
    const auth = context({
      grantEventIds: [eventId],
      departmentScopes: [{ id: departmentId, eventId }],
      camperTeamScopes: [{ id: camperTeamId, eventId }],
    });
    expect(canAction(auth, "meeting.read", eventId)).toBe(true);
    expect(
      managesMeetingGroup(auth, eventId, {
        groupKind: "DEPARTMENT",
        departmentId,
      }),
    ).toBe(true);
    expect(
      managesMeetingGroup(auth, randomUUID(), {
        groupKind: "DEPARTMENT",
        departmentId,
      }),
    ).toBe(false);
    expect(
      managesMeetingGroup(auth, eventId, {
        groupKind: "CAMPER_TEAM",
        camperTeamId,
      }),
    ).toBe(true);
    expect(
      managesMeetingGroup(auth, eventId, { groupKind: "COORDINATORS" }),
    ).toBe(false);
    expect(meetingScope(auth, eventId)).toMatchObject({
      organizationId: auth.organizationId,
      eventId,
      OR: expect.any(Array),
    });
  });
  it("mantém permissões de reuniões de um secretário coordenador no evento, sem escopo global", () => {
    const auth = context({
      grantEventIds: [eventId],
      fullRegistrationEventIds: null,
      departmentScopes: [{ id: departmentId, eventId }],
    });
    auth.membership = {
      id: randomUUID(),
      organizationId: auth.organizationId,
      accountId: auth.actorId,
      role: "SECRETARY",
      active: true,
      functionId: null,
      healthEventIds: [],
    };
    const summary = authorizationSummary(auth);
    expect(summary.permissions).not.toContain("meeting.manage");
    expect(summary.eventPermissions[eventId]).toContain("meeting.manage");
  });
  it("aceita um grupo por reunião e rejeita tentativas de mover o grupo na edição", () => {
    expect(
      groupInput.safeParse({
        groupKind: "DEPARTMENT",
        departmentId,
        camperTeamId,
      }).success,
    ).toBe(false);
    expect(
      groupInput.safeParse({ groupKind: "COORDINATORS", departmentId }).success,
    ).toBe(false);
    expect(
      meetingUpdateInput.safeParse({
        revision: 0,
        title: "Outro",
        departmentId,
      }).success,
    ).toBe(false);
    expect(
      meetingCreateInput.parse({
        groupKind: "CAMPER_TEAM",
        camperTeamId,
        title: "Preparação",
        startsAt: "2026-12-12T14:00:00-03:00",
      }).timeZone,
    ).toBe("America/Sao_Paulo");
  });
  it("filtra datas incluindo o dia inteiro no horário de Brasília", () => {
    const query = meetingQuery.parse({ from: "2026-12-12", to: "2026-12-12" });
    expect(new Date(query.from!).toISOString()).toBe(
      "2026-12-12T03:00:00.000Z",
    );
    expect(new Date(query.to!).toISOString()).toBe("2026-12-13T02:59:59.999Z");
    expect(
      meetingQuery.safeParse({ groupKey: "DEPARTMENT:manipulado" }).success,
    ).toBe(false);
    expect(
      meetingQuery.safeParse({ groupKey: `DEPARTMENT:${"-".repeat(36)}` })
        .success,
    ).toBe(false);
    expect(
      meetingQuery.safeParse({ groupKey: `DEPARTMENT:${departmentId}:extra` })
        .success,
    ).toBe(false);
  });
  it("exige revisão e dados válidos, sem permitir uma presença arbitrária", () => {
    expect(attendeeUpdateInput.safeParse({ presence: "PRESENT" }).success).toBe(
      false,
    );
    expect(
      attendeeUpdateInput.safeParse({ revision: 0, presence: "EXCUSED" })
        .success,
    ).toBe(false);
    expect(
      attendeeUpdateInput.safeParse({ revision: 0, notes: "a".repeat(5001) })
        .success,
    ).toBe(false);
    expect(
      attendeeUpdateInput.safeParse({
        revision: 0,
        notes: "Ausência informada",
      }).success,
    ).toBe(true);
  });
});
