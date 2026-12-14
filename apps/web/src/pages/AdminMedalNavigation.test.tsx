import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AdminMedals } from "./EventMedals";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("../lib/api", () => ({ api: mocks.api }));
vi.mock("../components/MedalWorkflowDialogs", () => ({
  MedalDesignImage: () => null,
  MedalRequestDialog: () => null,
  MedalReviewDialog: ({
    workflow,
    onClose,
  }: {
    workflow: { title: string };
    onClose: () => void;
  }) => (
    <section role="dialog" aria-label="Revisão existente">
      <p>{workflow.title}</p>
      <button type="button" onClick={onClose}>
        Fechar revisão
      </button>
    </section>
  ),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Atalho da solicitação para o fluxo existente", () => {
  it("consulta o item exato e abre sua revisão sem depender da primeira página", async () => {
    mocks.api.mockResolvedValue({
      items: [
        {
          id: "request-50",
          title: "Arte selecionada",
          kind: "VOLUNTEER",
          requestType: "CREATE",
          status: "ADMIN_REVIEW",
          updatedAt: "2026-12-14T14:00:00Z",
          event: { id: "event", name: "Evento selecionado" },
          organization: { id: "org", name: "Organização selecionada" },
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
      organizations: [{ id: "org", name: "Organização selecionada" }],
    });
    render(
      <MemoryRouter
        initialEntries={[
          "/admin/medalhas?organizationId=org&eventId=event&workflowId=request-50",
        ]}
      >
        <AdminMedals />
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole("dialog", { name: "Revisão existente" }),
    ).toHaveTextContent("Arte selecionada");
    expect(mocks.api.mock.calls[0][0]).toContain("organizationId=org");
    expect(mocks.api.mock.calls[0][0]).toContain("eventId=event");
    expect(mocks.api.mock.calls[0][0]).toContain("workflowId=request-50");
    await userEvent.click(
      screen.getByRole("button", { name: "Fechar revisão" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", {
        name: "Ver outras solicitações desta organização",
      }),
    );
    await waitFor(() =>
      expect(mocks.api.mock.calls.at(-1)?.[0]).not.toContain("workflowId="),
    );
    expect(mocks.api.mock.calls.at(-1)?.[0]).toContain("organizationId=org");
    expect(mocks.api.mock.calls.at(-1)?.[0]).not.toContain("eventId=");
  });
});
