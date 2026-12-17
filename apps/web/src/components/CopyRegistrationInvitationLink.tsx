import { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { copyInvitationLink } from "../lib/copy-invitation-link";
import { Modal } from "./Modal";
import { Field, Notice } from "./ui";

export function CopyRegistrationInvitationLink({
  name,
  path,
  onStart,
  onUnavailable,
}: {
  name: string;
  path: string;
  onStart: () => void;
  onUnavailable: (message: string, refresh: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manualLink, setManualLink] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function copy() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    onStart();
    setBusy(true);
    setCopied(false);
    try {
      const link = api<{ link: string }>(path, {
        method: "POST",
        signal: controller.signal,
      }).then((result) => result.link);
      const [value, success] = await Promise.all([
        link,
        copyInvitationLink(link),
      ]);
      if (controller.signal.aborted) return;
      if (success) setCopied(true);
      else setManualLink(value);
    } catch (error) {
      if (controller.signal.aborted) return;
      onUnavailable(
        error instanceof ApiError
          ? error.message
          : "Não foi possível obter o link. Tente novamente.",
        error instanceof ApiError &&
          [403, 404, 409, 410].includes(error.status),
      );
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="review-icon-button"
        aria-label={`Copiar link para completar inscrição de ${name}`}
        title="Copiar link para completar inscrição"
        disabled={busy}
        onClick={() => void copy()}
      >
        <Copy size={19} aria-hidden="true" />
      </button>
      {copied && (
        <small className="review-invitation-copy-result" role="status">
          Link copiado.
        </small>
      )}
      {manualLink && (
        <Modal
          title="Copiar link da inscrição"
          onClose={() => setManualLink("")}
        >
          <Notice kind="info">
            Selecione e copie o link para enviar ao participante.
          </Notice>
          <Field label="Link para completar inscrição">
            <input
              readOnly
              value={manualLink}
              onFocus={(event) => event.currentTarget.select()}
            />
          </Field>
        </Modal>
      )}
    </>
  );
}
