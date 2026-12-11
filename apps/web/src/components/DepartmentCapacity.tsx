import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { api } from "../lib/api";
import type { Team } from "../lib/types";
import { Field, Notice } from "./ui";
import "./DepartmentCapacity.css";
export function DepartmentCapacity({
  team,
  organizationId,
  editable,
  refresh,
  campaignId,
  kind = team.kind ?? "VOLUNTEER",
  children,
}: {
  team: Team;
  organizationId: string;
  editable: boolean;
  refresh: () => void;
  campaignId?: string;
  kind?: "CAMPER" | "VOLUNTEER";
  children?: ReactNode;
}) {
  const [capacity, setCapacity] = useState(
    team.capacity == null ? "" : String(team.capacity),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const deletionHintId = useId();
  const pending = useRef(false);
  const path = campaignId
    ? `/organizations/${organizationId}/campaigns/${campaignId}/teams/${team.id}`
    : `/organizations/${organizationId}/events/${team.eventId}/teams/${team.id}`;
  const label = kind === "CAMPER" ? "equipe" : "departamento";
  const occupied = team.occupied ?? 0;
  const deleteLabel = `Excluir ${label} ${team.name}`;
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
      {editable && (
        <div className="department-capacity-actions">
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
      {children && (
        <div className="department-coordination-content">{children}</div>
      )}
    </div>
  );
}
