import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { defaultLayout } from "@fac/form-layout";
import { Registration } from "./Registration";
import { ApiError } from "../lib/api";
import {
  invitationDraftKey,
  type RegistrationInvitationEntry,
} from "../lib/useRegistrationInvitation";
import type { FormConfig } from "../lib/types";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("../lib/api", async () => ({
  ...(await vi.importActual<typeof import("../lib/api")>("../lib/api")),
  api: mocks.api,
}));
vi.mock("../lib/auth", () => ({
  useAuth: () => ({ session: null, registrationPrefillEnabled: true }),
}));

const personalToken = "a".repeat(43);
const invitationId = "invitation";
const openPath = `/public/registration-invitations/${invitationId}/open`;
let entry: RegistrationInvitationEntry;
let submitError: Error | null;
let completedTeam: { id: string; name: string };

function fixture(): RegistrationInvitationEntry {
  const config: FormConfig = {
    askCpf: false,
    askAddress: false,
    askShirt: false,
    questions: [],
    terms: "Termos atuais da inscrição",
    volunteer: {
      template: "VOLUNTEER_INTENTION_V1",
      description: "Descrição da ficha",
      requirements: "Regras para servir",
      training: "Preparação para servir",
    },
  };
  config.layout = defaultLayout(config, "VOLUNTEER");
  for (const step of config.layout.steps)
    for (const field of step.fields)
      field.hidden = ![
        "base:name",
        "base:birthDate",
        "base:phone",
        "base:email",
        "base:termsAccepted",
        "base:guardian",
      ].includes(field.key);
  const form = {
    id: "form",
    version: 2,
    config,
    publishedAt: "2026-12-01T12:00:00Z",
  };
  return {
    credential: {
      id: "invited-draft",
      token: "b".repeat(43),
      expiresAt: "2027-01-15T15:00:00Z",
    },
    invitation: {
      id: invitationId,
      name: "Maria do convite",
      phone: "44999999999",
      teamId: "department",
      team: { id: "department", name: "SECRETARIA" },
      status: "PENDING",
      expiresAt: "2027-01-15T15:00:00Z",
      revision: 1,
    },
    campaign: {
      id: "campaign",
      kind: "VOLUNTEER",
      opensAt: "2026-01-01",
      closesAt: "2026-02-01",
      paused: true,
      open: false,
      capacity: 30,
      allowWaitlist: false,
      form,
      event: {
        id: "event",
        organizationId: "org",
        name: "FAC do convite",
        description: "Evento",
        location: "Chácara",
        city: "Loanda",
        startsAt: "2027-02-05",
        endsAt: "2027-02-09",
        status: "PUBLISHED",
        type: { name: "FAC" },
        campaigns: [],
        teams: [],
        organization: {
          id: "org",
          name: "Paróquia do teste",
          city: "Loanda",
          state: "PR",
          kind: "PARISH",
          active: true,
        },
      },
    },
    draft: {
      id: "invited-draft",
      campaignId: "campaign",
      form,
      submitted: false,
      payload: {
        name: "Maria do convite",
        phone: "44999999999",
        birthDate: "1990-01-01",
        email: "maria@example.test",
      },
      health: {},
    },
  };
}

function LocationProbe() {
  const location = useLocation();
  return (
    <output aria-label="Caminho atual">
      {location.pathname}
      {location.search}
      {location.hash}
    </output>
  );
}

