import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { EventCard } from "./Explore";
import type { EventEdition } from "../lib/types";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const event = {
  id: "e",
  name: "FAC 2027",
  type: { name: "FAC" },
  city: "Toledo",
  startsAt: "2027-05-01",
  endsAt: "2027-05-04",
  organization: { name: "Paróquia de Teste", state: "PR" },
  campaigns: [
    { id: "camper", kind: "CAMPER", open: true },
    { id: "volunteer", kind: "VOLUNTEER", open: true },
  ],
} as EventEdition;
describe("Vitrine de eventos", () => {
  it("exibe os dois caminhos quando ambas as campanhas estão abertas", () => {
    render(
      <MemoryRouter>
        <EventCard event={event} />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("link", { name: /Participar do evento/ }),
    ).toHaveAttribute("href", "/inscricao/camper");
    expect(
      screen.getByRole("link", { name: /Trabalhar na equipe/ }),
    ).toHaveAttribute("href", "/inscricao/volunteer");
    expect(screen.getByText("Paróquia de Teste")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Ver detalhes do evento" }),
    ).toHaveAttribute("href", "/eventos/e");
  });
  it("não permite iniciar uma campanha fechada pelo card", () => {
    render(
      <MemoryRouter>
        <EventCard
          event={{
            ...event,
            campaigns: event.campaigns.map((c) => ({
              ...c,
              open: c.kind === "VOLUNTEER",
            })),
          }}
        />
      </MemoryRouter>,
    );
    expect(
      screen.queryByRole("link", { name: /Participar do evento/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Trabalhar na equipe/ }),
    ).toBeInTheDocument();
  });
  it("mantém o evento consultável quando não há inscrições abertas", () => {
    const closed = event.campaigns.map((campaign) => ({
      ...campaign,
      open: false,
    }));
    render(
      <MemoryRouter>
        <EventCard event={{ ...event, slug: "fac-2027", campaigns: closed }} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Inscrições fechadas")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Ver detalhes do evento" }),
    ).toHaveAttribute("href", "/eventos/fac-2027");
    expect(
      screen.queryByRole("link", {
        name: /Participar do evento|Trabalhar na equipe/,
      }),
    ).not.toBeInTheDocument();
  });
  it("informa quando uma ficha ainda vai abrir", () => {
    render(
      <MemoryRouter>
        <EventCard
          event={{
            ...event,
            campaigns: [
              {
                ...event.campaigns[0],
                open: false,
                paused: false,
                opensAt: "2099-01-01T12:00:00Z",
              },
            ],
          }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Inscrições em breve")).toBeInTheDocument();
  });
  it("mostra a capa, o local e o mesmo endereço curto da página do evento", () => {
    render(
      <MemoryRouter>
        <EventCard
          event={{
            ...event,
            slug: "fac-2027",
            imageThumbnailUrl: "/capa-miniatura.webp",
            imageUrl: "/capa-original.webp",
            mobileImageUrl: "/cartaz-vertical.webp",
            location: "Comunidade Santa Terezinha",
          }}
        />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("img", { name: "Capa do evento FAC 2027" }),
    ).toHaveAttribute("src", "/capa-miniatura.webp");
    expect(
      screen.getByText("Comunidade Santa Terezinha · Toledo · PR"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "FAC 2027" })).toHaveAttribute(
      "href",
      "/eventos/fac-2027",
    );
    expect(screen.getByText("Inscrições abertas")).toBeInTheDocument();
  });
  it("tenta a imagem original e preserva as ações quando a capa não carrega", () => {
    render(
      <MemoryRouter>
        <EventCard
          event={{
            ...event,
            imageThumbnailUrl: "/capa-miniatura.webp",
            imageUrl: "/capa-original.webp",
          }}
        />
      </MemoryRouter>,
    );
    fireEvent.error(
      screen.getByRole("img", { name: "Capa do evento FAC 2027" }),
    );
    expect(
      screen.getByRole("img", { name: "Capa do evento FAC 2027" }),
    ).toHaveAttribute("src", "/capa-original.webp");
    fireEvent.error(
      screen.getByRole("img", { name: "Capa do evento FAC 2027" }),
    );
    expect(
      screen.queryByRole("img", { name: "Capa do evento FAC 2027" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "FAC 2027" })).toBeVisible();
    expect(
      screen.getByRole("link", { name: /Participar do evento/ }),
    ).toHaveAttribute("href", "/inscricao/camper");
  });
});
