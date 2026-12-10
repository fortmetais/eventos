import { useRef, useState, type FormEvent } from "react";
import { ApiError, api } from "../lib/api";
import { dateTime, type Registration } from "../lib/types";
import { Modal } from "./Modal";
import { CopyNoticeLink, WhatsAppIcon } from "./NoticeActions";
import { Field, Notice } from "./ui";

interface AccountInvitation {
  link: string;
  expiresAt: string;
  email: string;
  phone?: string | null;
}

function whatsappNumber(phone: string | null | undefined) {
  const digits = phone?.replace(/\D/g, "") ?? "";
  if (/^55\d{10,11}$/.test(digits)) return digits;
  return /^\d{10,11}$/.test(digits) ? `55${digits}` : null;
}

export function RegistrationAccountInvitation({
  organizationId,
  registration,
  onClose,
}: {
  organizationId: string;
  registration: Registration;
  onClose: () => void;
}) {
  const savedEmail = registration.person.email?.trim();
  const [email, setEmail] = useState(savedEmail ?? "");
  const [invitation, setInvitation] = useState<AccountInvitation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsRenewal, setNeedsRenewal] = useState(false);
  const submitting = useRef(false);
  const phone = whatsappNumber(invitation?.phone ?? registration.person.phone);
  const message = invitation
    ? `Olá, ${registration.person.name}! A organização do FAC enviou um convite pessoal para acessar sua inscrição. Entre ou crie sua conta com o e-mail indicado no convite. ${invitation.link}`
    : "";

  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const recipient = email.trim();
      setInvitation(
        await api<AccountInvitation>(
          `/organizations/${organizationId}/registrations/${registration.id}/account-invitation`,
          {
            method: "POST",
            body: {
              ...(recipient && { email: recipient }),
              ...(needsRenewal && { renew: true }),
            },
          },
        ),
      );
    } catch (cause) {
      setNeedsRenewal(
        cause instanceof ApiError &&
          cause.status === 409 &&
          cause.code === "REGISTRATION_ACCOUNT_INVITATION_EMAIL_MISMATCH",
      );
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Não foi possível gerar o convite. Tente novamente.",
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Convidar para acessar a inscrição"
      onClose={() => {
        if (!submitting.current) onClose();
      }}
    >
      <p>
        <strong>{registration.person.name}</strong> · {registration.protocol}
      </p>
      {invitation ? (
        <>
          <Notice kind="success">
            Convite pronto para {invitation.email}. Válido até{" "}
            {dateTime(invitation.expiresAt)}.
          </Notice>
          <p>Compartilhe o link pessoal somente com a pessoa convidada.</p>
          <div className="notice-share-actions">
            {phone && (
              <a
                className="review-whatsapp"
                href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Abrir conversa no WhatsApp com o convite"
                title="Abrir conversa no WhatsApp com o convite"
              >
                <WhatsAppIcon />
              </a>
            )}
            <CopyNoticeLink
              link={invitation.link}
              inputLabel="Link do convite para a inscrição"
              buttonLabel="Copiar link do convite"
            />
          </div>
        </>
      ) : (
        <form onSubmit={issue} aria-busy={busy || undefined}>
          <p>
            Gere um link pessoal de uso único, válido por 90 dias. Confira se o
            e-mail pertence à pessoa convidada. Ela também usará esse endereço
            para recuperar a senha.
          </p>
          {error && <Notice>{error}</Notice>}
          <Field label="E-mail da pessoa convidada">
            <input
              type="email"
              value={email}
              autoComplete="off"
              maxLength={254}
              required
              readOnly={Boolean(savedEmail)}
              disabled={busy}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          <button type="submit" className="button primary" disabled={busy}>
            {busy
              ? "Gerando link…"
              : needsRenewal
                ? "Gerar novo link"
                : "Gerar link de acesso"}
          </button>
        </form>
      )}
    </Modal>
  );
}
