import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./Layout";

const mocks = vi.hoisted(() => ({ api: vi.fn(), session: true }));
vi.mock("../lib/api", () => ({ api: mocks.api }));
vi.mock("../lib/auth", () => ({
  useAuth: () => ({
    session: mocks.session ? { user: { id: "admin" } } : null,
    access: mocks.session
      ? {
          account: { platformAdmin: true },
          organizations: [],
          scopeOrganizations: [],
        }
      : null,
    temporaryHome: false,
    eventsEnabled: true,
    loading: false,
    logout: vi.fn(),
  }),
}));
function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="*" element={<h1>Tela de teste</h1>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  mocks.session = true;
  vi.clearAllMocks();
  mocks.api.mockResolvedValue({
    name: "Comunidade de teste",
    supportEmail: "suporte@example.test",
    supportPhone: "+55 44 99999-0000",
  });
});
afterEach(cleanup);

describe("Identidade funcional da plataforma", () => {
  it("mostra nome e contato configurados somente no shell autenticado", async () => {
    open("/admin");
    expect(
      (await screen.findAllByRole("link", { name: "Comunidade de teste" }))
        .length,
    ).toBe(2);
    expect(
      screen.getByRole("link", { name: "Fale com a plataforma" }),
    ).toHaveAttribute("href", "mailto:suporte@example.test");
    expect(
      screen.getByRole("link", { name: "+55 44 99999-0000" }),
    ).toHaveAttribute("href", "tel:+5544999990000");
    expect(mocks.api).toHaveBeenCalledWith("/platform-info", expect.anything());
  });
  it.each(["/", "/eventos", "/eventos/acampamento"])(
    "mantém a identidade pública sem consultar configurações em %s",
    (path) => {
      open(path);
      expect(screen.getAllByRole("link", { name: "FAC" })).toHaveLength(2);
      expect(mocks.api).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("link", { name: "Fale com a plataforma" }),
      ).not.toBeInTheDocument();
    },
  );
  it("não consulta informações autenticadas quando o visitante está entrando", () => {
    mocks.session = false;
    open("/entrar");
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it("atualiza os contatos do shell após salvar configurações", async () => {
    open("/admin");
    await screen.findByRole("link", { name: "Fale com a plataforma" });
    mocks.api.mockResolvedValue({
      name: "Comunidade atualizada",
      supportEmail: "novo@example.test",
      supportPhone: null,
    });
    fireEvent(window, new Event("platform-info-updated"));
    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: "Fale com a plataforma" }),
      ).toHaveAttribute("href", "mailto:novo@example.test"),
    );
    expect(
      screen.getAllByRole("link", { name: "Comunidade atualizada" }),
    ).toHaveLength(2);
  });
});
