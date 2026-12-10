import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { AccessManagement } from "./AccessManagement";
import { UnsavedChangesProvider } from "../lib/unsaved-changes";
import { ApiError } from "../lib/api";
import {
  accessTree,
  type AccessManagementResponse,
  type AccessSubjectResponse,
} from "../lib/access-management";

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  refresh: vi.fn(),
  admin: false,
}));
vi.mock("../lib/api", async (original) => ({
  ...(await original<typeof import("../lib/api")>()),
  api: mocks.api,
}));
vi.mock("../lib/auth", () => ({
  useAuth: () => ({
    access: { account: { platformAdmin: mocks.admin } },
    refresh: mocks.refresh,
  }),
}));
const fixture = (): AccessManagementResponse => ({
  viewer: {
    accountId: "manager",
    managerKind: "GENERAL_COORDINATOR",
    organizationIds: ["org-a"],
    eventIds: ["event-a"],
  },
  organizations: [
    {
      id: "org-a",
      name: "Paróquia de teste",
      active: true,
      canManageOrganization: false,
    },
  ],
  events: [
    {
      id: "event-a",
      organizationId: "org-a",
      name: "FAC de teste",
      status: "PUBLISHED",
      angelsDepartmentId: "angels",
      accessSettingsRevision: 4,
      canManage: true,
      canConfigure: false,
    },
  ],
  members: [],
  administrators: [],
  departments: [
    { id: "angels", eventId: "event-a", name: "ANJOS", capacity: 40 },
    { id: "kitchen", eventId: "event-a", name: "COZINHA", capacity: 20 },
  ],
  camperTeams: [
    {
      id: "blue",
      eventId: "event-a",
      campaignId: "campers",
      name: "Equipe Azul",
      capacity: 10,
    },
  ],
  participants: [
    {
      id: "bruno-reg",
      name: "Bruno Costa",
      protocol: "SER-1",
      status: "APPROVED",
      accountId: "bruno",
      eventId: "event-a",
      campaignId: "volunteers",
      kind: "VOLUNTEER",
      departmentId: "angels",
      camperTeamId: null,
    },
    {
      id: "pedro-reg",
      name: "Pedro sem conta",
      protocol: "SER-2",
      status: "RECEIVED",
      accountId: null,
      eventId: "event-a",
      campaignId: "volunteers",
      kind: "VOLUNTEER",
      departmentId: "angels",
      camperTeamId: null,
    },
    {
      id: "luiza-reg",
      name: "Luiza Campista",
      protocol: "CAM-1",
      status: "RECEIVED",
      accountId: null,
      eventId: "event-a",
      campaignId: "campers",
      kind: "CAMPER",
      departmentId: null,
      camperTeamId: "blue",
    },
    {
      id: "paulo-reg",
      name: "Paulo Cozinha",
      protocol: "SER-3",
      status: "APPROVED",
      accountId: "paulo",
      eventId: "event-a",
      campaignId: "volunteers",
      kind: "VOLUNTEER",
      departmentId: "kitchen",
      camperTeamId: null,
    },
  ],
  grants: [
    {
      id: "grant-bruno",
      organizationId: "org-a",
      eventId: "event-a",
      accountId: "bruno",
      sourceRegistrationId: "bruno-reg",
      role: "TEAM_COORDINATOR",
      status: "ACTIVE",
      effective: true,
      ineligibilityReason: null,
      departmentId: null,
      camperTeamId: "blue",
      revision: 3,
      name: "Bruno Costa",
      email: "bruno@example.test",
      canEdit: true,
    },
  ],
  pagination: { page: 1, pageSize: 50, total: 4 },
  capabilities: {
    canManagePlatform: false,
    canManageOrganization: false,
    canConfigureAngelsDepartment: false,
    grantableRoles: ["DEPARTMENT_COORDINATOR", "TEAM_COORDINATOR"],
  },
});
const subject = (): AccessSubjectResponse => ({
  subject: {
    id: "bruno",
    kind: "ACCOUNT",
    accountId: "bruno",
    name: "Bruno Costa",
    email: "bruno@example.test",
  },
  bindings: [
    {
      id: "bruno-reg",
      kind: "PARTICIPATION",
      role: "VOLUNTEER",
      label: "Servo · ANJOS",
      scope: "FAC de teste · ANJOS",
      status: "ACTIVE",
    },
    {
      id: "grant-bruno",
      kind: "COORDINATION",
      role: "TEAM_COORDINATOR",
      label: "Coordenador · Equipe Azul",
      scope: "FAC de teste · Equipe Azul",
      status: "ACTIVE",
      grantId: "grant-bruno",
      revision: 3,
    },
  ],
  permissions: [
    {
      label: "Consultar Equipe Azul",
      allowed: true,
      scope: "Equipe Azul",
      source: "Coordenação atribuída",
    },
    {
      label: "Saúde",
      allowed: false,
      scope: "Evento",
      source: "O cargo não concede saúde",
    },
  ],
  history: [
    {
      id: "history-a",
      action: "Vínculo concedido",
      actor: "Organizador",
      origin: "USER",
      createdAt: "2026-12-08T12:00:00Z",
      before: null,
      after: { role: "TEAM_COORDINATOR", status: "ACTIVE" },
    },
  ],
});
beforeEach(() => {
  mocks.api.mockReset();
  mocks.refresh.mockReset();
  mocks.admin = false;
  mocks.refresh.mockResolvedValue(undefined);
  mocks.api.mockImplementation(
    async (path: string, options?: { method?: string }) => {
      if (options?.method && options.method !== "GET") return {};
      return path.startsWith("/access-management/subjects/")
        ? subject()
        : fixture();
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function Location() {
  const { search, hash } = useLocation();
  return (
    <output aria-label="Localização">
      {search}
      {hash}
    </output>
  );
}
function view(entry = "/acessos?organizacao=org-a&evento=event-a") {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <UnsavedChangesProvider>
        <Location />
        <Routes>
          <Route path="/acessos" element={<AccessManagement />} />
          <Route
            path="/organizacao/:organizationId/acessos"
            element={<AccessManagement />}
          />
        </Routes>
      </UnsavedChangesProvider>
    </MemoryRouter>,
  );
}

describe("Gestão de acessos", () => {
  it("abre o evento e a pessoa selecionada pelo nome curto preservando os filtros", async () => {
    const data = fixture();
    data.events[0].slug = "3-fac-2027";
    mocks.api.mockImplementation(async (path: string) =>
      path.startsWith("/access-management/subjects/") ? subject() : data,
    );
    view(
      "/acessos?organizacao=org-a&evento=event-a&pessoa=ACCOUNT%3Abruno#detalhes",
    );
    await screen.findByRole("heading", { name: "Bruno Costa" });
    await waitFor(() =>
      expect(screen.getByLabelText("Localização")).toHaveTextContent(
        "?organizacao=org-a&evento=3-fac-2027&pessoa=ACCOUNT%3Abruno#detalhes",
      ),
    );
    expect(await screen.findByLabelText(/^Evento$/)).toHaveValue("3-fac-2027");
    expect(mocks.api.mock.calls.map(([path]) => path)).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          "/access-management/subjects/ACCOUNT/bruno?organizationId=org-a&eventReference=3-fac-2027",
        ),
      ]),
    );
  });
  it("mostra ramos recolhíveis e os dois vínculos da mesma conta sem inventar permissões", async () => {
    view();
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Expandir ANJOS",
      }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Expandir Equipe Azul" }),
    );
    const bruno = screen.getAllByRole("button", {
      name: /Ver permissões de Bruno Costa/,
    });
    expect(bruno).toHaveLength(2);
    await userEvent.click(bruno[1]);
    const detail = await screen
      .findByRole("region", { name: "Permissões da pessoa selecionada" })
      .catch(() => screen.getByLabelText("Permissões da pessoa selecionada"));
    expect(
      await within(detail).findByRole("heading", {
        name: "Bruno Costa",
      }),
    ).toBeInTheDocument();
    expect(within(detail).getByText("Servo · ANJOS")).toBeInTheDocument();
    expect(
      within(detail).getByText("Coordenador · Equipe Azul"),
    ).toBeInTheDocument();
    expect(
      within(detail).getByText("Origem: O cargo não concede saúde"),
    ).toBeInTheDocument();
    expect(within(detail).getByText("Sem acesso")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Recolher ANJOS" }),
    );
    expect(
      screen.getByRole("button", { name: "Expandir ANJOS" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.getAllByRole("button", { name: /Ver permissões de Bruno Costa/ }),
    ).toHaveLength(1);
  });
  it("reserva cargo sem conta e não cria usuário nem dispara mensagem", async () => {
    view();
    await userEvent.click(
      await screen.findByRole("button", { name: "Novo vínculo" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Novo vínculo de coordenação",
    });
    await userEvent.selectOptions(
      within(dialog).getByLabelText(/^Cargo/),
      "TEAM_COORDINATOR",
    );
    expect(
      within(dialog).queryByRole("option", { name: /Paulo Cozinha/ }),
    ).not.toBeInTheDocument();
    await userEvent.selectOptions(
      within(dialog).getByLabelText(/^Inscrição de servo/),
      "pedro-reg",
    );
    await userEvent.selectOptions(
      within(dialog).getByLabelText(/^Equipe de campistas/),
      "blue",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Reservar cargo" }),
    );
    await screen.findByText(/Cargo reservado\. Nenhum acesso foi liberado/);
    const writes = mocks.api.mock.calls.filter(
      ([, options]) => options?.method && options.method !== "GET",
    );
    expect(writes).toHaveLength(1);
    expect(writes[0]).toEqual([
      "/organizations/org-a/events/event-a/access-grants",
      expect.objectContaining({
        method: "POST",
        body: expect.objectContaining({
          sourceRegistrationId: "pedro-reg",
          role: "TEAM_COORDINATOR",
          camperTeamId: "blue",
          status: "PENDING_ACCOUNT",
        }),
      }),
    ]);
    expect(writes[0][1].body.accountId).toBeUndefined();
  });
  it("usa revisão ao suspender e preserva o estado após conflito", async () => {
    mocks.api.mockImplementation(
      async (path: string, options?: { method?: string }) => {
        if (options?.method === "POST")
          throw new ApiError(
            "O vínculo foi alterado por outro gestor. Recarregue os dados.",
            409,
          );
        return path.startsWith("/access-management/subjects/")
          ? subject()
          : fixture();
      },
    );
    view("/acessos?organizacao=org-a&evento=event-a&pessoa=ACCOUNT%3Abruno");
    await userEvent.click(
      await screen.findByRole("button", { name: "Suspender" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Suspender acesso" });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Confirmar" }),
    );
    await within(dialog).findByText(/alterado por outro gestor/);
    expect(mocks.api).toHaveBeenCalledWith(
      "/organizations/org-a/events/event-a/access-grants/grant-bruno/suspend",
      { method: "POST", body: { revision: 3 } },
    );
    expect(screen.queryByText("Acesso suspenso.")).not.toBeInTheDocument();
  });
  it("envia a revisão da configuração ANJOS e recarrega o valor vigente após edição simultânea", async () => {
    const data = fixture();
    data.events[0].canConfigure = true;
    mocks.api.mockImplementation(
      async (path: string, options?: { method?: string }) => {
        if (options?.method === "PUT") {
          data.events[0].accessSettingsRevision = 5;
          data.events[0].angelsDepartmentId = "kitchen";
          throw new ApiError(
            "A configuração foi alterada por outro gestor. Recarregue e revise.",
            409,
          );
        }
        return path.startsWith("/access-management/subjects/")
          ? subject()
          : structuredClone(data);
      },
    );
    view();
    await userEvent.click(
      await screen.findByText(
        "Departamento de origem dos coordenadores de equipe",
      ),
    );
    await userEvent.selectOptions(
      screen.getByLabelText("Departamento ANJOS"),
      "kitchen",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Salvar departamento" }),
    );
    await screen.findByText(/A configuração foi alterada por outro gestor/);
    expect(mocks.api).toHaveBeenCalledWith(
      "/organizations/org-a/events/event-a/access-settings",
      { method: "PUT", body: { angelsDepartmentId: "kitchen", revision: 4 } },
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Departamento ANJOS")).toHaveValue(
        "kitchen",
      ),
    );
    expect(
      screen.queryByText(
        "Departamento de origem da coordenação de equipes salvo.",
      ),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Salvar departamento" }),
    ).toBeDisabled();
  });
  it("limpa detalhes do contexto anterior ao trocar evento", async () => {
    const data = fixture();
    data.events.push({
      ...data.events[0],
      id: "event-b",
      name: "Outro evento permitido",
    });
    let resolveNext: (value: AccessManagementResponse) => void = () => {};
    mocks.api.mockImplementation(async (path: string) => {
      if (path.startsWith("/access-management/subjects/")) return subject();
      if (path.includes("eventReference=event-b"))
        return new Promise<AccessManagementResponse>((resolve) => {
          resolveNext = resolve;
        });
      return data;
    });
    view("/acessos?organizacao=org-a&evento=event-a&pessoa=ACCOUNT%3Abruno");
    await screen.findByRole("heading", { name: "Bruno Costa" });
    await userEvent.selectOptions(screen.getByLabelText(/^Evento$/), "event-b");
    expect(
      screen.queryByRole("heading", { name: "Bruno Costa" }),
    ).not.toBeInTheDocument();
    resolveNext({ ...data, participants: [], grants: [] });
    await screen.findByText("Selecione uma pessoa");
  });
  it("protege edição não salva ao fechar o formulário", async () => {
    view();
    await userEvent.click(
      await screen.findByRole("button", { name: "Novo vínculo" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Novo vínculo de coordenação",
    });
    await userEvent.selectOptions(
      within(dialog).getByLabelText(/^Cargo/),
      "TEAM_COORDINATOR",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Fechar janela" }),
    );
    expect(
      screen.getByRole("alertdialog", {
        name: "Descartar alterações não salvas?",
      }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Continuar editando" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Novo vínculo de coordenação" }),
    ).toBeInTheDocument();
  });
  it("mostra detalhes em modal no celular e retorna à árvore", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    view();
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Expandir ANJOS",
      }),
    );
    await userEvent.click(
      screen.getByRole("button", {
        name: /Ver permissões de Bruno Costa · Servo/,
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Permissões da pessoa",
    });
    expect(
      within(dialog).getByRole("heading", { name: "Bruno Costa" }),
    ).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Fechar janela" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(
      screen.getByRole("button", {
        name: /Ver permissões de Bruno Costa · Servo/,
      }),
    ).toBeInTheDocument();
  });
});

describe("árvore de acessos", () => {
  it("só usa as raízes recebidas e distingue conta de inscrição sem conta", () => {
    const data = fixture();
    const tree = accessTree(data);
    expect(tree).toHaveLength(1);
    expect(tree[0].label).toBe("Paróquia de teste");
    const serialized = JSON.stringify(tree);
    expect(serialized).toContain('"kind":"REGISTRATION","id":"pedro-reg"');
    expect(serialized).toContain('"kind":"ACCOUNT","id":"bruno"');
    expect(serialized).not.toContain("platform-administrators");
    expect(serialized).not.toContain("token");
  });
});
