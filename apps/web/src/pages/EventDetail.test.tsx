import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { EventDetail } from "./EventDetail";

const mockApi = vi.hoisted(() => vi.fn());
vi.mock("../lib/api", () => ({ api: mockApi }));

const eventId = "9c86481d-ab26-42c1-a937-d34d522dbdc3";
const eventData = {
  id: eventId,
  slug: "3-fac-2027",
  name: "Acampamento FAC",
  type: { name: "FAC" },
  startsAt: "2027-02-05",
  endsAt: "2027-02-09",
  campaigns: [],
};

function Location() {
  const { pathname, search, hash } = useLocation();
  return <output aria-label="URL atual">{pathname + search + hash}</output>;
}

function view(url: string) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/eventos/:id" element={<EventDetail />} />
      </Routes>
      <Location />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockApi.mockReset();
});
afterEach(cleanup);

describe("Endereço público do evento", () => {
  it("converte o endereço antigo para o nome curto e preserva os parâmetros", async () => {
    mockApi.mockResolvedValue(eventData);
    view(`/eventos/${eventId}?referencia=convite#informacoes`);
    expect(
      await screen.findByRole("heading", { name: eventData.name }),
    ).toBeVisible();
    expect(screen.getByLabelText("URL atual")).toHaveTextContent(
      "/eventos/3-fac-2027?referencia=convite#informacoes",
    );
    expect(mockApi).toHaveBeenCalledWith(
      `/public/events/${eventId}`,
      expect.anything(),
    );
  });

  it("mantém o identificador quando o evento ainda não tem nome curto", async () => {
    mockApi.mockResolvedValue({ ...eventData, slug: null });
    view(`/eventos/${eventId}`);
    expect(
      await screen.findByRole("heading", { name: eventData.name }),
    ).toBeVisible();
    expect(screen.getByLabelText("URL atual")).toHaveTextContent(
      `/eventos/${eventId}`,
    );
    expect(mockApi).toHaveBeenCalledTimes(1);
  });
});

const facEvent = {
  ...eventData,
  id: "ab179ba5-9954-449f-90ae-c90982aa839d",
  name: "3º Acampamento FAC",
  imageUrl: "/banner.webp",
  mobileImageUrl: "/banner-mobile.webp",
  location: "Comunidade Santa Teresinha do Menino Jesus",
  city: "Loanda",
  description: "Um encontro da comunidade.",
  organization: {
    id: "63b738e5-8a03-4a3b-a749-752f9f26c2ca",
    name: "Paróquia Nossa Senhora Aparecida",
  },
  campaigns: [
    {
      id: "servos",
      kind: "VOLUNTEER",
      open: true,
      paused: false,
      opensAt: "2026-01-01T03:00:00Z",
      closesAt: "2027-01-01T03:00:00Z",
    },
    {
      id: "campistas",
      kind: "CAMPER",
      open: true,
      paused: false,
      opensAt: "2026-01-01T03:00:00Z",
      closesAt: "2027-01-01T03:00:00Z",
    },
  ],
};

