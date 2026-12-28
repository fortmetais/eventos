import { useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";
import {
  CheckCheck,
  ChevronDown,
  Pencil,
  Printer,
  RefreshCw,
  RotateCcw,
  Users,
  X,
} from "lucide-react";
import { useOrganization } from "./Organization";
import { organizationPath } from "../lib/organization-address";
import { useAuth } from "../lib/auth";
import { api, ApiError, apiFieldErrorMessage } from "../lib/api";
import { useRemote } from "../lib/hooks";
import { useMeetingAttendance } from "../lib/useMeetingAttendance";
import { useMeetingLiveRefresh } from "../lib/useMeetingLiveRefresh";
import { synchronizeMeeting } from "../lib/meeting-api";
import { useMeetingAttendancePrint } from "../lib/useMeetingAttendancePrint";
import {
  eventReference,
  findEventByReference,
} from "../lib/event-presentation";
import { useCanonicalEventSearch } from "../lib/useCanonicalEventSearch";
import {
  canOrganizationAction,
  hasOrganizationAction,
} from "../lib/organization-permissions";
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
import { LoadMore } from "../components/LoadMore";
import { MeetingAttendancePrintSheet } from "../components/MeetingAttendancePrintSheet";
import { MeetingParticipantPhoto } from "../components/MeetingParticipantPhoto";
import { MeetingPhotoGallery } from "../components/MeetingPhotoGallery";
import { ParticipantPhotoEditor } from "../components/ParticipantPhotoEditor";
import {
  meetingBase,
  meetingDateFields,
  meetingDateTime,
  meetingStartsAt,
  meetingStatusLabels,
  presenceLabels,
  type MeetingAttendee,
  type MeetingAttendanceDetail,
  type MeetingDetail as MeetingData,
  type MeetingPresence,
  type MeetingRosterPreview,
} from "../lib/meetings";
import "./Meetings.css";

const emptyAttendanceCounts = { total: 0, present: 0, absent: 0, notMarked: 0 };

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
  const remote = useRemote<MeetingAttendanceDetail>(
    path ? `${path}?attendance=summary` : null,
    synchronizeMeeting,
  );
  const backParams = new URLSearchParams(params);
  if (event) backParams.set("evento", eventReference(event));
  const backPath = organizationPath(
    context.organization ?? context.organizationId,
    `/reunioes${backParams.size ? `?${backParams}` : ""}${hash}`,
  );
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

function canEditMetadata(data: MeetingData) {
  return (
    data.capabilities.editMetadata === true && data.meeting.status === "OPEN"
  );
}

function attendanceDepartmentScope(data: MeetingData) {
  return data.meeting.departments?.map(({ id }) => id).join(",");
}

type NoteDraft = { value: string; baseValue: string; revision: number };

function noteRevision(person: MeetingAttendee, draft?: NoteDraft) {
  // A presence update can advance the revision before the draft effect runs.
  // Only reuse it when the server still has the exact text the editor started from.
  return draft && draft.baseValue !== person.notes
    ? draft.revision
    : person.revision;
}

function AttendanceCounts({
  counts,
}: {
  counts: MeetingData["meeting"]["counts"];
}) {
  return (
    <span className="meeting-attendance-counts">
      {counts.total} {counts.total === 1 ? "participante" : "participantes"} ·{" "}
      <strong>
        {counts.present} {counts.present === 1 ? "presente" : "presentes"}
      </strong>{" "}
      · {counts.absent} {counts.absent === 1 ? "ausente" : "ausentes"} ·{" "}
      {counts.notMarked} sem marcação
    </span>
  );
}

function MeetingWorkspace({
  path,
  backPath,
  data,
  setData,
}: {
  path: string;
  backPath: string;
  data: MeetingAttendanceDetail;
  setData: (data: MeetingAttendanceDetail) => void;
}) {
  const [editingMetadata, setEditingMetadata] = useState(false);
  const [photoEditor, setPhotoEditor] = useState<MeetingAttendee | null>(null);
  const [departmentExpansion, setDepartmentExpansion] = useState(
    () => new Map<string, boolean>(),
  );
  const titleField = useRef<HTMLInputElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);
  const [draft, setDraft] = useState(() => metadata(data));
  const [metadataBase, setMetadataBase] = useState(() => ({
    values: metadata(data),
    revision: data.meeting.revision,
  }));
  const [noteDrafts, setNoteDrafts] = useState<Record<string, NoteDraft>>({});
  const [review, setReview] = useState<"metadata" | string | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const [success, setSuccess] = useState("");
  const [roster, setRoster] = useState<MeetingRosterPreview | null>(null);
  const [lifecycle, setLifecycle] = useState<
    "complete" | "reopen" | "cancel" | null
  >(null);
  const mayEditMetadata = canEditMetadata(data);
  const metadataEditing = mayEditMetadata && editingMetadata;
  const displayedMetadata = metadataEditing ? draft : metadata(data);
  const saved = metadataBase.values;
  const metadataDirty =
    metadataEditing &&
    (Object.keys(saved) as (keyof typeof saved)[]).some(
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
  const mayManageMeeting =
    meeting.status === "OPEN" &&
    (data.capabilities.manageMeeting ?? data.capabilities.edit);
  const mayReopenMeeting =
    meeting.status === "COMPLETED" && data.capabilities.reopen;
  const {
    remote: attendance,
    accessLost: attendeeAccessLost,
    visible,
    departments,
    departmentOptions,
    selectedDepartment,
    hasAttendanceFilter,
    search,
    setSearch,
    presence,
    setPresence,
    setDepartmentFilter,
  } = useMeetingAttendance(path, data, denied);
  const selectedDepartmentId = selectedDepartment?.id;
  const expandDepartmentsByDefault =
    hasAttendanceFilter || !!selectedDepartment;
  useEffect(() => {
    setDepartmentExpansion((current) => (current.size ? new Map() : current));
  }, [search, presence, selectedDepartmentId]);
  const {
    sheet,
    printAttendance,
    cancel: cancelPrint,
  } = useMeetingAttendancePrint(path, {
    busy: Boolean(busy) || attendeeAccessLost,
    onStart: () => {
      setBusy("print");
      setError("");
    },
    onFinish: () => setBusy(""),
    onError: reject,
  });
  const reviewPerson = visible.find((person) => person.id === review);
  const liveRefreshError = useMeetingLiveRefresh(path, {
    paused:
      Boolean(busy) ||
      metadataDirty ||
      notesDirty ||
      Boolean(photoEditor) ||
      Boolean(roster) ||
      Boolean(lifecycle) ||
      attendeeAccessLost,
    onRefresh: (updated) => {
      setNoteDrafts({});
      acceptData(updated);
      refreshAttendance(updated);
    },
    onAccessLost: reject,
  });

  function isDepartmentExpanded(id: string) {
    return departmentExpansion.get(id) ?? expandDepartmentsByDefault;
  }

  function toggleDepartment(id: string) {
    setDepartmentExpansion((current) =>
      new Map(current).set(
        id,
        !(current.get(id) ?? expandDepartmentsByDefault),
      ),
    );
  }

  useEffect(() => {
    if (metadataEditing) titleField.current?.focus();
    else if (restoreEditFocus.current) {
      restoreEditFocus.current = false;
      editButton.current?.focus();
    }
  }, [metadataEditing]);
  useEffect(() => {
    setNoteDrafts((previous) => {
      let next: typeof previous | undefined;
      for (const person of visible) {
        const note = previous[person.id];
        if (
          note &&
          person.notes === note.baseValue &&
          person.revision !== note.revision
        ) {
          next ??= { ...previous };
          next[person.id] = { ...note, revision: person.revision };
        }
      }
      return next ?? previous;
    });
  }, [visible]);
  useEffect(() => {
    if (!attendeeAccessLost) return;
    cancelPrint();
    setNoteDrafts({});
    setBusy("");
    setDenied(true);
  }, [attendeeAccessLost, cancelPrint]);

  function refreshAttendance(updated: MeetingAttendanceDetail) {
    if (
      attendanceDepartmentScope(data) !== attendanceDepartmentScope(updated)
    ) {
      attendance.setPages(() => []);
      cancelPrint();
    }
    attendance.refreshInBackground();
  }

  function acceptData(updated: MeetingAttendanceDetail) {
    const incoming = metadata(updated);
    if (!canEditMetadata(updated)) {
      resetMetadata(updated);
      setEditingMetadata(false);
      setReview((current) => (current === "metadata" ? null : current));
    } else {
      if (!metadataDirty) setDraft(incoming);
      // Attendance can advance the revision while leaving these fields unchanged.
      if (
        !metadataDirty ||
        (Object.keys(saved) as (keyof typeof saved)[]).every(
          (key) => incoming[key] === saved[key],
        )
      )
        setMetadataBase({
          values: incoming,
          revision: updated.meeting.revision,
        });
    }
    if (updated.excludedAttendees.length) {
      const excluded = new Set(updated.excludedAttendees.map(({ id }) => id));
      setNoteDrafts((previous) =>
        Object.fromEntries(
          Object.entries(previous).filter(([id]) => !excluded.has(id)),
        ),
      );
      setReview((current) =>
        current && excluded.has(current) ? null : current,
      );
    }
    if (updated.attendees.length) {
      const changed = new Map(
        updated.attendees.map((person) => [person.id, person]),
      );
      attendance.setPages((pages) =>
        pages.map((page) => ({
          ...page,
          items: page.items
            .map((person) => changed.get(person.id) ?? person)
            .filter(
              (person) =>
                !person.excludedAt &&
                (!presence || person.presence === presence),
            ),
        })),
      );
    }
    setData(updated);
  }
  function resetMetadata(updated: MeetingData) {
    const values = metadata(updated);
    setDraft(values);
    setMetadataBase({
      values,
      revision: updated.meeting.revision,
    });
  }

  function resetDrafts(updated: MeetingData) {
    resetMetadata(updated);
    if (!canEditMetadata(updated)) setEditingMetadata(false);
    setNoteDrafts({});
  }

  function finishMetadataEditing(updated: MeetingData) {
    resetMetadata(updated);
    restoreEditFocus.current = true;
    setEditingMetadata(false);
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
      const updated = await api<MeetingAttendanceDetail>(
        `${path}${suffix}?attendance=summary`,
        {
          method:
            suffix === "/lifecycle" || suffix === "/roster" ? "POST" : "PATCH",
          body,
        },
      );
      acceptData(updated);
      if (
        attendanceDepartmentScope(data) !==
          attendanceDepartmentScope(updated) ||
        suffix === "/roster" ||
        (presence &&
          updated.attendees.some((person) => person.presence !== presence))
      )
        refreshAttendance(updated);
      return updated;
    } catch (error) {
      const conflict = error instanceof ApiError && error.status === 409;
      const metadataDenied =
        error instanceof ApiError && error.status === 403 && !suffix;
      if (conflict || metadataDenied) {
        try {
          const current = await synchronizeMeeting(
            `${path}?attendance=summary`,
          );
          acceptData(current);
          refreshAttendance(current);
        } catch (refreshError) {
          if (
            refreshError instanceof ApiError &&
            [401, 403, 404].includes(refreshError.status)
          )
            setDenied(true);
        }
        setError(
          conflict
            ? `${error.message} Seus textos não salvos foram preservados. Confira os dados atualizados antes de salvar novamente.`
            : error.message,
        );
      } else reject(error);
      return null;
    } finally {
      setBusy("");
    }
  }
  async function saveMetadata() {
    if (!metadataEditing) return;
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
      finishMetadataEditing(updated);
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
            ? noteRevision(person, noteDrafts[person.id])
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
        const updated = await synchronizeMeeting(`${path}?attendance=summary`);
        setData(updated);
        refreshAttendance(updated);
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
    if (busy || !mayManageMeeting) return;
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
    if (
      !lifecycle ||
      !(lifecycle === "reopen" ? mayReopenMeeting : mayManageMeeting)
    )
      return;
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

  const renderAttendee = (person: MeetingAttendee) => {
    const note = noteDrafts[person.id];
    return (
      <AttendeeRow
        key={person.id}
        person={person}
        draft={note?.value ?? person.notes}
        editable={editable}
        busy={Boolean(busy)}
        saving={busy === person.id}
        conflict={Boolean(
          note &&
          note.value !== note.baseValue &&
          noteRevision(person, note) !== person.revision,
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
        photoEndpoint={`${path}/attendees/${person.id}/photo`}
        onPhoto={() => setPhotoEditor(person)}
      />
    );
  };

  if (attendeeAccessLost)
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
      <header className="meeting-detail-heading">
        <BackLink to={backPath}>Voltar às reuniões</BackLink>
        <PageHeading
          title={meeting.title}
          action={
            <div className="meeting-detail-actions">
              {mayEditMetadata && !metadataEditing && (
                <button
                  ref={editButton}
                  type="button"
                  className="button outline"
                  disabled={Boolean(busy)}
                  onClick={() => {
                    resetMetadata(data);
                    setEditingMetadata(true);
                  }}
                >
                  <Pencil size={18} aria-hidden="true" />
                  Editar reunião
                </button>
              )}
              <button
                type="button"
                className="button outline icon-button"
                aria-label="Atualizar reunião"
                disabled={Boolean(busy)}
                onClick={() => void refresh()}
              >
                <RefreshCw size={18} aria-hidden="true" />
              </button>
            </div>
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
            A chamada desta reunião é independente da confirmação de
            participação no evento.
          </small>
        </div>
      </header>
      {error && <Notice>{error}</Notice>}
      {liveRefreshError && <Notice kind="info">{liveRefreshError}</Notice>}
      {success && <Notice kind="success">{success}</Notice>}
      <section
        className="panel meeting-information"
        aria-label="Informações da reunião"
      >
        <div className="meetings-detail-fields">
          <Field label="Título da reunião" required={metadataEditing}>
            <input
              ref={titleField}
              required={metadataEditing}
              maxLength={180}
              value={displayedMetadata.title}
              readOnly={!metadataEditing}
              disabled={Boolean(busy)}
              onChange={(event) =>
                setDraft({ ...draft, title: event.target.value })
              }
            />
          </Field>
          <Field label="Data" required={metadataEditing}>
            <input
              type="date"
              required={metadataEditing}
              value={displayedMetadata.date}
              readOnly={!metadataEditing}
              disabled={Boolean(busy)}
              onChange={(event) =>
                setDraft({ ...draft, date: event.target.value })
              }
            />
          </Field>
          <Field
            label="Horário"
            required={metadataEditing}
            hint="Horário de Brasília"
          >
            <input
              type="time"
              required={metadataEditing}
              value={displayedMetadata.time}
              readOnly={!metadataEditing}
              disabled={Boolean(busy)}
              onChange={(event) =>
                setDraft({ ...draft, time: event.target.value })
              }
            />
          </Field>
        </div>
        <details className="meeting-notes">
          <summary>
            Observação geral
            {metadataEditing && draft.notes !== saved.notes
              ? " · não salva"
              : displayedMetadata.notes && " · registrada"}
          </summary>
          <div className="field">
            <textarea
              aria-label="Observação geral"
              rows={3}
              maxLength={5000}
              value={displayedMetadata.notes}
              readOnly={!metadataEditing}
              disabled={Boolean(busy)}
              onChange={(event) =>
                setDraft({ ...draft, notes: event.target.value })
              }
            />
          </div>
        </details>
        {metadataEditing && (
          <div className="button-row">
            <button
              type="button"
              className="button primary"
              disabled={!metadataDirty || Boolean(busy)}
              onClick={() => void saveMetadata()}
            >
              {busy === "meeting" ? "Salvando…" : "Salvar informações"}
            </button>
            <button
              type="button"
              className="button outline"
              disabled={Boolean(busy)}
              onClick={() => finishMetadataEditing(data)}
            >
              Cancelar edição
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
      <MeetingPhotoGallery meetingPath={path} editable={mayEditMetadata} />
      <section
        className="panel meeting-attendance"
        aria-labelledby="meeting-attendance-title"
      >
        <div className="meeting-attendance-heading">
          <div>
            <h2 id="meeting-attendance-title">Lista de presença</h2>
            <AttendanceCounts counts={meeting.counts} />
          </div>
          <div className="meeting-attendance-actions">
            <button
              type="button"
              className="button outline"
              disabled={!meeting.counts.total || Boolean(busy)}
              onClick={() => void printAttendance()}
            >
              <Printer size={17} aria-hidden="true" />
              {busy === "print"
                ? "Preparando impressão…"
                : "Imprimir lista de presença"}
            </button>
            {mayManageMeeting && (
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
        </div>
        {photoEditor && (
          <ParticipantPhotoEditor
            name={photoEditor.name}
            photo={photoEditor.photo}
            endpoint={`${path}/attendees/${photoEditor.id}/photo`}
            onClose={() => setPhotoEditor(null)}
            onSaved={(id) => {
              const person = photoEditor;
              setPhotoEditor(null);
              setSuccess(`Foto de ${person.name} salva.`);
              attendance.setPages((pages) =>
                pages.map((page) => ({
                  ...page,
                  items: page.items.map((item) =>
                    item.id === person.id
                      ? {
                          ...item,
                          photo: {
                            available: true,
                            editable: true,
                            version: id,
                          },
                        }
                      : item,
                  ),
                })),
              );
              attendance.refreshInBackground();
            }}
          />
        )}
        {sheet && (
          <MeetingAttendancePrintSheet
            meeting={sheet.meeting}
            groups={sheet.groups}
          />
        )}
        <div className="meetings-attendee-filters">
          <Field label="Pesquisar participante">
            <input
              type="search"
              maxLength={180}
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
          {departmentOptions && departmentOptions.length > 1 && (
            <div className="meeting-mobile-department">
              <Field label="Departamento">
                <select
                  value={selectedDepartment?.id ?? ""}
                  onChange={(event) => setDepartmentFilter(event.target.value)}
                >
                  <option value="">Todos</option>
                  {departmentOptions.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}
        </div>
        <div
          className="meeting-attendees"
          aria-busy={attendance.loading || attendance.refreshing}
        >
          {attendance.loading && <Loading />}
          {attendance.error && (
            <>
              <Notice>{attendance.error}</Notice>
              <button
                type="button"
                className="button outline"
                onClick={attendance.refresh}
              >
                Tentar novamente
              </button>
            </>
          )}
          {departments
            ? departments.map((department) => {
                if (
                  selectedDepartment &&
                  selectedDepartment.id !== department.id
                )
                  return null;
                if (
                  department.attendees.length === 0 &&
                  expandDepartmentsByDefault
                )
                  return null;
                const headingId = `meeting-department-${department.id}`;
                const attendeesId = `${headingId}-attendees`;
                const expanded = isDepartmentExpanded(department.id);
                return (
                  <section key={department.id} aria-labelledby={headingId}>
                    <h3 className="meeting-department-heading">
                      <button
                        type="button"
                        aria-labelledby={headingId}
                        aria-expanded={expanded}
                        aria-controls={attendeesId}
                        onClick={() => toggleDepartment(department.id)}
                      >
                        <span className="meeting-department-name">
                          <ChevronDown size={17} aria-hidden="true" />
                          <span id={headingId}>{department.name}</span>
                        </span>
                        <AttendanceCounts
                          counts={
                            data.attendanceDepartmentCounts[department.id] ??
                            emptyAttendanceCounts
                          }
                        />
                      </button>
                    </h3>
                    <div id={attendeesId} hidden={!expanded}>
                      {department.attendees.map(renderAttendee)}
                    </div>
                  </section>
                );
              })
            : visible.map(renderAttendee)}
          {!attendance.loading &&
            !attendance.error &&
            !visible.length &&
            (selectedDepartment ||
              hasAttendanceFilter ||
              !departments?.length) && (
              <Empty
                title={
                  selectedDepartment
                    ? "Nenhum participante neste departamento"
                    : "Nenhum participante encontrado"
                }
              >
                {hasAttendanceFilter
                  ? "Ajuste a pesquisa ou o filtro de presença."
                  : selectedDepartment
                    ? "Este departamento ainda está sem participantes na reunião."
                    : "A lista ainda está vazia."}
              </Empty>
            )}
          {(!departments ||
            departments.some(({ id }) => isDepartmentExpanded(id))) && (
            <LoadMore
              hasMore={attendance.hasMore}
              busy={
                attendance.loadingMore || attendance.refreshing || Boolean(busy)
              }
              error={attendance.moreError}
              onLoad={attendance.loadMore}
              label="participantes"
            />
          )}
        </div>
        {data.excludedAttendees.length > 0 && (
          <details className="meeting-excluded">
            <summary>
              Participantes removidos da lista ({data.excludedAttendees.length})
            </summary>
            <ul>
              {data.excludedAttendees.map((person) => (
                <li key={person.id}>{person.name}</li>
              ))}
            </ul>
          </details>
        )}
      </section>
      {(mayManageMeeting || meeting.status !== "OPEN") && (
        <section
          className="panel meeting-lifecycle"
          aria-label="Situação da reunião"
        >
          {mayManageMeeting && (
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
          {mayReopenMeeting && (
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
                ? mayReopenMeeting
                  ? "Reunião concluída. Reabra para corrigir a chamada."
                  : "Reunião concluída. A chamada está disponível para consulta."
                : "Reunião cancelada. Os registros foram preservados."}
            </p>
          )}
        </section>
      )}
      {data.history.length > 0 && (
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
      )}
      {(review === "metadata" || reviewPerson) && (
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
                <p>{reviewPerson?.notes || "Sem observação."}</p>
                <h3>Sua observação</h3>
                <p>
                  {(reviewPerson && noteDrafts[reviewPerson.id]?.value) ||
                    "Sem observação."}
                </p>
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
                  const person = reviewPerson;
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
      {roster && mayManageMeeting && (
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
      {lifecycle &&
        (lifecycle === "reopen" ? mayReopenMeeting : mayManageMeeting) && (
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
  photoEndpoint,
  onPhoto,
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
  photoEndpoint: string;
  onPhoto: () => void;
}) {
  return (
    <article className="meeting-attendee" aria-label={person.name}>
      <div className="meeting-attendee-main">
        <div className="meeting-attendee-identity">
          <MeetingParticipantPhoto
            person={person}
            endpoint={photoEndpoint}
            disabled={busy}
            onEdit={onPhoto}
          />
          <div className="meeting-attendee-name">
            <strong>{person.name}</strong>
            <small>
              {[
                person.protocol,
                person.groupLabel,
                person.invitationPending
                  ? "Avulsa · Aguardando preenchimento"
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {person.outsideGroup && (
              <small className="meeting-outside">
                Fora do grupo atual · registro preservado
              </small>
            )}
          </div>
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
      <details className="meeting-notes meeting-person-notes">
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
    MEETING_PHOTO_ADDED: "Foto da reunião adicionada",
    MEETING_PHOTO_REMOVED: "Foto da reunião removida",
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