function view(
  path = `/completar-inscricao/${invitationId}#token=${personalToken}`,
) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <Routes>
        <Route
          path="/completar-inscricao/:invitationId"
          element={<Registration />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

async function review() {
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "Continuar inscrição" }),
  );
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  await screen.findByRole("heading", { name: "Está tudo certo?" });
  await user.click(
    screen.getByRole("checkbox", { name: /Li e aceito os termos/ }),
  );
  return user;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  entry = fixture();
  submitError = null;
  completedTeam = { id: "department", name: "SECRETARIA" };
  mocks.api
    .mockReset()
    .mockImplementation(
      async (
        path: string,
        options?: {
          method?: string;
          body?: { payload?: unknown; health?: unknown };
        },
      ) => {
        if (path === openPath) return entry;
        if (
          path === "/public/drafts/invited-draft" &&
          options?.method === "PUT"
        )
          return { saved: true };
        if (path === "/public/drafts/invited-draft/submit") {
          if (submitError) throw submitError;
          return {
            id: "registration",
            protocol: "INS-AVULSA-TESTE",
            status: "APPROVED",
            teamId: completedTeam.id,
            team: completedTeam,
            guardian: null,
          };
        }
        throw new Error(`Consulta inesperada: ${path}`);
      },
    );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Preenchimento pelo convite individual", () => {
  it("abre o convite sem consultar a campanha pública pausada e mantém o destino separado das respostas", async () => {
    localStorage.setItem(
      "fac:draft:campaign",
      JSON.stringify({ id: "public-draft", token: "public-token" }),
    );
    const user = userEvent.setup();
    view();
    expect(
      await screen.findByRole("heading", { name: "Complete sua inscrição." }),
    ).toBeVisible();
    expect(screen.getByText("SECRETARIA")).toBeVisible();
    expect(screen.getByText(/Você não precisa criar uma conta/)).toBeVisible();
    expect(mocks.api).toHaveBeenCalledWith(
      openPath,
      expect.objectContaining({
        method: "POST",
        body: { token: personalToken },
      }),
    );
    expect(
      mocks.api.mock.calls.some(([path]) =>
        path.startsWith("/public/campaigns/"),
      ),
    ).toBe(false);
    expect(
      screen.queryByRole("button", { name: "Começar inscrição" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Caminho atual")).toHaveTextContent(
      `/completar-inscricao/${invitationId}`,
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Caminho atual").textContent).not.toContain(
        "token",
      ),
    );
    expect(
      JSON.parse(sessionStorage.getItem(invitationDraftKey(invitationId))!),
    ).toEqual({ token: personalToken, credential: entry.credential });
    expect(JSON.parse(localStorage.getItem("fac:draft:campaign")!)).toEqual({
      id: "public-draft",
      token: "public-token",
    });
    await user.click(
      screen.getByRole("button", { name: "Continuar inscrição" }),
    );
    const name = screen.getByLabelText("Nome completo", { exact: false });
    expect(name).toHaveValue("Maria do convite");
    expect(
      screen.getByLabelText("Telefone / WhatsApp", { exact: false }),
    ).toHaveValue("(44) 99999-9999");
    await user.clear(name);
    await user.type(name, "Maria corrigida");
    expect(name).toHaveValue("Maria corrigida");
    expect(
      mocks.api.mock.calls.some(([path]) => path.endsWith("/prefill")),
    ).toBe(false);
  });

  it("retoma na mesma aba sem expor o token na URL ou usar o rascunho público", async () => {
    sessionStorage.setItem(
      invitationDraftKey(invitationId),
      JSON.stringify({ token: personalToken, credential: entry.credential }),
    );
    view(`/completar-inscricao/${invitationId}`);
    await screen.findByRole("button", { name: "Continuar inscrição" });
    expect(mocks.api).toHaveBeenCalledWith(
      openPath,
      expect.objectContaining({ body: { token: personalToken } }),
    );
    expect(mocks.api).not.toHaveBeenCalledWith(
      "/public/drafts/invited-draft",
      expect.anything(),
    );
  });

  it.each([
    `/completar-inscricao/${invitationId}`,
    `/completar-inscricao/${invitationId}?token=${personalToken}`,
    `/completar-inscricao/${invitationId}#token=invalido`,
  ])("recusa credencial ausente, na query ou malformada: %s", async (path) => {
    view(path);
    expect(
      await screen.findByText(/Abra o link pessoal completo/),
    ).toBeVisible();
    expect(mocks.api).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Começar inscrição" }),
    ).not.toBeInTheDocument();
  });

  it("mostra erro de link revogado e permite tentar novamente sem criar uma inscrição comum", async () => {
    mocks.api.mockRejectedValueOnce(
      new ApiError(
        "O convite expirou ou foi revogado.",
        410,
        undefined,
        "REGISTRATION_INVITATION_UNAVAILABLE",
      ),
    );
    const user = userEvent.setup();
    view();
    expect(
      await screen.findByText("O convite expirou ou foi revogado."),
    ).toBeVisible();
    expect(
      screen.queryByLabelText("Nome completo", { exact: false }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(
      await screen.findByRole("button", { name: "Continuar inscrição" }),
    ).toBeVisible();
  });

  it("conclui sem conta, apresenta a candidatura aceita e alocada e preserva o retorno após login", async () => {
    view();
    const user = await review();
    await user.click(
      screen.getByRole("button", { name: "Concluir inscrição" }),
    );
    expect(await screen.findByText("INS-AVULSA-TESTE")).toBeVisible();
    expect(screen.getByText("Aceita")).toBeVisible();
    expect(screen.getByText("SECRETARIA")).toBeVisible();
    expect(
      screen.getByText(
        /A confirmação final da vaga continua sob responsabilidade/,
      ),
    ).toBeVisible();
    expect(mocks.api).toHaveBeenCalledWith(
      "/public/drafts/invited-draft/submit",
      expect.objectContaining({
        method: "POST",
        draftToken: entry.credential.token,
      }),
    );
    const access = screen.getByRole("link", {
      name: /Criar meu perfil ou entrar/,
    });
    expect(access).toHaveAttribute(
      "href",
      `/entrar?email=maria%40example.test&next=${encodeURIComponent(`/completar-inscricao/${invitationId}`)}`,
    );
    expect(access.getAttribute("href")).not.toContain(personalToken);
    expect(
      mocks.api.mock.calls.some(
        ([path]) => path.includes("/me/") || path.includes("/email"),
      ),
    ).toBe(false);
  });

  it("preserva a ficha e permite nova tentativa quando o departamento lota antes do envio", async () => {
    submitError = new ApiError(
      "Não há vagas neste departamento. Suas respostas foram preservadas.",
      409,
      undefined,
      "DEPARTMENT_FULL",
    );
    view();
    const user = await review();
    await user.click(
      screen.getByRole("button", { name: "Concluir inscrição" }),
    );
    expect(
      await screen.findByText(/Não há vagas neste departamento/),
    ).toBeVisible();
    expect(screen.queryByText("INS-AVULSA-TESTE")).not.toBeInTheDocument();
    expect(screen.getByText("Maria do convite")).toBeVisible();
    expect(
      JSON.parse(sessionStorage.getItem(invitationDraftKey(invitationId))!)
        .credential,
    ).toEqual(entry.credential);
    submitError = null;
    await user.click(
      screen.getByRole("button", { name: "Concluir inscrição" }),
    );
    expect(await screen.findByText("INS-AVULSA-TESTE")).toBeVisible();
  });

  it("apresenta o destino efetivo retornado pelo servidor quando a organização troca a alocação durante o preenchimento", async () => {
    view();
    const user = await review();
    completedTeam = { id: "new-department", name: "COZINHA" };
    await user.click(
      screen.getByRole("button", { name: "Concluir inscrição" }),
    );
    await screen.findByText("INS-AVULSA-TESTE");
    expect(screen.getByText("COZINHA")).toBeVisible();
    expect(screen.queryByText("SECRETARIA")).not.toBeInTheDocument();
  });

  it("usa Equipe no convite de campistas e mantém a confirmação administrativa separada", async () => {
    entry.campaign.kind = "CAMPER";
    delete entry.draft.form.config.volunteer;
    entry.draft.form.config.camper = {
      template: "CAMPER_REGISTRATION_V1",
      description: "Descrição",
      requirements: "Regras",
      arrivalInstructions: "Chegada",
    };
    entry.draft.form.config.layout!.kind = "CAMPER";
    entry.invitation.team = { id: "camper-team", name: "Equipe Verde" };
    completedTeam = entry.invitation.team;
    view();
    expect(
      await screen.findByText(/Destino definido pela organização — Equipe:/),
    ).toBeVisible();
    expect(
      screen.queryByText(/Destino definido pela organização — Departamento:/),
    ).not.toBeInTheDocument();
    const user = await review();
    await user.click(
      screen.getByRole("button", { name: "Concluir inscrição" }),
    );
    await screen.findByText("INS-AVULSA-TESTE");
    expect(screen.getByText("Equipe Verde")).toBeVisible();
    expect(screen.getByText("Aprovada")).toBeVisible();
    expect(
      screen.getByText(
        /A confirmação final da vaga continua sob responsabilidade/,
      ),
    ).toBeVisible();
  });
});
