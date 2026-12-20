import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizationAuthorization } from "../lib/organization-permissions";
import { VolunteerRegistrationsWithoutEmail } from "./VolunteerRegistrationsWithoutEmail";

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  authorization: undefined as OrganizationAuthorization | undefined,
  role: "ORGANIZER",
}));

vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  api: mocks.api,
}));

vi.mock("./Organization", () => ({
  useOrganization: () => ({
    organizationId: "org",
    organization: { id: "org", slug: "paroquia" },
    membership: mocks.authorization ? null : { role: mocks.role },
    authorization: mocks.authorization,
  }),
}));

const event = {
  id: "event",
  slug: "fac-2027",
  name: "Acampamento FAC",
  campaigns: [
    { id: "volunteer", kind: "VOLUNTEER" },
    { id: "camper", kind: "CAMPER" },
  ],
};

const updatedAt = "2026-12-18T12:00:00.000Z";
const registration = {
  id: "ana",
  name: "Ana Costa",
  protocol: "INS-ANA",
  teamName: "SECRETARIA",
  status: "RECEIVED",
  updatedAt,
};
const another = {
  ...registration,
  id: "beatriz",
  name: "Beatriz Lima",
  protocol: "INS-BEATRIZ",
};
const listPath =
  "/organizations/org/campaigns/volunteer/registrations-without-email";
const departmentsPath = `${listPath}/departments`;
const editPath = "/organizations/org/registrations/ana/contact-email";
const canonicalSearch = "?evento=fac-2027&campaign=volunteer";
const secretary = { id: "secretaria", name: "SECRETARIA" };
const kitchen = { id: "cozinha", name: "COZINHA" };
const fullDepartmentFilters = {
  departments: [secretary, kitchen],
  canFilterUnassigned: true,
};
let departmentFilters = fullDepartmentFilters;

function CurrentSearch() {
  return <output aria-label="Parâmetros da URL">{useLocation().search}</output>;
}

function showPage(search = canonicalSearch) {
  render(
    <MemoryRouter
      initialEntries={[`/organizacao/paroquia/inscricoes/sem-email${search}`]}
    >
      <CurrentSearch />
      <Routes>
        <Route
          path="/organizacao/paroquia/inscricoes/sem-email"
          element={<VolunteerRegistrationsWithoutEmail />}
        />
        <Route
          path="/organizacao/paroquia/inscricoes"
          element={<h1>Inscrições da campanha</h1>}
        />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mocks.api.mockReset();
  mocks.authorization = undefined;
  mocks.role = "ORGANIZER";
  departmentFilters = fullDepartmentFilters;
  mocks.api.mockImplementation(async (path: string) => {
    if (path === "/organizations/org/events") return [event];
    if (path === departmentsPath) return departmentFilters;
    if (path.startsWith(`${listPath}?`)) return { items: [], total: 0 };
    throw new Error(`Requisição inesperada a ${path}`);
  });
});

afterEach(cleanup);

