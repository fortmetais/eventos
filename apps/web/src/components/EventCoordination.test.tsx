import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api, ApiError, type ApiRequestOptions } from "../lib/api";
import type {
  CoordinationCandidate,
  CoordinationOptionsResponse,
  ManagedGrant,
} from "../lib/access-management";
import {
  CamperTeamCoordination,
  EventGeneralCoordination,
  TeamCoordinators,
} from "./EventCoordination";

vi.mock("../lib/api", async (original) => ({
  ...(await original<typeof import("../lib/api")>()),
  api: vi.fn(),
}));
const request = vi.mocked(api);
const base = "/organizations/org/events/event";
const alice: CoordinationCandidate = {
  kind: "REGISTRATION",
  id: "alice-reg",
  name: "Alice Silva",
  protocol: "SER-1",
  accountLinked: true,
  accountId: "alice-account",
};
const pedro: CoordinationCandidate = {
  kind: "REGISTRATION",
  id: "pedro-reg",
  name: "Pedro sem conta",
  protocol: "SER-2",
  accountLinked: false,
  accountId: null,
};
const member: CoordinationCandidate = {
  kind: "ACCOUNT",
  id: "member-account",
  name: "Membro da organização",
  protocol: null,
  accountLinked: true,
  accountId: "member-account",
};
let grants: ManagedGrant[];
let candidates: CoordinationCandidate[];
let canManage: boolean;
let canConfigure: boolean;
let angels: string | null;
let settingsRevision: number;
let total: number | null;

