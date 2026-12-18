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
const editPath = "/organizations/org/registrations/ana/contact-email";
const canonicalSearch = "?evento=fac-2027&campaign=volunteer";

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
  mocks.api.mockImplementation(async (path: string) => {
    if (path === "/organizations/org/events") return [event];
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

  it("salva o contato, atualiza a lista e conserva o e-mail digitado em outra linha", async () => {
    const user = userEvent.setup();
    let items = [registration, another];
    mocks.api.mockImplementation(async (path: string) => {
      if (path === "/organizations/org/events") return [event];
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
