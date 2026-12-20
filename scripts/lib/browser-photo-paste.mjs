export async function pastePhoto(scope, png) {
  const preview = scope.getByRole("group", { name: "Área para colar foto" });
  await preview.click();
  await preview.evaluate((area, bytes) => {
    if (document.activeElement !== area) {
      throw new Error("A prévia da foto deve receber foco ao clicar.");
    }
    const clipboardData = new DataTransfer();
    clipboardData.items.add(
      new File([new Uint8Array(bytes)], "foto-colada.png", {
        type: "image/png",
      }),
    );
    area.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
  }, Array.from(png));
}
