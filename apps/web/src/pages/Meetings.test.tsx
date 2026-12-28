import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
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
import type {
  MeetingAttendee,
  MeetingDetail as MeetingData,
} from "../lib/meetings";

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
const summaryPath = `${path}/sync?attendance=summary`;
const groups = [
  {
    key: "DEPARTMENT:department",
    groupKind: "DEPARTMENT",
    departmentId: "department",
    camperTeamId: null,
    label: "Secretaria",
  },
  {
    key: "DEPARTMENT:kitchen",
    groupKind: "DEPARTMENT",
    departmentId: "kitchen",
    camperTeamId: null,
    label: "Cozinha",
  },
  {
    key: "DEPARTMENT:welcoming",
    groupKind: "DEPARTMENT",
    departmentId: "welcoming",
    camperTeamId: null,
    label: "Acolhida",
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
    capabilities: { edit: true, editMetadata: true, reopen: true },
  };
}
let data: MeetingData;
let availableGroups = groups;
let meetingPhotos: { id: string; createdAt: string }[];
let photoManagementAllowed: boolean;

function attendanceCounts(people: MeetingAttendee[]) {
  return {
    total: people.length,
    present: people.filter((person) => person.presence === "PRESENT").length,
    absent: people.filter((person) => person.presence === "ABSENT").length,
    notMarked: people.filter((person) => person.presence === "NOT_MARKED")
      .length,
  };
}

function summary(changed?: MeetingAttendee) {
  const active = data.attendees.filter((person) => !person.excludedAt);
  const departmentIds = data.meeting.departments?.map(({ id }) => id) ?? [];
  return structuredClone({
    ...data,
    attendees: changed ? [changed] : [],
    attendanceDepartmentCounts: Object.fromEntries(
      [...departmentIds, "unassigned"].map((id) => [
        id,
        attendanceCounts(
          active.filter(({ departmentId }) =>
            id === "unassigned"
              ? !departmentIds.includes(departmentId ?? "")
              : departmentId === id,
          ),
        ),
      ]),
    ),
    excludedAttendees: data.attendees
      .filter((person) => person.excludedAt)
      .map(({ id, name }) => ({ id, name })),
  });
}

