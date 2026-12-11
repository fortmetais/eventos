import { useState } from "react";
import { UserRoundPlus } from "lucide-react";
import { Modal } from "./Modal";
import { CopyNoticeLink, WhatsAppIcon } from "./NoticeActions";

export function RegistrationPublicSignupShare() {
  const [open, setOpen] = useState(false);
  const link = new URL("/cadastro", window.location.origin).toString();
  const message = `Acesse ${link} para saber como criar sua conta no FAC.`;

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
            Compartilhe a página de cadastro com os inscritos. Para dar acesso a
            uma ficha, gere um convite pessoal na coluna Acesso.
          </p>
          <div className="notice-share-actions">
            <a
              className="review-whatsapp button"
              href={`https://wa.me/?text=${encodeURIComponent(message)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <WhatsAppIcon />
              Enviar pelo WhatsApp
            </a>
            <CopyNoticeLink
              link={link}
              inputLabel="Link de cadastro público"
              showLabel
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
