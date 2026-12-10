import { useState } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";
import { CheckCheck, RefreshCw, RotateCcw, Users, X } from "lucide-react";
import { useOrganization } from "./Organization";
import { useAuth } from "../lib/auth";
import { api, ApiError, apiFieldErrorMessage } from "../lib/api";
import { useRemote } from "../lib/hooks";
import { eventReference, findEventByReference } from "../lib/event-presentation";
import { useCanonicalEventSearch } from "../lib/useCanonicalEventSearch";
import { canOrganizationAction, hasOrganizationAction } from "../lib/organization-permissions";
import type { EventEdition } from "../lib/types";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import {
  BackLink,
  Empty,
  Field,
  Loading,
  Notice,
  PageHeading,
} from "../components/ui";
import { Modal } from "../components/Modal";
import {
  meetingBase,
  meetingDateFields,
  meetingDateTime,
  meetingStartsAt,
  meetingStatusLabels,
  presenceLabels,
  type MeetingAttendee,
  type MeetingDetail as MeetingData,
  type MeetingPresence,
  type MeetingRosterPreview,
} from "../lib/meetings";
import "./Meetings.css";

export function MeetingDetail() {
  const context = useOrganization();
  const auth = useAuth();
  const { meetingId } = useParams();
  const { hash } = useLocation();
  const [params] = useSearchParams();
  const reference = params.get("evento");
  const events = useRemote<EventEdition[]>(
    reference &&
      auth.meetingsEnabled &&
      hasOrganizationAction(context, "meeting.read")
      ? `/organizations/${context.organizationId}/events`
      : null,
  );
  const resolved = findEventByReference(events.data, reference);
  const event =
    resolved && canOrganizationAction(context, "meeting.read", resolved.id)
      ? resolved
      : undefined;
  useCanonicalEventSearch(event);
  const path =
    event && meetingId && auth.meetingsEnabled
      ? `${meetingBase(context.organizationId, event.id)}/${meetingId}`
      : null;
  const remote = useRemote<MeetingData>(path);
  const backParams = new URLSearchParams(params);
  if (event) backParams.set("evento", eventReference(event));
  const backPath = `/organizacao/${context.organizationId}/reunioes${backParams.size ? `?${backParams}` : ""}${hash}`;
  if (!auth.meetingsEnabled)
    return (
      <Notice kind="info">O módulo de reuniões ainda não está ativado.</Notice>
    );
  if (!reference)
    return (
      <>
        <BackLink to={backPath}>Voltar às reuniões</BackLink>
        <Notice>Selecione o evento para consultar esta reunião.</Notice>
      </>
    );
  if (events.loading || remote.loading) return <Loading />;
  if (!event || events.error || remote.error)
    return (
      <>
        <BackLink to={backPath}>Voltar às reuniões</BackLink>
        <Notice>
          {events.error ||
            remote.error ||
            "Evento indisponível para o seu acesso."}
        </Notice>
      </>
    );
  return remote.data && path ? (
    <MeetingWorkspace
      key={path}
      path={path}
      backPath={backPath}
      data={remote.data}
      setData={remote.setData}
    />
  ) : null;
}

function metadata(data: MeetingData) {
  return {
    title: data.meeting.title,
    ...meetingDateFields(data.meeting.startsAt),
    notes: data.meeting.notes,
  };
}

