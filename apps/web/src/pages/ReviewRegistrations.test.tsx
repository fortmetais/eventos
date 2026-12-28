import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { ReviewRegistrations } from "./ReviewRegistrations";
import { ApiError } from "../lib/api";
import type { EventEdition, Registration, Team } from "../lib/types";
import type { OrganizationAuthorization } from "../lib/organization-permissions";

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  role: "ORGANIZER",
  eventsEnabled: true,
  scopedAccessEnabled: false,
  registrationInvitationsReady: false,
  authorization: undefined as OrganizationAuthorization | undefined,
}));
vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  api: mocks.api,
}));
vi.mock("../lib/auth", () => ({
  useAuth: () => ({
    eventsEnabled: mocks.eventsEnabled,
    scopedAccessEnabled: mocks.scopedAccessEnabled,
    registrationInvitationsReady: mocks.registrationInvitationsReady,
  }),
}));
vi.mock("./Organization", () => ({
  useOrganization: () => ({
    organizationId: "org",
    membership: mocks.authorization ? null : { role: mocks.role },
    authorization: mocks.authorization,
  }),
}));
vi.mock("../components/Modal", () => ({
  Modal: ({
    title,
    children,
    onClose,
    closeRequested,
    onKeepEditing,
  }: {
    title: string;
    children: React.ReactNode;
    onClose: () => void;
    closeRequested?: boolean;
    onKeepEditing?: () => void;
  }) => (
    <section role="dialog" aria-label={title}>
      <button onClick={onClose}>Fechar modal</button>
      {children}
      {closeRequested && (
        <div role="alertdialog">
          <button onClick={onKeepEditing}>Continuar editando</button>
          <button onClick={onClose}>Descartar e fechar</button>
        </div>
      )}
    </section>
  ),
}));
vi.mock("../components/RegistrationDetail", () => ({
  RegistrationDetail: ({
    registrationId,
    onDirtyChange,
    onOpenCorrectionHistory,
  }: {
    registrationId: string;
    onDirtyChange?: (dirty: boolean) => void;
    onOpenCorrectionHistory?: () => void;
  }) => (
    <>
      <p>Ficha original {registrationId}</p>
      <button onClick={() => onDirtyChange?.(true)}>Editar dados</button>
      {onOpenCorrectionHistory && (
        <button onClick={onOpenCorrectionHistory}>
          Ver histórico de edições
        </button>
      )}
    </>
  ),
}));
vi.mock("../components/RegistrationInvite", () => ({
  RegistrationInvite: ({
    registrationId,
    initialWhatsApp,
  }: {
    registrationId: string;
    initialWhatsApp?: boolean;
  }) => (
    <p>
      Convite {registrationId}
      {initialWhatsApp ? " pelo WhatsApp" : ""}
    </p>
  ),
}));
vi.mock("../components/PhotoPicker", () => ({
  PhotoPicker: ({
    endpoint,
    onUploaded,
  }: {
    endpoint: string;
    onUploaded: (id: string, url: string) => void;
  }) => (
    <>
      <output aria-label="Destino da foto">{endpoint}</output>
      <button
        type="button"
        onClick={async () => {
          const result = await mocks.api(endpoint, {
            method: "POST",
            body: new FormData(),
          });
          onUploaded(result.id, result.url);
        }}
      >
        Usar foto de teste
      </button>
    </>
  ),
}));

const edition = {
  id: "event",
  organizationId: "org",
  name: "3º Acampamento FAC",
  startsAt: "2027-02-05",
  endsAt: "2027-02-09",
  city: "Loanda",
  status: "PUBLISHED",
  type: { name: "FAC" },
  departmentsReady: true,
  teams: [
    {
      id: "team",
      eventId: "event",
      name: "SECRETARIA",
      capacity: 1,
      occupied: 1,
      available: 0,
    },
  ],
  campaigns: [
    {
      id: "campaign",
      kind: "VOLUNTEER",
      opensAt: "2026-10-01T00:00:00Z",
      closesAt: "2027-02-01T00:00:00Z",
      paused: false,
      capacity: null,
      allowWaitlist: true,
      _count: { registrations: 25 },
    },
  ],
} as EventEdition;
const candidate = {
  id: "registration",
  protocol: "INS-TESTE",
  status: "RECEIVED",
  origin: "PUBLIC_FORM",
  snapshot: { phone: "44999999999" },
  person: { name: "Maria Teste", phone: "44999999999", email: null },
  team: null,
  createdAt: "2026-10-10",
  history: [],
  campaign: {
    id: "campaign",
    kind: "VOLUNTEER",
    opensAt: "2026-10-01T00:00:00Z",
    closesAt: "2027-02-01T00:00:00Z",
    paused: false,
    capacity: null,
    allowWaitlist: true,
    event: edition,
  },
  decisionSummary: { ready: true, notice: null },
} as Registration;
let events: EventEdition[], items: Registration[], total: number;
let pendingInvitationPage:
  | {
      pendingInvitations: {
        id: string;
        campaignId?: string;
        canCopyLink?: boolean;
        name: string;
        team: { id: string; name: string } | null;
        status: "PENDING" | "IN_PROGRESS" | "EXPIRED";
      }[];
      order: { kind: "invitation" | "registration"; id: string }[];
    }
  | undefined;
let camperTeams: Team[];
let mobileViewport = false;
let wideLandscapeViewport = false;
const mediaListeners = new Set<() => void>();

function Location() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="location" data-hash={location.hash}>
        {location.search}
      </output>
      <button onClick={() => navigate(-1)}>Voltar no histórico</button>
    </>
  );
}

describe("Entrada de inscrições avulsas", () => {
  it.each(["lista", "cards", "celular"])(
    "permite adicionar e substituir a foto em %s sem mudar as decisões",
    async (mode) => {
      vi.stubGlobal("IntersectionObserver", undefined);
      mobileViewport = mode === "celular";
      wideLandscapeViewport = mode === "cards";
      items[0].photo = { available: false, editable: true, version: "none" };
      const implementation = mocks.api.getMockImplementation()!;
      mocks.api.mockImplementation(async (path, options) => {
        if (path.includes("/photo?version=") && options?.method === "POST") {
          items[0].photo = {
            available: true,
            editable: true,
            version: "new-photo",
          };
          return {
            id: "new-photo",
            url: "https://photos.example.test/new.webp",
          };
        }
        if (path.endsWith("/photo"))
          return { url: "https://photos.example.test/new.webp" };
        return implementation(path, options);
      });
      show(
        mode === "cards"
          ? "/organizacao/org/inscricoes?evento=event&campaign=campaign&exibicao=cards"
          : undefined,
      );
      fireEvent.click(
        await screen.findByRole("button", {
          name: "Adicionar foto de Maria Teste",
        }),
      );
      expect(
        screen.getByRole("dialog", { name: "Foto de Maria Teste" }),
      ).toBeVisible();
      expect(screen.getByLabelText("Destino da foto")).toHaveTextContent(
        "/organizations/org/registrations/registration/photo?version=none",
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Usar foto de teste" }),
      );
      await screen.findByText("Foto salva.");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(
        await screen.findByRole("img", { name: "Foto de Maria Teste" }),
      ).toBeVisible();
      fireEvent.click(
        screen.getByRole("button", { name: "Trocar foto de Maria Teste" }),
      );
      expect(screen.getByLabelText("Destino da foto")).toHaveTextContent(
        "?version=new-photo",
      );
      expect(
        mocks.api.mock.calls.some(
          ([, options]) =>
            options?.method === "PATCH" || options?.method === "PUT",
        ),
      ).toBe(false);
      expect(items[0].status).toBe("RECEIVED");
    },
  );
  it("não oferece edição quando a permissão recebida do servidor é somente de consulta", async () => {
    items[0].photo = { available: false, editable: false, version: "none" };
    show();
    await ready();
    expect(
      screen.queryByRole("button", { name: /Adicionar foto|Trocar foto/ }),
    ).not.toBeInTheDocument();
  });
  it.each(["lista", "cards", "celular"])(
    "mostra a foto antes do nome em %s preservando ficha e decisões",
    async (mode) => {
      vi.stubGlobal("IntersectionObserver", undefined);
      mobileViewport = mode === "celular";
      wideLandscapeViewport = mode === "cards";
      items[0].photo = { available: true, version: "photo" };
      const implementation = mocks.api.getMockImplementation()!;
      mocks.api.mockImplementation(async (path, options) =>
        path.endsWith("/photo")
          ? { url: "https://photos.example.test/private-photo.webp" }
          : implementation(path, options),
      );
      show(
        mode === "cards"
          ? "/organizacao/org/inscricoes?evento=event&campaign=campaign&exibicao=cards"
          : undefined,
      );
      const image = await screen.findByRole("img", {
        name: "Foto de Maria Teste",
      });
      const name = screen.getByText("Maria Teste", { exact: true });
      expect(
        image.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(image).toHaveAttribute(
        "src",
        "https://photos.example.test/private-photo.webp",
      );
      expect(
        screen.getByRole("button", { name: "Abrir ficha de Maria Teste" }),
      ).toBeVisible();
      expect(await ready()).toBeEnabled();
      expect(
        screen.queryByRole("button", { name: /Trocar foto|Adicionar foto/ }),
      ).not.toBeInTheDocument();
    },
  );

  it("mantém o ícone e evita buscar imagens quando a inscrição não tem foto", async () => {
    show();
    await ready();
    expect(
      screen.getByLabelText("Sem foto de Maria Teste"),
    ).toBeInTheDocument();
    expect(
      mocks.api.mock.calls.some(([path]) => String(path).endsWith("/photo")),
    ).toBe(false);
  });
  it("mostra avulsas incompletas no resultado ordenado sem ações de candidatura", async () => {
    pendingInvitationPage = {
      pendingInvitations: [
        {
          id: "invitation",
          name: "Ana Pendente",
          team: { id: "team", name: "SECRETARIA" },
          status: "PENDING",
        },
      ],
      order: [
        { kind: "invitation", id: "invitation" },
        { kind: "registration", id: candidate.id },
      ],
    };
    total = 2;
    mocks.role = "SECRETARY";
    show();
    const listedRows = await screen.findAllByRole("row");
    const pending = listedRows[1];
    expect(pending).toHaveTextContent("Ana Pendente");
    expect(pending).toHaveTextContent("Avulsa · Aguardando preenchimento");
    expect(pending).toHaveTextContent("SECRETARIA");
    expect(within(pending).queryByRole("button")).not.toBeInTheDocument();
    expect(within(pending).queryByRole("combobox")).not.toBeInTheDocument();
    expect(listedRows[2]).toHaveTextContent(candidate.person.name);
    expect(
      screen.queryByRole("button", { name: "Próxima" }),
    ).not.toBeInTheDocument();
    expect(String(queries().at(-1)?.[0])).toContain(
      "includePendingInvitations=true",
    );
  });

  it("exibe a lista em cards quando o resultado contém apenas convites avulsos", async () => {
    mobileViewport = true;
    items = [];
    total = 2;
    pendingInvitationPage = {
      pendingInvitations: [
        { id: "a", name: "Ana Pendente", team: null, status: "IN_PROGRESS" },
        { id: "b", name: "Bruna Pendente", team: null, status: "EXPIRED" },
      ],
      order: [
        { kind: "invitation", id: "a" },
        { kind: "invitation", id: "b" },
      ],
    };
    show();
    const cards = within(
      await screen.findByRole("list", { name: "Inscrições em cards" }),
    );
    expect(cards.getAllByRole("listitem")).toHaveLength(2);
    expect(cards.getByText("Avulsa · Em preenchimento")).toBeVisible();
    expect(cards.getByText("Avulsa · Expirada")).toBeVisible();
    expect(cards.getByText("Link indisponível")).toBeVisible();
    expect(
      screen.queryByText("Nenhuma inscrição neste filtro"),
    ).not.toBeInTheDocument();
  });

  const copyName = "Copiar link para completar inscrição de Ana Pendente";
  const copyPath =
    "/organizations/org/campaigns/campaign/registration-invitations/invitation/copy-link";
  const inviteLink =
    "https://fac.example.test/completar-inscricao/invitation#token=ficticio";

  function showCopyableInvitation() {
    mocks.scopedAccessEnabled = true;
    mocks.authorization = {
      roleLabel: "Coordenação de departamento",
      scopedRole: "DEPARTMENT_COORDINATOR",
      permissions: [],
      eventPermissions: { event: ["event.read", "registration.read"] },
      visibleEventIds: ["event"],
      departmentIds: ["team"],
      camperTeamIds: [],
      canManageAccess: false,
    };
    items = [];
    pendingInvitationPage = {
      pendingInvitations: [
        {
          id: "invitation",
          campaignId: "campaign",
          canCopyLink: true,
          name: "Ana Pendente",
          team: { id: "team", name: "SECRETARIA" },
          status: "IN_PROGRESS",
        },
      ],
      order: [{ kind: "invitation", id: "invitation" }],
    };
    show();
  }

  it.each(["lista", "celular"])(
    "copia sob demanda na Ficha em %s",
    async (mode) => {
      mobileViewport = mode === "celular";
      const user = userEvent.setup();
      const fallback = mocks.api.getMockImplementation()!;
      mocks.api.mockImplementation((path, options) =>
        path === copyPath
          ? Promise.resolve({ link: inviteLink })
          : fallback(path, options),
      );
      showCopyableInvitation();
      const button = await screen.findByRole("button", { name: copyName });
      expect(button.closest("td")).toHaveAttribute("data-label", "Ficha");
      expect(mocks.api.mock.calls.some(([path]) => path === copyPath)).toBe(false);
      expect(screen.queryByDisplayValue(inviteLink)).not.toBeInTheDocument();
      await user.click(button);
      expect(await screen.findByText("Link copiado.")).toBeVisible();
      expect(await navigator.clipboard.readText()).toBe(inviteLink);
      expect(mocks.api).toHaveBeenCalledWith(
        copyPath,
        expect.objectContaining({ method: "POST" }),
      );
    },
  );

  it("oferece seleção manual quando a área de transferência falha", async () => {
    const user = userEvent.setup();
    const denied = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("Bloqueado"));
    const fallback = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation((path, options) =>
      path === copyPath
        ? Promise.resolve({ link: inviteLink })
        : fallback(path, options),
    );
    showCopyableInvitation();
    await user.click(await screen.findByRole("button", { name: copyName }));
    const dialog = await screen.findByRole("dialog", {
      name: "Copiar link da inscrição",
    });
    expect(within(dialog).getByLabelText("Link para completar inscrição")).toHaveValue(
      inviteLink,
    );
    await user.click(within(dialog).getByRole("button", { name: "Fechar modal" }));
    expect(screen.queryByDisplayValue(inviteLink)).not.toBeInTheDocument();
    denied.mockRestore();
  });

  it("atualiza o resultado quando a pré-inscrição foi concluída durante a consulta", async () => {
    const fallback = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation(async (path, options) => {
      if (path !== copyPath) return fallback(path, options);
      pendingInvitationPage = undefined;
      items = [
        {
          ...candidate,
          person: { ...candidate.person, name: "Ana Pendente" },
          origin: "ADMIN_INVITE",
        },
      ];
      throw new ApiError("Esta inscrição já foi concluída.", 409);
    });
    showCopyableInvitation();
    fireEvent.click(await screen.findByRole("button", { name: copyName }));
    expect(
      await screen.findByRole("button", { name: "Abrir ficha de Ana Pendente" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: copyName })).not.toBeInTheDocument();
    expect(screen.getByText("Esta inscrição já foi concluída.")).toBeVisible();
  });

  it("oferece a página no cabeçalho somente quando o serviço está pronto", async () => {
    mocks.registrationInvitationsReady = true;
    show();
    await ready();
    expect(
      screen.getByRole("link", { name: "Inscrição avulsa" }),
    ).toHaveAttribute(
      "href",
      "/organizacao/org/inscricoes-avulsas?evento=event&campaign=campaign",
    );
  });

  it("não oferece criação a Secretaria nem amplia suas ações", async () => {
    mocks.registrationInvitationsReady = true;
    mocks.role = "SECRETARY";
    show();
    await ready();
    expect(
      screen.queryByRole("link", { name: "Inscrição avulsa" }),
    ).not.toBeInTheDocument();
  });

  it("identifica origem avulsa sem classificar como importação e permite filtrar", async () => {
    items[0].origin = "ADMIN_INVITE";
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&origin=ADMIN_INVITE",
    );
    await ready();
    expect(screen.getByText(/Servo · Avulsa/)).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Avulsa" })).toHaveValue(
      "ADMIN_INVITE",
    );
    expect(queries().at(-1)?.[0]).toContain("origin=ADMIN_INVITE");
  });
  it.each(["APPROVED", "CONFIRMED"] as const)(
    "mostra Vou participar para uma avulsa em %s sem resposta ao convite",
    async (status) => {
      items[0].origin = "ADMIN_INVITE";
      items[0].status = status;
      items[0].decisionSummary = { ready: false, notice: null };
      show();
      await ready();
      expect(
        screen.getByRole("button", { name: "Vou participar: Maria Teste" }),
      ).toHaveClass("confirmed");
    },
  );
  it.each([true, false])(
    "prioriza uma recusa posterior em um evento concluído (envio disponível: %s)",
    async (readyToSend) => {
      items[0].origin = "ADMIN_INVITE";
      items[0].status = "APPROVED";
      items[0].decisionSummary = {
        ready: readyToSend,
        notice: {
          id: "notice",
          kind: "ACEITE",
          emailStatus: "PENDENTE",
          emailSentAt: null,
          whatsappSentAt: null,
          confirmedAt: null,
          declinedAt: "2026-11-12",
          revokedAt: null,
          expiresAt: "2027-02-01",
          active: false,
          expired: true,
        },
      };
      events[0].status = "COMPLETED";
      show();
      await ready();
      expect(
        screen.getByRole("button", {
          name: "Não irei — revisar vaga: Maria Teste",
        }),
      ).toHaveClass("declined");
    },
  );
});

