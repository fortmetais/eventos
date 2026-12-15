import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { AdminOverview } from "./AdminOverview";
import {
  AdminUsers,
  AdminEvents,
  AdminRequestsPage,
  AdminAuditPage,
} from "./AdminDirectories";
import { AdminSettingsPage, AdminDiagnosticsPage } from "./AdminSettings";
import { AdminLayout } from "../components/AdminLayout";
import {
  PlatformEventTypePicker,
  PlatformMessagePicker,
} from "../components/PlatformTemplatePickers";
import { UnsavedChangesProvider } from "../lib/unsaved-changes";
import { useAdminPages } from "../lib/platform-admin";

const mocks = vi.hoisted(() => ({ api: vi.fn(), refresh: vi.fn() }));
vi.mock("../lib/api", () => ({ api: mocks.api }));
vi.mock("../lib/auth", () => ({
  useAuth: () => ({
    access: { account: { id: "actor", platformAdmin: true } },
    refresh: mocks.refresh,
  }),
}));
const summary = {
  organizations: { total: 3, active: 2, suspended: 1 },
  accounts: { total: 8, blocked: 1 },
  events: { total: 4, published: 2, ongoing: 1 },
  registrations: { total: 35, byStatus: { APPROVED: 20, CONFIRMED: 15 } },
  updatedAt: "2026-12-14T12:00:00Z",
};
const organization = {
  id: "org-1",
  name: "Comunidade Esperança",
  slug: "esperanca",
  active: true,
  role: "ORGANIZER",
};
const account = {
  id: "person",
  name: "Maria Silva",
  email: "maria@example.test",
  platformAdmin: false,
  createdAt: "2026-12-01T12:00:00Z",
  blockedAt: null as string | null,
  authSyncPending: false,
  revision: 3,
  organizations: [organization],
  blockedReason: null as string | null,
  sessionsValidAfter: null,
  grants: [],
  audit: [],
};
const page = <T,>(items: T[], total = items.length) => ({
  items,
  total,
  page: 1,
  pageSize: 50,
});
function show(children: ReactNode, path = "/admin") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <UnsavedChangesProvider>{children}</UnsavedChangesProvider>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IntersectionObserver", undefined);
  mocks.api.mockImplementation(async (path: string) => {
    if (path.startsWith("/admin/organization-directory"))
      return page([organization]);
    if (path === "/admin/settings")
      return {
        name: "FAC",
        supportEmail: "contato@example.test",
        supportPhone: null,
        revision: 4,
        updatedAt: null,
      };
    if (
      path.startsWith("/admin/message-templates") ||
      path.startsWith("/admin/event-type-templates")
    )
      return page([]);
    return page([]);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Administração global", () => {
  it.each(["conta", "global"])(
    "mostra ação de bloqueio e campos traduzidos no histórico %s",
    async (scope) => {
      const entry = {
        id: "audit-block",
        source: "ACCESS",
        action: "ACCOUNT_BLOCKED",
        createdAt: "2026-12-14T13:00:00Z",
        actorName: "Administração",
        targetName: "Maria Silva",
        changedFields: ["reason", "blockedAt"],
        summary: "Campos: reason, blockedAt",
      };
      mocks.api.mockImplementation(async (path: string) => {
        if (path === "/admin/accounts/person")
          return { ...account, audit: [entry] };
        if (path.startsWith("/admin/accounts?")) return page([account]);
        if (path.startsWith("/admin/audit?")) return page([entry]);
        return page([organization]);
      });
      show(scope === "global" ? <AdminAuditPage /> : <AdminUsers />);
      if (scope === "conta") {
        await userEvent.click(
          await screen.findByRole("button", { name: /Maria Silva/ }),
        );
        await userEvent.click(
          await screen.findByRole("button", { name: "Histórico" }),
        );
      }
      expect(await screen.findByText("Conta bloqueada")).toBeInTheDocument();
      expect(
        screen.getAllByText("Campos: Motivo, Data do bloqueio"),
      ).toHaveLength(1);
      expect(
        screen.queryByText("Campos: reason, blockedAt"),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("ACCOUNT_BLOCKED")).not.toBeInTheDocument();
    },
  );
  it("copia um tipo compartilhado somente por escolha explícita", async () => {
    const onCopied = vi.fn();
    mocks.api.mockImplementation(async (path: string) =>
      path.endsWith("/copy")
        ? { id: "local-type", name: "Retiro" }
        : {
            eventTypes: [{ id: "shared-type", name: "Retiro", active: true }],
            messageTemplates: [],
          },
    );
    show(
      <PlatformEventTypePicker organizationId="org-1" onCopied={onCopied} />,
    );
    expect(mocks.api).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Usar tipo da plataforma" }),
    );
    await userEvent.selectOptions(
      await screen.findByRole("combobox", { name: "Tipo compartilhado" }),
      "shared-type",
    );
    expect(onCopied).not.toHaveBeenCalled();
    expect(
      mocks.api.mock.calls.some(([, options]) => options?.method === "POST"),
    ).toBe(false);
    await userEvent.click(
      screen.getByRole("button", { name: "Copiar tipo para a paróquia" }),
    );
    await waitFor(() =>
      expect(onCopied).toHaveBeenCalledWith({
        id: "local-type",
        name: "Retiro",
      }),
    );
    expect(mocks.api).toHaveBeenCalledWith(
      "/organizations/org-1/platform-event-types/shared-type/copy",
      { method: "POST" },
    );
  });
  it("aplica o modelo do público correto apenas ao rascunho", async () => {
    const onChoose = vi.fn();
    mocks.api.mockResolvedValue({
      eventTypes: [],
      messageTemplates: [
        {
          id: "volunteer",
          kind: "VOLUNTEER",
          name: "Convite de servos",
          body: "Olá, {{primeiro_nome}}. Responda pelo {{link}}.",
        },
        {
          id: "camper",
          kind: "CAMPER",
          name: "Convite de campistas",
          body: "Outro público",
        },
      ],
    });
    show(
      <PlatformMessagePicker
        organizationId="org-1"
        kind="VOLUNTEER"
        dirty={false}
        disabled={false}
        onChoose={onChoose}
      />,
    );
    expect(mocks.api).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Usar modelo da plataforma" }),
    );
    const select = await screen.findByRole("combobox", {
      name: "Modelo compartilhado",
    });
    expect(
      screen.queryByRole("option", { name: "Convite de campistas" }),
    ).not.toBeInTheDocument();
    await userEvent.selectOptions(select, "volunteer");
    await userEvent.click(
      screen.getByRole("button", { name: "Aplicar ao rascunho" }),
    );
    expect(onChoose).toHaveBeenCalledWith(
      "Olá, {{primeiro_nome}}. Responda pelo {{link}}.",
    );
    expect(mocks.api.mock.calls.every(([, options]) => !options?.method)).toBe(
      true,
    );
  });
  it("apresenta indicadores do servidor e atalhos sem carregar fichas", async () => {
    mocks.api.mockResolvedValue(summary);
    show(<AdminOverview />);
    expect(
      await screen.findByRole("link", { name: /Paróquias ativas/ }),
    ).toHaveAttribute("href", "/admin/organizacoes?status=active");
    expect(
      screen.getByRole("link", { name: /Contas da plataforma/ }),
    ).toHaveTextContent("8");
    expect(
      screen.getByRole("link", { name: /Inscrições nos eventos/ }),
    ).toHaveTextContent("35");
    expect(
      mocks.api.mock.calls.every(([path]) => path === "/admin/summary"),
    ).toBe(true);
  });
  it("mostra falha de consulta sem inventar indicadores zerados", async () => {
    mocks.api.mockRejectedValue(new Error("Resumo indisponível"));
    show(<AdminOverview />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Resumo indisponível",
    );
    expect(
      screen.queryByRole("link", { name: /Contas da plataforma/ }),
    ).not.toBeInTheDocument();
  });
  it("expande o menu e o recolhe por Escape com foco no botão", async () => {
    show(
      <AdminLayout>
        <h1>Conteúdo de teste</h1>
      </AdminLayout>,
    );
    const button = screen.getByRole("button", {
      name: "Abrir menu administrativo",
    });
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveFocus();
    expect(
      screen.getByRole("navigation", { name: "Administração da plataforma" }),
    ).toHaveTextContent("Diagnóstico");
  });
  it("consulta o usuário e aplica bloqueio com motivo e revisão sem alterar vínculos", async () => {
    let current = { ...account };
    mocks.api.mockImplementation(
      async (
        path: string,
        options?: { method?: string; body?: { action?: string } },
      ) => {
        if (
          path === "/admin/accounts/person/security" &&
          options?.method === "PATCH"
        ) {
          current = {
            ...current,
            blockedAt: "2026-12-14T13:00:00Z",
            authSyncPending: true,
          };
          return { ...current, revision: 4 };
        }
        if (path === "/admin/accounts/person") return current;
        if (path.startsWith("/admin/accounts?")) return page([current]);
        return page([organization]);
      },
    );
    show(<AdminUsers />, "/admin/usuarios");
    await userEvent.click(
      await screen.findByRole("button", { name: /Maria Silva/ }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Segurança" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Bloquear conta" }),
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: /^Motivo/ }),
      "Conferência administrativa de teste",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirmar ação" }),
    );
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/admin/accounts/person/security",
        expect.objectContaining({
          method: "PATCH",
          body: {
            action: "block",
            reason: "Conferência administrativa de teste",
            revision: 3,
          },
        }),
      ),
    );
    expect(
      await screen.findByText(/A proteção local está aplicada/),
    ).toBeInTheDocument();
    expect(
      mocks.api.mock.calls.some(([path]) =>
        /registrations|access-grants/.test(path),
      ),
    ).toBe(false);
  });
  it("não permite bloquear a própria conta", async () => {
    mocks.api.mockImplementation(async (path: string) =>
      path === "/admin/accounts/actor"
        ? { ...account, id: "actor" }
        : path.startsWith("/admin/accounts?")
          ? page([{ ...account, id: "actor" }])
          : page([organization]),
    );
    show(<AdminUsers />);
    await userEvent.click(
      await screen.findByRole("button", { name: /Maria Silva/ }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Segurança" }),
    );
    expect(
      screen.getByRole("button", { name: "Bloquear conta" }),
    ).toBeDisabled();
  });
  it("mostra capa e informações do evento, mantendo as datas e os três atalhos da paróquia", async () => {
    mocks.api.mockImplementation(async (path: string) =>
      path.startsWith("/admin/events?")
        ? page([
            {
              id: "event",
              name: "Acampamento da Esperança",
              slug: "esperanca-2027",
              typeName: "Acampamento de jovens",
              imageUrl: "https://example.test/event.webp",
              imageThumbnailUrl: "https://example.test/event-thumb.webp",
              status: "PUBLISHED",
              startDate: "2027-02-05T00:00:00Z",
              endDate: "2027-02-09T00:00:00Z",
              city: "Loanda",
              organization,
              registrations: 20,
              campaigns: [],
            },
          ])
        : page([organization]),
    );
    show(<AdminEvents />);
    expect(
      await screen.findByText("Acampamento da Esperança"),
    ).toBeInTheDocument();
    const card = within(
      screen.getByRole("article", { name: "Acampamento da Esperança" }),
    );
    expect(
      card.getByRole("img", {
        name: "Capa do evento Acampamento da Esperança",
      }),
    ).toHaveAttribute("src", "https://example.test/event-thumb.webp");
    expect(card.getByText("Acampamento de jovens")).toBeInTheDocument();
    expect(card.getByText(organization.name)).toBeInTheDocument();
    expect(card.getByText("Loanda")).toBeInTheDocument();
    expect(card.getByText("Publicado")).toBeInTheDocument();
    expect(card.getByText("20 inscrições")).toBeInTheDocument();
    expect(screen.getByText(/05\/02\/2027 a 09\/02\/2027/)).toBeInTheDocument();
    expect(card.getByRole("link", { name: "Visão geral" })).toHaveAttribute(
      "href",
      "/organizacao/esperanca?evento=esperanca-2027",
    );
    expect(screen.getByRole("link", { name: "Inscrições" })).toHaveAttribute(
      "href",
      "/organizacao/esperanca/inscricoes?evento=esperanca-2027",
    );
    expect(card.getByRole("link", { name: "Gerir evento" })).toHaveAttribute(
      "href",
      "/organizacao/esperanca/eventos",
    );
  });
  it("exibe o estado de preparação das solicitações sem tratá-lo como zero", async () => {
    mocks.api.mockImplementation(async (path: string) =>
      path.startsWith("/admin/requests?")
        ? {
            ...page([]),
            available: false,
            message: "Aprovações aguardam preparação.",
          }
        : page([]),
    );
    show(<AdminRequestsPage />);
    expect(
      await screen.findByText("Aprovações aguardam preparação."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("0 solicitações encontradas"),
    ).not.toBeInTheDocument();
  });
  it("salva configurações com a revisão consultada, sem alterar o site público", async () => {
    const settings = {
      name: "FAC",
      supportEmail: "contato@example.test",
      supportPhone: null,
      revision: 4,
      updatedAt: null,
    };
    mocks.api.mockImplementation(
      async (_path: string, options?: { method?: string; body?: object }) =>
        options?.method === "PATCH"
          ? { ...settings, ...options.body, revision: 5 }
          : settings,
    );
    show(<AdminSettingsPage />);
    const name = await screen.findByRole("textbox", {
      name: /^Nome exibido da plataforma/,
    });
    await userEvent.clear(name);
    await userEvent.type(name, "Comunidade FAC");
    await userEvent.click(
      screen.getByRole("button", { name: "Salvar configurações" }),
    );
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/admin/settings",
        expect.objectContaining({
          method: "PATCH",
          body: {
            name: "Comunidade FAC",
            supportEmail: "contato@example.test",
            supportPhone: null,
            revision: 4,
          },
        }),
      ),
    );
    expect(
      await screen.findByText("Configurações salvas."),
    ).toBeInTheDocument();
  });
  it("protege as alterações ao trocar de seção das configurações", async () => {
    show(<AdminSettingsPage />);
    const name = await screen.findByRole("textbox", {
      name: /^Nome exibido da plataforma/,
    });
    await userEvent.type(name, " editado");
    await userEvent.click(
      screen.getByRole("button", { name: "Tipos de eventos" }),
    );
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      "Descartar alterações",
    );
    expect(
      screen.queryByRole("button", { name: "Novo tipo de evento" }),
    ).not.toBeInTheDocument();
  });
  it("cria modelo sem obrigar evento ou validade e não envia mensagens", async () => {
    mocks.api.mockImplementation(
      async (path: string, options?: { method?: string; body?: object }) =>
        path === "/admin/settings"
          ? { name: "FAC", supportEmail: "", supportPhone: null, revision: 0 }
          : options?.method === "POST"
            ? { id: "template", ...options.body, active: true, revision: 0 }
            : page([]),
    );
    show(<AdminSettingsPage />);
    await screen.findByDisplayValue("FAC");
    await userEvent.click(
      screen.getByRole("button", { name: "Modelos de mensagens" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Novo modelo" }),
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: /^Nome(?: obrigatório)?$/ }),
      "Convite simples",
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: /^Texto da mensagem/ }),
      {
        target: {
          value: "Olá, {{primeiro_nome}}! Confirme pelo link: {{link}}",
        },
      },
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Salvar modelo" }),
    );
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/admin/message-templates",
        expect.objectContaining({
          method: "POST",
          body: {
            name: "Convite simples",
            kind: "VOLUNTEER",
            body: "Olá, {{primeiro_nome}}! Confirme pelo link: {{link}}",
          },
        }),
      ),
    );
    expect(
      mocks.api.mock.calls.some(([path]) =>
        /send|whatsapp|accept-message/.test(path),
      ),
    ).toBe(false);
  });
  it("permite trocar a seção enquanto a configuração inicial ainda carrega", async () => {
    mocks.api.mockImplementation((path: string) =>
      path === "/admin/settings"
        ? new Promise(() => {})
        : Promise.resolve(page([])),
    );
    show(<AdminSettingsPage />);
    await userEvent.click(
      screen.getByRole("button", { name: "Modelos de mensagens" }),
    );
    expect(
      await screen.findByRole("button", { name: "Novo modelo" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("distingue diagnóstico indisponível de disponível", async () => {
    mocks.api.mockResolvedValue({
      checks: [
        {
          id: "db",
          label: "Banco de dados",
          status: "ok",
          message: "Consulta concluída.",
        },
        {
          id: "storage",
          label: "Armazenamento registrado",
          status: "unavailable",
          message: "Módulo não preparado.",
        },
      ],
      updatedAt: "2026-12-14T12:00:00Z",
    });
    show(<AdminDiagnosticsPage />);
    expect(await screen.findByText("Banco de dados")).toBeInTheDocument();
    expect(screen.getByText("Indisponível")).toBeInTheDocument();
    expect(screen.getByText("Módulo não preparado.")).toBeInTheDocument();
  });
  it.each([
    ["warning", "Gradual"],
    ["ok", "Completo"],
  ])(
    "apresenta o estado %s de modo de eventos como %s",
    async (status, label) => {
      const disabledMessage = "Recurso desabilitado pela configuração de execução.";
      mocks.api.mockResolvedValue({
        checks: [
          {
            id: "module-events",
            label: "events",
            status,
            message: status === "ok" ? "Recurso habilitado." : disabledMessage,
          },
          {
            id: "module-eventManagement",
            label: "eventManagement",
            status: "ok",
            message: "Recurso habilitado.",
          },
          {
            id: "module-meetings",
            label: "meetings",
            status: "warning",
            message: disabledMessage,
          },
        ],
        updatedAt: "2026-12-14T12:00:00Z",
      });
      show(<AdminDiagnosticsPage />);
      const mode = await screen.findByRole("heading", {
        name: "Modo de eventos",
      });
      const modeRow = within(mode.closest("article")!);
      expect(modeRow.getByText(label)).toBeInTheDocument();
      expect(modeRow.queryByText("Atenção")).not.toBeInTheDocument();
      if (status === "warning") {
        expect(modeRow.queryByText(disabledMessage)).not.toBeInTheDocument();
      }
      const management = screen.getByRole("heading", { name: "Gestão de eventos" });
      expect(
        within(management.closest("article")!).getByText("Disponível"),
      ).toBeInTheDocument();
      expect(screen.getByText("Atenção")).toBeInTheDocument();
    },
  );
});

function ListHarness({ path }: { path: string }) {
  const state = useAdminPages<{ id: string; name: string }>(path);
  return (
    <>
      <ul>
        {state.items.map((item) => (
          <li key={item.id}>{item.name}</li>
        ))}
      </ul>
      {state.error && <p role="alert">{state.error}</p>}
      <button disabled={state.loading} onClick={state.loadMore}>
        Mais
      </button>
    </>
  );
}
describe("Lotes administrativos", () => {
  it("preserva o lote quando o próximo falha e remove duplicatas na tentativa", async () => {
    const items = Array.from({ length: 50 }, (_, index) => ({
      id: String(index),
      name: `Pessoa ${index}`,
    }));
    let attempts = 0;
    mocks.api.mockImplementation(async (path: string) => {
      if (path.includes("page=1")) return page(items, 51);
      if (++attempts === 1) throw new Error("Falha de lote");
      return {
        ...page([items[49], { id: "50", name: "Pessoa 50" }], 51),
        page: 2,
      };
    });
    show(<ListHarness path="/admin/accounts" />);
    await screen.findByText("Pessoa 49");
    await userEvent.click(screen.getByRole("button", { name: "Mais" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Falha de lote");
    expect(screen.getByText("Pessoa 0")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mais" }));
    await screen.findByText("Pessoa 50");
    expect(screen.getAllByText("Pessoa 49")).toHaveLength(1);
    expect(screen.getAllByRole("listitem")).toHaveLength(51);
  });
  it("descarta respostas atrasadas de outro contexto", async () => {
    let resolveOld!: (value: unknown) => void;
    mocks.api.mockImplementation((path: string) =>
      path.includes("old")
        ? new Promise((resolve) => {
            resolveOld = resolve;
          })
        : Promise.resolve(page([{ id: "new", name: "Pessoa atual" }])),
    );
    const view = show(<ListHarness path="/admin/accounts?q=old" />);
    view.rerender(
      <MemoryRouter>
        <UnsavedChangesProvider>
          <ListHarness path="/admin/accounts?q=new" />
        </UnsavedChangesProvider>
      </MemoryRouter>,
    );
    await screen.findByText("Pessoa atual");
    resolveOld(page([{ id: "old", name: "Pessoa anterior" }]));
    await waitFor(() =>
      expect(screen.queryByText("Pessoa anterior")).not.toBeInTheDocument(),
    );
  });
});