describe("Servos sem e-mail", () => {
  it("abre a campanha de servos e retorna às inscrições preservando a seleção", async () => {
    const user = userEvent.setup();
    showPage("?evento=event&campaign=volunteer");

    expect(
      await screen.findByRole("heading", { name: "Servos sem e-mail" }),
    ).toBeVisible();
    await waitFor(() => {
      expect(screen.getByLabelText("Parâmetros da URL")).toHaveTextContent(
        canonicalSearch,
      );
    });
    expect(mocks.api).toHaveBeenCalledWith(
      `${listPath}?page=1&pageSize=50`,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    await user.click(
      screen.getByRole("link", { name: "Voltar às inscrições" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Inscrições da campanha" }),
    ).toBeVisible();
    expect(screen.getByLabelText("Parâmetros da URL")).toHaveTextContent(
      canonicalSearch,
    );
  });

  it("não consulta fichas para a secretaria sem permissão de editar e-mail", () => {
    mocks.role = "SECRETARY";
    showPage();

    expect(screen.getByRole("alert")).toHaveTextContent(/campanha de servos/);
    expect(mocks.api).not.toHaveBeenCalled();
  });

  it("não consulta fichas de evento que está fora do escopo da coordenação", async () => {
    mocks.authorization = {
      roleLabel: "Coordenação geral",
      scopedRole: "GENERAL_COORDINATOR",
      permissions: [],
      eventPermissions: { outro: ["registration.contactEmail.edit"] },
      visibleEventIds: ["outro"],
      departmentIds: [],
      camperTeamIds: [],
      canManageAccess: true,
    };
    showPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /campanha de servos/,
    );
    expect(mocks.api.mock.calls.map(([path]) => path)).toEqual([
      "/organizations/org/events",
    ]);
  });

  it("não consulta fichas quando a URL aponta para a campanha de campistas", async () => {
    showPage("?evento=fac-2027&campaign=camper");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /campanha de servos/,
    );
    expect(mocks.api.mock.calls.map(([path]) => path)).toEqual([
      "/organizations/org/events",
    ]);
  });

  it("aplica busca, situação e departamento juntos e limpa os filtros sem trocar de campanha", async () => {
    const user = userEvent.setup();
    showPage();

    await screen.findByRole("option", { name: "SECRETARIA" });
    await user.type(
      screen.getByRole("searchbox", { name: "Pesquisar servo" }),
      "INS-ANA",
    );
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Situação" }),
      "APPROVED",
    );
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Departamento" }),
      secretary.id,
    );
    await user.click(screen.getByRole("button", { name: "Filtrar" }));

    const filters = `q=INS-ANA&status=APPROVED&teamId=${secretary.id}`;
    await waitFor(() => {
      expect(mocks.api).toHaveBeenCalledWith(
        `${listPath}?${filters}&page=1&pageSize=50`,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    expect(screen.getByLabelText("Parâmetros da URL")).toHaveTextContent(
      `${canonicalSearch}&${filters}`,
    );
    expect(
      screen.getByRole("searchbox", { name: "Pesquisar servo" }),
    ).toHaveValue("INS-ANA");
    expect(screen.getByRole("combobox", { name: "Situação" })).toHaveValue(
      "APPROVED",
    );
    expect(screen.getByRole("combobox", { name: "Departamento" })).toHaveValue(
      secretary.id,
    );

    await user.click(screen.getByRole("button", { name: "Limpar filtros" }));
    await waitFor(() => {
      expect(mocks.api.mock.calls.at(-1)?.[0]).toBe(
        `${listPath}?page=1&pageSize=50`,
      );
    });
    expect(screen.getByLabelText("Parâmetros da URL").textContent).toBe(
      canonicalSearch,
    );
    expect(
      screen.getByRole("searchbox", { name: "Pesquisar servo" }),
    ).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Situação" })).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Departamento" })).toHaveValue(
      "",
    );
  });

  it("oferece somente os departamentos que a API libera para a coordenação", async () => {
    mocks.authorization = {
      roleLabel: "Coordenação de departamento",
      scopedRole: "DEPARTMENT_COORDINATOR",
      permissions: [],
      eventPermissions: { event: ["registration.contactEmail.edit"] },
      visibleEventIds: ["event"],
      departmentIds: [secretary.id],
      camperTeamIds: [],
      canManageAccess: false,
    };
    departmentFilters = {
      departments: [secretary],
      canFilterUnassigned: false,
    };
    showPage(`${canonicalSearch}&teamId=${secretary.id}`);

    await screen.findByRole("option", { name: "SECRETARIA" });
    const department = screen.getByRole("combobox", { name: "Departamento" });
    expect(department).toHaveValue(secretary.id);
    expect(
      within(department)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Todos os departamentos", "SECRETARIA"]);
  });

  it("salva o contato, atualiza a lista e conserva o e-mail digitado em outra linha", async () => {
    const user = userEvent.setup();
    let items = [registration, another];
    mocks.api.mockImplementation(async (path: string) => {
      if (path === "/organizations/org/events") return [event];
      if (path === departmentsPath) return departmentFilters;
      if (path.startsWith(`${listPath}?`))
        return { items, total: items.length };
      if (path === editPath) {
        items = [another];
        return {
          id: registration.id,
          updatedAt,
          contactEmail: "ana@example.test",
        };
      }
      throw new Error(`Requisição inesperada a ${path}`);
    });
    showPage();

    const ana = await screen.findByRole("textbox", {
      name: "E-mail de Ana Costa",
    });
    const beatriz = screen.getByRole("textbox", {
      name: "E-mail de Beatriz Lima",
    });
    const row = within(ana.closest("li")!);
    await user.type(beatriz, "beatriz@example.test");
    await user.type(ana, "ana@example.test");
    await user.click(row.getByRole("button", { name: "Salvar e-mail" }));

    expect(mocks.api).toHaveBeenCalledWith(
      editPath,
      expect.objectContaining({
        method: "PATCH",
        body: { email: "ana@example.test", updatedAt },
      }),
    );
    expect(await screen.findByText("E-mail de Ana Costa salvo.")).toBeVisible();
    await waitFor(() => expect(ana).not.toBeInTheDocument());
    expect(beatriz).toHaveValue("beatriz@example.test");
    expect(
      screen.getByRole("heading", { name: "1 ficha sem e-mail" }),
    ).toBeVisible();
  });
});