describe("Convite para acessar a ficha existente", () => {
  const buttonName = "Convidar Maria Teste para acessar a inscrição";
  const endpoint =
    "/organizations/org/registrations/registration/account-invitation";
  const link = "https://fac.example.test/convite-inscricao/pessoal";

  it.each(["(44) 99999-9999", null])(
    "coloca o convite antes do departamento e prepara a entrega com telefone %s",
    async (phone) => {
      if (!phone) items[0].person.phone = "";
      const fallback = mocks.api.getMockImplementation()!;
      mocks.api.mockImplementation((path, options) =>
        path === endpoint
          ? Promise.resolve({
              link,
              email: "maria@example.test",
              expiresAt: "2027-03-01T17:00:00.000Z",
              phone,
            })
          : fallback(path, options),
      );
      show();
      const department = await screen.findByRole("combobox", {
        name: "Departamento de Maria Teste",
      });
      const button = screen.getByRole("button", { name: buttonName });
      expect(button.closest("td")?.nextElementSibling).toBe(
        department.closest("td"),
      );
      expect(mocks.api.mock.calls.some(([path]) => path === endpoint)).toBe(
        false,
      );

      const user = userEvent.setup();
      await user.click(button);
      const dialog = screen.getByRole("dialog", {
        name: "Convidar para acessar a inscrição",
      });
      expect(within(dialog).getByText(/válido por 90 dias/)).toBeVisible();
      expect(within(dialog).queryByRole("link")).not.toBeInTheDocument();
      await user.type(
        within(dialog).getByLabelText(/E-mail da pessoa convidada/),
        "maria@example.test",
      );
      await user.click(
        within(dialog).getByRole("button", { name: "Gerar link de acesso" }),
      );
      expect(mocks.api).toHaveBeenCalledWith(endpoint, {
        method: "POST",
        body: { email: "maria@example.test" },
      });
      const copy = await within(dialog).findByRole("button", {
        name: "Copiar link",
      });
      const whatsapp = within(dialog).queryByRole("link", {
        name: "Enviar pelo WhatsApp",
      });
      if (phone) {
        expect(whatsapp).toBeVisible();
        const whatsappLink = new URL(whatsapp!.getAttribute("href")!);
        expect(whatsappLink.origin + whatsappLink.pathname).toBe(
          "https://wa.me/5544999999999",
        );
        expect(whatsappLink.searchParams.get("text")).toContain(link);
      } else {
        expect(whatsapp).not.toBeInTheDocument();
        expect(
          within(dialog).getByText(/telefone válido na ficha/),
        ).toBeVisible();
      }
      expect(within(dialog).queryByText(link)).not.toBeInTheDocument();
      await user.click(copy);
      expect(await navigator.clipboard.readText()).toBe(link);
    },
  );

  it("preenche o e-mail já cadastrado no convite dos cards", async () => {
    mobileViewport = true;
    items[0].person.email = "maria@example.test";
    show();
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: buttonName }));
    const email = screen.getByLabelText(/E-mail da pessoa convidada/);
    expect(email).toHaveValue("maria@example.test");
    expect(email).toHaveAttribute("readonly");
  });

  it("omite a ação quando a conta já está vinculada", async () => {
    items[0].accountId = "conta-existente";
    show();
    await ready();
    expect(
      screen.queryByRole("button", { name: buttonName }),
    ).not.toBeInTheDocument();
  });

  it("omite a ação para a Secretaria", async () => {
    mocks.role = "SECRETARY";
    show();
    await ready();
    expect(
      screen.queryByRole("button", { name: buttonName }),
    ).not.toBeInTheDocument();
  });
});

describe("Cadastro por link público", () => {
  const buttonName = "Enviar link de cadastro público";

  it.each([false, true])(
    "compartilha um só link genérico, móvel: %s",
    async (mobile) => {
      mobileViewport = mobile;
      show();
      const share = await screen.findByRole("button", { name: buttonName });
      await userEvent.setup().click(share);
      const dialog = screen.getByRole("dialog", {
        name: "Link de cadastro público",
      });
      const whatsapp = new URL(
        within(dialog)
          .getByRole("link", {
            name: "Enviar pelo WhatsApp",
          })
          .getAttribute("href")!,
      );
      expect(whatsapp.origin + whatsapp.pathname).toBe("https://wa.me/");
      expect(whatsapp.searchParams.get("text")).toContain(
        `${window.location.origin}/cadastro`,
      );
      expect(whatsapp.searchParams.get("text")).not.toContain("Maria Teste");
      expect(
        within(dialog).getByRole("button", { name: "Copiar link" }),
      ).toBeVisible();
      expect(
        mocks.api.mock.calls.some(([path]) =>
          path.endsWith("/account-invitation"),
        ),
      ).toBe(false);
    },
  );

  it("respeita o acesso de quem gerencia a paróquia", async () => {
    mocks.role = "SECRETARY";
    show();
    await ready();
    expect(
      screen.queryByRole("button", { name: buttonName }),
    ).not.toBeInTheDocument();
  });
});

function show(
  url = "/organizacao/org/inscricoes?evento=event&campaign=campaign",
) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <ReviewRegistrations />
      <Location />
    </MemoryRouter>,
  );
}
async function ready() {
  await screen.findByRole("button", { name: "Abrir ficha de Maria Teste" });
  const toggle = screen.queryByRole("button", {
    name: "Expandir ações de Maria Teste",
  });
  if (toggle) fireEvent.click(toggle);
  return screen.findByRole("combobox", { name: "Decisão de Maria Teste" });
}

describe("Permissão para renomear departamentos", () => {
  it("oferece a edição de nome ao organizador dentro de Departamentos e vagas", async () => {
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&aba=departamentos",
    );
    expect(
      await screen.findByRole("button", {
        name: "Editar nome do departamento SECRETARIA",
      }),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Editar nome do departamento SECRETARIA",
      }),
    );
    expect(
      screen.getByRole("dialog", { name: "Editar departamento" }),
    ).toBeVisible();
    expect(screen.getByLabelText("Nome do departamento")).toHaveValue(
      "SECRETARIA",
    );
  });

  it("mantém gestão de vagas da coordenação geral sem liberar alteração de nome", async () => {
    mocks.authorization = {
      roleLabel: "Coordenação geral",
      scopedRole: "GENERAL_COORDINATOR",
      permissions: [],
      eventPermissions: {
        event: ["event.read", "registration.read", "team.manage"],
      },
      visibleEventIds: ["event"],
      departmentIds: [],
      camperTeamIds: [],
      canManageAccess: false,
    };
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&aba=departamentos",
    );
    expect(
      await screen.findByRole("button", { name: "Salvar vagas de SECRETARIA" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: /Editar nome do departamento/ }),
    ).not.toBeInTheDocument();
  });

  it.each(["COMPLETED", "CANCELLED"] as const)(
    "não oferece edição de nomes em evento %s",
    async (status) => {
      events[0].status = status;
      show(
        "/organizacao/org/inscricoes?evento=event&campaign=campaign&aba=departamentos",
      );
      await screen.findByText("SECRETARIA", { selector: "strong" });
      expect(
        screen.queryByRole("button", { name: /Editar nome do departamento/ }),
      ).not.toBeInTheDocument();
    },
  );

  it("preserva a gestão de equipes de campistas sem oferecer edição de nome nesta entrega", async () => {
    const campaign = configureCampers();
    show(
      `/organizacao/org/inscricoes?evento=event&campaign=${campaign.id}&aba=departamentos`,
    );
    expect(
      await screen.findByRole("button", {
        name: "Salvar vagas de EQUIPE AZUL",
      }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: /Editar nome/ }),
    ).not.toBeInTheDocument();
  });
});

function queries() {
  return mocks.api.mock.calls.filter(([path]) =>
    String(path).includes("/registrations?"),
  );
}