beforeEach(() => {
  mocks.enabled = true;
  mocks.permissions = ["meeting.read", "meeting.manage"];
  data = fixture();
  availableGroups = groups;
  meetingPhotos = [];
  photoManagementAllowed = true;
  mocks.api
    .mockReset()
    .mockImplementation(
      async (
        rawUrl: string,
        options?: {
          method?: string;
          body?: FormData | Record<string, unknown>;
        },
      ) => {
        const { pathname: url, searchParams } = new URL(
          rawUrl,
          "https://fac.example.test",
        );
        if (url.endsWith("/events"))
          return [
            { id: "event", slug: "3-fac-2027", name: "FAC Exemplo" },
            {
              id: "other-event",
              slug: "outro-fac",
              name: "Outro evento privado",
            },
          ];
        if (url.endsWith("/meeting-options"))
          return { groups: availableGroups };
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
        if (url === `${path}/attendees`) {
          const fold = (value: string) =>
            value
              .normalize("NFD")
              .replace(/\p{Diacritic}/gu, "")
              .toLowerCase();
          const name = fold(searchParams.get("q") ?? "");
          const presence = searchParams.get("presence");
          const department = searchParams.get("departmentId");
          const page = Number(searchParams.get("page") ?? 1);
          const pageSize = Number(searchParams.get("pageSize") ?? 50);
          const matching = data.attendees.filter(
            (person) =>
              !person.excludedAt &&
              (!presence || person.presence === presence) &&
              (!department ||
                (person.departmentId ?? "unassigned") === department) &&
              fold(person.name).includes(name),
          );
          return structuredClone({
            items: matching.slice((page - 1) * pageSize, page * pageSize),
            total: matching.length,
            page,
            pageSize,
          });
        }
        if (url === `${path}/sync`)
          return searchParams.get("attendance") === "summary"
            ? summary()
            : structuredClone(data);
        if (url === `${path}/photos`) {
          if (options?.method === "POST" && options.body instanceof FormData) {
            const file = options.body.get("photo") as File;
            const photo = { id: file.name, createdAt: data.meeting.startsAt };
            meetingPhotos.push(photo);
            return photo;
          }
          return {
            items: [...meetingPhotos],
            canManage: photoManagementAllowed,
          };
        }
        if (url.startsWith(`${path}/photos/`)) {
          if (options?.method === "DELETE") {
            const photoId = url.split("/").at(-1);
            meetingPhotos = meetingPhotos.filter(({ id }) => id !== photoId);
            return null;
          }
          return { url: "https://example.test/private-meeting-photo.webp" };
        }
        if (options?.method) {
          const body = (options.body ?? {}) as Record<string, unknown>;
          let changed: MeetingAttendee | undefined;
          if (url.includes("/attendees/")) {
            const person = data.attendees.find((item) =>
              url.endsWith(`/${item.id}`),
            )!;
            if (body.presence)
              person.presence = body.presence as typeof person.presence;
            if (body.notes !== undefined) person.notes = body.notes as string;
            person.revision++;
            data.meeting.counts = attendanceCounts(
              data.attendees.filter((item) => !item.excludedAt),
            );
            changed = person;
          } else if (url.endsWith("/lifecycle")) {
            data.meeting.status =
              body.action === "complete"
                ? "COMPLETED"
                : body.action === "cancel"
                  ? "CANCELLED"
                  : "OPEN";
            data.capabilities.edit = data.meeting.status === "OPEN";
            data.capabilities.editMetadata = data.capabilities.edit;
          } else if (url === path || url === base) {
            for (const key of ["title", "startsAt", "notes"] as const)
              if (typeof body[key] === "string")
                data.meeting[key] = body[key] as string;
          }
          data.meeting.revision++;
          return searchParams.get("attendance") === "summary"
            ? summary(changed)
            : structuredClone(data);
        }
        if (url === base)
          return { items: [data.meeting], total: 1, page: 1, pageSize: 20 };
        return searchParams.get("attendance") === "summary"
          ? summary()
          : structuredClone(data);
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
  it("adiciona várias fotos de uma reunião passada e aberta, abre a prévia e permite remover uma foto", async () => {
    data.meeting.startsAt = "2020-01-10T17:00:00.000Z";
    const { container } = view();
    fireEvent.click(await screen.findByText("Fotos da reunião"));
    expect(
      await screen.findByRole("button", { name: "Adicionar fotos" }),
    ).toBeEnabled();
    expect(
      await screen.findByText("Nenhuma foto adicionada à reunião."),
    ).toBeVisible();
    const input = container.querySelector<HTMLInputElement>(
      ".meeting-photo-gallery input[type=file]",
    )!;
    fireEvent.change(input, {
      target: {
        files: [
          new File(["foto um"], "primeira.jpg", { type: "image/jpeg" }),
          new File(["foto dois"], "segunda.png", { type: "image/png" }),
        ],
      },
    });
    expect(await screen.findByText("2 fotos enviadas.")).toBeVisible();
    const firstPhoto = await screen.findByRole("button", {
      name: /^Abrir foto 1,/,
    });
    expect(screen.getAllByRole("button", { name: /^Abrir foto/ })).toHaveLength(
      2,
    );
    fireEvent.click(firstPhoto);
    const preview = screen.getByRole("dialog", { name: "Foto da reunião" });
    fireEvent.click(
      within(preview).getByRole("button", { name: "Remover foto" }),
    );
    const confirmation = screen.getByRole("dialog", { name: "Remover foto?" });
    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Remover foto" }),
    );
    expect(await screen.findByText("Foto removida.")).toBeVisible();
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: /^Abrir foto/ }),
      ).toHaveLength(1),
    );
  });

  it.each(["COMPLETED", "OPEN"] as const)(
    "permite visualizar fotos sem oferecer edição quando a galeria é somente leitura (%s)",
    async (status) => {
      data.meeting.status = status;
      photoManagementAllowed = status === "COMPLETED";
      meetingPhotos = [{ id: "foto", createdAt: data.meeting.startsAt }];
      view();
      fireEvent.click(await screen.findByText("Fotos da reunião"));
      fireEvent.click(
        await screen.findByRole("button", { name: /^Abrir foto 1,/ }),
      );
      expect(
        screen.getByRole("dialog", { name: "Foto da reunião" }),
      ).toBeVisible();
      expect(
        screen.queryByRole("button", { name: "Adicionar fotos" }),
      ).toBeNull();
      expect(screen.queryByRole("button", { name: "Remover foto" })).toBeNull();
    },
  );

  it("permite abrir e fechar a foto sem descartar a observação do participante", async () => {
    data.attendees[0].photo = {
      available: false,
      editable: true,
      version: "none",
    };
    view();
    const row = await screen.findByRole("article", { name: "Álice Souza" });
    fireEvent.click(within(row).getByText("Observação individual"));
    const note = within(row).getByRole("textbox", {
      name: "Observação de Álice Souza",
    });
    fireEvent.change(note, { target: { value: "Observação ainda não salva" } });
    const button = within(row).getByRole("button", {
      name: "Adicionar foto de Álice Souza",
    });
    button.focus();
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "Foto de Álice Souza" });
    expect(
      within(dialog).getByLabelText("Arquivo da foto de identificação"),
    ).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Fechar janela" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(note).toHaveValue("Observação ainda não salva");
    expect(button).toHaveFocus();
  });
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
    const filters = screen.getByRole("button", { name: "Filtros (1)" });
    expect(filters).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("combobox", { name: "Situação" })).toBeNull();
    fireEvent.click(filters);
    expect(filters).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("combobox", { name: "Situação" })).toHaveValue(
      "OPEN",
    );
    fireEvent.click(filters);
    expect(screen.queryByRole("combobox", { name: "Situação" })).toBeNull();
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
    expect(mocks.api).toHaveBeenCalledWith(summaryPath, expect.anything());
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
        `${base}?attendance=summary`,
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
  it.each([
    { selection: "apenas os departamentos escolhidos", all: false },
    { selection: "todos os departamentos disponíveis", all: true },
  ])("cria uma reunião para $selection", async ({ all }) => {
    view("/reunioes?evento=event");
    const create = await screen.findByRole("button", { name: "Criar reunião" });
    await waitFor(() => expect(create).toBeEnabled());
    fireEvent.click(create);
    const dialog = within(
      screen.getByRole("dialog", { name: "Criar reunião" }),
    );
    fireEvent.change(
      dialog.getByRole("textbox", { name: /Título da reunião/ }),
      {
        target: { value: "Reunião dos departamentos" },
      },
    );
    fireEvent.change(dialog.getByLabelText(/^Data/), {
      target: { value: "2027-01-12" },
    });
    fireEvent.change(dialog.getByLabelText(/^Horário/), {
      target: { value: "14:30" },
    });
    fireEvent.change(dialog.getByRole("combobox", { name: /Grupo/ }), {
      target: { value: "DEPARTMENTS" },
    });
    const submit = dialog.getByRole("button", { name: "Criar reunião" });
    expect(submit).toBeDisabled();
    fireEvent.click(dialog.getByText("Selecionar departamentos"));
    const selectAll = dialog.getByRole("checkbox", {
      name: "Selecionar todos",
    });
    const secretaria = dialog.getByRole("checkbox", { name: "Secretaria" });
    const cozinha = dialog.getByRole("checkbox", { name: "Cozinha" });
    const acolhida = dialog.getByRole("checkbox", { name: "Acolhida" });
    const departments = ["department", "kitchen"];
    if (all) {
      fireEvent.click(selectAll);
      expect(selectAll).toBeChecked();
      expect(acolhida).toBeChecked();
      expect(dialog.getByText("Todos os departamentos")).toBeVisible();
      departments.push("welcoming");
    } else {
      fireEvent.click(secretaria);
      fireEvent.click(cozinha);
      expect(acolhida).not.toBeChecked();
      expect(selectAll).toBePartiallyChecked();
      expect(dialog.getByText("2 departamentos selecionados")).toBeVisible();
    }
    expect(secretaria).toBeChecked();
    expect(cozinha).toBeChecked();
    await dialog.findByText("2 participantes disponíveis para a chamada.");
    expect(mocks.api).toHaveBeenCalledWith(
      expect.stringContaining(
        `groupKind=DEPARTMENT&departmentIds=${encodeURIComponent(departments.join(","))}`,
      ),
      expect.anything(),
    );
    fireEvent.click(submit);
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        `${base}?attendance=summary`,
        expect.objectContaining({
          method: "POST",
          body: expect.objectContaining({
            groupKind: "DEPARTMENT",
            departmentIds: departments,
          }),
        }),
      ),
    );
  });
  it("inicia com o único departamento autorizado selecionado", async () => {
    availableGroups = groups.slice(0, 1);
    view("/reunioes?evento=event");
    const create = await screen.findByRole("button", { name: "Criar reunião" });
    await waitFor(() => expect(create).toBeEnabled());
    fireEvent.click(create);
    const dialog = within(
      screen.getByRole("dialog", { name: "Criar reunião" }),
    );
    expect(dialog.queryByRole("combobox", { name: /Grupo/ })).toBeNull();
    fireEvent.click(dialog.getByText("Secretaria", { selector: "summary" }));
    const selectAll = dialog.getByRole("checkbox", {
      name: "Selecionar todos",
    });
    expect(selectAll).toBeChecked();
    expect(dialog.getByRole("checkbox", { name: "Secretaria" })).toBeChecked();
    expect(dialog.queryByRole("checkbox", { name: "Cozinha" })).toBeNull();
    fireEvent.click(selectAll);
    expect(
      dialog.getByRole("checkbox", { name: "Secretaria" }),
    ).not.toBeChecked();
    expect(
      dialog.getByRole("button", { name: "Criar reunião" }),
    ).toBeDisabled();
  });
  it("inicia com os departamentos recolhidos e mantém os contadores e a pesquisa acessíveis", async () => {
    data.meeting.departments = [
      { id: "department", name: "Secretaria" },
      { id: "kitchen", name: "Cozinha" },
      { id: "welcoming", name: "Acolhida" },
    ];
    data.attendees[0].departmentId = "department";
    data.attendees[1].departmentId = "kitchen";
    data.attendees[1].groupLabel = "Cozinha";
    view();
    const secretary = within(
      await screen.findByRole("region", { name: "Secretaria" }),
    );
    const kitchen = within(screen.getByRole("region", { name: "Cozinha" }));
    const secretaryToggle = secretary.getByRole("button", {
      name: "Secretaria",
    });
    const kitchenToggle = kitchen.getByRole("button", { name: "Cozinha" });
    expect(secretaryToggle).toHaveAttribute("aria-expanded", "false");
    expect(kitchenToggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("article", { name: "Álice Souza" })).toBeNull();
    expect(screen.queryByRole("article", { name: "Bruno Lima" })).toBeNull();
    expect(kitchen.getByText("0 presentes")).toBeVisible();
    fireEvent.click(secretaryToggle);
    expect(secretaryToggle).toHaveAttribute("aria-expanded", "true");
    expect(kitchenToggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(kitchenToggle);
    expect(secretary.queryByRole("article", { name: "Bruno Lima" })).toBeNull();
    expect(kitchen.getByRole("article", { name: "Bruno Lima" })).toBeVisible();
    const alice = within(
      secretary.getByRole("article", { name: "Álice Souza" }),
    );
    fireEvent.click(alice.getByText("Observação individual"));
    const notes = alice.getByRole("textbox", {
      name: "Observação de Álice Souza",
    });
    fireEvent.change(notes, {
      target: { value: "Observação ainda não salva" },
    });
    fireEvent.click(secretaryToggle);
    expect(secretaryToggle).toHaveAttribute("aria-expanded", "false");
    expect(
      secretary.queryByRole("article", { name: "Álice Souza" }),
    ).toBeNull();
    expect(secretary.getByText("0 presentes")).toBeVisible();
    expect(kitchen.getByRole("article", { name: "Bruno Lima" })).toBeVisible();
    fireEvent.click(secretaryToggle);
    expect(notes).toBeVisible();
    expect(notes).toHaveValue("Observação ainda não salva");
    fireEvent.click(secretaryToggle);
    expect(
      within(screen.getByRole("region", { name: "Acolhida" })).getByText(
        /0 participantes/,
      ),
    ).toBeVisible();
    const search = screen.getByRole("searchbox", {
      name: "Pesquisar participante",
    });
    fireEvent.change(search, { target: { value: "alice" } });
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Cozinha" })).toBeNull(),
    );
    expect(
      await screen.findByRole("article", { name: "Álice Souza" }),
    ).toBeVisible();
    fireEvent.change(search, { target: { value: "" } });
    const restoredKitchen = await screen.findByRole("button", {
      name: "Cozinha",
    });
    expect(restoredKitchen).toHaveAttribute("aria-expanded", "false");
    expect(secretaryToggle).toHaveAttribute("aria-expanded", "false");
  });
  it("mantém a marcação disponível ao coordenador sem controles da reunião inteira", async () => {
    data.meeting.departments = [{ id: "department", name: "Secretaria" }];
    data.meeting.counts = { total: 1, present: 0, absent: 0, notMarked: 1 };
    data.attendees = [{ ...data.attendees[0], departmentId: "department" }];
    data.history = [];
    data.capabilities = {
      edit: true,
      editMetadata: false,
      manageMeeting: false,
      reopen: false,
    };
    view();
    const department = within(
      await screen.findByRole("region", { name: "Secretaria" }),
    );
    fireEvent.click(department.getByRole("button", { name: "Secretaria" }));
    const person = within(
      department.getByRole("article", { name: "Álice Souza" }),
    );
    expect(screen.queryByRole("article", { name: "Bruno Lima" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Editar reunião" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Atualizar participantes" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Concluir reunião" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Cancelar reunião" }),
    ).toBeNull();
    expect(screen.queryByText(/Histórico de alterações/)).toBeNull();
    fireEvent.click(person.getByRole("button", { name: "Presente" }));
    await screen.findByText("Presença de Álice Souza salva.");
    expect(department.getByText("1 presente")).toBeVisible();
    expect(mocks.api).toHaveBeenCalledWith(
      `${path}/attendees/alice?attendance=summary`,
      expect.objectContaining({
        method: "PATCH",
        body: { revision: 0, presence: "PRESENT" },
      }),
    );
  });
  it("imprime a lista autorizada inteira para assinatura, sem observações nem removidos", async () => {
    data.meeting.departments = [
      { id: "department", name: "Secretaria" },
      { id: "welcoming", name: "Acolhida" },
    ];
    data.attendees = [
      {
        ...data.attendees[0],
        departmentId: "department",
        notes: "Observação privada da chamada",
      },
      {
        ...data.attendees[0],
        id: "carla",
        identityKey: "invitation:carla",
        name: "Carla Silva",
        departmentId: "department",
        invitationPending: true,
      },
      {
        ...data.attendees[0],
        id: "removida",
        name: "Pessoa removida",
        departmentId: "department",
        excludedAt: "2027-01-09T15:00:00.000Z",
      },
    ];
    data.capabilities.manageMeeting = false;
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      expect(
        document.body.querySelector(".meeting-attendance-print-sheet"),
      ).not.toBeNull();
    });
    try {
      view();
      const button = await screen.findByRole("button", {
        name: "Imprimir lista de presença",
      });
      fireEvent.change(
        screen.getByRole("searchbox", { name: "Pesquisar participante" }),
        { target: { value: "alice" } },
      );
      await waitFor(() =>
        expect(
          screen.queryByRole("article", { name: "Carla Silva" }),
        ).toBeNull(),
      );

      fireEvent.click(button);
      await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
      const sheet = document.body.querySelector(
        ".meeting-attendance-print-sheet",
      );
      expect(sheet).toHaveTextContent("Preparação da equipe");
      expect(sheet).toHaveTextContent("10/01/2027");
      expect(sheet).toHaveTextContent("14:00");
      expect(sheet).toHaveTextContent("Secretaria");
      expect(sheet).toHaveTextContent("Assinatura");
      expect(sheet).toHaveTextContent("Álice Souza");
      expect(sheet).toHaveTextContent("Carla Silva");
      expect(sheet).not.toHaveTextContent(
        /Bruno Lima|Pessoa removida|Acolhida/,
      );
      expect(sheet).not.toHaveTextContent(
        /INS-1|Observação privada|Levar material/,
      );
      expect(sheet?.querySelectorAll("tbody tr")).toHaveLength(2);

      fireEvent(window, new Event("afterprint"));
      expect(
        document.body.querySelector(".meeting-attendance-print-sheet"),
      ).toBeNull();
    } finally {
      print.mockRestore();
    }
  });
  it("deixa a impressão indisponível quando não há participantes na lista", async () => {
    data.attendees = [];
    data.meeting.counts = { total: 0, present: 0, absent: 0, notMarked: 0 };
    view();
    expect(
      await screen.findByRole("button", { name: "Imprimir lista de presença" }),
    ).toBeDisabled();
  });
  it("cancela a consulta de impressão ao sair e descarta uma resposta tardia", async () => {
    const { unmount } = view();
    await screen.findByRole("article", { name: "Álice Souza" });
    let printSignal: AbortSignal | undefined;
    let resolveRoster!: (roster: MeetingData) => void;
    const pendingRoster = new Promise<MeetingData>((resolve) => {
      resolveRoster = resolve;
    });
    mocks.api.mockImplementationOnce(
      (_url: string, options: { signal: AbortSignal }) => {
        printSignal = options.signal;
        return pendingRoster;
      },
    );
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    try {
      fireEvent.click(
        screen.getByRole("button", { name: "Imprimir lista de presença" }),
      );
      expect(printSignal?.aborted).toBe(false);
      unmount();
      expect(printSignal?.aborted).toBe(true);
      await act(async () => resolveRoster(data));
      expect(print).not.toHaveBeenCalled();
    } finally {
      print.mockRestore();
    }
  });
  it("busca a chamada em lotes de 50 e pesquisa registros fora do lote atual", async () => {
    const template = data.attendees[0];
    data.attendees = Array.from({ length: 53 }, (_, index) => ({
      ...template,
      id: `person-${index + 1}`,
      name: `Participante ${String(index + 1).padStart(2, "0")}`,
    }));
    data.meeting.counts = attendanceCounts(data.attendees);
    const { container } = view();
    const renderedRows = () =>
      container.querySelectorAll("article.meeting-attendee");
    expect(
      await screen.findByText("Participante 50", { exact: true }),
    ).toBeVisible();
    expect(screen.queryByText("Participante 51", { exact: true })).toBeNull();
    expect(mocks.api).not.toHaveBeenCalledWith(path, expect.anything());
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    try {
      fireEvent.click(
        screen.getByText("Imprimir lista de presença", { exact: true }),
      );
      await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
      const sheet = document.body.querySelector(
        ".meeting-attendance-print-sheet",
      );
      expect(sheet).toHaveTextContent("Participante 53");
      expect(sheet?.querySelectorAll("tbody tr")).toHaveLength(53);
      fireEvent(window, new Event("afterprint"));
    } finally {
      print.mockRestore();
    }
    fireEvent.click(
      await screen.findByText("Carregar mais participantes", { exact: true }),
    );
    expect(
      await screen.findByText("Participante 53", { exact: true }),
    ).toBeVisible();
    expect(renderedRows()).toHaveLength(53);
    expect(mocks.api).toHaveBeenCalledWith(
      `${path}/attendees?page=2&pageSize=50`,
      expect.anything(),
    );
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Pesquisar participante" }),
      {
        target: { value: "Participante 53" },
      },
    );
    expect(
      await screen.findByText("Participante 53", { exact: true }),
    ).toBeVisible();
    await waitFor(() => expect(renderedRows()).toHaveLength(1));
    expect(mocks.api).toHaveBeenCalledWith(
      `${path}/attendees?q=Participante+53&page=1&pageSize=50`,
      expect.anything(),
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
    expect(
      within(row).queryByRole("button", { name: "Revisar observação atual" }),
    ).not.toBeInTheDocument();
    expect(mocks.api).toHaveBeenCalledWith(
      `${path}/attendees/alice?attendance=summary`,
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
      `${path}/attendees/alice?attendance=summary`,
      expect.objectContaining({
        body: { revision: 1, notes: "Avisou que chegará depois" },
      }),
    );
  });
  it("identifica a avulsa em preenchimento e permite marcar presença na mesma chamada", async () => {
    data.attendees[0].invitationPending = true;
    data.attendees[0].protocol = null;
    view();
    const attendee = within(
      await screen.findByRole("article", { name: "Álice Souza" }),
    );
    expect(
      attendee.getByText(/Avulsa · Aguardando preenchimento/),
    ).toBeVisible();
    fireEvent.click(attendee.getByRole("button", { name: "Presente" }));
    await screen.findByText("Presença de Álice Souza salva.");
    expect(mocks.api).toHaveBeenCalledWith(
      `${path}/attendees/alice?attendance=summary`,
      expect.objectContaining({
        method: "PATCH",
        body: { revision: 0, presence: "PRESENT" },
      }),
    );
  });
  it("cancela a edição das informações sem perder o rascunho de presença", async () => {
    view();
    const editButton = await screen.findByRole("button", {
      name: "Editar reunião",
    });
    const title = screen.getByRole("textbox", { name: /Título da reunião/ });
    expect(title).toHaveAttribute("readonly");
    fireEvent.click(editButton);
    expect(title).not.toHaveAttribute("readonly");
    expect(title).toHaveFocus();
    fireEvent.change(title, { target: { value: "Outro título" } });
    const attendee = await screen.findByRole("article", {
      name: "Álice Souza",
    });
    fireEvent.click(within(attendee).getByText("Observação individual"));
    const note = within(attendee).getByRole("textbox", {
      name: "Observação de Álice Souza",
    });
    fireEvent.change(note, { target: { value: "Observação ainda não salva" } });

    fireEvent.click(screen.getByRole("button", { name: "Cancelar edição" }));

    expect(title).toHaveAttribute("readonly");
    expect(title).toHaveValue("Preparação da equipe");
    expect(note).toHaveValue("Observação ainda não salva");
    expect(
      screen.getByRole("button", { name: "Editar reunião" }),
    ).toHaveFocus();
    expect(mocks.api).not.toHaveBeenCalledWith(
      `${path}?attendance=summary`,
      expect.objectContaining({ method: "PATCH" }),
    );
  });
  it("mantém o registro de presença disponível sem permissão para editar a reunião", async () => {
    data.capabilities.editMetadata = false;
    view();
    expect(
      await screen.findByRole("textbox", { name: /Título da reunião/ }),
    ).toHaveAttribute("readonly");
    expect(
      screen.queryByRole("button", { name: "Editar reunião" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Salvar informações" }),
    ).not.toBeInTheDocument();

    const attendee = await screen.findByRole("article", {
      name: "Álice Souza",
    });
    fireEvent.click(within(attendee).getByRole("button", { name: "Presente" }));

    await screen.findByText("Presença de Álice Souza salva.");
  });
  it("protege alterações não salvas ao sair e permite continuar editando", async () => {
    view();
    fireEvent.click(
      await screen.findByRole("button", { name: "Editar reunião" }),
    );
    const noteSummary = screen.getByText("Observação geral · registrada");
    expect(screen.getByLabelText("Observação geral")).not.toBeVisible();
    fireEvent.click(noteSummary);
    const notes = screen.getByRole("textbox", {
      name: "Observação geral",
    });
    fireEvent.change(notes, { target: { value: "Texto pendente" } });
    fireEvent.click(noteSummary);
    expect(noteSummary).toHaveTextContent("Observação geral · não salva");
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
  it("recarrega a permissão quando a edição é recusada e mantém a chamada disponível", async () => {
    view();
    fireEvent.click(
      await screen.findByRole("button", { name: "Editar reunião" }),
    );
    fireEvent.click(screen.getByText("Observação geral · registrada"));
    const notes = screen.getByRole("textbox", { name: "Observação geral" });
    fireEvent.change(notes, { target: { value: "Minha observação" } });
    mocks.api.mockImplementationOnce(async () => {
      data.capabilities.editMetadata = false;
      throw new ApiError("Seu vínculo não permite editar esta reunião.", 403);
    });

    fireEvent.click(screen.getByRole("button", { name: "Salvar informações" }));

    expect(
      await screen.findByText("Seu vínculo não permite editar esta reunião."),
    ).toBeVisible();
    expect(notes).toHaveAttribute("readonly");
    expect(notes).toHaveValue("Levar material");
    expect(
      screen.queryByRole("button", { name: "Editar reunião" }),
    ).not.toBeInTheDocument();
    const attendee = screen.getByRole("article", { name: "Álice Souza" });
    expect(
      within(attendee).getByRole("button", { name: "Presente" }),
    ).toBeEnabled();
  });
  it("atualiza ao retornar à tela sem manter uma observação que foi editada e desfeita", async () => {
    view();
    const row = await screen.findByRole("article", { name: "Álice Souza" });
    fireEvent.click(within(row).getByText("Observação individual"));
    const note = within(row).getByRole("textbox", {
      name: "Observação de Álice Souza",
    });
    fireEvent.change(note, { target: { value: "Texto temporário" } });
    const reads = mocks.api.mock.calls.length;
    fireEvent(window, new Event("focus"));
    expect(mocks.api.mock.calls).toHaveLength(reads);
    expect(note).toHaveValue("Texto temporário");
    fireEvent.change(note, { target: { value: "" } });
    data.attendees[0].notes = "Atualizada por outro coordenador";
    data.attendees[0].revision += 1;
    fireEvent(window, new Event("focus"));
    await waitFor(() =>
      expect(note).toHaveValue("Atualizada por outro coordenador"),
    );
  });

  it("preserva os textos locais em conflitos e mostra a revisão atualizada", async () => {
    view();
    fireEvent.click(
      await screen.findByRole("button", { name: "Editar reunião" }),
    );
    fireEvent.click(screen.getByText("Observação geral · registrada"));
    const notes = screen.getByRole("textbox", {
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
    expect(notes).toHaveAttribute("readonly");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Editar reunião" }),
      ).toHaveFocus(),
    );
    expect(mocks.api).toHaveBeenLastCalledWith(
      `${path}?attendance=summary`,
      expect.objectContaining({
        body: expect.objectContaining({ revision: 3, notes: "Minha correção" }),
      }),
    );
  });
  it("não adota silenciosamente revisões de textos alterados por outro gestor durante a chamada", async () => {
    view();
    fireEvent.click(
      await screen.findByRole("button", { name: "Editar reunião" }),
    );
    fireEvent.click(screen.getByText("Observação geral · registrada"));
    const notes = screen.getByRole("textbox", {
      name: "Observação geral",
    });
    fireEvent.change(notes, { target: { value: "Meu texto geral" } });
    const row = await screen.findByRole("article", { name: "Álice Souza" });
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
      `${path}/attendees/alice?attendance=summary`,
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
    expect(
      await screen.findByRole("article", { name: "Álice Souza" }),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        screen.queryByRole("article", { name: "Bruno Lima" }),
      ).not.toBeInTheDocument(),
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Presença" }), {
      target: { value: "ABSENT" },
    });
    await waitFor(() =>
      expect(
        screen.queryByRole("article", { name: "Álice Souza" }),
      ).not.toBeInTheDocument(),
    );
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
      `${path}/roster?attendance=summary`,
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
    ).toHaveAttribute("readonly");
    expect(
      screen.queryByRole("button", { name: "Editar reunião" }),
    ).not.toBeInTheDocument();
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
  it("retira os lotes anteriores quando o acesso à chamada é revogado durante a rolagem", async () => {
    data.attendees = Array.from({ length: 51 }, (_, index) => ({
      ...data.attendees[0],
      id: `page-${index}`,
      name: `Testemunha ${index + 1}`,
    }));
    data.meeting.counts = attendanceCounts(data.attendees);
    view();
    expect(
      await screen.findByRole("article", { name: "Testemunha 1" }),
    ).toBeVisible();
    const more = await screen.findByRole("button", {
      name: /Carregar mais participantes/i,
    });
    mocks.api.mockRejectedValueOnce(new ApiError("Acesso revogado.", 403));
    fireEvent.click(more);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Esta reunião não está disponível para o seu acesso atual.",
    );
    expect(
      screen.queryByRole("article", { name: "Testemunha 1" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Imprimir lista de presença" }),
    ).not.toBeInTheDocument();
  }, 15_000);
});