describe("Página do evento com banner e guia", () => {
  it("coloca retorno e inscrições no banner, com o nome e a paróquia no resumo abaixo", async () => {
    mockApi.mockResolvedValue(facEvent);
    view("/eventos/3-fac-2027");
    const heading = await screen.findByRole("heading", {
      name: facEvent.name,
      level: 1,
    });
    const hero = screen.getByRole("region", { name: "Apresentação do evento" });
    expect(hero).not.toContainElement(heading);
    expect(heading.closest("section")).toHaveClass("event-detail-overview");
    expect(screen.getByText(facEvent.organization.name)).toBeVisible();
    expect(
      within(hero).getByRole("link", { name: "Todos os eventos" }),
    ).toHaveAttribute("href", "/eventos");
    expect(
      within(hero).getByRole("link", { name: "Quero servir" }),
    ).toHaveAttribute("href", "/inscricao/servos");
    expect(
      within(hero).getByRole("link", { name: "Quero participar" }),
    ).toHaveAttribute("href", "/inscricao/campistas");
    expect(screen.getByText(facEvent.description)).toBeVisible();
  });

  it("mantém campanhas pausadas ou fechadas sem permitir nova inscrição", async () => {
    mockApi.mockResolvedValue({
      ...facEvent,
      campaigns: facEvent.campaigns.map((campaign) => ({
        ...campaign,
        open: false,
        paused: true,
      })),
    });
    view("/eventos/3-fac-2027");
    expect(
      await screen.findByRole("button", { name: "Quero servir" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Quero participar" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("link", { name: "Quero participar" }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText("Inscrições pausadas")).toHaveLength(2);
    expect(screen.getAllByText(/Inscrições de/)).toHaveLength(2);
  });

  it("abre as quatro orientações confirmadas do FAC e devolve o foco ao fechar", async () => {
    const user = userEvent.setup();
    mockApi.mockResolvedValue(facEvent);
    view("/eventos/3-fac-2027");
    const local = await screen.findByRole("button", {
      name: /Local e horários/,
    });
    await user.click(local);
    let dialog = screen.getByRole("dialog", { name: "Local e horários" });
    expect(within(dialog).getByText(/05\/02\/2027 às 06:00/)).toBeVisible();
    expect(within(dialog).getByText(/Colégio Santa Edwiges/)).toBeVisible();
    await user.click(
      within(dialog).getByRole("button", { name: "Fechar janela" }),
    );
    expect(local).toHaveFocus();
    await user.click(screen.getByRole("button", { name: /O que levar/ }));
    dialog = screen.getByRole("dialog", { name: "O que levar" });
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(12);
    expect(within(dialog).getByText("Bíblia e terço.")).toBeVisible();
    await user.click(
      within(dialog).getByRole("button", { name: "Fechar janela" }),
    );
    await user.click(
      screen.getByRole("button", { name: /Fale com a organização/ }),
    );
    dialog = screen.getByRole("dialog", { name: "Fale com a organização" });
    expect(
      within(dialog).getByRole("link", { name: "contato@facnsaloanda.com.br" }),
    ).toHaveAttribute("href", "mailto:contato@facnsaloanda.com.br");
    await user.click(
      within(dialog).getByRole("button", { name: "Fechar janela" }),
    );
    await user.click(
      screen.getByRole("button", { name: /Prepare-se para o encontro/ }),
    );
    dialog = screen.getByRole("dialog", { name: "Prepare-se para o encontro" });
    expect(
      within(dialog).getByRole("heading", { name: "Aparelhos eletrônicos" }),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("heading", { name: "Medicação controlada" }),
    ).toBeVisible();
  });

  it.each([
    { id: "outro-evento", organization: facEvent.organization },
    {
      id: facEvent.id,
      organization: { id: "outra-paroquia", name: "Outra paróquia" },
    },
  ])(
    "não mostra instruções ou contato do FAC fora do evento e da paróquia confirmados ($id)",
    async (scope) => {
      const user = userEvent.setup();
      mockApi.mockResolvedValue({
        ...facEvent,
        ...scope,
        slug: "outro-evento",
        organization: {
          ...scope.organization,
          contact: "contato-privado@example.test",
        },
      });
      view("/eventos/outro-evento");
      await user.click(
        await screen.findByRole("button", { name: /Fale com a organização/ }),
      );
      const dialog = screen.getByRole("dialog", {
        name: "Fale com a organização",
      });
      expect(
        within(dialog).getByText(/ainda não foram divulgados/),
      ).toBeVisible();
      expect(
        screen.queryByText("contato@facnsaloanda.com.br"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText("contato-privado@example.test"),
      ).not.toBeInTheDocument();
    },
  );

  it("mantém as ações e os dados quando as imagens não carregam", async () => {
    mockApi.mockResolvedValue(facEvent);
    view("/eventos/3-fac-2027");
    fireEvent.error(await screen.findByRole("img", { name: facEvent.name }));
    fireEvent.error(screen.getByRole("img", { name: facEvent.name }));
    expect(
      screen.queryByRole("img", { name: facEvent.name }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Quero participar" }),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { name: facEvent.name, level: 1 }),
    ).toBeVisible();
  });
});