describe("Histórico de edições dentro da campanha", () => {
  const base = "/organizations/org/events/event/registration-corrections";
  const correction = {
    id: "revision",
    registrationId: candidate.id,
    participantName: candidate.person.name,
    protocol: candidate.protocol,
    actorName: "Ana Organizadora",
    createdAt: "2026-11-12T14:00:00Z",
    fields: ["Telefone"],
  };

  function mockHistory({
    denied = false,
    nextPageLost = false,
  }: { denied?: boolean; nextPageLost?: boolean } = {}) {
    const original = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation(async (path: string, options) => {
      if (path.startsWith(`${base}/actors?`))
        return {
          items: [
            { actorKind: "USER", actorId: "actor", name: "Ana Organizadora" },
            { actorKind: "SYSTEM", actorId: null, name: "Sistema" },
          ],
        };
      if (path.startsWith(`${base}?`)) {
        if (nextPageLost && path.includes("cursor=next"))
          throw new ApiError("Evento indisponível.", 404);
        return {
          items: [correction],
          nextCursor: nextPageLost ? "next" : null,
        };
      }
      if (path.startsWith(`${base}/revision?`)) {
        if (denied) throw new ApiError("Sem acesso.", 403);
        return {
          id: correction.id,
          changes: [
            {
              field: "phone",
              label: "Telefone",
              before: "123 antigo",
              after: "456 novo",
            },
          ],
        };
      }
      return original(path, options);
    });
  }

  it("entra pela seleção da campanha, carrega valores sob demanda e mantém filtros ao fechar a ficha", async () => {
    events[0].slug = "3-fac-2027";
    mockHistory();
    show(
      "/organizacao/org/inscricoes?aba=historico&q=Lista&historicoBusca=Maria&historicoDe=2026-11-10&historicoAte=2026-11-12",
    );
    fireEvent.click(await screen.findByRole("button", { name: /Servos —/ }));
    const panel = await screen.findByRole("tabpanel", {
      name: "Histórico de edições",
    });
    expect(
      await within(panel).findByText("Ana Organizadora", {
        selector: "strong",
      }),
    ).toBeVisible();
    expect(mocks.api).toHaveBeenCalledWith(
      `${base}?campaignId=campaign&q=Maria&from=2026-11-10&to=2026-11-12`,
      expect.anything(),
    );
    expect(within(panel).getByLabelText("Nome ou protocolo")).toHaveValue(
      "Maria",
    );
    expect(within(panel).getByText("Telefone")).toBeVisible();
    expect(within(panel).queryByText("123 antigo")).not.toBeInTheDocument();
    expect(mocks.api).not.toHaveBeenCalledWith(
      `${base}/revision?campaignId=campaign`,
      expect.anything(),
    );
    fireEvent.click(
      within(panel).getByRole("button", {
        name: "Ver alterações de Maria Teste",
      }),
    );
    expect(await within(panel).findByText("123 antigo")).toBeVisible();
    expect(within(panel).getByText("456 novo")).toBeVisible();
    fireEvent.click(
      within(panel).getByRole("button", { name: "Abrir ficha de Maria Teste" }),
    );
    expect(
      await screen.findByText("Ficha original registration"),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Fechar modal" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const location = new URLSearchParams(
      screen.getByTestId("location").textContent ?? "",
    );
    expect(location.get("evento")).toBe("3-fac-2027");
    expect(location.get("aba")).toBe("historico");
    expect(location.get("historicoBusca")).toBe("Maria");
    expect(location.get("historicoDe")).toBe("2026-11-10");
    expect(location.get("historicoAte")).toBe("2026-11-12");
    expect(location.has("inscricao")).toBe(false);
  });

  it("preserva tipo e responsável na URL ao abrir e fechar uma ficha", async () => {
    mockHistory();
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&aba=historico&historicoTipo=DECISION&historicoResponsavel=USER%3Aactor",
    );
    expect(
      await screen.findByText("Ana Organizadora", { selector: "strong" }),
    ).toBeVisible();
    expect(screen.getByLabelText("Tipo")).toHaveValue("DECISION");
    expect(screen.getByLabelText("Responsável")).toHaveValue("USER:actor");
    expect(mocks.api).toHaveBeenCalledWith(
      `${base}?campaignId=campaign&type=DECISION&actorKind=USER&actorId=actor`,
      expect.anything(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Abrir ficha de Maria Teste" }),
    );
    await screen.findByText("Ficha original registration");
    fireEvent.click(screen.getByRole("button", { name: "Fechar modal" }));
    const location = new URLSearchParams(
      screen.getByTestId("location").textContent ?? "",
    );
    expect(location.get("historicoTipo")).toBe("DECISION");
    expect(location.get("historicoResponsavel")).toBe("USER:actor");
  });

  it("navega até a terceira aba pelo teclado e separa o filtro de pesquisa da lista", async () => {
    mockHistory();
    show("/organizacao/org/inscricoes?evento=event&campaign=campaign&q=Maria");
    await ready();
    fireEvent.keyDown(screen.getByRole("tab", { name: "Inscrições" }), {
      key: "End",
    });
    const historyTab = screen.getByRole("tab", {
      name: "Histórico de edições",
    });
    expect(historyTab).toHaveFocus();
    expect(historyTab).toHaveAttribute("aria-selected", "true");
    const searchInput = screen.getByLabelText("Nome ou protocolo");
    expect(searchInput).toHaveValue("");
    fireEvent.change(searchInput, { target: { value: "INS-TESTE" } });
    fireEvent.click(screen.getByRole("button", { name: "Filtrar" }));
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        `${base}?campaignId=campaign&q=INS-TESTE`,
        expect.anything(),
      ),
    );
    expect(
      new URLSearchParams(screen.getByTestId("location").textContent ?? "").get(
        "q",
      ),
    ).toBe("Maria");
    fireEvent.keyDown(historyTab, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Inscrições" })).toHaveFocus();
  });

  it("abre pelo atalho da ficha com filtro pelo identificador da inscrição", async () => {
    mockHistory();
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&inscricao=registration",
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Ver histórico de edições" }),
    );
    expect(
      await screen.findByText("Histórico da ficha selecionada"),
    ).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.api).toHaveBeenCalledWith(
      `${base}?campaignId=campaign&registrationId=registration`,
      expect.anything(),
    );
  });

  it("oculta a aba de secretarias mesmo ao receber o link direto", async () => {
    mocks.role = "SECRETARY";
    mockHistory();
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&aba=historico",
    );
    await ready();
    expect(
      screen.queryByRole("tab", { name: "Histórico de edições" }),
    ).not.toBeInTheDocument();
    expect(
      mocks.api.mock.calls.some(([path]) => String(path).startsWith(base)),
    ).toBe(false);
  });

  it.each(["detail", "next page"] as const)(
    "remove resultados e valores após perder acesso durante %s",
    async (where) => {
      mockHistory({
        denied: where === "detail",
        nextPageLost: where === "next page",
      });
      show(
        "/organizacao/org/inscricoes?evento=event&campaign=campaign&aba=historico",
      );
      await screen.findByText("Ana Organizadora", { selector: "strong" });
      fireEvent.click(
        screen.getByRole("button", {
          name:
            where === "detail"
              ? "Ver alterações de Maria Teste"
              : "Carregar mais",
        }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Você não tem acesso ao histórico deste evento.",
      );
      expect(screen.queryByText("Ana Organizadora")).not.toBeInTheDocument();
      expect(screen.queryByText("123 antigo")).not.toBeInTheDocument();
    },
  );
});

describe("Nome curto do evento nas inscrições", () => {
  it("resolve o nome curto com o UUID interno e preserva os filtros", async () => {
    events[0].slug = "3-fac-2027";
    total = 40;
    show(
      "/organizacao/org/inscricoes?evento=3-fac-2027&campaign=campaign&origin=IMPORT&page=2",
    );
    await ready();
    const query = new URLSearchParams(
      String(queries().at(-1)?.[0]).split("?")[1],
    );
    expect(query.get("eventId")).toBe(edition.id);
    expect(query.get("origin")).toBe("IMPORT");
    expect(query.get("page")).toBe("1");
    expect(query.get("pageSize")).toBe("50");
    expect(screen.getByTestId("location")).not.toHaveTextContent("page=");
  });

  it("converte o link antigo e conserva a aba e o destino da ficha", async () => {
    events[0].slug = "3-fac-2027";
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&inscricao=elsewhere&aba=inscricoes&page=9#ficha",
    );
    await screen.findByText("Ficha original elsewhere");
    const location = screen.getByTestId("location");
    await waitFor(() => {
      expect(location).toHaveTextContent("evento=3-fac-2027");
      expect(location).not.toHaveTextContent("page=");
    });
    expect(location).toHaveTextContent("campaign=campaign");
    expect(location).toHaveTextContent("inscricao=elsewhere");
    expect(location).toHaveTextContent("aba=inscricoes");
    expect(location).toHaveAttribute("data-hash", "#ficha");
  });
});

