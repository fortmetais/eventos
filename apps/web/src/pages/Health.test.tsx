import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MemoryRouter,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import type { OrgContext } from "../lib/organization-context";
import { Health } from "./Health";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("../lib/api", () => ({ api: mocks.api }));

const eventId = "00000000-0000-4000-8000-000000000601";
const privateEventId = "00000000-0000-4000-8000-000000000602";
const organization = {
  id: "org",
  name: "Paróquia fictícia",
  kind: "PARISH" as const,
  city: "Loanda",
  state: "PR",
  active: true,
};
const scope: OrgContext = {
  organization,
  organizationId: "org",
  membership: {
    id: "membership",
    organizationId: "org",
    accountId: "account",
    organization,
    role: "HEALTH",
    active: true,
    healthEventIds: [eventId, "event-b"],
  },
};

function Screen() {
  const { search, hash } = useLocation();
  return (
    <>
      <output data-testid="location">{`${search}${hash}`}</output>
      <Health />
    </>
  );
}

function view(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/organizacao/org" element={<Outlet context={scope} />}>
          <Route path="saude" element={<Screen />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const people = [
  {
    id: "a",
    protocol: "TEST-1",
    person: { name: "Maria Ávila" },
    campaign: { kind: "VOLUNTEER" },
  },
  {
    id: "b",
    protocol: "TEST-2",
    person: { name: "João Teste" },
    campaign: { kind: "CAMPER" },
  },
];

function healthFixture(path: string) {
  if (path.endsWith("/events"))
    return [
      { id: eventId, name: "FAC de 2027", slug: "3-fac-2027" },
      { id: "event-b", name: "Evento B" },
      { id: privateEventId, name: "Outro evento", slug: "outro-evento" },
    ];
  if (path.includes("/events/")) return people;
  return { hasAllergies: true, allergies: "Informação de Maria" };
}

describe("Endereço do evento em Cuidados de saúde", () => {
  beforeEach(() => {
    mocks.api.mockReset();
    mocks.api.mockImplementation(async (path: string) => {
      if (path === "/organizations/org/events") {
        return [
          { id: eventId, name: "FAC de 2027", slug: "3-fac-2027" },
          { id: privateEventId, name: "Outro evento", slug: "outro-evento" },
        ];
      }
      if (path === `/organizations/org/events/${eventId}/health`) return [];
      throw new Error(`Consulta inesperada: ${path}`);
    });
  });
  afterEach(cleanup);

  it.each([eventId, "3-fac-2027"])(
    "usa o nome curto no navegador e o UUID na API a partir de %s",
    async (reference) => {
      view(
        `/organizacao/org/saude?evento=${reference}&aba=principal#participantes`,
      );
      expect(await screen.findByText("Nenhum participante")).toBeVisible();
      expect(
        screen.getByRole("combobox", { name: "Evento autorizado" }),
      ).toHaveValue("3-fac-2027");
      await waitFor(() =>
        expect(screen.getByTestId("location")).toHaveTextContent(
          "?evento=3-fac-2027&aba=principal#participantes",
        ),
      );
      expect(mocks.api).toHaveBeenCalledWith(
        `/organizations/org/events/${eventId}/health`,
        expect.anything(),
      );
    },
  );

  it("não carrega fichas quando o nome curto aponta para um evento fora do escopo", async () => {
    view("/organizacao/org/saude?evento=outro-evento");
    expect(
      await screen.findByRole("option", { name: "FAC de 2027" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Outro evento" })).toBeNull();
    expect(
      screen.getByRole("combobox", { name: "Evento autorizado" }),
    ).toHaveValue("");
    expect(mocks.api).toHaveBeenCalledTimes(1);
  });

  it("busca participantes sem acentos e preserva o evento autorizado", async () => {
    mocks.api.mockImplementation(async (path: string) => healthFixture(path));
    view("/organizacao/org/saude");
    await screen.findByRole("option", { name: "FAC de 2027" });
    expect(screen.queryByRole("option", { name: "Outro evento" })).toBeNull();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Evento autorizado" }),
      {
        target: { value: "3-fac-2027" },
      },
    );
    await screen.findByRole("button", { name: /Maria Ávila/ });
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Pesquisar participante" }),
      {
        target: { value: "joao" },
      },
    );
    expect(
      screen.getByRole("button", { name: /João Teste/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Maria Ávila/ })).toBeNull();
    expect(screen.getByText("1 de 2 participantes")).toBeInTheDocument();
  });

  it("oculta as respostas da pessoa anterior ao trocar de ficha ou evento", async () => {
    let resolveNext!: (value: unknown) => void;
    mocks.api.mockImplementation((path: string) =>
      path.endsWith("/registrations/b/health")
        ? new Promise((resolve) => {
            resolveNext = resolve;
          })
        : Promise.resolve(healthFixture(path)),
    );
    view("/organizacao/org/saude?evento=3-fac-2027");
    fireEvent.click(await screen.findByRole("button", { name: /Maria Ávila/ }));
    await screen.findByText("Informação de Maria");
    fireEvent.click(screen.getByRole("button", { name: /João Teste/ }));
    expect(screen.queryByText("Informação de Maria")).toBeNull();
    resolveNext({ hasAllergies: false });
    await screen.findByRole("heading", { name: "João Teste" });
    expect(screen.getAllByText("Não perguntado")).toHaveLength(4);
    expect(screen.getByText("Não")).toBeInTheDocument();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Evento autorizado" }),
      {
        target: { value: "event-b" },
      },
    );
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "João Teste" })).toBeNull(),
    );
    expect(screen.getByTestId("location")).toHaveTextContent("?evento=event-b");
  });
});
