import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  Link,
  MemoryRouter,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { UnsavedChangesProvider } from "../lib/unsaved-changes";
import { ApiError } from "../lib/api";
import { Meetings } from "./Meetings";
import { MeetingDetail } from "./MeetingDetail";
import type { MeetingDetail as MeetingData } from "../lib/meetings";

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  enabled: true,
  permissions: ["meeting.read", "meeting.manage"] as string[],
}));
vi.mock("../lib/api", async () => ({
  ...(await vi.importActual("../lib/api")),
  api: mocks.api,
}));
vi.mock("../lib/auth", () => ({
  useAuth: () => ({ meetingsEnabled: mocks.enabled, meetingsReady: true }),
}));
vi.mock("./Organization", () => ({
  useOrganization: () => ({
    organizationId: "org",
    membership: null,
    authorization: {
      roleLabel: "Coordenador",
      scopedRole: "DEPARTMENT_COORDINATOR",
      permissions: [],
      eventPermissions: { event: mocks.permissions },
      visibleEventIds: ["event"],
      departmentIds: ["department"],
      camperTeamIds: [],
      canManageAccess: false,
    },
  }),
}));
const base = "/organizations/org/events/event/meetings";
const path = `${base}/meeting`;
const groups = [
  {
    key: "DEPARTMENT:department",
    groupKind: "DEPARTMENT",
    departmentId: "department",
    camperTeamId: null,
    label: "Secretaria",
  },
  {
    key: "COORDINATORS",
    groupKind: "COORDINATORS",
    departmentId: null,
    camperTeamId: null,
    label: "Coordenadores do evento",
  },
];
function fixture(): MeetingData {
  return {
    meeting: {
      id: "meeting",
      eventId: "event",
      title: "Preparação da equipe",
      startsAt: "2027-01-10T17:00:00.000Z",
      timeZone: "America/Sao_Paulo",
      groupKind: "DEPARTMENT",
      departmentId: "department",
      camperTeamId: null,
      groupLabel: "Secretaria",
      status: "OPEN",
      revision: 0,
      notes: "Levar material",
      counts: { total: 2, present: 0, absent: 0, notMarked: 2 },
      createdAt: "2026-12-09T12:00:00Z",
      updatedAt: "2026-12-09T12:00:00Z",
    },
    attendees: [
      {
        id: "alice",
        identityKey: "person:alice",
        name: "Álice Souza",
        protocol: "INS-1",
        groupLabel: "Secretaria",
        presence: "NOT_MARKED",
        notes: "",
        revision: 0,
        markedAt: null,
        excludedAt: null,
        outsideGroup: false,
      },
      {
        id: "bruno",
        identityKey: "person:bruno",
        name: "Bruno Lima",
        protocol: "INS-2",
        groupLabel: "Secretaria",
        presence: "NOT_MARKED",
        notes: "",
        revision: 0,
        markedAt: null,
        excludedAt: null,
        outsideGroup: false,
      },
    ],
    history: [
      {
        id: "audit",
        action: "MEETING_CREATED",
        actorName: "Gestor Exemplo",
        createdAt: "2026-12-09T12:00:00Z",
        details: null,
      },
    ],
    capabilities: { edit: true, reopen: true },
  };
}
let data: MeetingData;
beforeEach(() => {
  mocks.enabled = true;
  mocks.permissions = ["meeting.read", "meeting.manage"];
  data = fixture();
  mocks.api
    .mockReset()
    .mockImplementation(
      async (
        url: string,
        options?: { method?: string; body?: Record<string, unknown> },
      ) => {
        if (url.endsWith("/events"))
          return [
            { id: "event", slug: "3-fac-2027", name: "FAC Exemplo" },
            { id: "other-event", slug: "outro-fac", name: "Outro evento privado" },
          ];
        if (url.endsWith("/meeting-options")) return { groups };
        if (url.includes("/meeting-options/candidates"))
          return {
            items: data.attendees.map(
              ({ identityKey, name, protocol, groupLabel }) => ({
                identityKey,
                name,
                protocol,
                groupLabel,
              }),
            ),
            total: 2,
          };
        if (url.endsWith("/roster-preview"))
          return {
            revision: data.meeting.revision,
            additions: [
              {
                identityKey: "person:carla",
                name: "Carla Nova",
                protocol: "INS-3",
                groupLabel: "Secretaria",
              },
            ],
            departures: [data.attendees[0]],
          };
        if (options?.method) {
          const body = options.body ?? {};
          if (url.includes("/attendees/")) {
            const person = data.attendees.find((item) =>
              url.endsWith(`/${item.id}`),
            )!;
            if (body.presence)
              person.presence = body.presence as typeof person.presence;
            if (body.notes !== undefined) person.notes = body.notes as string;
            person.revision++;
            const active = data.attendees.filter((item) => !item.excludedAt);
            data.meeting.counts = {
              total: active.length,
              present: active.filter((item) => item.presence === "PRESENT")
                .length,
              absent: active.filter((item) => item.presence === "ABSENT")
                .length,
              notMarked: active.filter((item) => item.presence === "NOT_MARKED")
                .length,
            };
          } else if (url.endsWith("/lifecycle")) {
            data.meeting.status =
              body.action === "complete"
                ? "COMPLETED"
                : body.action === "cancel"
                  ? "CANCELLED"
                  : "OPEN";
            data.capabilities.edit = data.meeting.status === "OPEN";
          } else if (url === path || url === base) {
            for (const key of ["title", "startsAt", "notes"] as const)
              if (typeof body[key] === "string")
                data.meeting[key] = body[key] as string;
          }
          data.meeting.revision++;
          return structuredClone(data);
        }
        if (url.startsWith(`${base}?`))
          return { items: [data.meeting], total: 1, page: 1, pageSize: 20 };
        return structuredClone(data);
      },
    );
});
afterEach(cleanup);
function Location() {
  const { pathname, search, hash } = useLocation();
  return (
    <output aria-label="URL atual">
      {pathname}
      {search}
      {hash}
    </output>
  );
}
function view(url = "/reunioes/meeting?evento=event") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <UnsavedChangesProvider>
        <Routes>
          <Route path="/reunioes" element={<Meetings />} />
          <Route
            path="/reunioes/:meetingId"
            element={
              <>
                <MeetingDetail />
                <Link to="/fora">Sair</Link>
              </>
            }
          />
          <Route
            path="/organizacao/org/reunioes/:meetingId"
            element={<MeetingDetail />}
          />
          <Route path="/fora" element={<h1>Outra página</h1>} />
        </Routes>
        <Location />
      </UnsavedChangesProvider>
    </MemoryRouter>,
  );
}