function grant(overrides: Partial<ManagedGrant> = {}): ManagedGrant {
  return {
    id: "alice-grant",
    organizationId: "org",
    eventId: "event",
    accountId: "alice-account",
    sourceRegistrationId: "alice-reg",
    name: "Alice Silva",
    email: null,
    role: "TEAM_COORDINATOR",
    status: "ACTIVE",
    effective: true,
    ineligibilityReason: null,
    departmentId: null,
    camperTeamId: "blue",
    revision: 4,
    canEdit: true,
    ...overrides,
  };
}
async function respond(
  path: string,
  options: ApiRequestOptions = {},
): Promise<unknown> {
  const method = options.method ?? "GET";
  const url = new URL(path, "https://fixture.invalid");
  if (method === "GET" && url.pathname.endsWith("/coordination-options")) {
    const general = url.searchParams.get("role") === "GENERAL_COORDINATOR";
    const teamId = url.searchParams.get("camperTeamId");
    const page = Number(url.searchParams.get("page"));
    const pageSize = Number(url.searchParams.get("pageSize"));
    const q = url.searchParams.get("q")?.toLowerCase() ?? "";
    const items = (
      !canManage || (!general && !angels) ? [] : candidates
    ).filter(
      (person) =>
        (general || person.kind === "REGISTRATION") &&
        person.name.toLowerCase().includes(q),
    );
    const data: CoordinationOptionsResponse = {
      ready: true,
      canManage,
      canConfigureAngelsDepartment: canConfigure,
      angelsDepartmentId: angels,
      accessSettingsRevision: settingsRevision,
      departments: [
        { id: "angels", name: "ANJOS" },
        { id: "other", name: "OUTRO DEPARTAMENTO" },
      ],
      candidatesPage: {
        items: items.slice((page - 1) * pageSize, page * pageSize),
        total: total ?? items.length,
        page,
        pageSize,
      },
      grants: grants
        .filter(
          (item) =>
            item.eventId ===
              (url.pathname.includes("/event-b/") ? "event-b" : "event") &&
            item.role ===
              (general ? "GENERAL_COORDINATOR" : "TEAM_COORDINATOR") &&
            (!teamId || item.camperTeamId === teamId),
        )
        .map((item) => ({ ...item, canEdit: item.canEdit && canManage })),
    };
    return structuredClone(data);
  }
  const body = options.body as Record<string, unknown>;
  if (path === `${base}/access-grants` && method === "POST") {
    const candidate = candidates.find(
      (item) =>
        item.id === body.sourceRegistrationId || item.id === body.accountId,
    )!;
    const created = grant({
      id: `grant-${candidate.id}`,
      name: candidate.name,
      accountId: candidate.accountId,
      sourceRegistrationId:
        candidate.kind === "REGISTRATION" ? candidate.id : null,
      role: body.role as ManagedGrant["role"],
      status: body.status as ManagedGrant["status"],
      effective: body.status === "ACTIVE",
      camperTeamId: (body.camperTeamId as string) ?? null,
      revision: 0,
    });
    grants.push(created);
    return structuredClone(created);
  }
  const selected = grants.find(
    (item) =>
      path === `${base}/access-grants/${item.id}` ||
      path === `${base}/access-grants/${item.id}/activate`,
  );
  if (selected && ["POST", "DELETE"].includes(method)) {
    expect(body).toEqual({ revision: selected.revision });
    selected.status = method === "DELETE" ? "REVOKED" : "ACTIVE";
    selected.effective = method === "POST";
    selected.revision++;
    return structuredClone(selected);
  }
  if (path === `${base}/access-settings` && method === "PUT") {
    angels = String(body.angelsDepartmentId);
    settingsRevision++;
    return { angelsDepartmentId: angels, revision: settingsRevision };
  }
  throw new Error(`Chamada inesperada: ${method} ${path}`);
}
function general(eventId = "event") {
  return <EventGeneralCoordination organizationId="org" eventId={eventId} />;
}
function teams({ enabled = true, eventId = "event" } = {}) {
  return (
    <CamperTeamCoordination
      organizationId="org"
      eventId={eventId}
      campaignId="campers"
      enabled={enabled}
    >
      <p>Vagas preservadas</p>
      <TeamCoordinators teamId="blue" teamName="Equipe Azul" />
      <TeamCoordinators teamId="red" teamName="Equipe Vermelha" />
    </CamperTeamCoordination>
  );
}
async function openGeneral() {
  await userEvent.click(
    screen.getByRole("button", { name: "Coordenação geral" }),
  );
  await screen.findByRole("searchbox", { name: "Pesquisar pessoa" });
}
async function openTeam(name = "Equipe Azul") {
  await userEvent.click(
    await screen.findByRole("button", {
      name: `Gerenciar coordenadores da equipe ${name}`,
    }),
  );
  return screen.findByRole("dialog", { name: `Coordenadores — ${name}` });
}
function writes() {
  return request.mock.calls.filter(
    ([, options]) => options?.method && options.method !== "GET",
  );
}
function reads() {
  return request.mock.calls.filter(
    ([, options]) => !options?.method || options.method === "GET",
  );
}
beforeEach(() => {
  grants = [];
  candidates = structuredClone([alice, pedro, member]);
  canManage = true;
  canConfigure = true;
  angels = "angels";
  settingsRevision = 7;
  total = null;
  request.mockReset();
  request.mockImplementation(respond);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(cleanup);

describe("coordenação geral no evento", () => {
  it("carrega os dados somente ao abrir o modal e preserva o foco ao fechar", async () => {
    render(general());
    expect(request).not.toHaveBeenCalled();
    await openGeneral();
    expect(reads()).toHaveLength(1);
    expect(reads()[0][0]).toContain("role=GENERAL_COORDINATOR");
    const modal = screen.getByRole("dialog");
    expect(
      within(modal).getByRole("heading", {
        name: "Coordenação geral do evento",
      }),
    ).toHaveFocus();
    fireEvent(modal, new Event("cancel", { bubbles: true, cancelable: true }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Coordenação geral" }),
    ).toHaveFocus();
  });
  it("permite consulta sem expor ações de alteração para coordenação geral", async () => {
    canManage = false;
    grants = [grant({ role: "GENERAL_COORDINATOR", camperTeamId: null })];
    render(general());
    await userEvent.click(
      screen.getByRole("button", { name: "Coordenação geral" }),
    );
    await screen.findByText("Alice Silva");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Remover coordenação/ }),
    ).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });
  it("atribui coordenação pela inscrição e não altera a configuração de ANJOS", async () => {
    render(general());
    await openGeneral();
    await userEvent.click(
      screen.getByRole("button", {
        name: "Adicionar Alice Silva à coordenação",
      }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      `${base}/access-grants`,
      {
        method: "POST",
        body: {
          role: "GENERAL_COORDINATOR",
          sourceRegistrationId: "alice-reg",
          status: "ACTIVE",
        },
      },
    ]);
    expect(
      screen.queryByRole("combobox", { name: /ANJOS/ }),
    ).not.toBeInTheDocument();
    expect(angels).toBe("angels");
    expect(
      screen.getByRole("heading", { name: "Coordenação geral do evento" }),
    ).toHaveFocus();
  });
  it("atribui um membro por conta, sem fabricar inscrição", async () => {
    render(general());
    await openGeneral();
    await userEvent.click(
      screen.getByRole("button", {
        name: "Adicionar Membro da organização à coordenação",
      }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0][1]?.body).toEqual({
      role: "GENERAL_COORDINATOR",
      accountId: "member-account",
      status: "ACTIVE",
    });
  });
  it("preserva múltiplos coordenadores e reserva cargo sem conceder acesso a quem não tem conta", async () => {
    render(general());
    await openGeneral();
    await userEvent.click(
      screen.getByRole("button", {
        name: "Adicionar Alice Silva à coordenação",
      }),
    );
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Adicionar Pedro sem conta à coordenação",
      }),
    );
    await waitFor(() => expect(grants).toHaveLength(2));
    expect(writes()[1][1]?.body).toEqual({
      role: "GENERAL_COORDINATOR",
      sourceRegistrationId: "pedro-reg",
      status: "PENDING_ACCOUNT",
    });
    expect(grants[1].effective).toBe(false);
    await screen.findByText(
      "Cargo reservado. Vincular uma conta não ativa o acesso automaticamente.",
    );
    candidates[1].accountLinked = true;
    candidates[1].accountId = "pedro-account";
    await userEvent.click(
      screen.getByRole("button", { name: "Atualizar coordenações" }),
    );
    expect(writes()).toHaveLength(2);
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Ativar acesso de Pedro sem conta pela seleção",
      }),
    );
    await waitFor(() => expect(writes()).toHaveLength(3));
    expect(writes()[2]).toEqual([
      `${base}/access-grants/grant-pedro-reg/activate`,
      { method: "POST", body: { revision: 0 } },
    ]);
  });
});

