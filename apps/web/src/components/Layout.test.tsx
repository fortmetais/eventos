import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./Layout";
import type { Access } from "../lib/types";

const state = vi.hoisted(() => ({
  temporaryHome: true,
  access: null as Access | null,
}));
vi.mock("../lib/auth", () => ({
  useAuth: () => ({
    temporaryHome: state.temporaryHome,
    eventsEnabled: false,
    volunteerRegistrationsReady: true,
    session: null,
    access: state.access,
    loading: false,
  }),
}));
afterEach(cleanup);
beforeEach(() => {
  state.access = null;
  state.temporaryHome = true;
});

describe("Navegação pública com cartaz no início", () => {
  it.each([
    [[], ["org-evento"], "Minha organização", "/organizacao/org-evento"],
    [
      ["org-evento"],
      ["org-evento"],
      "Minha organização",
      "/organizacao/org-evento",
    ],
    [["org-legada"], ["org-evento"], "Minhas organizações", "/organizacao"],
    [[], ["org-a", "org-b"], "Minhas organizações", "/organizacao"],
  ])(
    "mantém o atalho com vínculos legados %j e escopos %j",
    (legacy, scoped, label, destination) => {
      state.temporaryHome = false;
      state.access = {
        account: { platformAdmin: false },
        organizations: legacy.map((organizationId) => ({ organizationId })),
        scopeOrganizations: scoped.map((organizationId) => ({
          organizationId,
        })),
      } as Access;
      render(
        <MemoryRouter initialEntries={["/eventos"]}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="eventos" element={<p>Eventos</p>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );
      expect(screen.getByRole("link", { name: label })).toHaveAttribute(
        "href",
        destination,
      );
      expect(
        screen.queryByRole("link", {
          name:
            label === "Minha organização"
              ? "Minhas organizações"
              : "Minha organização",
        }),
      ).not.toBeInTheDocument();
    },
  );
  it.each([
    [true, "/eventos"],
    [false, "/"],
  ])("modo de cartaz %s usa a vitrine em %s", (temporaryHome, target) => {
    state.temporaryHome = temporaryHome;
    render(
      <MemoryRouter initialEntries={["/inscricao/teste"]}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="inscricao/:id" element={<p>Ficha de teste</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("link", { name: "Explorar eventos" }),
    ).toHaveAttribute("href", target);
    expect(screen.getAllByRole("link", { name: "FAC" })[0]).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.getByText("Ficha de teste")).toBeInTheDocument();
  });
});

it("exposes a keyboard accessible main menu and a skip link", async () => {
  state.temporaryHome = false;
  render(
    <MemoryRouter initialEntries={["/inscricao/teste"]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="inscricao/:id" element={<h1>Ficha de teste</h1>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  expect(
    screen.getByRole("link", { name: "Ir para o conteúdo" }),
  ).toHaveAttribute("href", "#conteudo-principal");
  const toggle = screen.getByRole("button", { name: "Abrir menu principal" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  screen.getByRole("link", { name: "Explorar eventos" }).focus();
  await userEvent.keyboard("{Escape}");
  expect(toggle).toHaveFocus();
  expect(toggle).toHaveAttribute("aria-expanded", "false");
});
