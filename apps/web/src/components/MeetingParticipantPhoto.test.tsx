import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { api } from "../lib/api";
import type { MeetingAttendee } from "../lib/meetings";
import { MeetingParticipantPhoto } from "./MeetingParticipantPhoto";
import { ParticipantPhotoEditor } from "./ParticipantPhotoEditor";

vi.mock("../lib/api", () => ({ api: vi.fn() }));
vi.mock("./PhotoPicker", () => ({
  PhotoPicker: ({
    endpoint,
    onPendingChange,
    onUploaded,
  }: {
    endpoint: string;
    onPendingChange: (value: boolean) => void;
    onUploaded: (id: string, url: string) => void;
  }) => (
    <div>
      <output aria-label="Destino da foto">{endpoint}</output>
      <button type="button" onClick={() => onPendingChange(true)}>
        Selecionar foto de teste
      </button>
      <button
        type="button"
        onClick={() => onUploaded("new-photo", "/private-preview")}
      >
        Usar foto de teste
      </button>
    </div>
  ),
}));

const person: MeetingAttendee = {
  id: "participant",
  identityKey: "person:participant",
  name: "Maria Souza",
  protocol: "INS-1",
  groupLabel: "Secretaria",
  presence: "PRESENT",
  notes: "",
  revision: 0,
  markedAt: null,
  excludedAt: null,
  outsideGroup: false,
  photo: { available: false, editable: true, version: "none" },
};
const endpoint =
  "/organizations/org/events/event/meetings/meeting/attendees/participant/photo";

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", undefined);
  vi.mocked(api).mockReset().mockResolvedValue({
    url: "https://storage.example.test/photo.webp?token=short",
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Foto do participante na chamada", () => {
  it("mostra a foto privada antes do nome e abre a troca pelo botão com nome acessível", async () => {
    const onEdit = vi.fn();
    render(
      <div>
        <MeetingParticipantPhoto
          person={{
            ...person,
            photo: { available: true, editable: true, version: "photo" },
          }}
          endpoint={endpoint}
          disabled={false}
          onEdit={onEdit}
        />
        <strong>Maria Souza</strong>
      </div>,
    );
    const image = await screen.findByRole("img", {
      name: "Foto de Maria Souza",
    });
    expect(image).toHaveAttribute(
      "src",
      "https://storage.example.test/photo.webp?token=short",
    );
    expect(
      image.compareDocumentPosition(screen.getByText("Maria Souza")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Trocar foto de Maria Souza" }),
    );
    expect(onEdit).toHaveBeenCalledOnce();
  });
  it("oferece adicionar foto para quem tem permissão e usa um ícone quando não existe foto", () => {
    const view = render(
      <MeetingParticipantPhoto
        person={person}
        endpoint={endpoint}
        disabled={false}
        onEdit={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Adicionar foto de Maria Souza" }),
    ).toBeEnabled();
    view.rerender(
      <MeetingParticipantPhoto
        person={{
          ...person,
          photo: { available: false, editable: false, version: "none" },
        }}
        endpoint={endpoint}
        disabled={false}
        onEdit={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(
      screen.getByLabelText("Sem foto de Maria Souza"),
    ).toBeInTheDocument();
    expect(api).not.toHaveBeenCalled();
  });
  it("protege a foto não salva ao fechar e mantém a versão para controle de concorrência", () => {
    const onClose = vi.fn();
    const onSaved = vi.fn();
    render(
      <ParticipantPhotoEditor
        name={person.name}
        photo={person.photo}
        endpoint={endpoint}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );
    expect(screen.getByLabelText("Destino da foto")).toHaveTextContent(
      `${endpoint}?version=none`,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Selecionar foto de teste" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Fechar janela" }));
    expect(
      screen.getByRole("alertdialog", {
        name: "Descartar alterações não salvas?",
      }),
    ).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Continuar editando" }));
    fireEvent.click(screen.getByRole("button", { name: "Usar foto de teste" }));
    expect(onSaved).toHaveBeenCalledWith("new-photo", "/private-preview");
  });
});
