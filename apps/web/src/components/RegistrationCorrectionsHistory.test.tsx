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
import { RegistrationCorrectionsHistory } from "./RegistrationCorrectionsHistory";

const mocks = vi.hoisted(() => ({ api: vi.fn(), actors: vi.fn() }));
vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  api: (path: string, options: unknown) =>
    path.includes("/actors?")
      ? mocks.actors(path, options)
      : mocks.api(path, options),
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

beforeEach(() => {
  mocks.api.mockReset();
  mocks.actors.mockReset().mockResolvedValue({ items: [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Histórico documental das fichas", () => {
  it("filtra por tipo e responsável usando apenas os atores devolvidos no escopo", async () => {
    mocks.api.mockResolvedValue({ items: [], nextCursor: null });
    mocks.actors.mockResolvedValue({
      items: [
        { actorKind: "USER", actorId: "user-one", name: "Ana Organizadora" },
        { actorKind: "SYSTEM", actorId: null, name: "Sistema" },
      ],
    });
    const onFilter = vi.fn();
    render(
      <RegistrationCorrectionsHistory
        organizationId="org"
        eventId="event"
        campaignId="campaign"
        filters={{
          q: "",
          from: "",
          to: "",
          registrationId: "registration",
          type: "DECISION",
          responsible: "USER:user-one",
        }}
        onFilter={onFilter}
        onOpenRegistration={vi.fn()}
      />,
    );
    expect(
      await screen.findByRole("option", { name: "Ana Organizadora" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Tipo")).toHaveValue("DECISION");
    expect(screen.getByLabelText("Responsável")).toHaveValue("USER:user-one");
    expect(
      screen.queryByRole("option", { name: "Participante pelo link" }),
    ).not.toBeInTheDocument();
    expect(mocks.actors).toHaveBeenCalledWith(
      expect.stringContaining(
        "campaignId=campaign&registrationId=registration",
      ),
      expect.anything(),
    );
    expect(mocks.api).toHaveBeenCalledWith(
      expect.stringContaining("type=DECISION&actorKind=USER&actorId=user-one"),
      expect.anything(),
    );
    fireEvent.change(screen.getByLabelText("Tipo"), {
      target: { value: "SPIRITUALITY" },
    });
    fireEvent.change(screen.getByLabelText("Responsável"), {
      target: { value: "SYSTEM" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Filtrar" }));
    expect(onFilter).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "SPIRITUALITY",
        responsible: "SYSTEM",
        registrationId: "registration",
      }),
    );
  });

  it("mantém fontes distintas com o mesmo UUID e mostra ausência histórica sem inventar uma resposta", async () => {
    mocks.api
      .mockResolvedValueOnce({
        items: [
          {
            ...entry,
            source: "PRESENCE",
            kind: "PRESENCE_RESPONDED",
            types: ["PRESENCE"],
            actorKind: "PARTICIPANT_LINK",
          },
          {
            ...entry,
            source: "STATUS",
            kind: "DECISION_CHANGED",
            types: ["DECISION"],
            actorKind: "SYSTEM",
            participantName: "Outro participante",
          },
        ],
        nextCursor: null,
      })
      .mockResolvedValueOnce({
        id: entry.id,
        kind: "PRESENCE_RESPONDED",
        changes: [
          {
            field: "presence",
            label: "Participação no evento",
            before: null,
            beforeKnown: false,
            after: "Vou participar",
          },
        ],
      });
    render(history());
    expect(await screen.findByText("Participante pelo link")).toBeVisible();
    expect(screen.getByText("Sistema")).toBeVisible();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Ver alterações de Maria Participante",
      }),
    );
    expect(await screen.findByText("Não registrado")).toBeVisible();
    expect(screen.getByText("Vou participar")).toBeVisible();
    expect(screen.queryByText("Não respondeu")).not.toBeInTheDocument();
    expect(mocks.api).toHaveBeenLastCalledWith(
      expect.stringContaining("source=PRESENCE"),
      expect.anything(),
    );
  });

  it("detecta novidades ao retornar e preserva páginas e filtros digitados até atualização explícita", async () => {
    const next = { ...entry, id: "next", participantName: "Segunda página" };
    const recent = { ...entry, id: "recent", participantName: "Registro novo" };
    mocks.api
      .mockResolvedValueOnce({ items: [entry], nextCursor: "next" })
      .mockResolvedValueOnce({ items: [next], nextCursor: null })
      .mockResolvedValueOnce({ items: [recent, entry], nextCursor: "next" })
      .mockResolvedValueOnce({ items: [recent, entry], nextCursor: "next" });
    render(history());
    fireEvent.click(
      await screen.findByRole("button", { name: "Carregar mais" }),
    );
    await screen.findByText("Segunda página");
    fireEvent.change(screen.getByLabelText("Nome ou protocolo"), {
      target: { value: "Rascunho preservado" },
    });
    fireEvent.focus(window);
    expect(
      await screen.findByText("Há novas alterações. Atualize para exibi-las."),
    ).toBeVisible();
    expect(screen.queryByText("Registro novo")).not.toBeInTheDocument();
    expect(screen.getByText("Segunda página")).toBeVisible();
    expect(screen.getByLabelText("Nome ou protocolo")).toHaveValue(
      "Rascunho preservado",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Atualizar histórico" }),
    );
    expect(await screen.findByText("Registro novo")).toBeVisible();
    expect(screen.queryByText("Segunda página")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Nome ou protocolo")).toHaveValue(
      "Rascunho preservado",
    );
    expect(
      screen.queryByText("Há novas alterações. Atualize para exibi-las."),
    ).not.toBeInTheDocument();
  });

  it("verifica a cada trinta segundos somente quando a página está visível", async () => {
    const scheduled = vi.spyOn(window, "setInterval");
    const visibility = vi.spyOn(document, "visibilityState", "get");
    mocks.api.mockResolvedValue({ items: [entry], nextCursor: null });
    render(history());
    await screen.findByText(entry.participantName);
    const poll = scheduled.mock.calls.find(
      ([, delay]) => delay === 30_000,
    )?.[0];
    expect(poll).toBeTypeOf("function");
    if (typeof poll !== "function")
      throw new Error("Verificação periódica ausente");
    const calls = mocks.api.mock.calls.length;
    visibility.mockReturnValue("hidden");
    act(() => poll());
    expect(mocks.api).toHaveBeenCalledTimes(calls);
    visibility.mockReturnValue("visible");
    act(() => poll());
    await waitFor(() => expect(mocks.api).toHaveBeenCalledTimes(calls + 1));
  });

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
