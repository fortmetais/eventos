import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Pencil, Trash2 } from "lucide-react";
import { api, ApiError } from "../lib/api";
import type { Team } from "../lib/types";
import { Field, Notice } from "./ui";
import { Modal } from "./Modal";
import "./DepartmentCapacity.css";
export function DepartmentCapacity({
  team,
  organizationId,
  editable,
  refresh,
  campaignId,
  kind = team.kind ?? "VOLUNTEER",
  children,
  renameable = false,
}: {
  team: Team;
  organizationId: string;
  editable: boolean;
  refresh: () => void;
  campaignId?: string;
  kind?: "CAMPER" | "VOLUNTEER";
  children?: ReactNode;
  renameable?: boolean;
}) {
  const [capacity, setCapacity] = useState(
    team.capacity == null ? "" : String(team.capacity),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [renaming, setRenaming] = useState<{
    name: string;
    expectedName: string;
  } | null>(null);
  const [renameError, setRenameError] = useState("");
  const [info, setInfo] = useState("");
  const canRename = renameable && kind === "VOLUNTEER";
  const previousCapacity = useRef(
    team.capacity == null ? "" : String(team.capacity),
  );
  useEffect(() => {
    const next = team.capacity == null ? "" : String(team.capacity);
    const previous = previousCapacity.current;
    setCapacity((current) => (current === previous ? next : current));
    previousCapacity.current = next;
  }, [team.capacity]);
  useEffect(() => {
    if (!canRename) setRenaming(null);
  }, [canRename]);
  const deletionHintId = useId();
  const pending = useRef(false);
  const path = campaignId
    ? `/organizations/${organizationId}/campaigns/${campaignId}/teams/${team.id}`
    : `/organizations/${organizationId}/events/${team.eventId}/teams/${team.id}`;
  const label = kind === "CAMPER" ? "equipe" : "departamento";
  const occupied = team.occupied ?? 0;
  const deleteLabel = `Excluir ${label} ${team.name}`;
  const nameChanged = Boolean(renaming && renaming.expectedName !== team.name);
  const nextName = renaming?.name.trim().replace(/\s+/g, " ") ?? "";
  const renameDirty = Boolean(
    renaming && renaming.name !== renaming.expectedName,
  );
  async function rename(event: FormEvent) {
    event.preventDefault();
    if (
      pending.current ||
      !canRename ||
      !renaming ||
      nameChanged ||
      nextName.length < 2 ||
      nextName.length > 100 ||
      nextName === renaming.expectedName
    )
      return;
    pending.current = true;
    setBusy(true);
    setRenameError("");
    try {
      await api(
        `/organizations/${organizationId}/events/${team.eventId}/teams/${team.id}`,
        {
          method: "PATCH",
          body: { name: nextName, expectedName: renaming.expectedName },
        },
      );
      setRenaming(null);
      setInfo("Nome do departamento atualizado.");
      refresh();
    } catch (error) {
      setRenameError((error as Error).message);
      if (error instanceof ApiError && error.status === 409) refresh();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await api(path, {
        method: "PUT",
        body: { capacity: Number(capacity) },
      });
      refresh();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function remove() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await api(path, { method: "DELETE" });
      setConfirmingDelete(false);
      refresh();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="department-capacity">
      <div className="department-capacity-summary">
        <strong>{team.name}</strong>
        <p>
          {occupied} alocados ·{" "}
          {team.available == null
            ? "Vagas a definir"
            : `${team.available} disponíveis de ${team.capacity}`}
        </p>
        {editable && occupied > 0 && (
          <small id={deletionHintId}>
            Há participantes vinculados a{" "}
            {kind === "CAMPER" ? "esta equipe" : "este departamento"}.
          </small>
        )}
      </div>
      {(editable || canRename) && (
        <div className="department-capacity-actions">
          {editable && (
            <form onSubmit={save} className="department-capacity-form">
              <Field label="Vagas">
                <input
                  type="number"
                  aria-label={`Vagas de ${team.name}`}
                  required
                  min={occupied}
                  max={100000}
                  step={1}
                  value={capacity}
                  disabled={busy}
                  onChange={(event) => setCapacity(event.target.value)}
                />
              </Field>
              <button
                className="button outline"
                disabled={busy || capacity === ""}
                aria-label={`Salvar vagas de ${team.name}`}
              >
                Salvar vagas
              </button>
            </form>
          )}
          {canRename && (
            <button
              type="button"
              className="button outline department-capacity-rename"
              disabled={busy}
              aria-label={`Editar nome do departamento ${team.name}`}
              title="Editar nome"
              onClick={() => {
                setRenameError("");
                setInfo("");
                setConfirmingDelete(false);
                setRenaming({ name: team.name, expectedName: team.name });
              }}
            >
              <Pencil size={17} aria-hidden="true" />
            </button>
          )}
          {editable && (
            <button
              type="button"
              className="button outline department-capacity-delete"
              disabled={busy || occupied > 0 || confirmingDelete}
              aria-label={deleteLabel}
              aria-describedby={occupied > 0 ? deletionHintId : undefined}
              title={deleteLabel}
              onClick={() => {
                setError("");
                setConfirmingDelete(true);
              }}
            >
              <Trash2 size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
      {editable && confirmingDelete && (
        <div className="department-capacity-confirmation">
          <p>Excluir {team.name} e suas vagas?</p>
          <div className="button-row">
            <button
              type="button"
              className="text-button danger"
              disabled={busy}
              onClick={() => void remove()}
            >
              Confirmar exclusão
            </button>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => setConfirmingDelete(false)}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      {error && <Notice>{error}</Notice>}
      {info && <Notice kind="success">{info}</Notice>}
      {renaming && canRename && (
        <Modal
          title="Editar departamento"
          dirty={renameDirty && !busy}
          onClose={() => {
            if (!busy) setRenaming(null);
          }}
        >
          <form className="department-rename-form" onSubmit={rename}>
            <Field label="Nome do departamento" required>
              <input
                type="text"
                aria-label="Nome do departamento"
                value={renaming.name}
                required
                minLength={2}
                maxLength={100}
                disabled={busy}
                onChange={(event) => {
                  const name = event.currentTarget.value;
                  setRenaming((current) =>
                    current ? { ...current, name } : current,
                  );
                }}
              />
            </Field>
            <p>
              Fichas já enviadas e seus registros históricos serão preservados.
              Para atualizar as preferências de novas inscrições, publique uma
              nova versão da ficha.
            </p>
            {nameChanged && (
              <Notice kind="info">
                O nome atual é “{team.name}”. Seu texto foi preservado. Confira
                o nome atual antes de salvar.
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() =>
                    setRenaming((current) =>
                      current
                        ? { ...current, expectedName: team.name }
                        : current,
                    )
                  }
                >
                  Confirmar nome atual
                </button>
              </Notice>
            )}
            {renameError && <Notice>{renameError}</Notice>}
            <div className="button-row">
              <button
                type="button"
                className="button outline"
                disabled={busy}
                onClick={() => setRenaming(null)}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={
                  busy ||
                  nameChanged ||
                  nextName.length < 2 ||
                  nextName.length > 100 ||
                  nextName === renaming.expectedName
                }
              >
                {busy ? "Salvando…" : "Salvar nome"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {children && (
        <div className="department-coordination-content">{children}</div>
      )}
    </div>
  );
}
