import { useState } from "react";
import { UserRoundPlus } from "lucide-react";
import { Modal } from "./Modal";
import { CopyNoticeLink, WhatsAppIcon } from "./NoticeActions";

export function RegistrationPublicSignupShare() {
  const [open, setOpen] = useState(false);
  const link = new URL("/cadastro", window.location.origin).toString();
  const message = `Crie sua conta no FAC com o e-mail usado na inscrição. Acesse ${link}`;

  return (
    <div className="review-public-signup-action">
      <button
        type="button"
        className="button outline"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <UserRoundPlus size={17} aria-hidden="true" />
        Enviar link de cadastro público
      </button>
      {open && (
        <Modal title="Link de cadastro público" onClose={() => setOpen(false)}>
          <p>
            Compartilhe o mesmo link com os inscritos. Cada pessoa deve usar o
            e-mail informado na inscrição para receber o acesso à sua ficha.
          </p>
          <div className="notice-share-actions">
            <a
              className="review-whatsapp"
              href={`https://wa.me/?text=${encodeURIComponent(message)}`}
              aria-label="Compartilhar cadastro público no WhatsApp"
              title="Compartilhar cadastro público no WhatsApp"
              target="_blank"
              rel="noopener noreferrer"
            >
              <WhatsAppIcon />
            </a>
            <CopyNoticeLink
              link={link}
              inputLabel="Link de cadastro público"
              buttonLabel="Copiar link de cadastro público"
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
