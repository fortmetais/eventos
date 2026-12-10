import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { RegistrationAccountInvite } from "./RegistrationAccountInvite";

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  useAuth: vi.fn(),
  signInWithPassword: vi.fn(),
  logout: vi.fn(),
}));
vi.mock("../lib/api", () => ({ api: mocks.api }));
vi.mock("../lib/auth", () => ({ useAuth: mocks.useAuth }));

const id = "10000000-0000-4000-8000-000000000001";
const path = "/cadastro/inscricao/" + id;
const token = "a".repeat(43);
const key = "fac:registration-account-invite:" + id;
const candidate = { email: "pessoa@example.test", name: "Pessoa do teste" };
const password = "senha-de-teste-com-12";
const publicPath = "/public/registration-account-invitations/" + id;

function authState(email?: string) {
  mocks.useAuth.mockReturnValue({
    client: { auth: { signInWithPassword: mocks.signInWithPassword } },
    session: email ? { user: { id: "user", email } } : null,
    access: email ? {} : null,
    loading: false,
    logout: mocks.logout,
  });
}

function CurrentLocation() {
  const location = useLocation();
  return (
    <output aria-label="Endereço atual">
      {location.pathname + location.hash}
    </output>
  );
}

function View({
  initialPath = path + "#token=" + token,
}: {
  initialPath?: string;
}) {
  return (
    <MemoryRouter initialEntries={[initialPath]}>
      <CurrentLocation />
      <Routes>
        <Route
          path="/cadastro/inscricao/:invitationId"
          element={<RegistrationAccountInvite />}
        />
        <Route path="/meu-perfil" element={<h1>Minha área</h1>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  authState();
  mocks.api.mockResolvedValue(candidate);
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  mocks.logout.mockResolvedValue(undefined);
});

afterEach(cleanup);

describe("Convite para vincular a ficha à conta", () => {
  it("remove a credencial do endereço e mantém a retomada só na mesma aba", async () => {
    render(<View />);
    expect(await screen.findByText(candidate.name)).toBeVisible();
    expect(screen.getByLabelText("Endereço atual")).toHaveTextContent(path);
    expect(screen.getByLabelText("Endereço atual")).not.toHaveTextContent(
      token,
    );
    expect(sessionStorage.getItem(key)).toBe(token);
    expect(JSON.stringify(localStorage)).not.toContain(token);
    expect(mocks.api).toHaveBeenCalledWith(publicPath + "/read", {
      method: "POST",
      body: { token },
      signal: expect.any(AbortSignal),
    });
    expect(
      screen.getByRole("link", { name: "Já tenho conta" }),
    ).toHaveAttribute("href", "/entrar?next=" + encodeURIComponent(path));
    cleanup();
    render(<View initialPath={path} />);
    expect(await screen.findByText(candidate.name)).toBeVisible();
  });

  it("rejeita um link incompleto ou malformado sem solicitar dados", async () => {
    render(<View initialPath={path + "#token=curto"} />);
    expect(
      await screen.findByText(/Abra o link pessoal completo/),
    ).toBeVisible();
    expect(mocks.api).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Endereço atual")).not.toHaveTextContent(
      "curto",
    );
  });

  it("preenche os dados para conferência quando o convite pessoal os autoriza", async () => {
    mocks.api.mockResolvedValue({
      ...candidate,
      profile: { phone: "5511998765432", birthDate: "2001-09-08" },
    });
    render(<View />);
    expect(
      await screen.findByRole("heading", {
        name: "Confira os dados da sua inscrição",
      }),
    ).toBeVisible();
    const name = screen.getByLabelText("Nome completo");
    const phone = screen.getByLabelText("Telefone da inscrição");
    const birth = screen.getByLabelText("Data de nascimento");
    expect(name).toHaveValue(candidate.name);
    expect(screen.getByLabelText("E-mail da inscrição")).toHaveValue(
      candidate.email,
    );
    expect(phone).toHaveValue("(11) 99876-5432");
    expect(birth).toHaveValue("08/09/2001");
    for (const input of [name, phone, birth])
      expect(input).toHaveAttribute("readonly");
  });

  it("mostra indisponibilidade sem dados ou ações quando o link expira", async () => {
    mocks.api.mockRejectedValue({ status: 410, message: "PROVIDER RAW" });
    render(<View />);
    expect(await screen.findByText(/Este link expirou/)).toBeVisible();
    expect(screen.queryByText("PROVIDER RAW")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Criar senha/)).not.toBeInTheDocument();
  });

  it("cria a conta associada ao convite e entra com a senha escolhida", async () => {
    mocks.api
      .mockResolvedValueOnce(candidate)
      .mockResolvedValueOnce({ email: candidate.email, linked: true });
    const view = render(<View />);
    fireEvent.change(await screen.findByLabelText(/^Criar senha/), {
      target: { value: password },
    });
    fireEvent.change(screen.getByLabelText(/^Confirmar senha/), {
      target: { value: password },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Criar conta e vincular inscrição" }),
    );
    await waitFor(() =>
      expect(mocks.signInWithPassword).toHaveBeenCalledWith({
        email: candidate.email,
        password,
      }),
    );
    expect(mocks.api).toHaveBeenLastCalledWith(publicPath + "/signup", {
      method: "POST",
      body: { token, password },
    });
    expect(sessionStorage.getItem(key)).toBeNull();
    authState(candidate.email);
    view.rerender(<View />);
    expect(
      await screen.findByRole("heading", { name: "Minha área" }),
    ).toBeVisible();
  });

  it("vincula uma conta existente compatível somente após o clique", async () => {
    authState(candidate.email.toUpperCase());
    mocks.api
      .mockResolvedValueOnce(candidate)
      .mockResolvedValueOnce({ linked: true });
    render(<View />);
    const accept = await screen.findByRole("button", {
      name: "Vincular à minha conta",
    });
    expect(mocks.api).toHaveBeenCalledTimes(1);
    fireEvent.click(accept);
    expect(
      await screen.findByRole("heading", { name: "Minha área" }),
    ).toBeVisible();
    expect(mocks.api).toHaveBeenLastCalledWith(
      "/me/registration-account-invitations/" + id + "/accept",
      {
        method: "POST",
        body: { token },
      },
    );
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it("orienta a trocar de conta quando a sessão tem outro e-mail", async () => {
    authState("outra-conta@example.test");
    render(<View />);
    const logout = await screen.findByRole("button", {
      name: "Sair para trocar de conta",
    });
    expect(
      screen.queryByRole("button", { name: "Vincular à minha conta" }),
    ).not.toBeInTheDocument();
    fireEvent.click(logout);
    expect(mocks.logout).toHaveBeenCalledTimes(1);
    expect(mocks.api).toHaveBeenCalledTimes(1);
  });
});
