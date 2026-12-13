import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DepartmentCapacity } from "./DepartmentCapacity";
import type { Team } from "../lib/types";
import { ApiError } from "../lib/api";
const mocks = vi.hoisted(() => ({ api: vi.fn(), refresh: vi.fn() }));
vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  api: mocks.api,
}));
function view(occupied = 0, editable = true) {
  render(
    <DepartmentCapacity
      team={{
        id: "team-a",
        eventId: "event-a",
        name: "ANJO",
        capacity: 5,
        occupied,
        available: 5 - occupied,
      }}
      organizationId="org-a"
      editable={editable}
      refresh={mocks.refresh}
    />,
  );
}
beforeEach(() => {
  mocks.api.mockReset();
  mocks.refresh.mockReset();
  mocks.api.mockResolvedValue({ deleted: true });
});
afterEach(cleanup);
describe("Excluir departamentos e suas vagas", () => {
  it("pede confirmação e permite cancelar sem excluir", async () => {
    view();
    await userEvent.click(
      screen.getByRole("button", { name: "Excluir departamento ANJO" }),
    );
    expect(screen.getByText("Excluir ANJO e suas vagas?")).toBeInTheDocument();
    expect(mocks.api).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(
      screen.getByRole("button", { name: "Excluir departamento ANJO" }),
    ).toBeInTheDocument();
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it("exclui somente o departamento selecionado e atualiza a lista", async () => {
    view();
    await userEvent.click(
      screen.getByRole("button", { name: "Excluir departamento ANJO" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirmar exclusão" }),
    );
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
    expect(mocks.api).toHaveBeenCalledWith(
      "/organizations/org-a/events/event-a/teams/team-a",
      { method: "DELETE" },
    );
  });
  it("preserva o departamento e mostra o bloqueio da API", async () => {
    mocks.api.mockRejectedValueOnce(
      new Error("O departamento está em uma ficha publicada."),
    );
    view();
    await userEvent.click(
      screen.getByRole("button", { name: "Excluir departamento ANJO" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirmar exclusão" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "ficha publicada",
    );
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(screen.getByText("ANJO")).toBeInTheDocument();
  });
  it("bloqueia exclusão de departamento ocupado e não oferece o controle a outros perfis", () => {
    view(1);
    expect(
      screen.getByRole("button", { name: "Excluir departamento ANJO" }),
    ).toBeDisabled();
    cleanup();
    view(0, false);
    expect(
      screen.queryByRole("button", { name: "Excluir departamento ANJO" }),
    ).not.toBeInTheDocument();
  });
});

const team: Team = {
  id: "blue",
  campaignId: "campers",
  kind: "CAMPER",
  eventId: "event",
  name: "AZUL",
  capacity: 10,
  occupied: 0,
  available: 10,
};

describe("Vagas de equipe por campanha", () => {
  it("salva capacidade e exclui pelo mesmo contexto da campanha de campistas", async () => {
    const refresh = vi.fn();
    render(
      <DepartmentCapacity
        team={team}
        organizationId="org"
        campaignId="campers"
        editable
        refresh={refresh}
      />,
    );
    fireEvent.change(screen.getByLabelText(/Vagas de AZUL/), {
      target: { value: "12" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar vagas de AZUL" }),
    );
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/organizations/org/campaigns/campers/teams/blue",
        { method: "PUT", body: { capacity: 12 } },
      ),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Excluir equipe AZUL" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirmar exclusão" }));
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/organizations/org/campaigns/campers/teams/blue",
        { method: "DELETE" },
      ),
    );
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("mantém a rota antiga para consumidores legados de departamentos do evento", async () => {
    render(
      <DepartmentCapacity
        team={{ ...team, kind: "VOLUNTEER" }}
        organizationId="org"
        editable
        refresh={vi.fn()}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar vagas de AZUL" }),
    );
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        "/organizations/org/events/event/teams/blue",
        { method: "PUT", body: { capacity: 10 } },
      ),
    );
  });

  it("impede a exclusão de equipe ocupada", () => {
    render(
      <DepartmentCapacity
        team={{ ...team, occupied: 1, available: 9 }}
        organizationId="org"
        campaignId="campers"
        editable
        refresh={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Excluir equipe AZUL" }),
    ).toBeDisabled();
    expect(
      screen.getByText("Há participantes vinculados a esta equipe."),
    ).toBeVisible();
    expect(mocks.api).not.toHaveBeenCalled();
  });
});

const department: Team = {
  id: "department",
  eventId: "event",
  name: "SECRETARIA",
  kind: "VOLUNTEER",
  capacity: 20,
  occupied: 5,
  available: 15,
};
function renameView(
  overrides: Partial<React.ComponentProps<typeof DepartmentCapacity>> = {},
) {
  return (
    <DepartmentCapacity
      team={department}
      organizationId="org"
      campaignId="volunteers"
      editable
      renameable
      refresh={mocks.refresh}
      {...overrides}
    />
  );
}

describe("Editar o nome do departamento", () => {
  it("não oferece a ação por padrão e não permite renomear equipes de campistas", () => {
    const { rerender } = render(renameView({ renameable: false }));
    expect(
      screen.queryByRole("button", { name: /Editar nome/ }),
    ).not.toBeInTheDocument();
    rerender(renameView({ team: { ...department, kind: "CAMPER" } }));
    expect(
      screen.queryByRole("button", { name: /Editar nome/ }),
    ).not.toBeInTheDocument();
  });

  it("abre pelo teclado, permite cancelar e restaura o foco ao botão de edição", async () => {
    render(renameView());
    const edit = screen.getByRole("button", {
      name: "Editar nome do departamento SECRETARIA",
    });
    edit.focus();
    await userEvent.keyboard("{Enter}");
    const dialog = screen.getByRole("dialog", { name: "Editar departamento" });
    expect(within(dialog).getByLabelText("Nome do departamento")).toHaveValue(
      "SECRETARIA",
    );
    expect(
      within(dialog).getByRole("button", { name: "Salvar nome" }),
    ).toBeDisabled();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancelar" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(edit).toHaveFocus();
    expect(mocks.api).not.toHaveBeenCalled();
  });

  it("protege texto não salvo ao fechar por Escape", async () => {
    render(renameView());
    await userEvent.click(screen.getByRole("button", { name: /Editar nome/ }));
    fireEvent.change(screen.getByLabelText("Nome do departamento"), {
      target: { value: "SECRETARIA DE APOIO" },
    });
    fireEvent(
      screen.getByRole("dialog"),
      new Event("cancel", { bubbles: false, cancelable: true }),
    );
    expect(screen.getByRole("alertdialog")).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Continuar editando" }),
    );
    expect(screen.getByLabelText("Nome do departamento")).toHaveValue(
      "SECRETARIA DE APOIO",
    );
    expect(mocks.api).not.toHaveBeenCalled();
  });

  it("envia nome e referência capturada pela rota do evento mesmo quando a capacidade usa a campanha", async () => {
    render(renameView());
    await userEvent.click(screen.getByRole("button", { name: /Editar nome/ }));
    fireEvent.change(screen.getByLabelText("Nome do departamento"), {
      target: { value: "  SECRETARIA  DE APOIO  " },
    });
    await userEvent.click(screen.getByRole("button", { name: "Salvar nome" }));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
    expect(mocks.api).toHaveBeenCalledWith(
      "/organizations/org/events/event/teams/department",
      {
        method: "PATCH",
        body: { name: "SECRETARIA DE APOIO", expectedName: "SECRETARIA" },
      },
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Nome do departamento atualizado.")).toBeVisible();
  });

  it("preserva o nome e rascunho quando a API rejeita a alteração", async () => {
    mocks.api.mockRejectedValueOnce(
      new ApiError("Já existe um departamento com esse nome.", 409),
    );
    render(renameView());
    await userEvent.click(screen.getByRole("button", { name: /Editar nome/ }));
    fireEvent.change(screen.getByLabelText("Nome do departamento"), {
      target: { value: "ANJOS" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Salvar nome" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Já existe um departamento",
    );
    expect(screen.getByLabelText("Nome do departamento")).toHaveValue("ANJOS");
    expect(
      screen.getByRole("button", {
        name: "Editar nome do departamento SECRETARIA",
      }),
    ).toBeInTheDocument();
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("impede envio repetido enquanto a alteração está em andamento", async () => {
    let complete: (() => void) | undefined;
    mocks.api.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          complete = resolve;
        }),
    );
    render(renameView());
    await userEvent.click(screen.getByRole("button", { name: /Editar nome/ }));
    fireEvent.change(screen.getByLabelText("Nome do departamento"), {
      target: { value: "SECRETARIA NOVA" },
    });
    const form = screen.getByLabelText("Nome do departamento").closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mocks.api).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Nome do departamento")).toBeDisabled();
    complete?.();
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
  });

  it("sincroniza vagas pristine sem descartar nome digitado e mantém a referência até confirmação explícita", async () => {
    const { rerender } = render(renameView());
    await userEvent.click(screen.getByRole("button", { name: /Editar nome/ }));
    fireEvent.change(screen.getByLabelText("Nome do departamento"), {
      target: { value: "SECRETARIA NOVA" },
    });
    rerender(
      renameView({
        team: { ...department, capacity: 25, name: "SECRETARIA ATUAL" },
      }),
    );
    expect(screen.getByLabelText("Nome do departamento")).toHaveValue(
      "SECRETARIA NOVA",
    );
    expect(screen.getByLabelText("Vagas de SECRETARIA ATUAL")).toHaveValue(25);
    expect(screen.getByRole("button", { name: "Salvar nome" })).toBeDisabled();
    await userEvent.click(
      screen.getByRole("button", { name: "Confirmar nome atual" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Salvar nome" }));
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(expect.anything(), {
        method: "PATCH",
        body: { name: "SECRETARIA NOVA", expectedName: "SECRETARIA ATUAL" },
      }),
    );
  });

  it("preserva vagas digitadas quando uma atualização remota muda a capacidade", () => {
    const { rerender } = render(renameView());
    fireEvent.change(screen.getByLabelText("Vagas de SECRETARIA"), {
      target: { value: "30" },
    });
    rerender(renameView({ team: { ...department, capacity: 25 } }));
    expect(screen.getByLabelText("Vagas de SECRETARIA")).toHaveValue(30);
  });
});