beforeEach(() => {
  mobileViewport = false;
  wideLandscapeViewport = false;
  mediaListeners.clear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((media: string) => ({
      get matches() {
        return media.includes("min-width: 1280px")
          ? wideLandscapeViewport
          : media.includes("max-width: 800px")
            ? mobileViewport
            : false;
      },
      media,
      addEventListener: (_: string, listener: () => void) =>
        mediaListeners.add(listener),
      removeEventListener: (_: string, listener: () => void) =>
        mediaListeners.delete(listener),
    })),
  });
  events = structuredClone([edition]);
  items = structuredClone([candidate]);
  pendingInvitationPage = undefined;
  total = 1;
  mocks.role = "ORGANIZER";
  mocks.eventsEnabled = true;
  mocks.scopedAccessEnabled = false;
  mocks.registrationInvitationsReady = false;
  mocks.authorization = undefined;
  mocks.api.mockReset();
  mocks.api.mockImplementation(
    async (
      path: string,
      options?: { method?: string; body?: Record<string, unknown> },
    ) => {
      if (path.endsWith("/events")) return structuredClone(events);
      if (path.includes("/campaigns/") && path.endsWith("/teams")) {
        const id = path.split("/campaigns/")[1].split("/")[0];
        const event = events.find((item) =>
          item.campaigns.some((campaign) => campaign.id === id),
        );
        const campaign = event?.campaigns.find(
          (campaign) => campaign.id === id,
        );
        return structuredClone(
          campaign?.kind === "CAMPER" ? camperTeams : (event?.teams ?? []),
        );
      }
      if (path.includes("/registrations?")) {
        const query = new URL(path, "https://example.test").searchParams;
        const page = Number(query.get("page")) || 1;
        const pageSize = Number(query.get("pageSize")) || 50;
        return {
          items: structuredClone(
            items.slice((page - 1) * pageSize, page * pageSize),
          ),
          total,
          page,
          pageSize,
          ...pendingInvitationPage,
        };
      }
      if (path.endsWith("/status")) {
        items[0].status = options!.body!.status as Registration["status"];
        return items[0];
      }
      if (path.endsWith("/department-coordination")) {
        const previous = items[0].departmentCoordination!;
        const enabled = options!.body!.enabled;
        const changed = {
          ...previous,
          checked: Boolean(enabled),
          status: enabled
            ? items[0].accountId
              ? ("ACTIVE" as const)
              : ("PENDING_ACCOUNT" as const)
            : ("REVOKED" as const),
          grantId: previous.grantId ?? "department-grant",
          revision: (previous.revision ?? 0) + 1,
        };
        items[0].departmentCoordination = changed;
        return structuredClone(changed);
      }
      if (path.endsWith("/team")) {
        const optionsForCampaign =
          items[0].campaign.kind === "CAMPER" ? camperTeams : events[0].teams;
        items[0].team = options!.body!.teamId
          ? (optionsForCampaign.find(
              (team) => team.id === options!.body!.teamId,
            ) ?? null)
          : null;
        return items[0];
      }
      if (path.endsWith("/registrations/elsewhere"))
        return {
          ...candidate,
          id: "elsewhere",
          campaign: { ...candidate.campaign, event: edition },
        };
      if (path.endsWith("/registrations/registration"))
        return structuredClone(items[0]);
      throw new Error(`Unexpected request ${path}`);
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Rolagem contínua de inscrições", () => {
  function populate(count: number) {
    items = Array.from({ length: count }, (_, index) => ({
      ...structuredClone(candidate),
      id: `registration-${index + 1}`,
      protocol: `INS-LOTE-${index + 1}`,
      person: { ...candidate.person, name: `Pessoa do lote ${index + 1}` },
    }));
    total = items.length;
  }

  function pageQueries() {
    return queries().map(
      ([path]) => new URL(String(path), "https://example.test").searchParams,
    );
  }

  const more = () =>
    screen.getByRole("button", { name: "Carregar mais inscrições" });
  const readiness = { timeout: 5_000 };

  it("carrega lotes de 50 ao alcançar o final e conserva registros ao alternar Lista e Cards", async () => {
    populate(105);
    wideLandscapeViewport = true;
    let intersect: (() => void) | undefined;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private readonly callback: IntersectionObserverCallback) {}

        observe(target: Element) {
          intersect = () =>
            this.callback(
              [{ target, isIntersecting: true } as IntersectionObserverEntry],
              this as unknown as IntersectionObserver,
            );
        }

        disconnect() {
          intersect = undefined;
        }
      },
    );
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&page=2&q=lote",
    );
    await screen.findByText("Pessoa do lote 50", {}, readiness);
    expect(pageQueries().map((query) => query.get("page"))).toEqual(["1"]);
    expect(screen.getByTestId("location")).not.toHaveTextContent("page=");
    expect(screen.queryByText("Pessoa do lote 51")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Próxima" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Anterior" }),
    ).not.toBeInTheDocument();

    await waitFor(() => expect(intersect).toBeTypeOf("function"), readiness);
    act(() => {
      intersect!();
      intersect?.();
    });
    await screen.findByText("Pessoa do lote 100", {}, readiness);
    expect(screen.getByText("Pessoa do lote 1")).toBeVisible();
    expect(screen.queryByText("Pessoa do lote 101")).not.toBeInTheDocument();
    const modes = screen.getByRole("group", { name: "Modo de exibição" });
    fireEvent.click(within(modes).getByRole("button", { name: "Cards" }));
    const cards = screen.getByRole("list", { name: "Inscrições em cards" });
    expect(cards.querySelectorAll(':scope > [role="listitem"]')).toHaveLength(
      100,
    );
    fireEvent.click(screen.getByRole("button", { name: "Expandir todas" }));

    await waitFor(() => expect(intersect).toBeTypeOf("function"), readiness);
    act(() => intersect!());
    await screen.findByText("Pessoa do lote 105", {}, readiness);
    expect(cards.querySelectorAll(':scope > [role="listitem"]')).toHaveLength(
      105,
    );
    expect(
      screen.getByRole("combobox", { name: "Decisão de Pessoa do lote 105" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Carregar mais inscrições" }),
    ).not.toBeInTheDocument();
    expect(pageQueries().map((query) => query.get("page"))).toEqual([
      "1",
      "2",
      "3",
    ]);
    expect(
      pageQueries().every(
        (query) => query.get("pageSize") === "50" && query.get("q") === "lote",
      ),
    ).toBe(true);
  }, 15_000);

  it("mantém o lote visível quando o próximo falha e evita repetir linhas na nova tentativa", async () => {
    populate(52);
    total = 53;
    const normal = mocks.api.getMockImplementation()!;
    let secondPageAttempts = 0;
    mocks.api.mockImplementation(async (path: string, options) => {
      if (
        path.includes("/registrations?") &&
        new URL(path, "https://example.test").searchParams.get("page") === "2"
      ) {
        if (++secondPageAttempts === 1)
          throw new Error("Falha fictícia ao carregar o lote.");
        return {
          items: [items[49], items[51]],
          pendingInvitations: [
            {
              id: "avulsa",
              name: "Pessoa avulsa do lote",
              status: "PENDING",
              team: null,
            },
          ],
          order: [
            { kind: "registration", id: items[49].id },
            { kind: "invitation", id: "avulsa" },
            { kind: "registration", id: items[51].id },
          ],
          total,
          page: 2,
          pageSize: 50,
        };
      }
      return normal(path, options);
    });
    show();
    await screen.findByText("Pessoa do lote 50", {}, readiness);
    fireEvent.click(more());
    const retry = await screen.findByRole("button", {
      name: "Tentar novamente",
    });
    expect(screen.getByText("Pessoa do lote 1")).toBeVisible();
    fireEvent.click(retry);
    await screen.findByText("Pessoa do lote 52");
    expect(screen.getAllByText("Pessoa do lote 50")).toHaveLength(1);
    expect(
      screen.getByRole("table").querySelector("tbody > tr:nth-last-child(2)"),
    ).toHaveTextContent("Pessoa avulsa do lote");
    expect(pageQueries().map((query) => query.get("page"))).toEqual([
      "1",
      "2",
      "2",
    ]);
  });

  it("descarta o lote anterior se a pesquisa mudar enquanto a requisição está em andamento", async () => {
    populate(51);
    const normal = mocks.api.getMockImplementation()!;
    type Batch = {
      items: Registration[];
      total: number;
      page: number;
      pageSize: number;
    };
    let resolveOutstanding!: (batch: Batch) => void;
    const outstanding = new Promise<Batch>((resolve) => {
      resolveOutstanding = resolve;
    });
    mocks.api.mockImplementation((path: string, options) => {
      if (path.includes("/registrations?")) {
        const query = new URL(path, "https://example.test").searchParams;
        if (query.get("q") === "Maria")
          return Promise.resolve({
            items: [candidate],
            total: 1,
            page: 1,
            pageSize: 50,
          });
        if (query.get("page") === "2") return outstanding;
      }
      return normal(path, options);
    });
    show();
    await screen.findByText("Pessoa do lote 50", {}, readiness);
    fireEvent.click(more());
    await waitFor(
      () => expect(pageQueries().at(-1)?.get("page")).toBe("2"),
      readiness,
    );
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "Maria" },
    });
    await waitFor(() => {
      const current = pageQueries().at(-1);
      expect(current?.get("q")).toBe("Maria");
      expect(current?.get("page")).toBe("1");
    }, readiness);
    await screen.findByText(candidate.person.name, {}, readiness);
    await act(async () => {
      resolveOutstanding({ items: [items[50]], total, page: 2, pageSize: 50 });
    });
    expect(screen.queryByText("Pessoa do lote 51")).not.toBeInTheDocument();
    expect(screen.queryByText("Pessoa do lote 1")).not.toBeInTheDocument();
    expect(pageQueries().at(-1)?.get("page")).toBe("1");
  }, 15_000);
});

function prepareCoordination(
  overrides: Partial<NonNullable<Registration["departmentCoordination"]>> = {},
) {
  items[0].accountId = "participant-account";
  items[0].team = structuredClone(events[0].teams[0]);
  items[0].departmentCoordination = {
    ready: true,
    canManage: true,
    checked: false,
    status: null,
    grantId: null,
    revision: null,
    departmentId: "team",
    ...overrides,
  };
}
const coordinatorName = "Coordenador do departamento de Maria Teste";
const coordinationPath =
  "/organizations/org/registrations/registration/department-coordination";

describe("Coordenação do departamento na listagem de servos", () => {
  it("mantém a lista sem o novo controle quando a Gestão de acessos está indisponível", async () => {
    prepareCoordination({ ready: false });
    show();
    await ready();
    expect(
      screen.queryByRole("checkbox", { name: coordinatorName }),
    ).not.toBeInTheDocument();
  });

  it("mantém o checkbox junto ao departamento e os outros controles nas suas colunas", async () => {
    prepareCoordination();
    show();
    await ready();
    const checkbox = screen.getByRole("checkbox", { name: coordinatorName });
    expect(checkbox).not.toBeChecked();
    expect(checkbox).toBeEnabled();
    expect(checkbox.closest("td")).toBe(
      screen
        .getByRole("combobox", { name: "Departamento de Maria Teste" })
        .closest("td"),
    );
    expect(
      screen.getByRole("columnheader", { name: "Acesso" }).nextElementSibling,
    ).toBe(screen.getByRole("columnheader", { name: "Departamento" }));
    expect(
      screen.getByRole("button", { name: "Abrir ficha de Maria Teste" }),
    ).toBeVisible();
  });

  it("concede coordenação no departamento atual com os identificadores e revisão esperados", async () => {
    prepareCoordination();
    show();
    await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: coordinatorName }));
    await waitFor(() =>
      expect(
        screen.getByRole("checkbox", { name: coordinatorName }),
      ).toBeChecked(),
    );
    expect(mocks.api).toHaveBeenCalledWith(coordinationPath, {
      method: "PUT",
      body: {
        enabled: true,
        departmentId: "team",
        grantId: null,
        revision: null,
      },
    });
    expect(
      screen.getByText("Coordenação do departamento concedida."),
    ).toBeVisible();
    expect(
      mocks.api.mock.calls.filter(([, options]) => options?.method === "PUT"),
    ).toHaveLength(1);
  });

  it("reserva o cargo sem conta e informa que a marcação ainda não concede acesso", async () => {
    prepareCoordination();
    items[0].accountId = null;
    show();
    await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: coordinatorName }));
    expect(
      await screen.findByText("Cargo reservado — conta pendente"),
    ).toBeVisible();
    expect(
      screen.getByRole("checkbox", { name: coordinatorName }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: coordinatorName }),
    ).toHaveAccessibleDescription("Cargo reservado — conta pendente");
    expect(
      mocks.api.mock.calls.some(([path]) =>
        /invitations|accounts|email|whatsapp/.test(path),
      ),
    ).toBe(false);
  });

  it("desmarca somente a coordenação do departamento, enviando a revisão do vínculo", async () => {
    prepareCoordination({
      checked: true,
      status: "ACTIVE",
      grantId: "department-grant",
      revision: 4,
    });
    show();
    await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: coordinatorName }));
    await waitFor(() =>
      expect(
        screen.getByRole("checkbox", { name: coordinatorName }),
      ).not.toBeChecked(),
    );
    expect(mocks.api).toHaveBeenCalledWith(coordinationPath, {
      method: "PUT",
      body: {
        enabled: false,
        departmentId: "team",
        grantId: "department-grant",
        revision: 4,
      },
    });
    expect(screen.getByText("Coordenação removida.")).toBeVisible();
    expect(
      mocks.api.mock.calls.some(([path]) =>
        /access-grants|platform-access/.test(path),
      ),
    ).toBe(false);
  });

  it("exibe a reserva já salva como marcada", async () => {
    prepareCoordination({
      checked: true,
      status: "PENDING_ACCOUNT",
      grantId: "reservation",
      revision: 2,
    });
    items[0].accountId = null;
    show();
    await ready();
    expect(
      screen.getByRole("checkbox", { name: coordinatorName }),
    ).toBeChecked();
    expect(screen.getByText("Cargo reservado — conta pendente")).toBeVisible();
  });

  it("mantém a reserva após vincular conta, aguardando ativação explícita", async () => {
    prepareCoordination({
      checked: true,
      status: "PENDING_ACCOUNT",
      grantId: "reservation",
      revision: 2,
    });
    show();
    await ready();
    expect(
      screen.getByRole("checkbox", { name: coordinatorName }),
    ).toBeChecked();
    expect(
      screen.getByText("Cargo reservado — ativação pendente"),
    ).toBeVisible();
    expect(
      mocks.api.mock.calls.some(([path]) => path === coordinationPath),
    ).toBe(false);
  });

  it.each(["REJECTED", "CANCELLED"] as const)(
    "não permite nova marcação em inscrição %s",
    async (status) => {
      prepareCoordination();
      items[0].status = status;
      show();
      await ready();
      expect(
        screen.getByRole("checkbox", { name: coordinatorName }),
      ).toBeDisabled();
    },
  );

  it("exige departamento e autoridade de gestão, mesmo quando a lista pode ser consultada", async () => {
    prepareCoordination();
    items[0].team = null;
    show();
    await ready();
    expect(
      screen.getByRole("checkbox", { name: coordinatorName }),
    ).toBeDisabled();
    cleanup();
    prepareCoordination({ checked: true, status: "ACTIVE", canManage: false });
    show();
    await ready();
    const checkbox = screen.getByRole("checkbox", { name: coordinatorName });
    expect(checkbox).toBeChecked();
    expect(checkbox).toBeDisabled();
    fireEvent.click(checkbox);
    expect(
      mocks.api.mock.calls.some(([path]) => path === coordinationPath),
    ).toBe(false);
  });

  it("não altera visualmente o cargo antes da resposta e bloqueia cliques simultâneos na linha", async () => {
    prepareCoordination();
    const original = mocks.api.getMockImplementation()!;
    let finish!: () => void;
    mocks.api.mockImplementation((path, options) =>
      path === coordinationPath
        ? new Promise((resolve) => {
            finish = () => resolve(original(path, options));
          })
        : original(path, options),
    );
    show();
    await ready();
    const checkbox = screen.getByRole("checkbox", { name: coordinatorName });
    fireEvent.click(checkbox);
    expect(checkbox).not.toBeChecked();
    expect(checkbox).toBeDisabled();
    expect(
      screen.getByRole("combobox", { name: "Departamento de Maria Teste" }),
    ).toBeDisabled();
    fireEvent.click(checkbox);
    expect(
      mocks.api.mock.calls.filter(([path]) => path === coordinationPath),
    ).toHaveLength(1);
    await act(async () => finish());
    await waitFor(() =>
      expect(
        screen.getByRole("checkbox", { name: coordinatorName }),
      ).toBeChecked(),
    );
  });

  it("mantém o valor do servidor e mostra o conflito sem marcar o cargo falsamente", async () => {
    prepareCoordination();
    const original = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation((path, options) =>
      path === coordinationPath
        ? Promise.reject(
            Object.assign(
              new Error(
                "Este vínculo foi alterado por outro gestor. Atualize e tente novamente.",
              ),
              { status: 409 },
            ),
          )
        : original(path, options),
    );
    show();
    await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: coordinatorName }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Este vínculo foi alterado por outro gestor",
    );
    await waitFor(() =>
      expect(
        screen.getByRole("checkbox", { name: coordinatorName }),
      ).toBeEnabled(),
    );
    expect(
      screen.getByRole("checkbox", { name: coordinatorName }),
    ).not.toBeChecked();
  });

  it("descarta o resultado da coordenação ao mudar para a campanha de campistas", async () => {
    prepareCoordination();
    const campaign = configureCampers();
    const original = mocks.api.getMockImplementation()!;
    let finish!: (
      value: NonNullable<Registration["departmentCoordination"]>,
    ) => void;
    mocks.api.mockImplementation((path, options) =>
      path === coordinationPath
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : original(path, options),
    );
    show();
    await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: coordinatorName }));
    fireEvent.click(screen.getByRole("button", { name: "Voltar aos eventos" }));
    items[0].campaign = { ...items[0].campaign, ...campaign };
    fireEvent.click(await screen.findByRole("button", { name: /Campistas —/ }));
    await ready();
    await act(async () =>
      finish({
        ...items[0].departmentCoordination!,
        checked: true,
        status: "ACTIVE",
        grantId: "grant",
        revision: 1,
      }),
    );
    expect(
      screen.queryByRole("checkbox", { name: coordinatorName }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Coordenação do departamento concedida."),
    ).not.toBeInTheDocument();
  });

  it.each(["mobile", "desktop-cards"])(
    "mantém o controle compacto nos cards de %s",
    async (mode) => {
      prepareCoordination();
      mobileViewport = mode === "mobile";
      wideLandscapeViewport = mode === "desktop-cards";
      show(
        `/organizacao/org/inscricoes?evento=event&campaign=campaign${mode === "desktop-cards" ? "&exibicao=cards" : ""}`,
      );
      await ready();
      const cards = screen.getByRole("list", { name: "Inscrições em cards" });
      expect(
        within(cards).getByRole("checkbox", { name: coordinatorName }),
      ).toBeVisible();
      expect(
        within(cards).getByRole("button", {
          name: "Abrir ficha de Maria Teste",
        }),
      ).toBeVisible();
    },
  );

  it("não apresenta checkbox na campanha de campistas", async () => {
    prepareCoordination();
    const campaign = configureCampers();
    items[0].campaign = { ...items[0].campaign, ...campaign };
    show("/organizacao/org/inscricoes?evento=event&campaign=camper-campaign");
    await ready();
    expect(
      screen.queryByRole("checkbox", { name: coordinatorName }),
    ).not.toBeInTheDocument();
  });
});