function MeetingWorkspace({
  path,
  backPath,
  data,
  setData,
}: {
  path: string;
  backPath: string;
  data: MeetingData;
  setData: (data: MeetingData) => void;
}) {
  const [draft, setDraft] = useState(() => metadata(data));
  const [metadataBase, setMetadataBase] = useState(() => ({
    values: metadata(data),
    revision: data.meeting.revision,
  }));
  const [noteDrafts, setNoteDrafts] = useState<
    Record<string, { value: string; baseValue: string; revision: number }>
  >({});
  const [review, setReview] = useState<"metadata" | string | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [presence, setPresence] = useState("");
  const [roster, setRoster] = useState<MeetingRosterPreview | null>(null);
  const [lifecycle, setLifecycle] = useState<
    "complete" | "reopen" | "cancel" | null
  >(null);
  const saved = metadataBase.values;
  const metadataDirty = (Object.keys(saved) as (keyof typeof saved)[]).some(
    (key) => draft[key] !== saved[key],
  );
  const notesDirty = Object.values(noteDrafts).some(
    (note) => note.value !== note.baseValue,
  );
  const { run, markSaved } = useUnsavedChanges(metadataDirty || notesDirty, {
    busy: Boolean(busy),
  });
  const meeting = data.meeting;
  const editable = data.capabilities.edit && meeting.status === "OPEN";
  const active = data.attendees.filter((person) => !person.excludedAt);
  const normalized = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-BR");
  const visible = active.filter(
    (person) =>
      normalized(person.name).includes(normalized(search)) &&
      (!presence || person.presence === presence),
  );
  function acceptData(updated: MeetingData) {
    const incoming = metadata(updated);
    if (!metadataDirty) {
      setDraft(incoming);
    }
    // Attendance changes may advance the meeting/row revision without changing
    // the edited fields. Rebase only when those fields still match the snapshot.
    if (
      !metadataDirty ||
      (Object.keys(saved) as (keyof typeof saved)[]).every(
        (key) => incoming[key] === saved[key],
      )
    )
      setMetadataBase({ values: incoming, revision: updated.meeting.revision });
    setNoteDrafts((previous) =>
      Object.fromEntries(
        Object.entries(previous).map(([id, note]) => {
          const incomingPerson = updated.attendees.find(
            (person) => person.id === id,
          );
          return [
            id,
            incomingPerson?.notes === note.baseValue
              ? { ...note, revision: incomingPerson.revision }
              : note,
          ];
        }),
      ),
    );
    setData(updated);
  }
  function resetDrafts(updated: MeetingData) {
    setDraft(metadata(updated));
    setMetadataBase({
      values: metadata(updated),
      revision: updated.meeting.revision,
    });
    setNoteDrafts({});
  }
  function reject(error: unknown) {
    if (error instanceof ApiError && [401, 403, 404].includes(error.status))
      setDenied(true);
    setError(apiFieldErrorMessage(error) || (error as Error).message);
  }

  async function update(body: unknown, suffix = "", operation = "meeting") {
    if (busy) return null;
    setBusy(operation);
    setError("");
    setSuccess("");
    try {
      const updated = await api<MeetingData>(`${path}${suffix}`, {
        method:
          suffix === "/lifecycle" || suffix === "/roster" ? "POST" : "PATCH",
        body,
      });
      acceptData(updated);
      return updated;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        try {
          acceptData(await api<MeetingData>(path));
        } catch (refreshError) {
          if (
            refreshError instanceof ApiError &&
            [401, 403, 404].includes(refreshError.status)
          )
            setDenied(true);
        }
        setError(
          `${error.message} Seus textos não salvos foram preservados. Confira os dados atualizados antes de salvar novamente.`,
        );
      } else reject(error);
      return null;
    } finally {
      setBusy("");
    }
  }
  async function saveMetadata() {
    const startsAt = meetingStartsAt(draft.date, draft.time);
    if (!startsAt || !draft.title.trim()) {
      setError("Informe o título, uma data e um horário válidos.");
      return;
    }
    const updated = await update({
      revision: metadataBase.revision,
      title: draft.title.trim(),
      startsAt,
      notes: draft.notes,
    });
    if (updated) {
      setDraft(metadata(updated));
      setMetadataBase({
        values: metadata(updated),
        revision: updated.meeting.revision,
      });
      setSuccess("Informações da reunião salvas.");
    }
  }
  async function savePerson(
    person: MeetingAttendee,
    body: { presence?: MeetingPresence; notes?: string },
  ) {
    const updated = await update(
      {
        revision:
          body.notes !== undefined
            ? (noteDrafts[person.id]?.revision ?? person.revision)
            : person.revision,
        ...body,
      },
      `/attendees/${person.id}`,
      person.id,
    );
    if (updated) {
      if (body.notes !== undefined)
        setNoteDrafts((previous) => {
          const next = { ...previous };
          delete next[person.id];
          return next;
        });
      setSuccess(
        body.notes === undefined
          ? `Presença de ${person.name} salva.`
          : `Observação de ${person.name} salva.`,
      );
    }
  }
  async function refresh() {
    if (busy) return;
    await run(async () => {
      setBusy("refresh");
      setError("");
      setSuccess("");
      try {
        const updated = await api<MeetingData>(path);
        setData(updated);
        resetDrafts(updated);
        markSaved();
      } catch (error) {
        reject(error);
      } finally {
        setBusy("");
      }
    });
  }
  async function rosterPreview() {
    if (busy) return;
    await run(async () => {
      resetDrafts(data);
      markSaved();
      setBusy("roster");
      setError("");
      setSuccess("");
      try {
        setRoster(
          await api<MeetingRosterPreview>(`${path}/roster-preview`, {
            method: "POST",
            body: { revision: meeting.revision },
          }),
        );
      } catch (error) {
        reject(error);
      } finally {
        setBusy("");
      }
    });
  }
  async function changeStatus() {
    if (!lifecycle) return;
    const action = lifecycle;
    await run(async () => {
      const updated = await update(
        { revision: meeting.revision, action },
        "/lifecycle",
      );
      if (updated) {
        resetDrafts(updated);
        markSaved();
        setLifecycle(null);
        setSuccess(
          action === "complete"
            ? "Reunião concluída."
            : action === "reopen"
              ? "Reunião reaberta."
              : "Reunião cancelada. O histórico foi preservado.",
        );
      }
    });
  }

  if (denied)
    return (
      <>
        <BackLink to={backPath}>Voltar às reuniões</BackLink>
        <Notice>
          {error || "Esta reunião não está disponível para o seu acesso atual."}
        </Notice>
      </>
    );
  return (
    <div className="meetings-page">
      <BackLink to={backPath}>Voltar às reuniões</BackLink>
      <PageHeading
        title={meeting.title}
        action={
          <button
            type="button"
            className="button outline icon-button"
            aria-label="Atualizar reunião"
            disabled={Boolean(busy)}
            onClick={() => void refresh()}
          >
            <RefreshCw size={18} aria-hidden="true" />
          </button>
        }
      >
        {meeting.groupLabel} · {meetingDateTime(meeting.startsAt)} (Brasília)
      </PageHeading>
      <div className="meeting-heading-status">
        <span
          className={`meeting-status meeting-status--${meeting.status.toLowerCase()}`}
        >
          {meetingStatusLabels[meeting.status]}
        </span>
        <small>
          A chamada desta reunião é independente da confirmação de participação
          no evento.
        </small>
      </div>
      {error && <Notice>{error}</Notice>}
      {success && <Notice kind="success">{success}</Notice>}
      <section
        className="panel meeting-information"
        aria-label="Informações da reunião"
      >
        <div className="meetings-detail-fields">
          <Field label="Título da reunião" required>
            <input
              required
              maxLength={180}
              value={draft.title}
              disabled={!editable || Boolean(busy)}
              onChange={(event) =>
                setDraft({ ...draft, title: event.target.value })
              }
            />
          </Field>
          <Field label="Data" required>
            <input
              type="date"
              required
              value={draft.date}
              disabled={!editable || Boolean(busy)}
              onChange={(event) =>
                setDraft({ ...draft, date: event.target.value })
              }
            />
          </Field>
          <Field label="Horário" required hint="Horário de Brasília">
            <input
              type="time"
              required
              value={draft.time}
              disabled={!editable || Boolean(busy)}
              onChange={(event) =>
                setDraft({ ...draft, time: event.target.value })
              }
            />
          </Field>
        </div>
        <Field label="Observação geral">
          <textarea
            rows={3}
            maxLength={5000}
            value={draft.notes}
            disabled={!editable || Boolean(busy)}
            onChange={(event) =>
              setDraft({ ...draft, notes: event.target.value })
            }
          />
        </Field>
        {editable && (
          <div className="button-row">
            <button
              type="button"
              className="button primary"
              disabled={!metadataDirty || Boolean(busy)}
              onClick={() => void saveMetadata()}
            >
              {busy === "meeting" ? "Salvando…" : "Salvar informações"}
            </button>
            {metadataDirty && <small>Alterações ainda não salvas.</small>}
            {metadataDirty && metadataBase.revision !== meeting.revision && (
              <button
                type="button"
                className="button outline"
                disabled={Boolean(busy)}
                onClick={() => setReview("metadata")}
              >
                Revisar versão atual
              </button>
            )}
          </div>
        )}
      </section>
      <section
        className="panel meeting-attendance"
        aria-labelledby="meeting-attendance-title"
      >
        <div className="meeting-attendance-heading">
          <div>
            <h2 id="meeting-attendance-title">Lista de presença</h2>
            <p>
              {meeting.counts.total} participantes ·{" "}
              <strong>{meeting.counts.present} presentes</strong> ·{" "}
              {meeting.counts.absent} ausentes · {meeting.counts.notMarked} sem
              marcação
            </p>
          </div>
          {editable && (
            <button
              type="button"
              className="button outline"
              disabled={Boolean(busy)}
              onClick={() => void rosterPreview()}
            >
              <Users size={17} aria-hidden="true" />
              Atualizar participantes
            </button>
          )}
        </div>
        <div className="meetings-attendee-filters">
          <Field label="Pesquisar participante">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Nome do participante"
            />
          </Field>
          <Field label="Presença">
            <select
              value={presence}
              onChange={(event) => setPresence(event.target.value)}
            >
              <option value="">Todas</option>
              {Object.entries(presenceLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="meeting-attendees">
          {visible.map((person) => (
            <AttendeeRow
              key={person.id}
              person={person}
              draft={noteDrafts[person.id]?.value ?? person.notes}
              editable={editable}
              busy={Boolean(busy)}
              saving={busy === person.id}
              conflict={Boolean(
                noteDrafts[person.id] &&
                noteDrafts[person.id].value !==
                  noteDrafts[person.id].baseValue &&
                noteDrafts[person.id].revision !== person.revision,
              )}
              onReview={() => setReview(person.id)}
              onNote={(value) =>
                setNoteDrafts((previous) => {
                  const existing = previous[person.id];
                  const base =
                    existing && existing.value !== existing.baseValue
                      ? existing
                      : { baseValue: person.notes, revision: person.revision };
                  return { ...previous, [person.id]: { ...base, value } };
                })
              }
              onSave={(body) => void savePerson(person, body)}
            />
          ))}
          {!visible.length && (
            <Empty title="Nenhum participante encontrado">
              Ajuste a pesquisa ou atualize a lista de participantes.
            </Empty>
          )}
        </div>
        {data.attendees.some((person) => person.excludedAt) && (
          <details className="meeting-excluded">
            <summary>
              Participantes removidos da lista (
              {data.attendees.filter((person) => person.excludedAt).length})
            </summary>
            <ul>
              {data.attendees
                .filter((person) => person.excludedAt)
                .map((person) => (
                  <li key={person.id}>{person.name}</li>
                ))}
            </ul>
          </details>
        )}
      </section>
      <section
        className="panel meeting-lifecycle"
        aria-label="Situação da reunião"
      >
        {editable && (
          <>
            <button
              type="button"
              className="button primary"
              disabled={Boolean(busy)}
              onClick={() => setLifecycle("complete")}
            >
              <CheckCheck size={18} aria-hidden="true" />
              Concluir reunião
            </button>
            <button
              type="button"
              className="button outline"
              disabled={Boolean(busy)}
              onClick={() => setLifecycle("cancel")}
            >
              <X size={18} aria-hidden="true" />
              Cancelar reunião
            </button>
          </>
        )}
        {meeting.status === "COMPLETED" && data.capabilities.reopen && (
          <button
            type="button"
            className="button outline"
            disabled={Boolean(busy)}
            onClick={() => setLifecycle("reopen")}
          >
            <RotateCcw size={18} aria-hidden="true" />
            Reabrir reunião
          </button>
        )}
        {meeting.status !== "OPEN" && (
          <p>
            {meeting.status === "COMPLETED"
              ? "Reunião concluída. Reabra para corrigir a chamada."
              : "Reunião cancelada. Os registros foram preservados."}
          </p>
        )}
      </section>
      <section className="panel meeting-history">
        <details>
          <summary>Histórico de alterações ({data.history.length})</summary>
          <ol>
            {data.history.map((entry) => (
              <li key={entry.id}>
                <strong>{historyLabel(entry.action)}</strong>
                <small>
                  {entry.actorName} · {meetingDateTime(entry.createdAt)}
                </small>
                {historyChanges(entry.details).map((change, index) => (
                  <p key={index}>{change}</p>
                ))}
              </li>
            ))}
          </ol>
        </details>
      </section>
      {review && (
        <Modal title="Revisar versão atual" onClose={() => setReview(null)}>
          <p>
            Confira o que está salvo antes de usar esta revisão para uma nova
            gravação. Seu texto permanece disponível.
          </p>
          <div className="meeting-conflict-comparison">
            {review === "metadata" ? (
              <>
                <h3>Salvo atualmente</h3>
                <p>
                  <strong>{meeting.title}</strong> ·{" "}
                  {meetingDateTime(meeting.startsAt)}
                </p>
                <p>{meeting.notes || "Sem observação."}</p>
                <h3>Suas alterações</h3>
                <p>
                  <strong>{draft.title}</strong> · {draft.date} {draft.time}
                </p>
                <p>{draft.notes || "Sem observação."}</p>
              </>
            ) : (
              <>
                <h3>Observação salva atualmente</h3>
                <p>
                  {data.attendees.find((person) => person.id === review)
                    ?.notes || "Sem observação."}
                </p>
                <h3>Sua observação</h3>
                <p>{noteDrafts[review]?.value || "Sem observação."}</p>
              </>
            )}
          </div>
          <div className="button-row">
            <button
              type="button"
              className="button primary"
              onClick={() => {
                if (review === "metadata")
                  setMetadataBase({
                    values: metadata(data),
                    revision: meeting.revision,
                  });
                else {
                  const person = data.attendees.find(
                    (item) => item.id === review,
                  );
                  if (person)
                    setNoteDrafts((previous) => ({
                      ...previous,
                      [person.id]: {
                        value: previous[person.id]?.value ?? person.notes,
                        baseValue: person.notes,
                        revision: person.revision,
                      },
                    }));
                }
                setReview(null);
              }}
            >
              Manter meu texto nesta revisão
            </button>
            <button
              type="button"
              className="button outline"
              onClick={() => setReview(null)}
            >
              Continuar revisando
            </button>
          </div>
        </Modal>
      )}
      {roster && (
        <RosterReview
          preview={roster}
          busy={Boolean(busy)}
          onClose={() => {
            if (!busy) setRoster(null);
          }}
          onConfirm={async (addKeys, removeIds) => {
            const updated = await update(
              { revision: roster.revision, addKeys, removeIds },
              "/roster",
              "roster",
            );
            if (updated) {
              setRoster(null);
              setSuccess(
                "Lista de participantes atualizada. As marcações anteriores foram preservadas.",
              );
            }
          }}
        />
      )}
      {lifecycle && (
        <Modal
          title={
            lifecycle === "complete"
              ? "Concluir reunião?"
              : lifecycle === "reopen"
                ? "Reabrir reunião?"
                : "Cancelar reunião?"
          }
          onClose={() => {
            if (!busy) setLifecycle(null);
          }}
        >
          <p>
            {lifecycle === "complete"
              ? "A chamada e as observações ficarão disponíveis para consulta. Será necessário reabrir para fazer alterações."
              : lifecycle === "reopen"
                ? "A chamada e as observações poderão ser editadas novamente pelos gestores autorizados."
                : "A reunião ficará somente para consulta. Participantes, chamada e histórico serão preservados."}
          </p>
          {lifecycle === "complete" && meeting.counts.notMarked > 0 && (
            <Notice kind="info">
              Há {meeting.counts.notMarked} participantes sem marcação. Eles
              continuarão como “Não marcada”.
            </Notice>
          )}
          <div className="button-row">
            <button
              type="button"
              className="button primary"
              disabled={Boolean(busy)}
              onClick={() => void changeStatus()}
            >
              {busy
                ? "Salvando…"
                : lifecycle === "complete"
                  ? "Concluir reunião"
                  : lifecycle === "reopen"
                    ? "Reabrir reunião"
                    : "Cancelar reunião"}
            </button>
            <button
              type="button"
              className="button outline"
              disabled={Boolean(busy)}
              onClick={() => setLifecycle(null)}
            >
              Voltar
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function AttendeeRow({
  person,
  draft,
  editable,
  busy,
  saving,
  conflict,
  onReview,
  onNote,
  onSave,
}: {
  person: MeetingAttendee;
  draft: string;
  editable: boolean;
  busy: boolean;
  saving: boolean;
  conflict: boolean;
  onReview: () => void;
  onNote: (notes: string) => void;
  onSave: (body: { presence?: MeetingPresence; notes?: string }) => void;
}) {
  return (
    <article className="meeting-attendee" aria-label={person.name}>
      <div className="meeting-attendee-main">
        <div className="meeting-attendee-name">
          <strong>{person.name}</strong>
          <small>
            {[person.protocol, person.groupLabel].filter(Boolean).join(" · ")}
          </small>
          {person.outsideGroup && (
            <small className="meeting-outside">
              Fora do grupo atual · registro preservado
            </small>
          )}
        </div>
        <div
          className="meeting-presence-buttons"
          role="group"
          aria-label={`Presença de ${person.name}`}
        >
          {(Object.entries(presenceLabels) as [MeetingPresence, string][]).map(
            ([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={person.presence === value}
                className={`meeting-presence meeting-presence--${value.toLowerCase()}`}
                disabled={!editable || busy}
                onClick={() => {
                  if (person.presence !== value) onSave({ presence: value });
                }}
              >
                {label}
              </button>
            ),
          )}
        </div>
      </div>
      <details className="meeting-person-notes">
        <summary>
          Observação{person.notes ? " registrada" : " individual"}
          {draft !== person.notes ? " · não salva" : ""}
        </summary>
        <Field label={`Observação de ${person.name}`}>
          <textarea
            rows={2}
            maxLength={5000}
            value={draft}
            disabled={!editable || busy}
            onChange={(event) => onNote(event.target.value)}
          />
        </Field>
        {editable && (
          <div className="button-row">
            <button
              type="button"
              className="button outline"
              disabled={busy || draft === person.notes}
              onClick={() => onSave({ notes: draft })}
            >
              {saving ? "Salvando…" : "Salvar observação"}
            </button>
            {conflict && (
              <button
                type="button"
                className="button outline"
                disabled={busy}
                onClick={onReview}
              >
                Revisar observação atual
              </button>
            )}
          </div>
        )}
      </details>
    </article>
  );
}

function RosterReview({
  preview,
  busy,
  onClose,
  onConfirm,
}: {
  preview: MeetingRosterPreview;
  busy: boolean;
  onClose: () => void;
  onConfirm: (addKeys: string[], removeIds: string[]) => Promise<void>;
}) {
  const [addKeys, setAddKeys] = useState(
    preview.additions.map((person) => person.identityKey),
  );
  const [removeIds, setRemoveIds] = useState<string[]>([]);
  return (
    <Modal title="Atualizar participantes" onClose={onClose}>
      <p>
        Confira as diferenças em relação ao grupo atual. A chamada e as
        observações já registradas serão preservadas.
      </p>
      {!preview.additions.length && !preview.departures.length && (
        <Notice kind="info">A lista já corresponde ao grupo atual.</Notice>
      )}
      {preview.additions.length > 0 && (
        <fieldset className="meeting-candidate-checks">
          <legend>Adicionar à reunião</legend>
          {preview.additions.map((person) => (
            <label key={person.identityKey}>
              <input
                type="checkbox"
                disabled={busy}
                checked={addKeys.includes(person.identityKey)}
                onChange={(event) =>
                  setAddKeys((previous) =>
                    event.target.checked
                      ? [...previous, person.identityKey]
                      : previous.filter((key) => key !== person.identityKey),
                  )
                }
              />
              <span>
                {person.name}
                <small>{person.groupLabel}</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {preview.departures.length > 0 && (
        <fieldset className="meeting-candidate-checks">
          <legend>Não pertencem mais ao grupo</legend>
          {preview.departures.map((person) => {
            const protectedRow =
              person.presence !== "NOT_MARKED" || Boolean(person.notes.trim());
            return (
              <label key={person.id}>
                <input
                  type="checkbox"
                  disabled={busy || protectedRow}
                  checked={removeIds.includes(person.id)}
                  onChange={(event) =>
                    setRemoveIds((previous) =>
                      event.target.checked
                        ? [...previous, person.id]
                        : previous.filter((id) => id !== person.id),
                    )
                  }
                />
                <span>
                  {person.name}
                  <small>
                    {protectedRow
                      ? "Registro preservado: possui chamada ou observação."
                      : "Marque para remover da lista vigente; o histórico será preservado."}
                  </small>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      <div className="button-row">
        <button
          type="button"
          className="button primary"
          disabled={
            busy ||
            (!addKeys.length && !removeIds.length && !preview.departures.length)
          }
          onClick={() => void onConfirm(addKeys, removeIds)}
        >
          {busy ? "Atualizando…" : "Aplicar atualização"}
        </button>
        <button
          type="button"
          className="button outline"
          disabled={busy}
          onClick={onClose}
        >
          Voltar
        </button>
      </div>
    </Modal>
  );
}

function historyLabel(action: string) {
  const labels: Record<string, string> = {
    MEETING_CREATED: "Reunião criada",
    MEETING_UPDATED: "Informações da reunião alteradas",
    MEETING_ATTENDANCE_UPDATED: "Presença ou observação alterada",
    MEETING_ATTENDEE_UPDATED: "Presença ou observação alterada",
    MEETING_ROSTER_UPDATED: "Lista de participantes atualizada",
    MEETING_COMPLETED: "Reunião concluída",
    MEETING_REOPENED: "Reunião reaberta",
    MEETING_CANCELLED: "Reunião cancelada",
  };
  return (
    labels[action.toUpperCase().replace(/[.:-]/g, "_")] ??
    "Alteração registrada"
  );
}
function historyChanges(details: Record<string, unknown> | null) {
  if (!details) return [];
  const person = typeof details.name === "string" ? [details.name] : [];
  const labels: Record<string, string> = {
    title: "Título",
    notes: "Observação",
    presence: "Presença",
    startsAt: "Data e horário",
    status: "Situação",
  };
  const value = (item: unknown, field?: string) =>
    typeof item === "string"
      ? field === "startsAt" && Number.isFinite(Date.parse(item))
        ? meetingDateTime(item)
        : (presenceLabels[item as MeetingPresence] ??
          meetingStatusLabels[item as keyof typeof meetingStatusLabels] ??
          item)
      : "—";
  if (typeof details.before === "string" && typeof details.after === "string")
    return [
      ...person,
      `Situação: ${value(details.before)} → ${value(details.after)}`,
    ];
  const before = details.before as Record<string, unknown> | undefined;
  const after = details.after as Record<string, unknown> | undefined;
  if (
    !before ||
    !after ||
    typeof before !== "object" ||
    typeof after !== "object"
  )
    return person;
  return [
    ...person,
    ...Object.keys(labels)
      .filter((key) => key in after && after[key] !== before[key])
      .map(
        (key) =>
          `${labels[key]}: ${value(before[key], key)} → ${value(after[key], key)}`,
      ),
  ];
}
