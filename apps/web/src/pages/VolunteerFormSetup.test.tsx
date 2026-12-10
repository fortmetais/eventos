import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { VolunteerFormSetup } from "./VolunteerFormSetup";

const mocks = vi.hoisted(() => ({ api: vi.fn(), role: "ORGANIZER" }));
vi.mock("../lib/api", async (original) => ({
  ...(await original<typeof import("../lib/api")>()),
  api: mocks.api,
}));
vi.mock("./Organization", () => ({
  useOrganization: () => ({
    organizationId: "org-a",
    membership: { role: mocks.role },
  }),
}));
const template = {
  askCpf: false,
  askAddress: false,
  askShirt: true,
  terms: "Termos para avaliar a candidatura.",
  volunteer: {
    template: "VOLUNTEER_INTENTION_V1",
    requirements: "Critérios de participação neste evento.",
    training: "Preparação da comunidade antes do evento.",
  },
  questions: [
    {
      id: "equipes_preferencia",
      label: "Equipes de preferência",
      type: "multiple",
      required: true,
      options: ["Cozinha", "Secretaria"],
      maxSelections: 3,
    },
  ],
};
beforeEach(() => {
  mocks.api.mockReset();
  mocks.role = "ORGANIZER";
  mocks.api.mockImplementation(async (path, options) => {
    if (path === "/organizations/org-a/events")
      return [{ id: "event-a", slug: "fac-2027" }];
    if (options?.method === "POST")
      throw new Error("Falha ao publicar. Tente novamente.");
    return {
      event: { id: "event-a", name: "FAC 2027", status: "DRAFT" },
      campaign: {
        id: "campaign-a",
        opensAt: "2027-01-01T09:00:00-03:00",
        closesAt: "2027-02-01T18:00:00-03:00",
        paused: false,
        capacity: null,
        allowWaitlist: false,
      },
      form: null,
      departmentsReady: true,
      departments: [
        { id: "team-a", eventId: "event-a", name: "Cozinha", capacity: 3 },
        { id: "team-b", eventId: "event-a", name: "Secretaria", capacity: 2 },
      ],
      template,
    };
  });
});
afterEach(cleanup);
function CurrentLocation() {
  const { pathname, search, hash } = useLocation();
  return (
    <output aria-label="URL em uso">
      {pathname}
      {search}
      {hash}
    </output>
  );
}
function view(path = "/organizacao/org-a/eventos/event-a/ficha-servos") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/organizacao/:organizationId/eventos/:eventId/ficha-servos"
          element={<VolunteerFormSetup />}
        />
      </Routes>
      <CurrentLocation />
    </MemoryRouter>,
  );
}
describe("Publicação da ficha de servos", () => {
  it("abre o endereço antigo e mantém o UUID apenas nas requisições da ficha", async () => {
    view("/organizacao/org-a/eventos/event-a/ficha-servos?origem=eventos#edit");
    await screen.findByLabelText(/^Preparação e formações/);
    await waitFor(() =>
      expect(screen.getByLabelText("URL em uso")).toHaveTextContent(
        "/organizacao/org-a/eventos/fac-2027/ficha-servos?origem=eventos#edit",
      ),
    );
    expect(mocks.api).toHaveBeenCalledWith(
      "/organizations/org-a/events/event-a/volunteer-form",
      expect.anything(),
    );
  });

  it("abre diretamente a ficha pelo nome curto autorizado", async () => {
    view("/organizacao/org-a/eventos/fac-2027/ficha-servos");
    await screen.findByLabelText(/^Preparação e formações/);
    expect(mocks.api).toHaveBeenCalledWith(
      "/organizations/org-a/events/event-a/volunteer-form",
      expect.anything(),
    );
  });

  it("mostra evento não encontrado para nome curto fora da organização", async () => {
    view("/organizacao/org-a/eventos/evento-de-outra-organizacao/ficha-servos");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Evento não encontrado.",
    );
    expect(mocks.api).toHaveBeenCalledTimes(1);
  });

  it("falha de publicação preserva regras e preparação informadas", async () => {
    view();
    const field = await screen.findByLabelText(/^Preparação e formações/);
    const description = screen.getByLabelText(/^Descrição/);
    expect(description).toHaveValue("");
    fireEvent.change(description, {
      target: {
        value: "Servir com alegria na comunidade.\nUma experiência de fé.",
      },
    });
    fireEvent.change(field, {
      target: { value: "Encontro de preparação no sábado anterior." },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Publicar ficha de servos" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Falha ao publicar",
    );
    expect(field).toHaveValue("Encontro de preparação no sábado anterior.");
    expect(description).toHaveValue(
      "Servir com alegria na comunidade.\nUma experiência de fé.",
    );
    const published = mocks.api.mock.calls.find(
      ([, options]) => options?.method === "POST",
    )!;
    expect(published[1].body.volunteer.description).toBe(
      "Servir com alegria na comunidade.\nUma experiência de fé.",
    );
    expect(
      screen.queryByLabelText("Link da ficha de servos"),
    ).not.toBeInTheDocument();
  });
  it("preferências vêm dos departamentos do evento e não permitem digitar equipes soltas", async () => {
    view();
    await screen.findByText("Departamentos para preferência");
    expect(
      screen.queryByLabelText(/^Equipes para preferência/),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Cozinha")).toBeInTheDocument();
    expect(screen.getByText("Secretaria")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Publicar ficha de servos" }),
    );
    await screen.findByRole("alert");
    const request = mocks.api.mock.calls.find(
      ([, options]) => options?.method === "POST",
    )!;
    expect(request[1].body.questions[0].options).toEqual([
      "Cozinha",
      "Secretaria",
    ]);
    expect(screen.getByLabelText(/^Regras e requisitos/)).toHaveValue(
      template.volunteer.requirements,
    );
  });
  it("retoma a descrição publicada e envia a edição ao preparar nova versão", async () => {
    const original = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation(async (path, options) => {
      if (options?.method === "POST")
        return { form: { id: "form-b", version: 2 } };
      if (path === "/organizations/org-a/events")
        return original(path, options);
      const setup = await original(path, options);
      return {
        ...setup,
        form: {
          id: "form-a",
          version: 1,
          publishedAt: "2027-01-01T12:00:00Z",
          config: {
            ...template,
            volunteer: {
              ...template.volunteer,
              description: "Descrição da primeira versão.",
            },
          },
        },
      };
    });
    view();
    const description = await screen.findByLabelText(/^Descrição/);
    expect(description).toHaveValue("Descrição da primeira versão.");
    expect(
      description.compareDocumentPosition(
        screen.getByLabelText(/^Regras e requisitos/),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.change(description, {
      target: { value: "Descrição atualizada para os novos candidatos." },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Visualizar campos" }),
    );
    expect(
      screen.getByText("Descrição atualizada para os novos candidatos.", {
        selector: "p",
      }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Publicar nova versão" }),
    );
    const published = mocks.api.mock.calls.find(
      ([, options]) => options?.method === "POST",
    )!;
    expect(published[1].body.volunteer.description).toBe(
      "Descrição atualizada para os novos candidatos.",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
