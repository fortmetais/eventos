import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  pendingInvitation,
  rememberInvitation,
  loginDestination,
  organizationDestination,
} from "./navigation";
import type { Access, ScopeOrganization } from "./types";

function scope(organizationId: string): ScopeOrganization {
  return {
    organizationId,
    organization: {
      id: organizationId,
      name: "Organização de teste",
      kind: "PARISH",
      city: "Loanda",
      state: "PR",
      active: true,
    },
    membership: null,
    authorization: {
      roleLabel: "Coordenação",
      scopedRole: "GENERAL_COORDINATOR",
      permissions: [],
      eventPermissions: {},
      visibleEventIds: [],
      departmentIds: [],
      camperTeamIds: [],
      canManageAccess: true,
    },
  };
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
describe("Contexto temporário do convite", () => {
  it("considera organizações de coordenação e remove duplicidades de vínculos legados", () => {
    const access = {
      account: {
        id: "manager",
        email: "manager@example.test",
        profile: {},
        platformAdmin: false,
      },
      organizations: [{ organizationId: "org-a" }],
      scopeOrganizations: [scope("org-a")],
    } as Access;
    expect(organizationDestination(access)).toBe("/organizacao/org-a");
    access.scopeOrganizations!.push(scope("org-b"));
    expect(organizationDestination(access)).toBe("/organizacao");
    access.organizations = [];
    access.scopeOrganizations = [scope("org-b")];
    expect(loginDestination(access, null)).toBe("/organizacao/org-b");
    access.scopeOrganizations[0].organization.slug = "paroquia-fac";
    expect(loginDestination(access, null)).toBe("/organizacao/paroquia-fac");
    const savedDestination =
      "/organizacao/org-b/inscricoes?evento=fac-2027#ficha";
    expect(loginDestination(access, savedDestination)).toBe(savedDestination);
  });
  it("retoma a Gestão de acessos pela URL e usa a entrada de coordenação sem assumir Organizador", () => {
    const access = {
      account: {
        id: "manager",
        email: "manager@example.test",
        profile: {},
        platformAdmin: false,
      },
      organizations: [],
      scopeOrganizations: [scope("org-evento")],
      scopedAccessEnabled: true,
      accessManagement: {
        available: true,
        canManage: true,
        managerKind: "GENERAL_COORDINATOR",
        organizationIds: ["org-evento"],
        eventIds: ["evento-a"],
      },
    } as Access;
    const destination = "/organizacao/org-evento/acessos?evento=evento-a";
    expect(loginDestination(access, destination)).toBe(destination);
    expect(loginDestination(access, null)).toBe("/acessos");
    expect(
      loginDestination(
        { ...access, account: { ...access.account, platformAdmin: true } },
        "/admin/acessos?evento=evento-a",
      ),
    ).toBe("/admin/acessos?evento=evento-a");
  });
  it("senha temporária sempre passa pela troca antes de retornar ao destino", () => {
    const access = {
      account: {},
      organizations: [],
      passwordChangeRequired: true,
    } as unknown as Access;
    const invitation = `/convite/${"a".repeat(43)}`;
    const setup = `/nova-senha?next=${encodeURIComponent(invitation)}`;
    expect(loginDestination(access, invitation)).toBe(setup);
    expect(loginDestination(access, setup)).toBe(setup);
    expect(loginDestination(access, "https://externo.invalid")).toBe(
      "/nova-senha?next=%2Fmeu-perfil",
    );
    expect(loginDestination(access, null)).toBe(
      "/nova-senha?next=%2Fmeu-perfil",
    );
  });
  it("descarta o contexto expirado ao confirmar o e-mail em outra aba", () => {
    vi.useFakeTimers();
    rememberInvitation(`/convite/${"a".repeat(43)}`);
    sessionStorage.clear();
    vi.advanceTimersByTime(24 * 60 * 60 * 1000 + 1);
    expect(pendingInvitation()).toBeNull();
    expect(localStorage.getItem("encontro.pendingInvitation")).toBeNull();
  });
  it("ignora um retorno externo adulterado no armazenamento", () => {
    localStorage.setItem(
      "encontro.pendingInvitation",
      JSON.stringify({
        path: "//outro.example",
        expiresAt: Date.now() + 10000,
      }),
    );
    expect(pendingInvitation()).toBeNull();
  });
  it("não restaura a cópia da aba original depois do aceite em outra aba", () => {
    rememberInvitation(`/convite/${"a".repeat(43)}`);
    localStorage.removeItem("encontro.pendingInvitation");
    expect(pendingInvitation()).toBeNull();
    expect(sessionStorage.getItem("encontro.pendingInvitation")).toBeNull();
  });
  it("continua usando o retorno da URL quando o navegador bloqueia armazenamento", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() =>
      rememberInvitation(`/convite/${"a".repeat(43)}`),
    ).not.toThrow();
    expect(pendingInvitation()).toBeNull();
  });
});
