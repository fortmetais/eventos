import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { useRemote } from "../lib/hooks";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import type { OrganizationPlatformTemplates } from "../../../api/src/modules/platform-admin/platform-admin.contracts";
import { Field, Loading, Notice } from "./ui";

export function PlatformEventTypePicker({
  organizationId,
  onCopied,
  disabled = false,
  onBusyChange,
}: {
  organizationId: string;
  onCopied: (type: { id: string; name: string }) => void;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const remote = useRemote<OrganizationPlatformTemplates>(
    open ? `/organizations/${organizationId}/platform-templates` : null,
  );
  const mounted = useRef(true);
  const currentOrganization = useRef(organizationId);
  currentOrganization.current = organizationId;
  useEffect(() => {
    setOpen(false);
    setSelected("");
    setError("");
  }, [organizationId]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function copy() {
    if (!selected || busy || disabled) return;
    setBusy(true);
    setError("");
    onBusyChange?.(true);
    try {
      const result = await api<{ id: string; name: string }>(
        `/organizations/${organizationId}/platform-event-types/${encodeURIComponent(selected)}/copy`,
        { method: "POST" },
      );
      if (mounted.current && currentOrganization.current === organizationId) {
        onCopied(result);
        setOpen(false);
        setSelected("");
      }
    } catch (failure) {
      if (mounted.current)
        setError(
          failure instanceof Error
            ? failure.message
            : "Não foi possível copiar o tipo de evento.",
        );
    } finally {
      if (mounted.current) setBusy(false);
      onBusyChange?.(false);
    }
  }
  return (
    <div className="platform-template-picker">
      <button
        type="button"
        className="text-button"
        disabled={busy || disabled}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        Usar tipo da plataforma
      </button>
      {open && (
        <div className="panel">
          {remote.loading && <Loading />}
          {(remote.error || error) && <Notice>{error || remote.error}</Notice>}
          {remote.data && (
            <>
              <Field label="Tipo compartilhado">
                <select
                  value={selected}
                  disabled={busy || disabled}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  <option value="">Selecione um tipo</option>
                  {remote.data.eventTypes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </Field>
              {remote.data.eventTypes.length === 0 && (
                <p className="muted">
                  Não há tipos compartilhados disponíveis. Você pode preencher o
                  tipo manualmente.
                </p>
              )}
              <button
                type="button"
                className="button outline"
                onClick={() => void copy()}
                disabled={!selected || busy || disabled}
              >
                {busy ? "Copiando…" : "Copiar tipo para a organização"}
              </button>
              <p className="muted">
                A cópia não altera eventos existentes. Depois, conclua o
                cadastro do novo evento.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
export function PlatformMessagePicker({
  organizationId,
  kind,
  dirty,
  disabled,
  onChoose,
}: {
  organizationId: string;
  kind: "CAMPER" | "VOLUNTEER";
  dirty: boolean;
  disabled: boolean;
  onChoose: (body: string) => void;
}) {
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState("");
  const remote = useRemote<OrganizationPlatformTemplates>(
    open ? `/organizations/${organizationId}/platform-templates` : null,
  );
  const { run } = useUnsavedChanges(dirty, { busy: disabled });
  useEffect(() => {
    setOpen(false);
    setSelected("");
  }, [organizationId, kind]);
  const templates =
    remote.data?.messageTemplates.filter(
      (template) => template.kind === kind,
    ) ?? [];
  return (
    <div className="platform-template-picker">
      <button
        className="text-button"
        type="button"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
      >
        Usar modelo da plataforma
      </button>
      {open && (
        <div className="panel">
          {remote.loading && <Loading />}
          {remote.error && <Notice>{remote.error}</Notice>}
          {remote.data && (
            <>
              <Field label="Modelo compartilhado">
                <select
                  value={selected}
                  disabled={disabled}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  <option value="">Selecione um modelo</option>
                  {templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </select>
              </Field>
              {templates.length === 0 && (
                <p className="muted">
                  Não há modelos compartilhados para este público.
                </p>
              )}
              <button
                type="button"
                className="button outline"
                disabled={!selected || disabled}
                onClick={() => {
                  const template = templates.find(
                    (value) => value.id === selected,
                  );
                  if (template)
                    void run(() => {
                      onChoose(template.body);
                      setOpen(false);
                      setSelected("");
                    });
                }}
              >
                Aplicar ao rascunho
              </button>
              <p className="muted">
                Confira a prévia e use Salvar para gravar. Nenhuma mensagem será
                enviada.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
