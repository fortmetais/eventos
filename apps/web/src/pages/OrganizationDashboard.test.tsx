import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { OrganizationDashboard } from "./OrganizationDashboard";
import type { OrgContext } from "../lib/organization-context";

const mocks = vi.hoisted(() => ({
  context: null as OrgContext | null,
  dashboard: vi.fn(),
}));
vi.mock("../lib/auth", () => ({
  useAuth: () => ({
    eventsEnabled: true,
    eventManagementEnabled: true,
    refresh: vi.fn(),
  }),
}));
vi.mock("../lib/organization-context", () => ({
  useOrganization: () => mocks.context,
}));
vi.mock("../lib/hooks", () => ({
  useRemote: () => ({ data: [], loading: false, error: "" }),
}));
vi.mock("../components/EventRegistrationDashboard", () => ({
  EventRegistrationDashboard: (props: { organizationId: string }) => {
    mocks.dashboard(props);
    const location = useLocation();
    return (
      <>
        <h2>Dashboard do evento</h2>
        <p>Contexto do evento: {location.search}</p>
      </>
    );
  },
  registrationDashboardAvailable: (_: unknown, role: string) =>
    role !== "HEALTH",
}));
beforeEach(() => {
  mocks.dashboard.mockReset();
  mocks.context = {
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
      roleLabel: "Coordenação de equipe",
      scopedRole: "TEAM_COORDINATOR",
      permissions: [],
      eventPermissions: { event: ["event.read", "registration.read"] },
      visibleEventIds: ["event"],
      departmentIds: [],
      camperTeamIds: ["blue"],
      canManageAccess: false,
    },
  };
});
afterEach(cleanup);
function RegistrationLocation() {
  const location = useLocation();
  return <p>Listagem permitida: {location.search}</p>;
}
function show() {
  render(
    <MemoryRouter
      initialEntries={[
        "/organizacao/org?evento=event&campaign=campers&origin=IMPORT",
      ]}
    >
      <Routes>
        <Route path="/organizacao/org" element={<OrganizationDashboard />} />
        <Route
          path="/organizacao/org/inscricoes"
          element={<RegistrationLocation />}
        />
      </Routes>
    </MemoryRouter>,
  );
}
describe("Entrada da organização por alcance", () => {
  it.each(["TEAM_COORDINATOR", "DEPARTMENT_COORDINATOR"])(
    "mantém %s na visão geral com o contexto do evento e sem opções administrativas",
    (role) => {
      mocks.context!.authorization!.scopedRole = role;
      show();
      expect(
        screen.getByText(
          "Contexto do evento: ?evento=event&campaign=campers&origin=IMPORT",
        ),
      ).toBeInTheDocument();
      expect(mocks.dashboard).toHaveBeenCalledWith({ organizationId: "org" });
      expect(screen.queryByText(/Listagem permitida/)).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Editar informações" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: "Gerenciar funções" }),
      ).not.toBeInTheDocument();
    },
  );
  it("mantém o dashboard de coordenação geral no evento autorizado", () => {
    mocks.context!.authorization!.eventPermissions.event.push(
      "registration.decide",
    );
    mocks.context!.authorization!.scopedRole = "GENERAL_COORDINATOR";
    show();
    expect(
      screen.getByRole("heading", { name: "Dashboard do evento" }),
    ).toBeInTheDocument();
  });
  it("preserva a entrada legada de Saúde sem redirecionar às inscrições", () => {
    mocks.context!.authorization = undefined;
    mocks.context!.membership = {
      id: "health-member",
      organizationId: "org",
      accountId: "health-user",
      role: "HEALTH",
      active: true,
      healthEventIds: ["event"],
    };
    show();
    expect(
      screen.getByRole("link", { name: /Abrir cuidados/ }),
    ).toHaveAttribute("href", "/organizacao/org/saude");
    expect(mocks.dashboard).not.toHaveBeenCalled();
    expect(screen.queryByText(/Listagem permitida/)).not.toBeInTheDocument();
  });
});
