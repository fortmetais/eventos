import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api";
import { useRemote } from "../lib/hooks";
import { type Access } from "../lib/types";
import { OrganizationRoute, useOrganizationRoute } from "./OrganizationRoute";

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  access: null as Access | null,
}));
vi.mock("../lib/api", async (original) => ({
  ...(await original<typeof import("../lib/api")>()),
  api: mocks.api,
}));
vi.mock("../lib/auth", () => ({ useAuth: () => ({ access: mocks.access }) }));

const uuid = "00000000-0000-4000-8000-000000000001";
const slug = "paroquia-fac";

function Fixture() {
  const org = useOrganizationRoute()!;
  const { pathname, search, hash, state } = useLocation();
  const { data } = useRemote<{ label: string }>(
    `/organizations/${org.id}/members`,
  );
  return (
    <>
      <h1>{data?.label ?? "Carregando organização"}</h1>
      <output aria-label="Endereço">
        {pathname}
        {search}
        {hash}
      </output>
      <output aria-label="Estado">{state?.panel}</output>
    </>
  );
}

function view(pathname: string, search = "", hash = "") {
  const fixture = (
    <OrganizationRoute>
      <Fixture />
    </OrganizationRoute>
  );
  render(
    <MemoryRouter
      initialEntries={[{ pathname, search, hash, state: { panel: "ficha" } }]}
    >
      <Routes>
        <Route path="/organizacao/:organizationId/*" element={fixture} />
        <Route path="/admin/organizacoes/:organizationId/*" element={fixture} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mocks.access = null;
  mocks.api.mockReset();
  mocks.api.mockImplementation(async (path: string) =>
    path.startsWith("/organizations/resolve/")
      ? { id: uuid, slug }
      : { label: "Membros da organização" },
  );
});
afterEach(cleanup);

describe("Endereço autorizado da organização", () => {
  it("usa o endereço canônico do acesso já carregado e preserva a ficha, filtros e estado", async () => {
    mocks.access = {
      organizations: [
        { organizationId: uuid, organization: { id: uuid, slug } },
      ],
    } as Access;
    view(
      `/organizacao/${uuid}/inscricoes`,
      "?evento=fac-2027&inscricao=123",
      "#ficha",
    );
    expect(
      await screen.findByRole("heading", { name: "Membros da organização" }),
    ).toBeVisible();
    expect(screen.getByLabelText("Endereço")).toHaveTextContent(
      `/organizacao/${slug}/inscricoes?evento=fac-2027&inscricao=123#ficha`,
    );
    expect(screen.getByLabelText("Estado")).toHaveTextContent("ficha");
    expect(mocks.api).toHaveBeenCalledWith(
      `/organizations/${uuid}/members`,
      expect.anything(),
    );
    expect(
      mocks.api.mock.calls.some(([path]) =>
        path.startsWith("/organizations/resolve/"),
      ),
    ).toBe(false);
  });

  it.each(["/organizacao", "/admin/organizacoes"])(
    "resolve um endereço antigo para o painel %s antes de consultar os dados",
    async (base) => {
      view(`${base}/nome-anterior/membros`, "?q=organizador", "#historico");
      expect(
        await screen.findByRole("heading", { name: "Membros da organização" }),
      ).toBeVisible();
      expect(screen.getByLabelText("Endereço")).toHaveTextContent(
        `${base}/${slug}/membros?q=organizador#historico`,
      );
      expect(mocks.api.mock.calls[0][0]).toBe(
        "/organizations/resolve/nome-anterior",
      );
      expect(mocks.api).toHaveBeenCalledWith(
        `/organizations/${uuid}/members`,
        expect.anything(),
      );
      expect(mocks.api).not.toHaveBeenCalledWith(
        `/organizations/${slug}/members`,
        expect.anything(),
      );
    },
  );

  it("impede que uma referência indisponível monte a tela protegida", async () => {
    mocks.api.mockRejectedValue(new ApiError("Organização indisponível.", 404));
    view("/organizacao/outra-paroquia/inscricoes", "?evento=fac-2027");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Organização indisponível.",
    );
    await waitFor(() => expect(mocks.api).toHaveBeenCalledTimes(1));
    expect(screen.queryByLabelText("Endereço")).toBeNull();
  });
});