describe("coordenação das equipes de campistas", () => {
  it("carrega todos os vínculos uma vez para várias equipes, sem buscar candidatos por card", async () => {
    grants = [
      grant(),
      grant({
        id: "red-grant",
        camperTeamId: "red",
        name: "Outro coordenador",
      }),
    ];
    render(teams());
    await screen.findByRole("button", {
      name: "Gerenciar coordenadores da equipe Equipe Azul",
    });
    expect(reads()).toHaveLength(1);
    const params = new URL(reads()[0][0], "https://fixture.invalid")
      .searchParams;
    expect(params.get("pageSize")).toBe("1");
    expect(params.has("camperTeamId")).toBe(false);
    expect(
      within(
        screen.getByRole("group", { name: "Coordenadores de Equipe Azul" }),
      ).getByText("Alice Silva"),
    ).toBeVisible();
    expect(
      within(
        screen.getByRole("group", { name: "Coordenadores de Equipe Vermelha" }),
      ).queryByText("Alice Silva"),
    ).not.toBeInTheDocument();
  });
  it("não faz consulta quando desabilitado e preserva o conteúdo original", () => {
    render(teams({ enabled: false }));
    expect(screen.getByText("Vagas preservadas")).toBeVisible();
    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });
  it("busca candidatos da equipe selecionada somente ao abrir seu editor", async () => {
    render(teams());
    await openTeam();
    await screen.findByRole("searchbox", { name: "Pesquisar servo de ANJOS" });
    expect(reads()).toHaveLength(2);
    expect(reads()[1][0]).toContain("camperTeamId=blue");
    expect(reads()[1][0]).toContain("pageSize=20");
    expect(screen.queryByText("Membro da organização")).not.toBeInTheDocument();
  });
  it("atribui apenas a equipe selecionada e atualiza os resumos em lote", async () => {
    render(teams());
    await openTeam();
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Adicionar Alice Silva à coordenação",
      }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0][1]?.body).toEqual({
      role: "TEAM_COORDINATOR",
      sourceRegistrationId: "alice-reg",
      camperTeamId: "blue",
      status: "ACTIVE",
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Fechar janela" }),
    );
    await within(
      screen.getByRole("group", { name: "Coordenadores de Equipe Azul" }),
    ).findByText("Alice Silva");
    expect(
      within(
        screen.getByRole("group", { name: "Coordenadores de Equipe Vermelha" }),
      ).queryByText("Alice Silva"),
    ).not.toBeInTheDocument();
  });
  it("reconhece um vínculo da mesma conta sem criar cargo duplicado", async () => {
    grants = [grant({ sourceRegistrationId: "inscricao-anterior" })];
    render(teams());
    await openTeam();
    await screen.findByRole("searchbox");
    expect(
      screen.queryByRole("button", {
        name: "Adicionar Alice Silva à coordenação",
      }),
    ).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });
  it("prefere o vínculo ativo efetivo quando existe também uma reserva antiga", async () => {
    grants = [
      grant({
        id: "old",
        accountId: null,
        status: "PENDING_ACCOUNT",
        effective: false,
      }),
      grant({ id: "current" }),
    ];
    render(teams());
    const modal = await openTeam();
    const candidatesSection = await within(modal).findByRole("region", {
      name: "Adicionar coordenador",
    });
    await waitFor(() =>
      expect(within(candidatesSection).getByText("Ativo")).toBeVisible(),
    );
    expect(
      within(candidatesSection).queryByText("Aguardando conta"),
    ).not.toBeInTheDocument();
  });
  it("revoga somente o vínculo escolhido, com a revisão atual", async () => {
    grants = [
      grant(),
      grant({ id: "red-grant", camperTeamId: "red", name: "Outra pessoa" }),
    ];
    render(teams());
    await openTeam();
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Remover coordenação de Alice Silva",
      }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      `${base}/access-grants/alice-grant`,
      { method: "DELETE", body: { revision: 4 } },
    ]);
    expect(grants[1].status).toBe("ACTIVE");
  });
  it("reativa o vínculo revogado existente diretamente na seleção", async () => {
    grants = [grant({ status: "REVOKED", effective: false })];
    render(teams());
    await openTeam();
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Ativar acesso de Alice Silva pela seleção",
      }),
    );
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      `${base}/access-grants/alice-grant/activate`,
      { method: "POST", body: { revision: 4 } },
    ]);
  });
  it("não permite ativar pela seleção enquanto a conta estiver pendente", async () => {
    grants = [
      grant({
        name: pedro.name,
        sourceRegistrationId: pedro.id,
        accountId: null,
        status: "PENDING_ACCOUNT",
        effective: false,
      }),
    ];
    render(teams());
    await openTeam();
    expect(
      await screen.findByRole("button", {
        name: "Ativar acesso de Pedro sem conta pela seleção",
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Ativar acesso de Pedro sem conta" }),
    ).toBeDisabled();
    expect(writes()).toHaveLength(0);
  });
});

