import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { EventCardArtwork } from "./EventCardArtwork";

afterEach(cleanup);

describe("Capas compartilhadas dos cards de eventos", () => {
  it("preserva o estado do card ao tentar as capas alternativas e o fallback", () => {
    render(
      <EventCardArtwork
        event={{
          name: "FAC",
          imageThumbnailUrl: "/miniatura.webp",
          imageUrl: "/capa.webp",
          mobileImageUrl: "/vertical.webp",
        }}
        fallback={<span>Sem capa disponível</span>}
      >
        <span>Inscrições abertas</span>
      </EventCardArtwork>,
    );
    const image = () => screen.getByRole("img", { name: "Capa do evento FAC" });
    expect(image()).toHaveAttribute("src", "/miniatura.webp");
    fireEvent.error(image());
    expect(image()).toHaveAttribute("src", "/capa.webp");
    fireEvent.error(image());
    expect(image()).toHaveAttribute("src", "/vertical.webp");
    fireEvent.error(image());
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("Sem capa disponível")).toBeVisible();
    expect(screen.getByText("Inscrições abertas")).toBeVisible();
  });

  it("usa a arte móvel existente quando o evento não possui capa horizontal", () => {
    render(
      <EventCardArtwork
        event={{ name: "FAC", mobileImageUrl: "/vertical.webp" }}
      />,
    );
    expect(
      screen.getByRole("img", { name: "Capa do evento FAC" }),
    ).toHaveAttribute("src", "/vertical.webp");
  });

  it("usa uma imagem nova recebida depois de uma falha sem repetir a anterior", () => {
    const view = render(
      <EventCardArtwork event={{ name: "FAC", imageUrl: "/antiga.webp" }} />,
    );
    fireEvent.error(screen.getByRole("img"));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    view.rerender(
      <EventCardArtwork event={{ name: "FAC", imageUrl: "/nova.webp" }} />,
    );
    expect(screen.getByRole("img")).toHaveAttribute("src", "/nova.webp");
  });
});
