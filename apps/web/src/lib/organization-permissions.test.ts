import { describe, expect, it } from "vitest";
import type { Membership } from "./types";
import {
  canOrganizationAction,
  hasOrganizationAction,
} from "./organization-permissions";

const member = (role: Membership["role"]) =>
  ({ role, active: true, healthEventIds: ["event-health"] }) as Membership;

describe("capacidades de organização", () => {
  it("preserva as permissões legadas e sua liberação de decisões", () => {
    expect(
      canOrganizationAction(
        { membership: member("ORGANIZER") },
        "registration.correct",
      ),
    ).toBe(true);
    expect(
      canOrganizationAction(
        { membership: member("SECRETARY") },
        "registration.decide",
        "event-a",
        { eventsEnabled: false },
      ),
    ).toBe(false);
    expect(
      canOrganizationAction(
        { membership: member("SECRETARY") },
        "registration.decide",
        "event-a",
        { eventsEnabled: true },
      ),
    ).toBe(true);
    expect(
      canOrganizationAction(
        { membership: member("HEALTH") },
        "health.read",
        "event-health",
      ),
    ).toBe(true);
    expect(
      canOrganizationAction(
        { membership: member("HEALTH") },
        "health.read",
        "event-other",
      ),
    ).toBe(false);
  });
  it("usa o evento da capacidade sem simular Organizador ou herdar outro ramo", () => {
    const context = {
      membership: null,
      authorization: {
        roleLabel: "Coordenação geral",
        scopedRole: "GENERAL_COORDINATOR",
        permissions: [],
        eventPermissions: {
          "event-a": ["registration.read", "registration.decide"],
          "event-b": ["registration.read"],
        },
        visibleEventIds: ["event-a", "event-b"],
        departmentIds: [],
        camperTeamIds: [],
        canManageAccess: true,
      },
    };
    expect(hasOrganizationAction(context, "registration.decide")).toBe(true);
    expect(
      canOrganizationAction(context, "registration.decide", "event-a"),
    ).toBe(true);
    expect(
      canOrganizationAction(context, "registration.decide", "event-b"),
    ).toBe(false);
    expect(canOrganizationAction(context, "registration.decide")).toBe(false);
    expect(canOrganizationAction(context, "health.read", "event-a")).toBe(
      false,
    );
  });
  it("não usa o perfil legado como fallback quando a API forneceu capacidades", () => {
    const context = {
      membership: member("ORGANIZER"),
      authorization: {
        roleLabel: "Acesso suspenso",
        scopedRole: null,
        permissions: [],
        eventPermissions: {},
        visibleEventIds: [],
        departmentIds: [],
        camperTeamIds: [],
        canManageAccess: false,
      },
    };
    expect(canOrganizationAction(context, "organization.manage")).toBe(false);
    expect(hasOrganizationAction(context, "registration.read")).toBe(false);
  });
});
