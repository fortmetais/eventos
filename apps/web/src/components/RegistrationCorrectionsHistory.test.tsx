import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { RegistrationCorrectionsHistory } from "./RegistrationCorrectionsHistory";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  api: mocks.api,
}));

const entry = {
  id: "entry",
  registrationId: "registration",
  participantName: "Maria Participante",
  protocol: "INS-TESTE",
  actorName: "João Coordenador",
  createdAt: "2026-12-12T15:00:00Z",
  fields: ["Comprovante de pagamento"],
};

function history() {
  return (
    <RegistrationCorrectionsHistory
      organizationId="org"
      eventId="event"
      campaignId="campaign"
      filters={{ q: "", from: "", to: "", registrationId: "" }}
      onFilter={vi.fn()}
      onOpenRegistration={vi.fn()}
    />
  );
}

beforeEach(() => mocks.api.mockReset());
afterEach(cleanup);

describe("Histórico documental das fichas", () => {
  it("preserva todos os filtros quando os três campos mudam no mesmo lote", async () => {
    mocks.api.mockResolvedValue({ items: [], nextCursor: null });
    const onFilter = vi.fn();
    render(
      <RegistrationCorrectionsHistory
        organizationId="org"
        eventId="event"
        campaignId="campaign"
        filters={{ q: "", from: "", to: "", registrationId: "" }}
        onFilter={onFilter}
        onOpenRegistration={vi.fn()}
      />,
    );
    await screen.findByText("Nenhuma edição encontrada");
    act(() => {
      fireEvent.change(screen.getByLabelText("Nome ou protocolo"), {
        target: { value: " INS-TESTE " },
      });
      fireEvent.change(screen.getByLabelText("De", { exact: true }), {
        target: { value: "2026-11-12" },
      });
      fireEvent.change(screen.getByLabelText("Até", { exact: true }), {
        target: { value: "2026-11-13" },
      });
    });
    fireEvent.click(screen.getByRole("button", { name: "Filtrar" }));
    expect(onFilter).toHaveBeenCalledWith({
      q: "INS-TESTE",
      from: "2026-11-12",
      to: "2026-11-13",
      registrationId: "",
    });
  });
  it.each([
    [
      "PAYMENT_RECEIPT_ADDED",
      "Comprovante adicionado",
      "Adicionado por",
      null,
      "primeira-parcela.pdf",
    ],
    [
      "PAYMENT_RECEIPT_REMOVED",
      "Comprovante removido",
      "Removido por",
      "primeira-parcela.pdf",
      null,
    ],
  ] as const)(
    "identifica %s com autor, horário e arquivo, sem comparação de campos",
    async (kind, action, actor, before, after) => {
      mocks.api
        .mockResolvedValueOnce({
          items: [{ ...entry, kind, receiptName: "primeira-parcela.pdf" }],
          nextCursor: null,
        })
        .mockResolvedValueOnce({
          id: entry.id,
          kind,
          receiptName: "primeira-parcela.pdf",
          changes: [
            {
              field: "paymentReceipt",
              label: "Comprovante de pagamento",
              before,
              after,
            },
          ],
        });
      render(history());
      const list = await screen.findByRole("list", {
        name: "Edições de fichas",
      });
      expect(within(list).getByText(action)).toBeVisible();
      expect(within(list).getByText(actor)).toBeVisible();
      expect(within(list).getByText(entry.actorName)).toBeVisible();
      expect(within(list).getByText("primeira-parcela.pdf")).toBeVisible();
      expect(list).toHaveTextContent("12/12/2026");
      fireEvent.click(
        within(list).getByRole("button", {
          name: "Ver alterações de Maria Participante",
        }),
      );
      expect(
        await screen.findByRole("heading", { name: action }),
      ).toBeVisible();
      expect(screen.queryByText("Antes")).not.toBeInTheDocument();
      expect(screen.queryByText("Depois")).not.toBeInTheDocument();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
    },
  );

  it("mantém registros antigos de correção com seus valores antes e depois", async () => {
    mocks.api
      .mockResolvedValueOnce({
        items: [{ ...entry, fields: ["Nome completo"] }],
        nextCursor: null,
      })
      .mockResolvedValueOnce({
        id: entry.id,
        changes: [
          {
            field: "name",
            label: "Nome completo",
            before: "Maria",
            after: "Maria Participante",
          },
        ],
      });
    render(history());
    expect(await screen.findByText("Editado por")).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Ver alterações de Maria Participante",
      }),
    );
    expect(
      await screen.findByRole("heading", { name: "Nome completo" }),
    ).toBeVisible();
    expect(screen.getByText("Antes")).toBeVisible();
    expect(screen.getByText("Depois")).toBeVisible();
    expect(screen.getByText("Maria")).toBeVisible();
  });

  it("preserva o nome do comprovante devolvido nos changes quando receiptName não vier no detalhe", async () => {
    mocks.api
      .mockResolvedValueOnce({
        items: [
          {
            ...entry,
            kind: "PAYMENT_RECEIPT_REMOVED",
            receiptName: "recibo-antigo.jpg",
          },
        ],
        nextCursor: null,
      })
      .mockResolvedValueOnce({
        id: entry.id,
        changes: [
          {
            field: "paymentReceipt",
            label: "Comprovante de pagamento",
            before: "recibo-antigo.jpg",
            after: null,
          },
        ],
      });
    render(history());
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Ver alterações de Maria Participante",
      }),
    );
    const heading = await screen.findByRole("heading", {
      name: "Comprovante removido",
    });
    expect(heading.parentElement).toHaveTextContent("recibo-antigo.jpg");
    expect(screen.queryByText("Antes")).not.toBeInTheDocument();
  });
});
