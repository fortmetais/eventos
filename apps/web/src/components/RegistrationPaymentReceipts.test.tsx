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

function receipts(open = true, onChanged?: () => void) {
  return (
    <RegistrationPaymentReceipts
      organizationId="org"
      registrationId="registration"
      open={open}
      onChanged={onChanged}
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
  it("abre prévia sob demanda e só baixa pela ação explícita na prévia", async () => {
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
      screen.getByRole("button", { name: "Visualizar pagamento.pdf" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Prévia do comprovante",
    });
    await waitFor(() =>
      expect(
        within(dialog).getByTitle("Prévia de pagamento.pdf"),
      ).toHaveAttribute("src", "blob:receipt"),
    );
    expect(saved).not.toHaveBeenCalled();
    expect(mocks.apiBlob).toHaveBeenLastCalledWith(
      `${path}/file/preview`,
      expect.anything(),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Baixar pagamento.pdf" }),
    );
    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith("blob:receipt", receipt.name),
    );
    expect(mocks.apiBlob).toHaveBeenCalledWith(
      `${path}/file/download`,
      expect.anything(),
    );
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Fechar prévia" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:receipt");
  });

  it("oferece prévia em outra aba no celular sem iniciar o leitor ou baixar automaticamente", async () => {
    mocks.api.mockResolvedValue({ items: [receipt] });
    mocks.apiBlob.mockResolvedValue(
      new Blob(["%PDF-1.4"], { type: "application/pdf" }),
    );
    const createObjectURL = vi.fn(() => "blob:mobile-pdf");
    vi.stubGlobal(
      "URL",
      Object.assign(class extends URL {}, {
        createObjectURL,
        revokeObjectURL: vi.fn(),
      }),
    );
    const saved = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    render(
      <RegistrationPaymentReceipts
        organizationId="org"
        registrationId="registration"
        open
        inlinePdf={false}
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Visualizar pagamento.pdf" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Prévia do comprovante",
    });
    expect(
      await within(dialog).findByRole("link", {
        name: "Abrir prévia em outra aba",
      }),
    ).toHaveAttribute("href", "blob:mobile-pdf");
    expect(
      within(dialog).queryByTitle("Prévia de pagamento.pdf"),
    ).not.toBeInTheDocument();
    expect(saved).not.toHaveBeenCalled();
    expect(mocks.apiBlob).toHaveBeenCalledTimes(1);
    expect(
      within(dialog).getByRole("button", { name: "Baixar pagamento.pdf" }),
    ).toBeEnabled();
  });

  it("não abre conteúdo HTML recebido no lugar do comprovante", async () => {
    mocks.api.mockResolvedValue({ items: [receipt] });
    mocks.apiBlob.mockResolvedValue(
      new Blob(["<script>conteudo</script>"], { type: "text/html" }),
    );
    render(receipts());
    fireEvent.click(
      await screen.findByRole("button", { name: "Visualizar pagamento.pdf" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Prévia do comprovante",
    });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Não foi possível abrir a prévia do comprovante.",
    );
    expect(
      within(dialog).queryByTitle("Prévia de pagamento.pdf"),
    ).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("link")).not.toBeInTheDocument();
  });

  it("valida tipo e limite exato antes de enviar e reutiliza o identificador ao tentar novamente", async () => {
    const onChanged = vi.fn();
    mocks.api
      .mockResolvedValueOnce({ items: [] })
      .mockRejectedValueOnce(new Error("Falha de rede"))
      .mockResolvedValueOnce(receipt);
    render(receipts(true, onChanged));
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
    expect(onChanged).not.toHaveBeenCalled();
    expect(
      screen.getByLabelText(`Descrição de ${receipt.name} (opcional)`),
    ).toBeDisabled();
    fireEvent.click(attach);
    expect(await screen.findByText("Comprovante anexado.")).toBeVisible();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(screen.getByText(receipt.name)).toBeVisible();
    const first = mocks.api.mock.calls[1][1].body as FormData;
    const second = mocks.api.mock.calls[2][1].body as FormData;
    expect(first.get("file")).toMatchObject({ name: receipt.name });
    expect(first.get("requestId")).toMatch(/^[\da-f-]{36}$/);
    expect(second.get("requestId")).toBe(first.get("requestId"));
    expect(mocks.api.mock.calls[2][1].method).toBe("POST");
  });

  it("requer confirmação para remover e informa quando o arquivo aguarda limpeza", async () => {
    const onChanged = vi.fn();
    mocks.api
      .mockResolvedValueOnce({ items: [receipt] })
      .mockResolvedValueOnce({ removed: true, cleanupPending: true });
    render(receipts(true, onChanged));
    const remove = await screen.findByRole("button", {
      name: "Remover pagamento.pdf",
    });
    fireEvent.click(remove);
    let dialog = screen.getByRole("dialog", { name: "Remover comprovante" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(mocks.api).toHaveBeenCalledTimes(1);
    expect(onChanged).not.toHaveBeenCalled();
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
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(mocks.api).toHaveBeenLastCalledWith(
      `${path}/file`,
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("retira nomes e botões quando a autorização da prévia é revogada", async () => {
    mocks.api.mockResolvedValue({ items: [receipt] });
    mocks.apiBlob.mockRejectedValue(new ApiError("Sem acesso.", 403));
    render(receipts());
    const download = await screen.findByRole("button", {
      name: "Visualizar pagamento.pdf",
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

  it("envia vários comprovantes com descrição individual e retoma apenas o arquivo que falhou sem trocar seu identificador", async () => {
    const onChanged = vi.fn();
    const second = {
      ...receipt,
      id: "second",
      name: "segunda-parcela.png",
      contentType: "image/png",
      description: "Segunda parcela",
    };
    mocks.api
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({ ...receipt, description: "Primeira parcela" })
      .mockRejectedValueOnce(new Error("Falha de rede"))
      .mockResolvedValueOnce(second);
    render(receipts(true, onChanged));
    await screen.findByText("Nenhum comprovante anexado.");
    fireEvent.change(screen.getByLabelText("Arquivo do comprovante"), {
      target: {
        files: [
          new File(["pdf"], receipt.name, { type: receipt.contentType }),
          new File(["png"], second.name, { type: second.contentType }),
        ],
      },
    });
    fireEvent.change(
      screen.getByLabelText(`Descrição de ${receipt.name} (opcional)`),
      { target: { value: "Primeira parcela" } },
    );
    fireEvent.change(
      screen.getByLabelText(`Descrição de ${second.name} (opcional)`),
      { target: { value: "Segunda parcela" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Anexar comprovantes" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível anexar o comprovante.",
    );
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByLabelText(`Descrição de ${receipt.name} (opcional)`),
    ).not.toBeInTheDocument();
    expect(
      screen.getByLabelText(`Descrição de ${second.name} (opcional)`),
    ).toHaveValue("Segunda parcela");
    fireEvent.click(screen.getByRole("button", { name: "Anexar comprovante" }));
    await screen.findByText("Comprovante anexado.");
    expect(onChanged).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Primeira parcela")).toBeVisible();
    expect(screen.getByText("Segunda parcela")).toBeVisible();
    const uploads = mocks.api.mock.calls
      .filter(([, options]) => options.method === "POST")
      .map(([, options]) => options.body as FormData);
    expect(uploads).toHaveLength(3);
    expect(uploads[0].get("description")).toBe("Primeira parcela");
    expect(uploads[1].get("description")).toBe("Segunda parcela");
    expect(uploads[1].get("requestId")).toBe(uploads[2].get("requestId"));
    expect(uploads[0].get("requestId")).not.toBe(uploads[1].get("requestId"));
    expect(
      screen.queryByRole("list", { name: "Arquivos selecionados" }),
    ).not.toBeInTheDocument();
  });

  it("exibe foto na prévia e revoga o blob ao trocar de ficha sem permitir remoção para coordenadores", async () => {
    const image = {
      ...receipt,
      name: "parcela.jpg",
      contentType: "image/jpeg",
    };
    mocks.api.mockResolvedValue({ items: [image] });
    mocks.apiBlob.mockResolvedValue(
      new Blob(["jpeg"], { type: image.contentType }),
    );
    const createObjectURL = vi.fn(() => "blob:image");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal(
      "URL",
      Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }),
    );
    const { rerender } = render(
      <RegistrationPaymentReceipts
        organizationId="org"
        registrationId="registration"
        open
        canRemove={false}
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: `Visualizar ${image.name}` }),
    );
    expect(
      await screen.findByRole("img", { name: `Comprovante ${image.name}` }),
    ).toHaveAttribute("src", "blob:image");
    expect(
      screen.queryByRole("button", { name: `Remover ${image.name}` }),
    ).not.toBeInTheDocument();
    rerender(
      <RegistrationPaymentReceipts
        organizationId="org"
        registrationId="another"
        open
        canRemove={false}
      />,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:image");
  });

  it("oculta anexação quando a permissão de envio é retirada", async () => {
    mocks.api.mockResolvedValue({ items: [] });
    const { rerender } = render(receipts());
    await screen.findByText("Nenhum comprovante anexado.");
    selectFile(new File(["pdf"], receipt.name, { type: receipt.contentType }));
    rerender(
      <RegistrationPaymentReceipts
        organizationId="org"
        registrationId="registration"
        open
        canUpload={false}
        canRemove={false}
      />,
    );
    expect(
      screen.queryByLabelText("Arquivo do comprovante"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "Arquivos selecionados" }),
    ).not.toBeInTheDocument();
  });

  it("notifica uma única atualização da ficha ao concluir o envio de vários arquivos", async () => {
    const onChanged = vi.fn();
    mocks.api
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce(receipt)
      .mockResolvedValueOnce({ ...receipt, id: "other", name: "outro.pdf" });
    render(receipts(true, onChanged));
    await screen.findByText("Nenhum comprovante anexado.");
    fireEvent.change(screen.getByLabelText("Arquivo do comprovante"), {
      target: {
        files: [
          new File(["pdf"], receipt.name, { type: receipt.contentType }),
          new File(["pdf"], "outro.pdf", { type: receipt.contentType }),
        ],
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Anexar comprovantes" }),
    );
    expect(await screen.findByText("Comprovantes anexados.")).toBeVisible();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("fecha a prévia e libera sua URL quando o download informa que a ficha saiu do escopo", async () => {
    mocks.api.mockResolvedValue({ items: [receipt] });
    mocks.apiBlob
      .mockResolvedValueOnce(new Blob(["pdf"], { type: receipt.contentType }))
      .mockRejectedValueOnce(new ApiError("Inscrição não encontrada.", 404));
    const createObjectURL = vi.fn(() => "blob:private-receipt");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal(
      "URL",
      Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }),
    );
    render(receipts());
    fireEvent.click(
      await screen.findByRole("button", { name: `Visualizar ${receipt.name}` }),
    );
    await waitFor(() =>
      expect(screen.getByTitle(`Prévia de ${receipt.name}`)).toHaveAttribute(
        "src",
        "blob:private-receipt",
      ),
    );
    fireEvent.click(
      screen.getByRole("button", { name: `Baixar ${receipt.name}` }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Você não tem acesso aos comprovantes desta ficha.",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:private-receipt");
    expect(screen.queryByText(receipt.name)).not.toBeInTheDocument();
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
