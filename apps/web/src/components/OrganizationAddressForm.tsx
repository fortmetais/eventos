import { useRef, useState, type FormEvent } from "react";
import { api, apiFieldErrorMessage } from "../lib/api";
import {
  organizationPath,
  type OrganizationAddress,
} from "../lib/organization-address";
import type { Organization } from "../lib/types";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import { Field, Notice } from "./ui";

function suggestAddress(name: string) {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, 80)
    .replace(/-$/, "");
}

export function OrganizationAddressForm({
  organization,
  onSaved,
  onClose,
  onBusyChange,
}: {
  organization: Pick<Organization, "id" | "name" | "slug">;
  onSaved: (address: OrganizationAddress) => void;
  onClose: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [expectedSlug] = useState(organization.slug ?? null);
  const [draft, setDraft] = useState(expectedSlug ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const slug = draft.trim();
  const suggestion = suggestAddress(organization.name);
  const validAddress =
    slug.length >= 3 &&
    slug.length <= 80 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) &&
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(slug);
  const dirty = draft !== (expectedSlug ?? "");
  const { run, markSaved } = useUnsavedChanges(dirty, { busy });

  function changeDraft(value: string) {
    setDraft(value.toLowerCase());
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || !validAddress || slug === expectedSlug) return;
    saving.current = true;
    setBusy(true);
    onBusyChange(true);
    setError("");
    try {
      const address = await api<OrganizationAddress>(
        `/organizations/${organization.id}/url`,
        { method: "PUT", body: { slug, expectedSlug } },
      );
      markSaved();
      onSaved(address);
    } catch (reason) {
      setError(apiFieldErrorMessage(reason) || (reason as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  }

  return (
    <form
      className="panel organization-form"
      onSubmit={save}
      aria-label="Editar endereço personalizado"
    >
      <h2>Endereço personalizado</h2>
      {error && <Notice>{error}</Notice>}
      <fieldset disabled={busy}>
        <Field
          label="Endereço personalizado"
          required
          hint="Use de 3 a 80 caracteres, com letras minúsculas, números e hífens entre as palavras."
          error={
            slug && !validAddress
              ? "Escolha um endereço curto no formato nome-da-organizacao."
              : undefined
          }
        >
          <input
            name="slug"
            required
            minLength={3}
            maxLength={80}
            spellCheck={false}
            autoCapitalize="none"
            autoComplete="off"
            placeholder={suggestion || "nome-da-organizacao"}
            value={draft}
            onChange={(event) => changeDraft(event.target.value)}
          />
        </Field>
        {suggestion.length >= 3 && slug !== suggestion && (
          <button
            type="button"
            className="text-button"
            onClick={() => changeDraft(suggestion)}
          >
            Usar sugestão
          </button>
        )}
        <p className="muted">
          Prévia do link{" "}
          <strong style={{ overflowWrap: "anywhere" }}>
            {window.location.host}
            {organizationPath({
              id: organization.id,
              slug: validAddress ? slug : expectedSlug,
            })}
          </strong>
        </p>
        <p className="muted">
          Links antigos continuarão abrindo a mesma organização.
        </p>
        <div className="button-row">
          <button
            className="button primary"
            disabled={!validAddress || slug === expectedSlug}
          >
            {busy ? "Salvando…" : "Salvar endereço"}
          </button>
          <button
            type="button"
            className="button outline"
            onClick={() => void run(onClose)}
          >
            Fechar
          </button>
        </div>
      </fieldset>
    </form>
  );
}
