import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { RegistrationInvitations } from "./RegistrationInvitations";
import { UnsavedChangesProvider } from "../lib/unsaved-changes";
import type { RegistrationInvitation } from "../lib/registration-invitations";
import { ApiError } from "../lib/api";

const mocks = vi.hoisted(() => ({ api: vi.fn(), allowed: true, ready: true }));
vi.mock("../lib/api", async () => ({
  ...(await vi.importActual("../lib/api")),
  api: mocks.api,
}));
vi.mock("../lib/auth", () => ({
  useAuth: () => ({ registrationInvitationsReady: mocks.ready }),
}));
vi.mock("./Organization", () => ({
  useOrganization: () => ({
    organizationId: "org",
    authorization: {
      permissions: mocks.allowed ? ["organization.manage"] : [],
      eventPermissions: { event: ["registration.read", "registration.decide"] },
    },
  }),
}));

const base = "/organizations/org/campaigns/volunteer/registration-invitations";
const expiresAt = "2030-01-20T15:00:00Z";
const teams = [
  { id: "secretaria", name: "SECRETARIA", available: 3 },
  { id: "anjos", name: "ANJOS", available: 2 },
];
let items: RegistrationInvitation[];
let camper: boolean;
let failure: boolean;
let eventSlug: string | null;
let writeText: ReturnType<typeof vi.fn>;
function fixture(): RegistrationInvitation {
  return {
    id: "invite",
    name: "Maria Exemplo",
    phone: "44999999999",
    teamId: "secretaria",
    team: { id: "secretaria", name: "SECRETARIA" },
    status: "PENDING",
    expiresAt,
    revision: 2,
    registration: null,
  };
}
beforeEach(() => {
  mocks.allowed = true;
  mocks.ready = true;
  camper = false;
  failure = false;
  eventSlug = null;
  items = [fixture()];
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  mocks.api
    .mockReset()
    .mockImplementation(
      async (
        url: string,
        options?: { method?: string; body?: Record<string, unknown> },
      ) => {
        if (url.endsWith("/events"))
          return [
            {
              id: "event",
              slug: eventSlug,
              name: "FAC Exemplo",
              status: "PUBLISHED",
              campaigns: [
                {
                  id: "volunteer",
                  kind: camper ? "CAMPER" : "VOLUNTEER",
                  paused: true,
                },
              ],
            },
          ];
        if (url.endsWith("/teams")) return teams;
        if (url.includes("/share"))
          return {
            link: "https://fac.example/completar-inscricao/invite#token=segredo",
            message:
              "Complete sua inscrição: https://fac.example/completar-inscricao/invite#token=segredo",
            whatsappLink: items[0]?.phone
              ? "https://wa.me/5544999999999?text=Complete"
              : null,
            expiresAt,
          };
        if (options?.method) {
          if (failure)
            throw new ApiError(
              "A revisão foi alterada. Atualize a pré-inscrição.",
              409,
            );
          if (options.method === "POST" && url === base) {
            items = [
              { ...fixture(), id: "new", name: options.body?.name as string },
              ...items,
            ];
            return items[0];
          }
          if (url.endsWith("/renew"))
            items[0] = { ...items[0], revision: 3, status: "PENDING" };
          else if (url.endsWith("/revoke"))
            items[0] = { ...items[0], revision: 3, status: "REVOKED" };
          else if (options.method === "PATCH")
            items[0] = {
              ...items[0],
              revision: 3,
              teamId: options.body?.teamId as string,
              team: { id: "anjos", name: "ANJOS" },
            };
          return { ...items[0] };
        }
        if (url.startsWith(`${base}?`))
          return {
            items: structuredClone(items),
            total: items.length,
            page: 1,
            pageSize: 20,
          };
        throw new Error(`Unexpected URL: ${url}`);
      },
    );
});
afterEach(cleanup);

function CurrentLocation() {
  const { search, hash } = useLocation();
  return (
    <output aria-label="URL em uso">
      {search}
      {hash}
    </output>
  );
}

function show(
  path = "/organizacao/org/inscricoes-avulsas?evento=event&campaign=volunteer",
) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <UnsavedChangesProvider>
        <Routes>
          <Route
            path="/organizacao/:organizationId/inscricoes-avulsas"
            element={<RegistrationInvitations />}
          />
        </Routes>
        <CurrentLocation />
      </UnsavedChangesProvider>
    </MemoryRouter>,
  );
}

