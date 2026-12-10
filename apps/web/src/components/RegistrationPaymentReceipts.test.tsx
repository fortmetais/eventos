import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { ApiError } from "../lib/api";
import { RegistrationPaymentReceipts } from "./RegistrationPaymentReceipts";

const mocks = vi.hoisted(() => ({ api: vi.fn(), apiBlob: vi.fn() }));
vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  ...mocks,
}));

const path = "/organizations/org/registrations/registration/payment-receipts";
const receipt = {
  id: "file",
  name: "pagamento.pdf",
  contentType: "application/pdf",
  size: 2048,
  createdAt: "2026-11-12T14:00:00Z",
  authorName: "Ana Organizadora",
};

function receipts(open = true) {
  return (
    <RegistrationPaymentReceipts
      organizationId="org"
      registrationId="registration"
      open={open}
    />
  );
}

function selectFile(file: File) {
  fireEvent.change(screen.getByLabelText("Arquivo do comprovante"), {
    target: { files: [file] },
  });
}

beforeEach(() => {
  mocks.api.mockReset();
  mocks.apiBlob.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Comprovantes de pagamento na ficha", () => {
  it("consulta metadados quando a seção é aberta e baixa sob demanda", async () => {
    mocks.api.mockResolvedValue({ items: [receipt] });
    const { rerender } = render(receipts(false));
    expect(mocks.api).not.toHaveBeenCalled();
    rerender(receipts());
    expect(await screen.findByText(receipt.name)).toBeVisible();
    expect(screen.getByText(/2 KB · Ana Organizadora/)).toBeVisible();
    expect(mocks.api).toHaveBeenCalledWith(path, expect.anything());
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(mocks.apiBlob).not.toHaveBeenCalled();

    const blob = new Blob(["comprovante"], { type: receipt.contentType });
    mocks.apiBlob.mockResolvedValue(blob);
    const createObjectURL = vi.fn(() => "blob:receipt");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal(
      "URL",
      Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }),
    );
    const saved = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved(this.href, this.download);
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Baixar pagamento.pdf" }),
    );
    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith("blob:receipt", receipt.name),
    );
    expect(mocks.apiBlob).toHaveBeenCalledWith(
      `${path}/file/download`,
      expect.anything(),
    );
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("valida tipo e limite exato antes de enviar e reutiliza o identificador ao tentar novamente", async () => {
    mocks.api
      .mockResolvedValueOnce({ items: [] })
      .mockRejectedValueOnce(new Error("Falha de rede"))
      .mockResolvedValueOnce(receipt);
    render(receipts());
    await screen.findByText("Nenhum comprovante anexado.");
    const attach = screen.getByRole("button", { name: "Anexar comprovante" });
    selectFile(new File(["arquivo"], "pagamento.webp", { type: "image/webp" }));
    expect(
      screen.getByText("Selecione um arquivo PDF, JPG ou PNG."),
    ).toBeVisible();
    expect(attach).toBeDisabled();
    const maxBytes = 10 * 1024 * 1024;
    const file = new File(["comprovante"], receipt.name, {
      type: receipt.contentType,
    });
    Object.defineProperty(file, "size", {
      configurable: true,
      value: maxBytes + 1,
    });
    selectFile(file);
    expect(screen.getByText("O comprovante deve ter até 10 MB.")).toBeVisible();
    expect(attach).toBeDisabled();
    expect(mocks.api).toHaveBeenCalledTimes(1);
    Object.defineProperty(file, "size", { value: maxBytes });
    selectFile(file);
    fireEvent.click(attach);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível anexar o comprovante.",
    );
    fireEvent.click(attach);
    expect(await screen.findByText("Comprovante anexado.")).toBeVisible();
    expect(screen.getByText(receipt.name)).toBeVisible();
    const first = mocks.api.mock.calls[1][1].body as FormData;
    const second = mocks.api.mock.calls[2][1].body as FormData;
    expect(first.get("file")).toMatchObject({ name: receipt.name });
    expect(first.get("requestId")).toMatch(/^[\da-f-]{36}$/);
    expect(second.get("requestId")).toBe(first.get("requestId"));
    expect(mocks.api.mock.calls[2][1].method).toBe("POST");
  });

  it("requer confirmação para remover e informa quando o arquivo aguarda limpeza", async () => {
    mocks.api
      .mockResolvedValueOnce({ items: [receipt] })
      .mockResolvedValueOnce({ removed: true, cleanupPending: true });
    render(receipts());
    const remove = await screen.findByRole("button", {
      name: "Remover pagamento.pdf",
    });
    fireEvent.click(remove);
    let dialog = screen.getByRole("dialog", { name: "Remover comprovante" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(mocks.api).toHaveBeenCalledTimes(1);
    fireEvent.click(remove);
    dialog = screen.getByRole("dialog", { name: "Remover comprovante" });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Remover comprovante" }),
    );
    expect(
      await screen.findByText(
        "Comprovante removido. A limpeza do arquivo está pendente.",
      ),
    ).toBeVisible();
    expect(screen.getByText("Nenhum comprovante anexado.")).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.api).toHaveBeenLastCalledWith(
      `${path}/file`,
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("retira nomes e botões quando a autorização do download é revogada", async () => {
    mocks.api.mockResolvedValue({ items: [receipt] });
    mocks.apiBlob.mockRejectedValue(new ApiError("Sem acesso.", 403));
    render(receipts());
    const download = await screen.findByRole("button", {
      name: "Baixar pagamento.pdf",
    });
    fireEvent.click(download);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Você não tem acesso aos comprovantes desta ficha.",
    );
    expect(screen.queryByText(receipt.name)).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Arquivo do comprovante"),
    ).not.toBeInTheDocument();
  });

  it("descarta metadados do contexto anterior ao trocar de ficha", async () => {
    mocks.api.mockResolvedValueOnce({ items: [receipt] });
    mocks.api.mockResolvedValueOnce({ items: [] });
    const { rerender } = render(receipts());
    expect(await screen.findByText(receipt.name)).toBeVisible();
    rerender(
      <RegistrationPaymentReceipts
        organizationId="org"
        registrationId="another"
        open
      />,
    );
    expect(screen.queryByText(receipt.name)).not.toBeInTheDocument();
    expect(
      await screen.findByText("Nenhum comprovante anexado."),
    ).toBeVisible();
    expect(mocks.api).toHaveBeenLastCalledWith(
      "/organizations/org/registrations/another/payment-receipts",
      expect.anything(),
    );
  });
});
