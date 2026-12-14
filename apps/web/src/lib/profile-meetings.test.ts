import { describe, expect, it } from "vitest";
import { profileMeetingDestination } from "./profile-meetings";
import type { Access, OwnRegistration, ScopeOrganization } from "./types";

function registration(): OwnRegistration {
  return {
    id: "registration",
    protocol: "INS-EXAMPLE",
    status: "CANCELLED",
    snapshot: {},
    createdAt: "2026-12-14",
    team: null,
    campaign: {
      kind: "VOLUNTEER",
      event: {
        id: "event",
        slug: "fac-2027",
        name: "Encontro de teste",
        startsAt: "2027-02-05",
        endsAt: "2027-02-09",
        organization: {
          id: "org",
          slug: "paroquia-fac",
          name: "Paróquia de teste",
        },
      },
    },
  };
}
function access(): Access {
  return {
    account: {
      id: "account",
      email: "pessoa@example.test",
      platformAdmin: false,
      profile: {},
    },
    organizations: [],
  };
}
function scope(role = "TEAM_COORDINATOR"): ScopeOrganization {
  return {
    organizationId: "org",
    organization: {
      id: "org",
      name: "Paróquia de teste",
      kind: "PARISH",
      city: "Loanda",
      state: "PR",
      active: true,
    },
    membership: null,
    authorization: {
      roleLabel: "Coordenação",
      scopedRole: role,
      permissions: [],
      eventPermissions: { event: ["event.read", "registration.read"] },
      visibleEventIds: ["event"],
      departmentIds: [],
      camperTeamIds: [],
      canManageAccess: false,
    },
  };
}

describe("Destino dos encontros do perfil", () => {
  it("abre o evento público para participante, inclusive inscrição cancelada", () => {
    expect(profileMeetingDestination(registration(), access())).toEqual({
      to: "/eventos/fac-2027",
      kind: "event",
    });
    expect(profileMeetingDestination(registration(), null).kind).toBe("event");
  });
  it.each([
    "GENERAL_COORDINATOR",
    "DEPARTMENT_COORDINATOR",
    "TEAM_COORDINATOR",
  ])(
    "abre a visão geral do evento autorizado para %s sem depender da inscrição ativa",
    (role) => {
      const user = {
        ...access(),
        scopedAccessEnabled: true,
        scopeOrganizations: [scope(role)],
      };
      expect(profileMeetingDestination(registration(), user)).toEqual({
        to: "/organizacao/paroquia-fac?evento=fac-2027",
        kind: "overview",
      });
    },
  );
  it("não usa coordenação de outro evento ou organização", () => {
    const user = {
      ...access(),
      scopedAccessEnabled: true,
      scopeOrganizations: [scope()],
    };
    user.scopeOrganizations[0].authorization.eventPermissions = {
      another: ["event.read", "registration.read"],
    };
    expect(profileMeetingDestination(registration(), user).kind).toBe("event");
    user.scopeOrganizations[0] = { ...scope(), organizationId: "another-org" };
    expect(profileMeetingDestination(registration(), user).kind).toBe("event");
  });
  it("ignora rótulos e nomes de equipes que não concedem permissão", () => {
    const item = registration();
    item.team = { name: "Coordenador geral" };
    item.snapshot.answers = { coordenador: true };
    const user = {
      ...access(),
      scopedAccessEnabled: true,
      scopeOrganizations: [scope("GENERAL_COORDINATOR")],
    };
    user.scopeOrganizations[0].authorization.eventPermissions = {};
    expect(profileMeetingDestination(item, user).kind).toBe("event");
  });
  it("não exibe acesso ao evento fora do alcance visível", () => {
    const selected = scope();
    selected.authorization.permissions = ["event.read"];
    selected.authorization.visibleEventIds = ["another-event"];
    expect(
      profileMeetingDestination(registration(), {
        ...access(),
        scopedAccessEnabled: true,
        scopeOrganizations: [selected],
      }).kind,
    ).toBe("event");
  });
  it("usa apenas as permissões atuais quando o acesso por alcance está habilitado", () => {
    const user = access();
    user.organizations = [
      {
        id: "member",
        organizationId: "org",
        accountId: "account",
        role: "ORGANIZER",
        active: true,
        healthEventIds: [],
        organization: scope().organization,
      },
    ];
    expect(profileMeetingDestination(registration(), user).kind).toBe(
      "overview",
    );
    expect(
      profileMeetingDestination(registration(), {
        ...user,
        scopedAccessEnabled: true,
      }).kind,
    ).toBe("event");
    expect(
      profileMeetingDestination(registration(), user, {
        scopedAccessEnabled: true,
      }).kind,
    ).toBe("event");
    user.organizations[0].active = false;
    expect(profileMeetingDestination(registration(), user).kind).toBe("event");
  });
  it("preserva a entrada administrativa sem vínculo organizacional", () => {
    const user = access();
    user.account.platformAdmin = true;
    expect(profileMeetingDestination(registration(), user).kind).toBe(
      "overview",
    );
  });
  it("suporta UUIDs e respostas antigas sem inferir organização pelo nome", () => {
    const item = registration();
    item.campaign.event.slug = null;
    item.campaign.event.organization.slug = null;
    const user = access();
    user.account.platformAdmin = true;
    expect(profileMeetingDestination(item, user).to).toBe(
      "/organizacao/org?evento=event",
    );
    delete item.campaign.event.organization.id;
    expect(profileMeetingDestination(item, user)).toEqual({
      to: "/eventos/event",
      kind: "event",
    });
  });
});