describe("Inscrições avulsas administrativas", () => {
  it("padroniza endereço antigo e mantém a campanha nas inscrições avulsas", async () => {
    eventSlug = "3-fac-2027";
    show(
      "/organizacao/org/inscricoes-avulsas?evento=event&campaign=volunteer#avulsa",
    );
    expect(
      await screen.findByRole("link", { name: "Voltar às inscrições" }),
    ).toHaveAttribute(
      "href",
      "/organizacao/org/inscricoes?evento=3-fac-2027&campaign=volunteer",
    );
    await waitFor(() =>
      expect(screen.getByLabelText("URL em uso")).toHaveTextContent(
        "?evento=3-fac-2027&campaign=volunteer#avulsa",
      ),
    );
  });

  it("restringe a página à administração e organização, mesmo com decisão de candidatura", () => {
    mocks.allowed = false;
    show();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Somente administradores e organizadores",
    );
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it("orienta atualização quando o banco/serviço ainda não está pronto", () => {
    mocks.ready = false;
    show();
    expect(
      screen.getByText(/aguardam a atualização SQL 25/),
    ).toBeInTheDocument();
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it("mostra contexto, vagas e situação sem carregar links pessoais", async () => {
    show();
    expect(
      await screen.findByRole("heading", { name: "Maria Exemplo" }),
    ).toBeInTheDocument();
    expect(screen.getByText("FAC Exemplo · Servos")).toBeInTheDocument();
    expect(
      screen.getAllByRole("option", { name: "SECRETARIA · 3 vagas" }),
    ).toHaveLength(2);
    expect(screen.getByText("Aguardando preenchimento")).toBeInTheDocument();
    expect(mocks.api.mock.calls.some(([url]) => url.includes("/share"))).toBe(
      false,
    );
    expect(screen.queryByDisplayValue(/#token=/)).not.toBeInTheDocument();
  });
  it("cria com telefone opcional e preserva o destino em campanha pausada", async () => {
    show();
    await screen.findByRole("heading", { name: "Maria Exemplo" });
    fireEvent.change(screen.getByRole("textbox", { name: /Nome completo/ }), {
      target: { value: " João Novo " },
    });
    fireEvent.change(
      within(
        screen.getByRole("form", { name: "Dados da inscrição avulsa" }),
      ).getByRole("combobox"),
      { target: { value: "anjos" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Gerar link" }));
    await screen.findByRole("heading", { name: "João Novo" });
    expect(mocks.api).toHaveBeenCalledWith(
      base,
      expect.objectContaining({
        method: "POST",
        body: { name: "João Novo", teamId: "anjos" },
      }),
    );
    expect(screen.getByRole("textbox", { name: /Nome completo/ })).toHaveValue(
      "",
    );
    expect(mocks.api.mock.calls.some(([url]) => url.includes("/share"))).toBe(
      false,
    );
  });
  it("usa equipes no contexto de campistas", async () => {
    camper = true;
    show();
    await screen.findByRole("heading", { name: "Maria Exemplo" });
    expect(screen.getByText("FAC Exemplo · Campistas")).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: /^Equipe de Maria/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: /Departamento/ }),
    ).not.toBeInTheDocument();
  });
  it("salva troca de destino com revisão e não aplica uma escolha que falhou", async () => {
    show();
    const row = await screen.findByRole("article", {
      name: "Pré-inscrição de Maria Exemplo",
    });
    failure = true;
    fireEvent.change(within(row).getByRole("combobox"), {
      target: { value: "anjos" },
    });
    expect(await within(row).findByRole("alert")).toHaveTextContent(
      "A revisão foi alterada",
    );
    expect(mocks.api).toHaveBeenCalledWith(
      `${base}/invite`,
      expect.objectContaining({
        method: "PATCH",
        body: { teamId: "anjos", revision: 2 },
      }),
    );
    await waitFor(() =>
      expect(within(row).getByRole("combobox")).toHaveValue("secretaria"),
    );
  });
  it("prepara WhatsApp e exige toque no link final, sem abrir aba em branco", async () => {
    const open = vi.spyOn(window, "open");
    show();
    // A sequência de ponteiro/foco assenta os efeitos da linha antes do clique.
    await userEvent.click(
      await screen.findByRole("button", { name: "WhatsApp" }),
    );
    const link = await screen.findByRole("link", { name: "Abrir WhatsApp" });
    expect(link).toHaveAttribute(
      "href",
      "https://wa.me/5544999999999?text=Complete",
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });
  it("prepara compartilhamento sem telefone e permite copiar link por ação explícita", async () => {
    items[0].phone = null;
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "WhatsApp" }),
    );
    expect(
      await screen.findByRole("link", { name: "Abrir WhatsApp" }),
    ).toHaveAttribute("href", expect.stringContaining("https://wa.me/?text="));
    await userEvent.click(screen.getByRole("button", { name: "Copiar link" }));
    await screen.findByText("Link copiado.");
    expect(writeText).toHaveBeenCalledWith(
      "https://fac.example/completar-inscricao/invite#token=segredo",
    );
    expect(screen.queryByDisplayValue(/#token=/)).not.toBeInTheDocument();
  });
  it("renova vencida com confirmação e preserva revisão", async () => {
    items[0].status = "EXPIRED";
    items[0].expiresAt = "2020-01-01T00:00:00Z";
    show();
    fireEvent.click(
      await screen.findByRole("button", { name: "Renovar link" }),
    );
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText(/preservará as respostas e arquivos/),
    ).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Renovar link" }),
    );
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        `${base}/invite/renew`,
        expect.objectContaining({ body: { revision: 2 }, method: "POST" }),
      ),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
  it("revoga explicitamente e bloqueia compartilhamento posterior", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Revogar" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Revogar link",
      }),
    );
    await screen.findByText("Revogada");
    expect(screen.getByRole("button", { name: "WhatsApp" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Copiar link" })).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Renovar link" }),
    ).not.toBeInTheDocument();
  });
  it("concluída abre a mesma inscrição e não oferece edição ou compartilhamento", async () => {
    items[0].status = "COMPLETED";
    items[0].registration = {
      id: "registration",
      protocol: "INS-EXEMPLO",
      status: "APPROVED",
    };
    show();
    const link = await screen.findByRole("link", { name: "Abrir inscrição" });
    expect(link).toHaveAttribute(
      "href",
      "/organizacao/org/inscricoes?evento=event&campaign=volunteer&inscricao=registration",
    );
    expect(
      screen.getByRole("combobox", { name: "Departamento de Maria Exemplo" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "WhatsApp" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Revogar" }),
    ).not.toBeInTheDocument();
  });
});