describe("configuração explícita de ANJOS", () => {
  it("não deduz o departamento pelo nome e só salva após ação explícita", async () => {
    angels = null;
    render(teams());
    await openTeam();
    const select = await screen.findByRole("combobox", {
      name: "Departamento que representa ANJOS",
    });
    expect(select).toHaveValue("");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    await userEvent.selectOptions(select, "angels");
    expect(writes()).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Salvar ANJOS" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      `${base}/access-settings`,
      { method: "PUT", body: { angelsDepartmentId: "angels", revision: 7 } },
    ]);
    await screen.findByRole("searchbox", { name: "Pesquisar servo de ANJOS" });
  });
  it("explica a suspensão dos vínculos ao trocar o departamento já configurado", async () => {
    render(teams());
    await openTeam();
    await userEvent.click(
      screen.getByText("Departamento de origem dos coordenadores (ANJOS)"),
    );
    await userEvent.selectOptions(screen.getByRole("combobox"), "other");
    expect(
      screen.getByText(/Alterar ANJOS suspende os vínculos/),
    ).toBeVisible();
    expect(writes()).toHaveLength(0);
  });
  it("mantém a configuração restrita ao organizador", async () => {
    angels = null;
    canConfigure = false;
    render(teams());
    await openTeam();
    await screen.findByText("Solicite essa configuração a um organizador.");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Salvar ANJOS" }),
    ).not.toBeInTheDocument();
  });
  it("protege a seleção não salva ao fechar o modal", async () => {
    angels = null;
    render(teams());
    const modal = await openTeam();
    await userEvent.selectOptions(
      await screen.findByRole("combobox"),
      "angels",
    );
    fireEvent(modal, new Event("cancel", { bubbles: true, cancelable: true }));
    expect(screen.getByRole("alertdialog")).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Continuar editando" }),
    );
    expect(screen.getByRole("combobox")).toHaveValue("angels");
  });
});

