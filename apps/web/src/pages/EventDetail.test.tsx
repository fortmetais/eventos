import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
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