describe("Gestão de reuniões", () => {
  it("exibe somente eventos autorizados e preserva filtros e contexto nos links", async () => {
    view("/reunioes?evento=event&status=OPEN&q=Prepara%C3%A7%C3%A3o#lista");
    expect(
      await screen.findByRole("link", { name: /Preparação da equipe/ }),
    ).toHaveAttribute(
      "href",
      "/organizacao/org/reunioes/meeting?evento=3-fac-2027&status=OPEN&q=Prepara%C3%A7%C3%A3o#lista",
    );
    await waitFor(() =>
      expect(screen.getByLabelText("URL atual")).toHaveTextContent(
        "/reunioes?evento=3-fac-2027&status=OPEN&q=Prepara%C3%A7%C3%A3o#lista",
      ),
    );
    expect(
      screen.queryByRole("option", { name: "Outro evento privado" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Situação" })).toHaveValue(
      "OPEN",
    );
    expect(mocks.api).toHaveBeenCalledWith(
      `${base}?pageSize=20&q=Prepara%C3%A7%C3%A3o&status=OPEN`,
      expect.anything(),
    );
  });
  it("abre o detalhe pelo nome curto e mantém o contexto ao voltar", async () => {
    view("/reunioes/meeting?evento=3-fac-2027&status=OPEN&page=2#lista");
    expect(
      await screen.findByRole("heading", { name: "Preparação da equipe" }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Voltar às reuniões" }),
    ).toHaveAttribute(
      "href",
      "/organizacao/org/reunioes?evento=3-fac-2027&status=OPEN&page=2#lista",
    );
    expect(mocks.api).toHaveBeenCalledWith(path, expect.anything());
  });
  it("recusa o nome curto de um evento sem permissão para o detalhe", async () => {
    view("/reunioes/meeting?evento=outro-fac");
    expect(await screen.findByText(/Evento indisponível/)).toBeVisible();
    expect(mocks.api.mock.calls.map(([url]) => url)).toEqual([
      "/organizations/org/events",
    ]);
  });
  it("não consulta reuniões quando o módulo está desativado ou falta permissão", async () => {
    mocks.enabled = false;
    view("/reunioes?evento=event");
    expect(screen.getByText(/ainda não está ativado/)).toBeVisible();
    expect(mocks.api).not.toHaveBeenCalled();
    cleanup();
    mocks.enabled = true;
    mocks.permissions = [];
    view("/reunioes?evento=event");
    expect(screen.getByText(/não tem acesso à gestão/)).toBeVisible();
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it("cria reunião com coordenadores escolhidos e horário de Brasília", async () => {
    view("/reunioes?evento=event");
    const create = await screen.findByRole("button", { name: "Criar reunião" });
    await waitFor(() => expect(create).toBeEnabled());
    fireEvent.click(create);
    const dialog = screen.getByRole("dialog", { name: "Criar reunião" });
    fireEvent.change(
      within(dialog).getByRole("textbox", { name: /Título da reunião/ }),
      { target: { value: "Reunião geral" } },
    );
    fireEvent.change(within(dialog).getByLabelText(/^Data/), {
      target: { value: "2027-01-12" },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Horário/), {
      target: { value: "14:30" },
    });
    fireEvent.change(within(dialog).getByRole("combobox", { name: /Grupo/ }), {
      target: { value: "COORDINATORS" },
    });
    fireEvent.change(
      await within(dialog).findByRole("combobox", { name: "Participantes" }),
      { target: { value: "selected" } },
    );
    fireEvent.click(
      within(dialog).getByRole("checkbox", { name: /Álice Souza/ }),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Criar reunião" }),
    );
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        base,
        expect.objectContaining({
          method: "POST",
          body: expect.objectContaining({
            title: "Reunião geral",
            startsAt: "2027-01-12T17:30:00.000Z",
            groupKind: "COORDINATORS",
            participantKeys: ["person:alice"],
          }),
        }),
      ),
    );
  });
  it("salva presença imediatamente e mantém observação ainda não salva", async () => {
    view();
    const row = await screen.findByRole("article", { name: "Álice Souza" });
    fireEvent.click(within(row).getByText("Observação individual"));
    const note = within(row).getByRole("textbox", {
      name: "Observação de Álice Souza",
    });
    fireEvent.change(note, { target: { value: "Avisou que chegará depois" } });
    fireEvent.click(within(row).getByRole("button", { name: "Presente" }));
    await screen.findByText("Presença de Álice Souza salva.");
    expect(note).toHaveValue("Avisou que chegará depois");
    expect(mocks.api).toHaveBeenCalledWith(
      `${path}/attendees/alice`,
      expect.objectContaining({
        method: "PATCH",
        body: { revision: 0, presence: "PRESENT" },
      }),
    );
    fireEvent.click(
      within(row).getByRole("button", { name: "Salvar observação" }),
    );
    await screen.findByText("Observação de Álice Souza salva.");
    expect(mocks.api).toHaveBeenCalledWith(
      `${path}/attendees/alice`,
      expect.objectContaining({
        body: { revision: 1, notes: "Avisou que chegará depois" },
      }),
    );
  });
  it("protege alterações não salvas ao sair e permite continuar editando", async () => {
    view();
    const notes = await screen.findByRole("textbox", {
      name: "Observação geral",
    });
    fireEvent.change(notes, { target: { value: "Texto pendente" } });
    fireEvent.click(screen.getByRole("link", { name: "Sair" }));
    expect(
      await screen.findByRole("dialog", { name: "Alterações não salvas" }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Continuar editando" }));
    expect(notes).toHaveValue("Texto pendente");
    expect(
      screen.queryByRole("heading", { name: "Outra página" }),
    ).not.toBeInTheDocument();
  });
  it("preserva os textos locais em conflitos e mostra a revisão atualizada", async () => {
    view();
    const notes = await screen.findByRole("textbox", {
      name: "Observação geral",
    });
    fireEvent.change(notes, { target: { value: "Minha correção" } });
    mocks.api.mockImplementationOnce(async () => {
      data.meeting.revision = 3;
      data.meeting.notes = "Correção de outro gestor";
      throw new ApiError("Outra pessoa editou esta reunião.", 409);
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar informações" }));
    expect(
      await screen.findByText(/Seus textos não salvos foram preservados/),
    ).toBeVisible();
    expect(notes).toHaveValue("Minha correção");
    fireEvent.click(
      screen.getByRole("button", { name: "Revisar versão atual" }),
    );
    const review = screen.getByRole("dialog", { name: "Revisar versão atual" });
    expect(within(review).getByText("Correção de outro gestor")).toBeVisible();
    fireEvent.click(
      within(review).getByRole("button", {
        name: "Manter meu texto nesta revisão",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Salvar informações" }));
    await screen.findByText("Informações da reunião salvas.");
    expect(mocks.api).toHaveBeenLastCalledWith(
      path,
      expect.objectContaining({
        body: expect.objectContaining({ revision: 3, notes: "Minha correção" }),
      }),
    );
  });
  it("não adota silenciosamente revisões de textos alterados por outro gestor durante a chamada", async () => {
    view();
    const notes = await screen.findByRole("textbox", {
      name: "Observação geral",
    });
    fireEvent.change(notes, { target: { value: "Meu texto geral" } });
    const row = screen.getByRole("article", { name: "Álice Souza" });
    fireEvent.click(within(row).getByText("Observação individual"));
    const individual = within(row).getByRole("textbox", {
      name: "Observação de Álice Souza",
    });
    fireEvent.change(individual, { target: { value: "Meu texto individual" } });
    data.meeting.notes = "Outro texto geral";
    data.meeting.revision = 8;
    data.attendees[0].notes = "Outro texto individual";
    data.attendees[0].revision = 5;
    fireEvent.click(within(row).getByRole("button", { name: "Presente" }));
    await screen.findByText("Presença de Álice Souza salva.");
    expect(notes).toHaveValue("Meu texto geral");
    expect(individual).toHaveValue("Meu texto individual");
    expect(
      screen.getByRole("button", { name: "Revisar versão atual" }),
    ).toBeVisible();
    expect(
      within(row).getByRole("button", { name: "Revisar observação atual" }),
    ).toBeVisible();
    fireEvent.click(
      within(row).getByRole("button", { name: "Salvar observação" }),
    );
    await screen.findByText("Observação de Álice Souza salva.");
    expect(mocks.api).toHaveBeenLastCalledWith(
      `${path}/attendees/alice`,
      expect.objectContaining({
        body: { revision: 0, notes: "Meu texto individual" },
      }),
    );
  });
  it("pesquisa participantes sem acentos e filtra pela presença", async () => {
    data.attendees[0].presence = "PRESENT";
    view();
    fireEvent.change(
      await screen.findByRole("searchbox", { name: "Pesquisar participante" }),
      { target: { value: "alice" } },
    );
    expect(screen.getByRole("article", { name: "Álice Souza" })).toBeVisible();
    expect(
      screen.queryByRole("article", { name: "Bruno Lima" }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Presença" }), {
      target: { value: "ABSENT" },
    });
    expect(
      screen.queryByRole("article", { name: "Álice Souza" }),
    ).not.toBeInTheDocument();
  });
  it("conclui com aviso de marcações pendentes sem transformá-las em ausências", async () => {
    view();
    fireEvent.click(
      await screen.findByRole("button", { name: "Concluir reunião" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Concluir reunião?" });
    expect(
      within(dialog).getByText(/Há 2 participantes sem marcação/),
    ).toBeVisible();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Concluir reunião" }),
    );
    await screen.findByText("Reunião concluída.");
    expect(
      data.attendees.every((person) => person.presence === "NOT_MARKED"),
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Reabrir reunião" }),
    ).toBeVisible();
    expect(
      within(screen.getByRole("article", { name: "Álice Souza" })).getByRole(
        "button",
        { name: "Presente" },
      ),
    ).toBeDisabled();
  });
  it("exige revisão explícita da lista e impede remover registros com evidência", async () => {
    data.attendees[0].presence = "PRESENT";
    view();
    fireEvent.click(
      await screen.findByRole("button", { name: "Atualizar participantes" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Atualizar participantes",
    });
    expect(
      within(dialog).getByRole("checkbox", { name: /Álice Souza/ }),
    ).toBeDisabled();
    expect(mocks.api.mock.calls.some(([url]) => url.endsWith("/roster"))).toBe(
      false,
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Aplicar atualização" }),
    );
    await screen.findByText(/Lista de participantes atualizada/);
    expect(mocks.api).toHaveBeenCalledWith(
      `${path}/roster`,
      expect.objectContaining({
        method: "POST",
        body: { revision: 0, addKeys: ["person:carla"], removeIds: [] },
      }),
    );
  });
  it("protege observações pendentes antes de atualizar a lista de participantes", async () => {
    view();
    const row = await screen.findByRole("article", { name: "Álice Souza" });
    fireEvent.click(within(row).getByText("Observação individual"));
    const note = within(row).getByRole("textbox", {
      name: "Observação de Álice Souza",
    });
    fireEvent.change(note, { target: { value: "Ainda não salvei" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Atualizar participantes" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Alterações não salvas",
    });
    expect(
      mocks.api.mock.calls.some(([url]) => url.endsWith("/roster-preview")),
    ).toBe(false);
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Continuar editando" }),
    );
    expect(note).toHaveValue("Ainda não salvei");
  });
  it("mantém a reunião cancelada somente para consulta", async () => {
    data.meeting.status = "CANCELLED";
    data.capabilities.edit = false;
    view();
    expect(
      await screen.findByRole("textbox", { name: /Título da reunião/ }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Concluir reunião" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reabrir reunião" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/Reunião cancelada. Os registros foram preservados/),
    ).toBeVisible();
  });
  it("retira a chamada da tela quando o servidor informa revogação do acesso", async () => {
    view();
    const row = await screen.findByRole("article", { name: "Álice Souza" });
    mocks.api.mockImplementationOnce(async () => {
      throw new ApiError("Seu acesso a este departamento foi revogado.", 403);
    });
    fireEvent.click(within(row).getByRole("button", { name: "Presente" }));
    expect(
      await screen.findByText("Seu acesso a este departamento foi revogado."),
    ).toBeVisible();
    expect(
      screen.queryByRole("article", { name: "Álice Souza" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Concluir reunião" }),
    ).not.toBeInTheDocument();
  });
});