describe("busca, conflitos e troca de contexto", () => {
  it("atualiza a equipe quando a concessão termina depois de fechar o modal", async () => {
    let finish: (() => Promise<void>) | undefined;
    request.mockImplementation((path, options) =>
      options?.method === "POST"
        ? new Promise((resolve) => {
            finish = async () => {
              resolve(await respond(path, options));
            };
          })
        : respond(path, options),
    );
    const view = render(teams());
    await openTeam();
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Adicionar Alice Silva à coordenação",
      }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Fechar janela" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await finish?.();
    await within(
      screen.getByRole("group", { name: "Coordenadores de Equipe Azul" }),
    ).findByText("Alice Silva");
    expect(
      screen.queryByText("Coordenação atribuída. Histórico registrado."),
    ).not.toBeInTheDocument();
    expect(writes()).toHaveLength(1);
    view.rerender(teams({ eventId: "event-b" }));
    await waitFor(() =>
      expect(reads().at(-1)?.[0]).toContain("/events/event-b/"),
    );
    expect(screen.queryByText("Alice Silva")).not.toBeInTheDocument();
  });
  it("busca com atraso curto e reinicia a paginação", async () => {
    total = 45;
    render(general());
    await openGeneral();
    await userEvent.click(screen.getByRole("button", { name: "Próxima" }));
    await waitFor(() => expect(reads().at(-1)?.[0]).toContain("page=2"));
    const count = reads().length;
    await userEvent.type(screen.getByRole("searchbox"), "Pedro");
    expect(reads()).toHaveLength(count);
    await waitFor(() => expect(reads().at(-1)?.[0]).toContain("q=Pedro"));
    expect(reads().at(-1)?.[0]).toContain("page=1");
  });
  it("informa conflito e recarrega sem criar um coordenador visual falso", async () => {
    request.mockImplementation((path, options) =>
      options?.method === "POST"
        ? Promise.reject(
            new ApiError("Outra pessoa alterou o vínculo. Atualize.", 409),
          )
        : respond(path, options),
    );
    render(general());
    await openGeneral();
    await userEvent.click(
      screen.getByRole("button", {
        name: "Adicionar Alice Silva à coordenação",
      }),
    );
    await screen.findByRole("alert");
    await waitFor(() => expect(reads()).toHaveLength(2));
    expect(grants).toHaveLength(0);
    expect(screen.getByText("Nenhum coordenador atribuído.")).toBeVisible();
  });
  it("não reutiliza permissões antigas depois de falhar a atualização", async () => {
    render(general());
    await openGeneral();
    request.mockRejectedValueOnce(new ApiError("Acesso revogado.", 403));
    await userEvent.click(
      screen.getByRole("button", { name: "Atualizar coordenações" }),
    );
    await screen.findByText("Acesso revogado.");
    expect(
      screen.queryByRole("button", {
        name: "Adicionar Alice Silva à coordenação",
      }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });
  it("impede cliques repetidos enquanto a concessão está em andamento", async () => {
    let finish: (() => void) | undefined;
    request.mockImplementation((path, options) =>
      options?.method === "POST"
        ? new Promise((resolve) => {
            finish = () => resolve({});
          })
        : respond(path, options),
    );
    render(general());
    await openGeneral();
    const button = screen.getByRole("button", {
      name: "Adicionar Alice Silva à coordenação",
    });
    await userEvent.dblClick(button);
    expect(writes()).toHaveLength(1);
    expect(button).toBeDisabled();
    finish?.();
    await waitFor(() => expect(button).not.toBeDisabled());
  });
  it("descarta o retorno de uma concessão depois de mudar o evento", async () => {
    let finish: (() => void) | undefined;
    request.mockImplementation((path, options) =>
      options?.method === "POST"
        ? new Promise((resolve) => {
            finish = () => resolve({});
          })
        : respond(path, options),
    );
    const view = render(general());
    await openGeneral();
    await userEvent.click(
      screen.getByRole("button", {
        name: "Adicionar Alice Silva à coordenação",
      }),
    );
    view.rerender(general("event-b"));
    await screen.findByRole("searchbox");
    finish?.();
    await waitFor(() =>
      expect(reads().at(-1)?.[0]).toContain("/events/event-b/"),
    );
    expect(
      screen.queryByText("Coordenação atribuída. Histórico registrado."),
    ).not.toBeInTheDocument();
  });
});