describe("Gestão de inscrições por evento", () => {
  it("preserva os controles da lista e bloqueia mutações para coordenação de departamento somente leitura", async () => {
    mocks.authorization = {
      roleLabel: "Coordenação de departamento",
      scopedRole: "DEPARTMENT_COORDINATOR",
      permissions: [],
      eventPermissions: { event: ["event.read", "registration.read"] },
      visibleEventIds: ["event"],
      departmentIds: ["team"],
      camperTeamIds: [],
      canManageAccess: false,
    };
    items[0].status = "APPROVED";
    show();
    await ready();
    expect(
      screen.getByRole("combobox", { name: "Decisão de Maria Teste" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("combobox", { name: "Departamento de Maria Teste" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", {
        name: "Copiar link do candidato Maria Teste",
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Abrir ficha de Maria Teste" }),
    ).toBeEnabled();
    expect(
      mocks.api.mock.calls.some(
        ([, options]) => options?.method && options.method !== "GET",
      ),
    ).toBe(false);
  });
  it("habilita as ações existentes para coordenação geral do evento sem liberar configuração de campanha", async () => {
    mocks.authorization = {
      roleLabel: "Coordenação geral",
      scopedRole: "GENERAL_COORDINATOR",
      permissions: [],
      eventPermissions: {
        event: [
          "event.read",
          "registration.read",
          "registration.decide",
          "registration.assign",
          "team.manage",
          "notice.manage",
        ],
      },
      visibleEventIds: ["event"],
      departmentIds: [],
      camperTeamIds: [],
      canManageAccess: true,
    };
    show();
    await ready();
    expect(
      screen.getByRole("combobox", { name: "Decisão de Maria Teste" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("combobox", { name: "Departamento de Maria Teste" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("link", { name: /Preparar campanha/ }),
    ).not.toBeInTheDocument();
  });
  it("alterna Lista e Cards em tela grande sem perder filtros ou recarregar inscrições", async () => {
    wideLandscapeViewport = true;
    total = 45;
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&q=Maria&sort=NAME_DESC&origin=IMPORT&page=2",
    );
    await ready();
    const modes = screen.getByRole("group", { name: "Modo de exibição" });
    expect(
      within(modes).getByRole("button", { name: "Lista" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("table")).toBeVisible();
    const before = queries().length;
    fireEvent.click(within(modes).getByRole("button", { name: "Cards" }));
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(
        "exibicao=cards",
      ),
    );
    const cards = screen.getByRole("list", { name: "Inscrições em cards" });
    expect(within(cards).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(
      within(modes).getByRole("button", { name: "Cards" }),
    ).toHaveAttribute("aria-pressed", "true");
    const params = new URLSearchParams(
      screen.getByTestId("location").textContent ?? "",
    );
    expect(params.get("q")).toBe("Maria");
    expect(params.get("sort")).toBe("NAME_DESC");
    expect(params.get("origin")).toBe("IMPORT");
    expect(params.has("page")).toBe(false);
    expect(queries()).toHaveLength(before);
    fireEvent.click(within(modes).getByRole("button", { name: "Lista" }));
    expect(screen.getByRole("table")).toBeVisible();
    expect(
      screen.queryByRole("list", { name: "Inscrições em cards" }),
    ).not.toBeInTheDocument();
    expect(
      within(modes).getByRole("button", { name: "Lista" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(queries()).toHaveLength(before);
  });
  it("restaura Cards pela URL e preserva a escolha ao reduzir e ampliar a tela", async () => {
    wideLandscapeViewport = true;
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&exibicao=cards",
    );
    await ready();
    expect(
      screen.getByRole("list", { name: "Inscrições em cards" }),
    ).toBeVisible();
    act(() => {
      wideLandscapeViewport = false;
      for (const listener of mediaListeners) listener();
    });
    expect(
      screen.queryByRole("group", { name: "Modo de exibição" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("table")).toBeVisible();
    expect(screen.getByTestId("location")).toHaveTextContent("exibicao=cards");
    act(() => {
      wideLandscapeViewport = true;
      for (const listener of mediaListeners) listener();
    });
    expect(
      screen.getByRole("list", { name: "Inscrições em cards" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Cards" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(window.matchMedia).toHaveBeenCalledWith(
      expect.stringContaining("orientation: landscape"),
    );
  });
  it("mantém cards compactos no celular sem mostrar o seletor de computador", async () => {
    mobileViewport = true;
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&exibicao=lista",
    );
    await ready();
    expect(
      screen.queryByRole("group", { name: "Modo de exibição" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("list", { name: "Inscrições em cards" }),
    ).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("exibicao=lista");
  });
  it.each(["celular", "computador"])(
    "inicia cards recolhidos e permite expandir um ou todos no %s",
    async (device) => {
      vi.stubGlobal("IntersectionObserver", undefined);
      mobileViewport = device === "celular";
      wideLandscapeViewport = !mobileViewport;
      items.push({
        ...items[0],
        id: "second-registration",
        person: { ...items[0].person, name: "Ana Teste" },
      });
      total = 2;
      show(
        "/organizacao/org/inscricoes?evento=event&campaign=campaign&exibicao=cards",
      );
      const first = await screen.findByRole("button", {
        name: "Expandir ações de Maria Teste",
      });
      const second = screen.getByRole("button", {
        name: "Expandir ações de Ana Teste",
      });
      const bulk = screen.getByRole("button", { name: "Expandir todas" });
      expect(first).toHaveAttribute("aria-expanded", "false");
      expect(second).toHaveAttribute("aria-expanded", "false");
      expect(
        screen.getByRole("button", { name: "Abrir ficha de Maria Teste" }),
      ).toBeVisible();
      expect(
        screen.queryByRole("combobox", { name: /^Decisão de/ }),
      ).not.toBeInTheDocument();
      fireEvent.click(first);
      expect(first).toHaveAttribute("aria-expanded", "true");
      expect(second).toHaveAttribute("aria-expanded", "false");
      expect(
        screen.getByRole("combobox", { name: "Decisão de Maria Teste" }),
      ).toBeVisible();
      expect(
        screen.queryByRole("combobox", { name: "Decisão de Ana Teste" }),
      ).not.toBeInTheDocument();
      fireEvent.click(bulk);
      expect(second).toHaveAttribute("aria-expanded", "true");
      expect(bulk).toHaveAccessibleName("Recolher todas");
      expect(
        screen.queryByRole("button", { name: "Expandir todas" }),
      ).not.toBeInTheDocument();
      fireEvent.click(bulk);
      expect(first).toHaveAttribute("aria-expanded", "false");
      expect(second).toHaveAttribute("aria-expanded", "false");
      expect(bulk).toHaveAccessibleName("Expandir todas");
    },
  );
  it("mantém lista em computador menor ou vertical mesmo com Cards na URL", async () => {
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&exibicao=cards",
    );
    await ready();
    expect(
      screen.queryByRole("group", { name: "Modo de exibição" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("table")).toBeVisible();
    expect(
      screen.queryByRole("list", { name: "Inscrições em cards" }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("exibicao=cards");
  });
  it("usa Lista quando a URL informa um modo desconhecido", async () => {
    wideLandscapeViewport = true;
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&exibicao=desconhecido",
    );
    await ready();
    expect(screen.getByRole("button", { name: "Lista" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("table")).toBeVisible();
  });
  it("preserva a escolha de Cards ao voltar aos eventos e reabrir um evento", async () => {
    wideLandscapeViewport = true;
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&exibicao=cards",
    );
    await ready();
    fireEvent.click(screen.getByRole("button", { name: /Voltar aos eventos/ }));
    await waitFor(() =>
      expect(screen.getByTestId("location")).not.toHaveTextContent("evento="),
    );
    expect(screen.getByTestId("location")).toHaveTextContent("exibicao=cards");
    fireEvent.click(
      await screen.findByRole("button", { name: /3º Acampamento FAC/ }),
    );
    await ready();
    expect(screen.getByTestId("location")).toHaveTextContent("exibicao=cards");
    expect(
      screen.getByRole("list", { name: "Inscrições em cards" }),
    ).toBeVisible();
  });
  it.each([false, true])(
    "mantém a escolha de exibição disponível sem resultados ou durante o carregamento (%s)",
    async (loading) => {
      wideLandscapeViewport = true;
      items = [];
      total = 0;
      if (loading) {
        const normal = mocks.api.getMockImplementation()!;
        mocks.api.mockImplementation((path: string, options) =>
          path.includes("/registrations?")
            ? new Promise(() => {})
            : normal(path, options),
        );
      }
      show();
      const group = await screen.findByRole("group", {
        name: "Modo de exibição",
      });
      fireEvent.click(within(group).getByRole("button", { name: "Cards" }));
      expect(
        within(group).getByRole("button", { name: "Cards" }),
      ).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByTestId("location")).toHaveTextContent(
        "exibicao=cards",
      );
      if (!loading)
        expect(
          await screen.findByText("Nenhuma inscrição neste filtro"),
        ).toBeVisible();
    },
  );
  it("mostra a orientação do WhatsApp antes do aceite somente ao clicar, sem carregar aviso", async () => {
    show();
    await ready();
    expect(
      screen.queryByText("Disponível após o aceite"),
    ).not.toBeInTheDocument();
    const button = screen.getByRole("button", {
      name: "Enviar convite por WhatsApp para Maria Teste",
    });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    mocks.api.mockClear();
    fireEvent.click(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Disponível após o aceite",
    );
    expect(mocks.api).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it.each([
    "APPROVED",
    "CONFIRMED",
    "WAITLIST",
    "REJECTED",
    "CANCELLED",
  ] as const)(
    "oferece Recebida e Em análise para corrigir uma decisão %s",
    async (status) => {
      items[0].status = status;
      show();
      const decision = await ready();
      expect(
        within(decision).getByRole("option", { name: "Recebida" }),
      ).not.toBeDisabled();
      expect(
        within(decision).getByRole("option", { name: "Em análise" }),
      ).not.toBeDisabled();
    },
  );
  it("volta uma aceita para Recebida com motivo padrão e mantém só indicação de departamento", async () => {
    items[0].status = "APPROVED";
    items[0].team = events[0].teams[0];
    items[0].decisionSummary = {
      ready: true,
      notice: {
        id: "notice",
        kind: "ACEITE",
        active: true,
        expired: false,
        emailStatus: "PENDENTE",
        emailSentAt: null,
        whatsappSentAt: null,
        confirmedAt: null,
        expiresAt: "2027-02-01",
      },
    };
    const original = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation(
      async (
        path: string,
        options?: { method?: string; body?: Record<string, unknown> },
      ) => {
        if (path.endsWith("/status")) {
          items[0].status = options!.body!.status as Registration["status"];
          items[0].decisionSummary!.notice!.active = false;
          events[0].teams[0].occupied = 0;
          events[0].teams[0].available = 1;
          return structuredClone(items[0]);
        }
        return original(path, options);
      },
    );
    show();
    fireEvent.change(await ready(), { target: { value: "RECEIVED" } });
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/organizations/org/registrations/registration/status",
        {
          method: "PATCH",
          body: {
            status: "RECEIVED",
            reason:
              "Candidatura devolvida a Recebida pela paróquia para correção da decisão.",
          },
        },
      ),
    );
    expect(await screen.findByText("Indicado — sem reserva")).toBeVisible();
    expect(
      screen.getByRole("combobox", { name: "Decisão de Maria Teste" }),
    ).toHaveValue("RECEIVED");
    expect(
      screen.getByRole("combobox", { name: "Departamento de Maria Teste" }),
    ).toHaveValue("team");
    expect(
      screen.getByRole("button", {
        name: "Enviar convite por WhatsApp para Maria Teste",
      }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.queryByRole("button", {
        name: "Convite não enviado: Maria Teste",
      }),
    ).not.toBeInTheDocument();
  });
  it("preserva a decisão aceita quando a API recusa a reabertura", async () => {
    items[0].status = "APPROVED";
    const original = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation(
      (
        path: string,
        options?: { method?: string; body?: Record<string, unknown> },
      ) =>
        path.endsWith("/status")
          ? Promise.reject(new Error("Este evento não aceita reabertura."))
          : original(path, options),
    );
    show();
    fireEvent.change(await ready(), { target: { value: "REVIEW" } });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Este evento não aceita reabertura.",
    );
    expect(
      screen.getByRole("combobox", { name: "Decisão de Maria Teste" }),
    ).toHaveValue("APPROVED");
  });
  it("oferece retorno de Em análise para Recebida e bloqueia reabertura de evento encerrado", async () => {
    items[0].status = "REVIEW";
    show();
    expect(
      within(await ready()).getByRole("option", { name: "Recebida" }),
    ).not.toBeDisabled();
    cleanup();
    items[0].status = "APPROVED";
    events[0].status = "COMPLETED";
    show();
    const decision = await ready();
    expect(
      within(decision).getByRole("option", { name: "Recebida" }),
    ).toBeDisabled();
    expect(
      within(decision).getByRole("option", { name: "Em análise" }),
    ).toBeDisabled();
  });
  it("mantém busca, ordenação e ações visíveis com filtros na própria página", async () => {
    mobileViewport = true;
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&q=Maria&origin=IMPORT&status=REVIEW",
    );
    await ready();
    expect(screen.getByRole("searchbox")).toHaveValue("Maria");
    expect(screen.getByRole("combobox", { name: "Ordenar" })).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Atualizar inscrições" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Recusadas e canceladas ocultas" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", {
        name: /Filtros, 2 ativos/,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Abrir ficha de Maria Teste" }),
    ).toHaveTextContent("Ver ficha");
    expect(
      screen.getByRole("button", {
        name: "Enviar convite por WhatsApp para Maria Teste",
      }),
    ).toHaveTextContent("WhatsApp");
    expect(
      screen.queryByText("Disponível após o aceite"),
    ).not.toBeInTheDocument();
    const filters = screen.getByRole("button", { name: /^Filtros/ });
    expect(filters).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(filters);
    expect(
      screen.queryByRole("combobox", { name: "Origem" }),
    ).not.toBeInTheDocument();
    fireEvent.click(filters);
    expect(screen.getByRole("combobox", { name: "Origem" })).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getAllByRole("combobox", { name: "Ordenar" })).toHaveLength(
      1,
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Ordenar" }), {
      target: { value: "NAME_DESC" },
    });
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(
        "sort=NAME_DESC",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    await waitFor(() => {
      expect(screen.getByTestId("location")).not.toHaveTextContent("origin=");
      expect(screen.getByTestId("location")).not.toHaveTextContent("status=");
    });
    expect(screen.getByTestId("location")).toHaveTextContent("q=Maria");
    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("Maria");
    expect(screen.getByRole("button", { name: "Filtros" })).toBeVisible();
  });
  it("preserva ordenação ao passar de celular para desktop", async () => {
    mobileViewport = true;
    show();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: /Filtros/ }));
    fireEvent.change(screen.getByRole("combobox", { name: "Ordenar" }), {
      target: { value: "ACCEPTED_FIRST" },
    });
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(
        "sort=ACCEPTED_FIRST",
      ),
    );
    act(() => {
      mobileViewport = false;
      for (const listener of mediaListeners) listener();
    });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(screen.getAllByRole("combobox", { name: "Ordenar" })).toHaveLength(
      1,
    );
    expect(screen.getByRole("combobox", { name: "Ordenar" })).toHaveValue(
      "ACCEPTED_FIRST",
    );
    expect(screen.getByRole("button", { name: "Filtros" })).toBeVisible();
  });
  it("protege alterações não salvas ao voltar no histórico e permite continuar editando", async () => {
    render(
      <MemoryRouter
        initialEntries={[
          "/organizacao/org/inscricoes?evento=event&campaign=campaign",
          "/organizacao/org/inscricoes?evento=event&campaign=campaign&inscricao=registration",
        ]}
        initialIndex={1}
      >
        <ReviewRegistrations />
        <Location />
      </MemoryRouter>,
    );
    expect(
      await screen.findByText("Ficha original registration"),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Editar dados" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Voltar no histórico" }),
    );
    expect(await screen.findByRole("alertdialog")).toBeVisible();
    expect(screen.getByText("Ficha original registration")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Continuar editando" }));
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(
        "inscricao=registration",
      ),
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
  it("permite descartar alterações ao voltar no histórico", async () => {
    render(
      <MemoryRouter
        initialEntries={[
          "/organizacao/org/inscricoes?evento=event&campaign=campaign",
          "/organizacao/org/inscricoes?evento=event&campaign=campaign&inscricao=registration",
        ]}
        initialIndex={1}
      >
        <ReviewRegistrations />
        <Location />
      </MemoryRouter>,
    );
    expect(
      await screen.findByText("Ficha original registration"),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Editar dados" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Voltar no histórico" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Descartar e fechar" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId("location")).not.toHaveTextContent("inscricao=");
  });
  it("troca as abas com o teclado preservando a pesquisa", async () => {
    show("/organizacao/org/inscricoes?evento=event&campaign=campaign&q=Maria");
    await ready();
    fireEvent.keyDown(screen.getByRole("tab", { name: "Inscrições" }), {
      key: "ArrowRight",
    });
    expect(
      screen.getByRole("tab", { name: "Departamentos e vagas" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("location")).toHaveTextContent("q=Maria");
    fireEvent.keyDown(
      screen.getByRole("tab", { name: "Departamentos e vagas" }),
      { key: "Home" },
    );
    expect(screen.getByRole("tab", { name: "Inscrições" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
  it("começa pelos cards sem carregar inscrições de todos os eventos", async () => {
    show("/organizacao/org/inscricoes");
    fireEvent.click(
      await screen.findByRole("button", { name: /3º Acampamento FAC/ }),
    );
    await ready();
    expect(screen.getByRole("tab", { name: "Inscrições" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const params = new URLSearchParams(String(queries()[0][0]).split("?")[1]);
    expect(params.get("eventId")).toBe("event");
    expect(params.get("sort")).toBe("NAME_ASC");
    expect(params.get("includeClosed")).toBe("false");
    fireEvent.click(screen.getByRole("tab", { name: "Departamentos e vagas" }));
    expect(
      await screen.findByRole("button", { name: "Novo departamento" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("combobox", { name: "Decisão de Maria Teste" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voltar aos eventos" }));
    expect(
      await screen.findByRole("button", { name: /3º Acampamento FAC/ }),
    ).toBeVisible();
  });
  it("preserva link de ficha fora do lote carregado e descobre o evento quando omitido", async () => {
    items = [];
    total = 0;
    show("/organizacao/org/inscricoes?inscricao=elsewhere");
    expect(await screen.findByText("Ficha original elsewhere")).toBeVisible();
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent("evento=event"),
    );
    expect(
      screen.getByRole("dialog", { name: "Ficha do participante" }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Fechar modal" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("location")).not.toHaveTextContent("inscricao=");
  });
  it("aplica pesquisa e ordenação no endpoint e preserva filtros na URL", async () => {
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&origin=IMPORT&page=2",
    );
    await ready();
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "MáRia" },
    });
    await waitFor(() =>
      expect(
        queries().some(
          ([path]) =>
            new URLSearchParams(String(path).split("?")[1]).get("q") ===
            "MáRia",
        ),
      ).toBe(true),
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Ordenar" }), {
      target: { value: "ACCEPTED_FIRST" },
    });
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(
        "sort=ACCEPTED_FIRST",
      ),
    );
    expect(screen.getByTestId("location")).toHaveTextContent("origin=IMPORT");
    expect(screen.getByTestId("location")).not.toHaveTextContent("page=2");
  });
  it("oculta recusadas e canceladas por padrão e o olho alterna o filtro", async () => {
    show();
    await ready();
    const toggle = screen.getByRole("button", {
      name: /Recusadas e canceladas ocultas/,
    });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(
        queries().some(([path]) => String(path).includes("includeClosed=true")),
      ).toBe(true),
    );
    expect(
      screen.getByRole("button", { name: /Recusadas e canceladas visíveis/ }),
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    expect(
      screen.getByRole("combobox", { name: "Complementação" }),
    ).toBeVisible();
  });
  it.each([
    ["Participação no acampamento", "presence", "SEM_RESPOSTA"],
    ["Participação no acampamento", "presence", "VOU"],
    ["Participação no acampamento", "presence", "NAO_IREI"],
    ["Espiritualidade", "spirituality", "SEM_RESPOSTA"],
    ["Espiritualidade", "spirituality", "SIM"],
    ["Espiritualidade", "spirituality", "NAO"],
  ])(
    "filtra %s por %s=%s e carrega o primeiro lote",
    async (label, key, value) => {
      total = 25;
      show(
        "/organizacao/org/inscricoes?evento=event&campaign=campaign&page=2&q=Maria",
      );
      await ready();
      fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
      const select = screen.getByRole("combobox", { name: label });
      expect(
        within(select)
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["Todos", "Não respondeu", "Sim", "Não"]);
      fireEvent.change(select, { target: { value } });
      await waitFor(() =>
        expect(
          queries().some(([path]) => {
            const params = new URL(String(path), "https://example.test")
              .searchParams;
            return (
              params.get(key) === value &&
              params.get("page") === "1" &&
              params.get("q") === "Maria"
            );
          }),
        ).toBe(true),
      );
      expect(screen.getByTestId("location")).toHaveTextContent(
        `${key}=${value}`,
      );
      expect(screen.getByTestId("location")).not.toHaveTextContent("page=2");
    },
  );
  it("retoma e combina filtros das duas perguntas e permite limpá-los no celular", async () => {
    mobileViewport = true;
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&presence=VOU&spirituality=SEM_RESPOSTA&q=Maria",
    );
    await ready();
    expect(
      screen.getByRole("button", { name: "Filtros, 2 ativos" }),
    ).toHaveAttribute("aria-expanded", "true");
    const camp = screen.getByRole("combobox", {
      name: "Participação no acampamento",
    });
    const meeting = screen.getByRole("combobox", { name: "Espiritualidade" });
    expect(camp).toHaveValue("VOU");
    expect(meeting).toHaveValue("SEM_RESPOSTA");
    fireEvent.change(meeting, { target: { value: "NAO" } });
    await waitFor(() =>
      expect(
        queries().some(([path]) =>
          String(path).includes("presence=VOU&spirituality=NAO"),
        ),
      ).toBe(true),
    );
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    await waitFor(() => {
      expect(screen.getByTestId("location")).not.toHaveTextContent("presence=");
      expect(screen.getByTestId("location")).not.toHaveTextContent(
        "spirituality=",
      );
    });
    expect(screen.getByTestId("location")).toHaveTextContent("q=Maria");
    expect(camp).toHaveValue("");
    expect(meeting).toHaveValue("");
  });
  it.each([false, true])(
    "filtra equipe/departamento preservando contexto e reiniciando os lotes (celular: %s)",
    async (mobile) => {
      mobileViewport = mobile;
      total = 45;
      events.push({
        ...structuredClone(edition),
        id: "other-event",
        teams: [
          { ...edition.teams[0], id: "other-team", name: "OUTRO EVENTO" },
        ],
      });
      show(
        "/organizacao/org/inscricoes?evento=event&campaign=campaign&page=2&q=Maria&sort=NAME_DESC",
      );
      await ready();
      fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
      const select = screen.getByRole("combobox", {
        name: "Equipe/departamento",
      });
      expect(
        within(select)
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["Todos", "Sem departamento", "SECRETARIA"]);
      for (const value of ["team", "NONE", ""]) {
        fireEvent.change(select, { target: { value } });
        await waitFor(() => {
          const params = new URL(
            String(queries().at(-1)![0]),
            "https://example.test",
          ).searchParams;
          expect(params.get("teamId")).toBe(value || null);
          expect(params.get("page")).toBe("1");
          expect(params.get("q")).toBe("Maria");
          expect(params.get("sort")).toBe("NAME_DESC");
          const location = new URLSearchParams(
            screen.getByTestId("location").textContent ?? "",
          );
          expect(location.get("team")).toBe(value || null);
          expect(location.has("page")).toBe(false);
        });
      }
    },
  );
  it("retoma equipe pela URL, combina com respostas e limpa no celular", async () => {
    mobileViewport = true;
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=campaign&team=NONE&presence=VOU&spirituality=SIM&q=Maria",
    );
    await ready();
    expect(
      screen.getByRole("button", { name: "Filtros, 3 ativos" }),
    ).toHaveAttribute("aria-expanded", "true");
    const team = screen.getByRole("combobox", { name: "Equipe/departamento" });
    expect(team).toHaveValue("NONE");
    expect(
      screen.getByRole("combobox", { name: "Participação no acampamento" }),
    ).toHaveValue("VOU");
    expect(
      screen.getByRole("combobox", { name: "Espiritualidade" }),
    ).toHaveValue("SIM");
    fireEvent.change(team, { target: { value: "team" } });
    await waitFor(() => {
      const params = new URL(
        String(queries().at(-1)![0]),
        "https://example.test",
      ).searchParams;
      expect(params.get("teamId")).toBe("team");
      expect(params.get("presence")).toBe("VOU");
      expect(params.get("spirituality")).toBe("SIM");
    });
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    await waitFor(() => {
      const params = new URLSearchParams(
        screen.getByTestId("location").textContent ?? "",
      );
      expect(params.has("team")).toBe(false);
      expect(params.has("presence")).toBe(false);
      expect(params.has("spirituality")).toBe(false);
      expect(params.get("q")).toBe("Maria");
    });
    expect(team).toHaveValue("");
  });
  it("aceita diretamente e registra motivo padrão sem pedir justificativa", async () => {
    show();
    const select = await ready();
    fireEvent.change(select, { target: { value: "APPROVED" } });
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/organizations/org/registrations/registration/status",
        {
          method: "PATCH",
          body: {
            status: "APPROVED",
            reason:
              "Candidatura aceita pela paróquia na lista de inscrições.",
          },
        },
      ),
    );
    expect(await screen.findByText("Decisão salva.")).toBeVisible();
    expect(
      screen.queryByRole("textbox", { name: /Motivo/ }),
    ).not.toBeInTheDocument();
    expect(
      mocks.api.mock.calls.some(([path]) => String(path).endsWith("/email")),
    ).toBe(false);
  });
  it("permite indicação antecipada mesmo em departamento lotado sem reservar vaga", async () => {
    show();
    await ready();
    const select = screen.getByRole("combobox", {
      name: "Departamento de Maria Teste",
    });
    expect(select).not.toBeDisabled();
    expect(
      screen.getByRole("option", { name: "SECRETARIA · 0 vagas" }),
    ).not.toBeDisabled();
    fireEvent.change(select, { target: { value: "team" } });
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/organizations/org/registrations/registration/team",
        { method: "PUT", body: { teamId: "team" } },
      ),
    );
    expect(await screen.findByText("Indicado — sem reserva")).toBeVisible();
  });
  it("limpa departamento em pendentes e bloqueia remoção em participação confirmada", async () => {
    items[0].team = events[0].teams[0];
    show();
    await ready();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Departamento de Maria Teste" }),
      { target: { value: "" } },
    );
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/organizations/org/registrations/registration/team",
        { method: "PUT", body: { teamId: null } },
      ),
    );
    cleanup();
    items[0].status = "CONFIRMED";
    items[0].team = events[0].teams[0];
    show();
    await ready();
    expect(
      screen.getByRole("option", { name: "Sem departamento" }),
    ).toBeDisabled();
  });
  it("mantém a decisão anterior quando a API recusa a mudança", async () => {
    const original = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation(
      (
        path: string,
        options?: { method?: string; body?: Record<string, unknown> },
      ) =>
        path.endsWith("/status")
          ? Promise.reject(
              new Error("Não há vagas disponíveis neste departamento."),
            )
          : original(path, options),
    );
    show();
    fireEvent.change(await ready(), { target: { value: "APPROVED" } });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não há vagas disponíveis neste departamento.",
    );
    expect(
      screen.getByRole("combobox", { name: "Decisão de Maria Teste" }),
    ).toHaveValue("RECEIVED");
  });
  it("mostra cores textuais do convite e carrega a mensagem somente ao abrir", async () => {
    items[0].origin = "IMPORT";
    items[0].importData = { pending: ["Adicionar foto do participante."] };
    items[0].status = "APPROVED";
    items[0].decisionSummary = {
      ready: true,
      notice: {
        id: "notice",
        kind: "ACEITE",
        emailStatus: "PENDENTE",
        emailSentAt: null,
        whatsappSentAt: null,
        confirmedAt: null,
        expiresAt: "2027-02-01",
        active: true,
        expired: false,
      },
    };
    show();
    await ready();
    expect(
      screen.getByRole("button", { name: "Convite não enviado: Maria Teste" }),
    ).toHaveClass("pending");
    fireEvent.click(
      screen.getByRole("button", { name: "Convite não enviado: Maria Teste" }),
    );
    expect(await screen.findByText("Convite registration")).toBeVisible();
    expect(items[0].decisionSummary.notice!.whatsappSentAt).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fechar modal" }));
    items[0].decisionSummary.notice!.whatsappSentAt = "2026-11-11";
    fireEvent.click(
      screen.getByRole("button", { name: "Atualizar inscrições" }),
    );
    expect(
      await screen.findByRole("button", {
        name: "Aguardando resposta: Maria Teste",
      }),
    ).toHaveClass("waiting");
    items[0].decisionSummary.notice!.confirmedAt = "2026-11-12";
    fireEvent(window, new Event("focus"));
    expect(
      await screen.findByRole("button", {
        name: "Vou participar: Maria Teste",
      }),
    ).toHaveClass("confirmed");
    items[0].decisionSummary.notice!.confirmedAt = null;
    items[0].decisionSummary.notice!.declinedAt = "2026-11-12";
    fireEvent(window, new Event("focus"));
    expect(
      await screen.findByRole("button", {
        name: "Não irei — revisar vaga: Maria Teste",
      }),
    ).toHaveClass("declined");
    expect(items[0].status).toBe("APPROVED");
    expect(
      mocks.api.mock.calls.some(([path]) =>
        String(path).includes("decision-notice"),
      ),
    ).toBe(false);
  });
  it("explica convite indisponível e permite abrir detalhes sem buscar avisos por linha", async () => {
    items[0].status = "APPROVED";
    items[0].decisionSummary = { ready: false, notice: null };
    show();
    await ready();
    const unavailable = screen.getByRole("button", {
      name: "Convite indisponível: Maria Teste",
    });
    expect(unavailable).not.toBeDisabled();
    expect(
      screen.getByRole("button", {
        name: "Enviar convite por WhatsApp para Maria Teste",
      }),
    ).toBeDisabled();
    fireEvent.click(unavailable);
    expect(await screen.findByText("Convite registration")).toBeVisible();
  });
  it("permite confirmar importadas pendentes sem ampliar permissões de gestão", async () => {
    items[0].origin = "IMPORT";
    items[0].status = "APPROVED";
    items[0].importData = { pending: ["Aceitar os termos atuais."] };
    show();
    await ready();
    expect(
      screen.getByRole("option", { name: "Confirmada" }),
    ).not.toBeDisabled();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Decisão de Maria Teste" }),
      { target: { value: "CONFIRMED" } },
    );
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/organizations/org/registrations/registration/status",
        expect.objectContaining({
          method: "PATCH",
          body: expect.objectContaining({ status: "CONFIRMED" }),
        }),
      ),
    );
    expect(items[0].importData.pending).toEqual(["Aceitar os termos atuais."]);
    expect(await screen.findByText("Vaga confirmada.")).toBeVisible();
    cleanup();
    mocks.role = "SECRETARY";
    mocks.eventsEnabled = false;
    show();
    await ready();
    expect(
      screen.getByRole("combobox", { name: "Decisão de Maria Teste" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("combobox", { name: "Departamento de Maria Teste" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Abrir ficha de Maria Teste" }),
    ).not.toBeDisabled();
  });
  it("mostra pendências pelo ícone antes do nome, inclusive de vaga confirmada, sem empilhar a ficha", async () => {
    mobileViewport = true;
    items[0].origin = "IMPORT";
    items[0].status = "CONFIRMED";
    items[0].importData = { pending: ["Texto histórico desatualizado"] };
    items[0].pendingInformation = [
      "Adicionar foto do participante.",
      "Autorização do responsável pendente: obrigatória antes do evento.",
    ];
    show();
    await ready();
    expect(
      screen.queryByText("Complementação pendente"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Conferir complementação"),
    ).not.toBeInTheDocument();
    const icon = screen.getByRole("button", {
      name: "Ver pendências de Maria Teste",
    });
    icon.focus();
    await userEvent.keyboard("{Enter}");
    const dialog = screen.getByRole("dialog", {
      name: "Informações pendentes",
    });
    expect(dialog).toHaveTextContent("A vaga está confirmada");
    expect(
      within(dialog).getByText("Adicionar foto do participante."),
    ).toBeVisible();
    expect(
      within(dialog).getByText(/Autorização do responsável pendente:/),
    ).toBeVisible();
    expect(
      screen.queryByText("Texto histórico desatualizado"),
    ).not.toBeInTheDocument();
    items[0].pendingInformation = ["Informações atualizadas após revisão."];
    fireEvent(window, new Event("focus"));
    expect(
      await within(dialog).findByText("Informações atualizadas após revisão."),
    ).toBeVisible();
    expect(
      within(dialog).queryByText("Adicionar foto do participante."),
    ).not.toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Abrir ficha" }),
    );
    expect(
      screen.queryByRole("dialog", { name: "Informações pendentes" }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByText("Ficha original registration")).toBeVisible();
  });
  it("não mostra alerta quando a API informa que as pendências foram resolvidas", async () => {
    items[0].origin = "IMPORT";
    items[0].importData = { pending: ["Pendência histórica já resolvida"] };
    items[0].pendingInformation = [];
    show();
    await ready();
    expect(
      screen.queryByRole("button", { name: "Ver pendências de Maria Teste" }),
    ).not.toBeInTheDocument();
  });
  it("mantém a renovação explícita pelo indicador do convite expirado", async () => {
    items[0].origin = "IMPORT";
    items[0].status = "APPROVED";
    items[0].importData = { pending: ["Informar contato de emergência."] };
    items[0].decisionSummary = {
      ready: true,
      notice: {
        id: "notice",
        kind: "ACEITE",
        emailStatus: "PENDENTE",
        emailSentAt: null,
        whatsappSentAt: null,
        confirmedAt: null,
        expiresAt: "2020-01-01",
        active: true,
        expired: true,
      },
    };
    show();
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Link expirado: Maria Teste" }),
    );
    expect(await screen.findByText("Convite registration")).toBeVisible();
    expect(
      mocks.api.mock.calls.some(([, options]) => options?.method === "POST"),
    ).toBe(false);
  });
});

function configureCampers() {
  const campaign = {
    ...events[0].campaigns[0],
    id: "camper-campaign",
    kind: "CAMPER" as const,
    _count: { registrations: 7 },
  };
  events[0].campaigns.push(campaign);
  camperTeams = [
    {
      id: "camper-team",
      campaignId: campaign.id,
      kind: "CAMPER",
      eventId: "event",
      name: "EQUIPE AZUL",
      capacity: 12,
      occupied: 3,
      available: 9,
    },
  ];
  return campaign;
}

describe("Campanhas e equipes independentes", () => {
  it("mostra dois cards por evento com contagens próprias e mantém campanha na listagem", async () => {
    const campaign = configureCampers();
    items[0].campaign = { ...items[0].campaign, ...campaign };
    show("/organizacao/org/inscricoes");
    expect(
      await screen.findByRole("button", {
        name: /Servos — 3º Acampamento FAC — 25 inscrições/,
      }),
    ).toBeVisible();
    const campers = screen.getByRole("button", {
      name: /Campistas — 3º Acampamento FAC — 7 inscrições/,
    });
    expect(queries()).toHaveLength(0);
    fireEvent.click(campers);
    await ready();
    const params = new URLSearchParams(
      String(queries().at(-1)![0]).split("?")[1],
    );
    expect(params.get("eventId")).toBe("event");
    expect(params.get("campaignId")).toBe("camper-campaign");
    expect(screen.getByTestId("location")).toHaveTextContent(
      "campaign=camper-campaign",
    );
    const team = await screen.findByRole("combobox", {
      name: "Equipe de Maria Teste",
    });
    expect(
      within(team).getByRole("option", { name: /EQUIPE AZUL/ }),
    ).toBeVisible();
    expect(
      within(team).queryByRole("option", { name: /SECRETARIA/ }),
    ).not.toBeInTheDocument();
  });

  it("link antigo somente com evento pede campanha e não consulta inscrições misturadas", async () => {
    configureCampers();
    show("/organizacao/org/inscricoes?evento=event");
    expect(
      await screen.findByRole("button", { name: /Campistas —/ }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: /Servos —/ })).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(queries()).toHaveLength(0);
  });

  it("permite preparar campanha ausente sem inventar inscrições ou bloquear as existentes", async () => {
    events[0].campaigns[0].paused = true;
    events[0].campaigns[0].forms = [];
    show("/organizacao/org/inscricoes");
    expect(
      await screen.findByRole("link", { name: /Preparar campistas/ }),
    ).toHaveAttribute("href", "/organizacao/org/eventos/event/ficha-campistas");
    fireEvent.click(screen.getByRole("button", { name: /Servos —/ }));
    await ready();
    expect(
      screen.getByRole("combobox", { name: "Departamento de Maria Teste" }),
    ).toBeVisible();
  });

  it("descobre a campanha verdadeira da ficha mesmo com evento e campanha incorretos na URL", async () => {
    const campaign = configureCampers();
    items = [];
    total = 0;
    const original = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation((path: string, options) =>
      path.endsWith("/registrations/elsewhere")
        ? Promise.resolve({
            ...candidate,
            id: "elsewhere",
            campaign: { ...candidate.campaign, ...campaign, event: events[0] },
          })
        : original(path, options),
    );
    show(
      "/organizacao/org/inscricoes?evento=evento-errado&campaign=campaign&team=team&inscricao=elsewhere",
    );
    expect(await screen.findByText("Ficha original elsewhere")).toBeVisible();
    await waitFor(() => {
      const location = new URLSearchParams(
        screen.getByTestId("location").textContent ?? "",
      );
      expect(location.get("evento")).toBe("event");
      expect(location.get("campaign")).toBe("camper-campaign");
      expect(location.has("team")).toBe(false);
    });
    expect(
      queries().every(
        ([path]) =>
          new URLSearchParams(String(path).split("?")[1]).get("campaignId") ===
          "camper-campaign",
      ),
    ).toBe(true);
  });

  it("mantém grupos de campistas separados no filtro e não oferece espiritualidade ou campanha Todas", async () => {
    const campaign = configureCampers();
    items[0].campaign = { ...items[0].campaign, ...campaign };
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=camper-campaign&spirituality=SIM",
    );
    await ready();
    expect(
      await screen.findByRole("combobox", { name: "Equipe" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("combobox", { name: "Campanha" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "Espiritualidade" }),
    ).not.toBeInTheDocument();
    const teamFilter = screen.getByRole("combobox", {
      name: "Equipe",
    });
    expect(
      within(teamFilter)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Todos", "Sem equipe", "EQUIPE AZUL"]);
    await waitFor(() =>
      expect(screen.getByTestId("location")).not.toHaveTextContent(
        "spirituality=",
      ),
    );
    expect(
      queries().every(
        ([path]) =>
          !new URLSearchParams(String(path).split("?")[1]).has("spirituality"),
      ),
    ).toBe(true);
  });

  it("confirma campista sem equipe e permite remover a equipe após confirmar", async () => {
    const campaign = configureCampers();
    items[0].campaign = { ...items[0].campaign, ...campaign };
    items[0].status = "APPROVED";
    show("/organizacao/org/inscricoes?evento=event&campaign=camper-campaign");
    const decision = await ready();
    fireEvent.change(decision, { target: { value: "CONFIRMED" } });
    await waitFor(() => expect(decision).toHaveValue("CONFIRMED"));
    const team = screen.getByRole("combobox", {
      name: "Equipe de Maria Teste",
    });
    expect(
      within(team).getByRole("option", { name: "Sem equipe" }),
    ).not.toBeDisabled();
    fireEvent.change(team, { target: { value: "camper-team" } });
    await waitFor(() => expect(team).toHaveValue("camper-team"));
    fireEvent.change(team, { target: { value: "" } });
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/organizations/org/registrations/registration/team",
        { method: "PUT", body: { teamId: null } },
      ),
    );
  });

  it("descarta resposta tardia de departamentos ao trocar para campistas", async () => {
    const campaign = configureCampers();
    const original = mocks.api.getMockImplementation()!;
    let resolvePrevious!: (value: Team[]) => void;
    mocks.api.mockImplementation((path: string, options) =>
      path === "/organizations/org/campaigns/campaign/teams"
        ? new Promise<Team[]>((resolve) => {
            resolvePrevious = resolve;
          })
        : original(path, options),
    );
    show();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Voltar aos eventos" }));
    items[0].campaign = { ...items[0].campaign, ...campaign };
    fireEvent.click(await screen.findByRole("button", { name: /Campistas —/ }));
    await ready();
    const team = screen.getByRole("combobox", {
      name: "Equipe de Maria Teste",
    });
    await waitFor(() =>
      expect(
        within(team).getByRole("option", { name: /EQUIPE AZUL/ }),
      ).toBeVisible(),
    );
    await act(async () => resolvePrevious(events[0].teams));
    expect(
      within(team).queryByRole("option", { name: /SECRETARIA/ }),
    ).not.toBeInTheDocument();
  });
});

it("cria o departamento pelo modal e atualiza a lista ao fechar", async () => {
  const path = "/organizations/org/campaigns/campaign/teams";
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (url, options) => {
    if (url === path && options?.method === "POST") {
      events[0].teams.push({
        id: "acolhida",
        eventId: "event",
        name: "ACOLHIDA",
        capacity: 12,
        occupied: 0,
        available: 12,
      });
      return;
    }
    return original(url, options);
  });
  show(
    "/organizacao/org/inscricoes?evento=event&campaign=campaign&aba=departamentos",
  );
  expect(
    screen.queryByRole("textbox", { name: /Nome do departamento/ }),
  ).toBeNull();
  const user = userEvent.setup();
  const trigger = await screen.findByRole("button", {
    name: "Novo departamento",
  });
  await waitFor(() => expect(trigger).toBeEnabled());
  await user.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Novo departamento" });
  await user.type(
    within(dialog).getByRole("textbox", { name: /Nome do departamento/ }),
    "ACOLHIDA",
  );
  await user.type(
    within(dialog).getByRole("spinbutton", { name: /Vagas/ }),
    "12",
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Criar departamento" }),
  );
  expect(mocks.api).toHaveBeenCalledWith(path, {
    method: "POST",
    body: { name: "ACOLHIDA", capacity: 12 },
  });
  expect(await screen.findByText("ACOLHIDA")).toBeVisible();
  expect(dialog).not.toBeInTheDocument();
  expect(trigger).toBeEnabled();
});

it("protege o nome de equipe não salvo antes de voltar aos cards", async () => {
  const campaign = configureCampers();
  items[0].campaign = { ...items[0].campaign, ...campaign };
  show(
    "/organizacao/org/inscricoes?evento=event&campaign=camper-campaign&aba=departamentos",
  );
  await userEvent.click(
    await screen.findByRole("button", { name: "Nova equipe" }),
  );
  const dialog = screen.getByRole("dialog", { name: "Nova equipe" });
  const name = within(dialog).getByRole("textbox", { name: /Nome da equipe/ });
  fireEvent.change(name, { target: { value: "EQUIPE NOVA" } });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  try {
    fireEvent.click(screen.getByRole("button", { name: "Voltar aos eventos" }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith("Descartar alterações não salvas?"),
    );
    expect(name).toHaveValue("EQUIPE NOVA");
    expect(screen.getByTestId("location")).toHaveTextContent(
      "campaign=camper-campaign",
    );
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Voltar aos eventos" }));
    expect(
      await screen.findByRole("button", { name: /Campistas —/ }),
    ).toBeVisible();
  } finally {
    confirm.mockRestore();
  }
});

it("mantém o botão acionador e a listagem montados enquanto resolve o contexto da ficha", async () => {
  const original = mocks.api.getMockImplementation()!;
  let resolveDetail!: (value: Registration) => void;
  mocks.api.mockImplementation((path: string, options) =>
    path.endsWith("/registrations/registration")
      ? new Promise<Registration>((resolve) => {
          resolveDetail = resolve;
        })
      : original(path, options),
  );
  show();
  await ready();
  const trigger = screen.getByRole("button", {
    name: "Abrir ficha de Maria Teste",
  });
  fireEvent.click(trigger);
  expect(await screen.findByText("Ficha original registration")).toBeVisible();
  expect(trigger.isConnected).toBe(true);
  expect(screen.getByRole("table")).toBeVisible();
  await act(async () => resolveDetail(structuredClone(items[0])));
  expect(trigger.isConnected).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Fechar modal" }));
  expect(
    screen.getByRole("button", { name: "Abrir ficha de Maria Teste" }),
  ).toBe(trigger);
});

it("reconsulta a ficha aberta, a listagem e as vagas ao voltar à janela", async () => {
  const visible = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("visible");
  try {
    items[0].status = "APPROVED";
    items[0].team = events[0].teams[0];
    show();
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Abrir ficha de Maria Teste" }),
    );
    expect(
      await screen.findByText("Ficha original registration"),
    ).toBeVisible();
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/organizations/org/registrations/registration",
        expect.anything(),
      ),
    );

    mocks.api.mockClear();
    items[0].status = "CONFIRMED";
    events[0].teams[0].available = 2;
    fireEvent(window, new Event("focus"));
    await waitFor(() => {
      expect(
        mocks.api.mock.calls.some(([path]) => path.includes("/registrations?")),
      ).toBe(true);
      expect(mocks.api).toHaveBeenCalledWith(
        "/organizations/org/registrations/registration",
        expect.anything(),
      );
      expect(mocks.api).toHaveBeenCalledWith(
        "/organizations/org/campaigns/campaign/teams",
        expect.anything(),
      );
      expect(
        screen.getByRole("combobox", { name: "Decisão de Maria Teste" }),
      ).toHaveValue("CONFIRMED");
      expect(
        screen.getByRole("combobox", { name: "Departamento de Maria Teste" }),
      ).toHaveDisplayValue("SECRETARIA · 2 vagas");
    });
  } finally {
    visible.mockRestore();
  }
});

describe("Atalhos de coordenação no contexto da campanha", () => {
  function enableCoordinationOptions() {
    mocks.scopedAccessEnabled = true;
    const original = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation((path: string, options) => {
      if (path.includes("/coordination-options?"))
        return Promise.resolve({
          ready: true,
          canManage: true,
          canConfigureAngelsDepartment: true,
          angelsDepartmentId: "angels",
          accessSettingsRevision: 0,
          departments: [{ id: "angels", name: "ANJOS" }],
          candidatesPage: { items: [], total: 0, page: 1, pageSize: 20 },
          grants: [],
        });
      return original(path, options);
    });
  }

  it("abre a coordenação geral do evento selecionado sem mudar a tabela ou consultar antes da abertura", async () => {
    enableCoordinationOptions();
    show();
    await ready();
    const columns = screen.getAllByRole("columnheader");
    expect(
      mocks.api.mock.calls.some(([path]) =>
        path.includes("coordination-options"),
      ),
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Coordenação geral" }));
    expect(
      await screen.findByRole("dialog", {
        name: "Coordenação geral do evento",
      }),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        mocks.api.mock.calls.some(
          ([path]) =>
            path.startsWith(
              "/organizations/org/events/event/coordination-options?",
            ) && path.includes("role=GENERAL_COORDINATOR"),
        ),
      ).toBe(true),
    );
    expect(screen.getAllByRole("columnheader")).toEqual(columns);
  });

  it("mantém as opções ocultas sem a funcionalidade habilitada ou para coordenação de departamento", async () => {
    show();
    await ready();
    expect(
      screen.queryByRole("button", { name: "Coordenação geral" }),
    ).not.toBeInTheDocument();
    cleanup();
    mocks.scopedAccessEnabled = true;
    mocks.authorization = {
      roleLabel: "Coordenação de departamento",
      scopedRole: "DEPARTMENT_COORDINATOR",
      permissions: [],
      eventPermissions: { event: ["event.read", "registration.read"] },
      visibleEventIds: ["event"],
      departmentIds: ["team"],
      camperTeamIds: [],
      canManageAccess: false,
    };
    show();
    await ready();
    expect(
      screen.queryByRole("button", { name: "Coordenação geral" }),
    ).not.toBeInTheDocument();
    expect(
      mocks.api.mock.calls.some(([path]) =>
        path.includes("coordination-options"),
      ),
    ).toBe(false);
  });

  it("carrega coordenações de todas as equipes em lote e abre somente a equipe selecionada", async () => {
    enableCoordinationOptions();
    configureCampers();
    camperTeams.push({
      ...camperTeams[0],
      id: "green-team",
      name: "EQUIPE VERDE",
    });
    show(
      "/organizacao/org/inscricoes?evento=event&campaign=camper-campaign&aba=departamentos",
    );
    const blue = await screen.findByRole("button", {
      name: "Gerenciar coordenadores da equipe EQUIPE AZUL",
    });
    expect(
      screen.getByRole("button", {
        name: "Gerenciar coordenadores da equipe EQUIPE VERDE",
      }),
    ).toBeVisible();
    const initial = mocks.api.mock.calls.filter(([path]) =>
      path.includes("coordination-options"),
    );
    expect(initial).toHaveLength(1);
    expect(initial[0][0]).toContain("role=TEAM_COORDINATOR");
    expect(initial[0][0]).not.toContain("camperTeamId=");
    fireEvent.click(blue);
    expect(
      await screen.findByRole("dialog", {
        name: "Coordenadores — EQUIPE AZUL",
      }),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        mocks.api.mock.calls.some(([path]) =>
          path.includes("camperTeamId=camper-team"),
        ),
      ).toBe(true),
    );
  });
});
