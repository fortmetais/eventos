import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { SupabaseClient } from "@supabase/supabase-js";
import { pendingInvitation } from "../lib/navigation";
import { Login } from "./Login";

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  useAuth: vi.fn(),
  signInWithPassword: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}));
vi.mock("../lib/auth", () => ({ useAuth: mocks.useAuth }));
vi.mock("../lib/api", () => ({ api: mocks.api }));
const invitationToken = "a".repeat(43);
const invitationPath = `/convite/${invitationToken}`;
const invitationLoginPath = `/entrar?next=${encodeURIComponent(invitationPath)}`;
const signupAction = "Criar conta e aceitar convite";

function showLogin(path = "/entrar") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Login />
    </MemoryRouter>,
  );
}

async function submit(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

function fillEmail(email = "Convidado@example.com") {
  fireEvent.change(screen.getByLabelText(/Seu e-mail/), {
    target: { value: email },
  });
}

function fillPassword(password = "SenhaSegura1234") {
  fireEvent.change(screen.getByLabelText(/^Senha/), {
    target: { value: password },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  sessionStorage.clear();
  localStorage.clear();
  mocks.useAuth.mockReturnValue({
    client: { auth: mocks } as unknown as SupabaseClient,
    loading: false,
    session: null,
    access: null,
    error: "",
  });
  mocks.api.mockResolvedValue({ email: "convidado@example.com" });
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  mocks.resetPasswordForEmail.mockResolvedValue({ error: null });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Entrar com e-mail e senha", () => {
  it("exibe senha como única opção de login e normaliza o e-mail", async () => {
    showLogin();
    fillEmail();
    fillPassword();
    expect(
      screen.queryByRole("button", {
        name: /receber acesso|entrar por e-mail/i,
      }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Código de acesso/)).not.toBeInTheDocument();
    await submit("Entrar");
    expect(mocks.signInWithPassword).toHaveBeenCalledWith({
      email: "convidado@example.com",
      password: "SenhaSegura1234",
    });
    expect(mocks.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("indica a recuperação para contas antigas sem disparar mensagens", async () => {
    mocks.signInWithPassword.mockResolvedValue({
      error: { code: "email_not_confirmed", message: "RAW PROVIDER ERROR" },
    });
    showLogin();
    fillEmail();
    fillPassword();
    await submit("Entrar");
    expect(screen.getByRole("alert")).toHaveTextContent(/Esqueci minha senha/);
    expect(screen.queryByText("RAW PROVIDER ERROR")).not.toBeInTheDocument();
    expect(mocks.resetPasswordForEmail).not.toHaveBeenCalled();
  });
});

describe("Cadastro por convite", () => {
  function fillSignup(password = "SenhaSegura1234", confirmation = password) {
    fireEvent.click(
      screen.getByRole("button", { name: "Criar conta com senha" }),
    );
    fillEmail();
    fireEvent.change(screen.getByLabelText(/^Criar senha/), {
      target: { value: password },
    });
    fireEvent.change(screen.getByLabelText(/^Confirmar senha/), {
      target: { value: confirmation },
    });
  }

  it.each([
    "",
    "/convite/invalido",
    "https://externo.invalid" + invitationPath,
  ])(
    "oculta o cadastro quando não há um caminho local de convite válido (%s)",
    (next) => {
      showLogin(`/entrar?next=${encodeURIComponent(next)}`);
      expect(
        screen.queryByRole("button", { name: "Criar conta com senha" }),
      ).not.toBeInTheDocument();
      expect(mocks.api).not.toHaveBeenCalled();
    },
  );

  it("envia o token do convite e entra com senha sem envio de e-mail", async () => {
    showLogin(invitationLoginPath);
    fillSignup();
    expect(mocks.api).not.toHaveBeenCalled();
    await submit(signupAction);
    expect(mocks.api).toHaveBeenCalledWith("/public/accounts", {
      method: "POST",
      body: {
        email: "convidado@example.com",
        password: "SenhaSegura1234",
        invitationToken,
      },
    });
    expect(mocks.api.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.signInWithPassword.mock.invocationCallOrder[0],
    );
    expect(mocks.signInWithPassword).toHaveBeenCalledWith({
      email: "convidado@example.com",
      password: "SenhaSegura1234",
    });
    expect(pendingInvitation()).toBe(invitationPath);
    expect(mocks.resetPasswordForEmail).not.toHaveBeenCalled();
    expect(JSON.stringify(localStorage)).not.toContain("SenhaSegura1234");
    expect(JSON.stringify(sessionStorage)).not.toContain("SenhaSegura1234");
  });

  it.each([
    ["curta", "curta", /pelo menos 12 caracteres/],
    ["SenhaSegura1234", "OutraSenha1234", /As senhas não coincidem/],
  ])(
    "valida a senha antes de enviar o cadastro (%s)",
    async (password, confirmation, message) => {
      showLogin(invitationLoginPath);
      fillSignup(password, confirmation);
      await act(async () => {
        fireEvent.submit(
          screen.getByRole("button", { name: signupAction }).closest("form")!,
        );
      });
      expect(screen.getByRole("alert")).toHaveTextContent(message);
      expect(mocks.api).not.toHaveBeenCalled();
      expect(mocks.signInWithPassword).not.toHaveBeenCalled();
    },
  );

  it("trata o limite de cadastro sem bloquear o login de quem já tem conta", async () => {
    mocks.api.mockRejectedValue({ status: 429 });
    showLogin(invitationLoginPath);
    fillSignup();
    await submit(signupAction);
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Muitas tentativas de cadastro/,
    );
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Já tenho conta" }));
    fillPassword();
    await submit("Entrar");
    expect(mocks.signInWithPassword).toHaveBeenCalledTimes(1);
    expect(mocks.api).toHaveBeenCalledTimes(1);
  });

  it.each([
    [409, /Esqueci minha senha/],
    [410, /O convite expirou, foi usado ou é inválido/],
    [403, /Use o e-mail que recebeu o convite/],
  ])(
    "explica o erro %s de cadastro sem mostrar a resposta bruta",
    async (status, message) => {
      mocks.api.mockRejectedValue({ status, message: "RAW PROVIDER ERROR" });
      showLogin(invitationLoginPath);
      fillSignup();
      await submit(signupAction);
      expect(screen.getByRole("alert")).toHaveTextContent(message);
      expect(screen.queryByText("RAW PROVIDER ERROR")).not.toBeInTheDocument();
      expect(mocks.signInWithPassword).not.toHaveBeenCalled();
    },
  );

  it("evita repetir o cadastro enquanto o primeiro envio está pendente", async () => {
    let finish!: (value: unknown) => void;
    mocks.api.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    showLogin(invitationLoginPath);
    fillSignup();
    const form = screen
      .getByRole("button", { name: signupAction })
      .closest("form")!;
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(mocks.api).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish({ email: "convidado@example.com" });
    });
    expect(mocks.signInWithPassword).toHaveBeenCalledTimes(1);
  });

  it("oferece login e recuperação sem revelar se a conta já existe", async () => {
    mocks.signInWithPassword.mockRejectedValue(new Error("NETWORK ERROR"));
    showLogin(invitationLoginPath);
    fillSignup();
    await submit(signupAction);
    expect(screen.getByRole("alert")).toHaveTextContent(/Esqueci minha senha/);
    expect(screen.queryByText(/Sua conta foi criada/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeVisible();
    expect(mocks.api).toHaveBeenCalledTimes(1);
  });
});

describe("Recuperação de senha", () => {
  function openRecovery() {
    fireEvent.click(
      screen.getByRole("button", { name: "Esqueci minha senha" }),
    );
  }

  it("limita a recuperação sem bloquear o login por senha", async () => {
    mocks.resetPasswordForEmail.mockResolvedValue({
      error: { status: 429, code: "over_email_send_rate_limit" },
    });
    showLogin();
    fillEmail();
    openRecovery();
    await submit("Enviar instruções");
    expect(screen.getByText(/atingiu o limite de envio/)).toBeInTheDocument();
    const pause = "Solicitar novamente em 60 s";
    expect(screen.getByRole("button", { name: pause })).toBeDisabled();
    cleanup();
    showLogin();
    openRecovery();
    expect(screen.getByRole("button", { name: pause })).toBeDisabled();
    expect(mocks.resetPasswordForEmail).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao login" }));
    fillEmail();
    fillPassword();
    await submit("Entrar");
    expect(mocks.signInWithPassword).toHaveBeenCalledTimes(1);
    openRecovery();
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(
      screen.getByRole("button", { name: "Enviar instruções" }),
    ).toBeEnabled();
  });

  it("descarta retorno externo ao solicitar a recuperação", async () => {
    showLogin("/entrar?next=https%3A%2F%2Fexterno.invalid");
    fillEmail();
    openRecovery();
    await submit("Enviar instruções");
    expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith(
      "convidado@example.com",
      { redirectTo: window.location.origin + "/nova-senha" },
    );
    expect(
      screen.getByText(/Se houver uma conta para este e-mail/),
    ).toBeVisible();
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  });

  it("mostra uma falha de recuperação comum sem bloquear nova tentativa", async () => {
    mocks.resetPasswordForEmail.mockRejectedValue(new Error("NETWORK ERROR"));
    showLogin();
    fillEmail();
    openRecovery();
    await submit("Enviar instruções");
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Não foi possível enviar a recuperação/,
    );
    expect(
      screen.getByRole("button", { name: "Enviar instruções" }),
    ).toBeEnabled();
  });
});
