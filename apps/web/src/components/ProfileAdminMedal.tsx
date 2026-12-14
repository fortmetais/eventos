import { useId, useRef, useState } from "react";
import { useDisclosureDismiss } from "../lib/useDisclosureDismiss";

const adminMedal = new URL(
  "../assets/medalha-administrador.webp",
  import.meta.url,
).href;

export function ProfileAdminMedal() {
  const [display, setDisplay] = useState<"closed" | "preview" | "expanded">(
    "closed",
  );
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const descriptionId = useId();
  const open = display !== "closed";
  useDisclosureDismiss(open, () => setDisplay("closed"), trigger, root);

  function showPreview() {
    setDisplay((current) => (current === "closed" ? "preview" : current));
  }
  function hidePreview() {
    setDisplay((current) => (current === "preview" ? "closed" : current));
  }

  return (
    <section className="profile-medals">
      <h2>Medalhas em destaque</h2>
      <div
        className="profile-medal"
        ref={root}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") showPreview();
        }}
        onPointerLeave={hidePreview}
      >
        <button
          className="profile-medal-trigger"
          ref={trigger}
          type="button"
          aria-label="Administrador da plataforma"
          aria-expanded={open}
          aria-controls={descriptionId}
          aria-describedby={open ? descriptionId : undefined}
          onFocus={(event) => {
            if (!open && event.currentTarget.matches(":focus-visible"))
              showPreview();
          }}
          onBlur={hidePreview}
          onClick={() =>
            setDisplay((current) =>
              current === "expanded" ? "closed" : "expanded",
            )
          }
        >
          <img src={adminMedal} width={56} height={56} alt="" />
        </button>
        <div
          className="profile-medal-description"
          id={descriptionId}
          hidden={!open}
        >
          <strong>Administrador da plataforma</strong>
          <p>Medalha concedida aos administradores da plataforma.</p>
        </div>
      </div>
    </section>
  );
}
