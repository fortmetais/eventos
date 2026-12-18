import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { api, ApiError } from "../lib/api";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import { Field, Notice } from "./ui";

type SavedContactEmail = {
  id: string;
  updatedAt: string;
  contactEmail: string | null;
};

export function RegistrationContactEmail({
  value,
  updatedAt,
  path,
  disabled,
  onDirtyChange,
  onSaved,
  onConflict,
  inlineFor,
}: {
  value: string;
  updatedAt: string;
  path: string;
  disabled: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onSaved: (registration: SavedContactEmail) => void;
  onConflict: () => void;
  inlineFor?: string;
}) {
  const [draft, setDraft] = useState<{
    original: string;
    email: string;
    updatedAt: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  const dirty = draft !== null && draft.email.trim() !== draft.original.trim();
  const stale = draft !== null && draft.updatedAt !== updatedAt;
  const inline = inlineFor !== undefined;
  const editing = inline || draft !== null;
  useUnsavedChanges(inline && dirty, { busy: inline && busy });

  useLayoutEffect(
    () => onDirtyChange?.(dirty || busy),
    [dirty, busy, onDirtyChange],
  );
  useEffect(
    () => () => {
      request.current?.abort();
      onDirtyChange?.(false);
    },
    [onDirtyChange],
  );
  useEffect(() => {
    if (editing && !inline) input.current?.focus();
  }, [editing, inline]);

  function close() {
    setDraft(null);
    setError("");
    requestAnimationFrame(() => editButton.current?.focus());
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !dirty || stale || disabled || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const updated = await api<SavedContactEmail>(path, {
        method: "PATCH",
        body: { email: draft.email.trim(), updatedAt: draft.updatedAt },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      onSaved(updated);
      close();
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Não foi possível salvar o e-mail.",
      );
      if (
        cause instanceof ApiError &&
        (cause.code === "REGISTRATION_REVISION_CONFLICT" ||
          (inline && [401, 403, 404].includes(cause.status)))
      )
        onConflict();
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return editing ? (
    <form
      className={
        inline
          ? "registration-contact-email-inline"
          : "registration-contact-email"
      }
      onSubmit={save}
    >
      <Field
        label="E-mail de contato"
        hint={
          inline
            ? undefined
            : "O cadastro público usa este e-mail se a ficha ainda estiver sem conta. Contas existentes mantêm o e-mail de login."
        }
        required
      >
        <input
          ref={input}
          type="email"
          autoComplete="off"
          aria-label={inline ? `E-mail de ${inlineFor}` : undefined}
          value={draft?.email ?? value}
          maxLength={254}
          required
          disabled={busy || (inline && disabled)}
          onChange={(event) =>
            setDraft({
              original: draft?.original ?? value,
              email: event.target.value,
              updatedAt: draft?.updatedAt ?? updatedAt,
            })
          }
        />
      </Field>
      {error && <Notice>{error}</Notice>}
      {stale && !error && (
        <Notice>
          {inline
            ? "A ficha mudou. Limpe a edição e tente novamente."
            : "A ficha foi atualizada. Cancele e abra a edição novamente."}
        </Notice>
      )}
      <div className="button-row">
        <button
          className="button primary"
          type="submit"
          disabled={busy || disabled || !dirty || stale}
        >
          {busy ? "Salvando…" : "Salvar e-mail"}
        </button>
        {(!inline || stale) && (
          <button
            className="button outline"
            type="button"
            disabled={busy}
            onClick={close}
          >
            {inline ? "Limpar edição" : "Cancelar"}
          </button>
        )}
      </div>
    </form>
  ) : (
    <>
      <span>{value || "Não informado"}</span>
      <button
        ref={editButton}
        className="text-button registration-contact-email-action"
        type="button"
        disabled={disabled}
        onClick={() => setDraft({ original: value, email: value, updatedAt })}
      >
        Editar e-mail
      </button>
    </>
  );
}
