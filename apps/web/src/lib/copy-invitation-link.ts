export async function copyInvitationLink(link: Promise<string>) {
  try {
    if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
      // Safari requires starting the clipboard write during the click.
      const text = link.then(
        (value) => new Blob([value], { type: "text/plain" }),
      );
      void text.catch(() => {});
      await navigator.clipboard.write([
        new ClipboardItem({ "text/plain": text }),
      ]);
    } else {
      const value = await link;
      await navigator.clipboard.writeText(value);
    }
    return true;
  } catch {
    return false;
  }
}
