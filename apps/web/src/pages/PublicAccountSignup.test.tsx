import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ApiError } from "../lib/api";
import { PublicAccountSignup } from "./PublicAccountSignup";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("../lib/api", async (original) => ({
  ...(await original<typeof import("../lib/api")>()),
  api: mocks.api,
}));

const email = "candidato@example.test";

function showSignup() {
  render(
    <MemoryRouter>
      <PublicAccountSignup />
    </MemoryRouter>,
  );
}

function requestEmailLink() {
  showSignup();
  fireEvent.click(screen.getByText("Prefiro receber por e-mail"));
  fireEvent.change(screen.getByLabelText(/E-mail da inscrição/), {
    target: { value: email },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Enviar link por e-mail" }),
  );
}

beforeEach(() => {
  mocks.api.mockReset();
});
afterEach(cleanup);

describe("Cadastro público", () => {
  it("abre uma solicitação pelo WhatsApp sem emitir um convite pessoal", () => {
    showSignup();

    const whatsapp = new URL(
      screen
        .getByRole("link", { name: "Pedir convite pelo WhatsApp" })
        .getAttribute("href")!,
    );
    expect(whatsapp.origin + whatsapp.pathname).toBe("https://wa.me/");
    expect(whatsapp.searchParams.get("text")).toContain(
      "solicitar meu link pessoal",
    );
    expect(screen.getByLabelText(/E-mail da inscrição/)).not.toBeVisible();
    expect(mocks.api).not.toHaveBeenCalled();
  });

  it("envia apenas o e-mail e mostra instruções neutras", async () => {
    mocks.api.mockResolvedValue(null);
    requestEmailLink();

    expect(mocks.api).toHaveBeenCalledExactlyOnceWith(
      "/public/registration-account-signup/request",
      { method: "POST", body: { email } },
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Se o e-mail corresponder a uma inscrição disponível",
    );
    expect(screen.getByText(/caixa de entrada e o spam/)).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Já tenho conta" }),
    ).toHaveAttribute("href", "/entrar");
    fireEvent.click(
      screen.getByRole("button", { name: "Conferir e-mail informado" }),
    );
    expect(screen.getByLabelText(/E-mail da inscrição/)).toHaveValue(email);
  });

  it("orienta a aguardar ao atingir o limite de tentativas", async () => {
    mocks.api.mockRejectedValue(new ApiError("Limite interno", 429));
    requestEmailLink();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Muitas tentativas",
    );
    expect(screen.queryByText("Limite interno")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Enviar link por e-mail" }),
    ).toBeEnabled();
  });
});
