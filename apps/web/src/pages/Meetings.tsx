import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { CalendarDays, Plus, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useOrganization } from "./Organization";
import { organizationPath } from "../lib/organization-address";
import { useAuth } from "../lib/auth";
import { api, apiFieldErrorMessage } from "../lib/api";
import { useRemote } from "../lib/hooks";
import {
  eventReference,
  findEventByReference,
} from "../lib/event-presentation";
import { useCanonicalEventSearch } from "../lib/useCanonicalEventSearch";
import {
  canOrganizationAction,
  hasOrganizationAction,
} from "../lib/organization-permissions";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import type { EventEdition } from "../lib/types";
import { Empty, Field, Loading, Notice, PageHeading } from "../components/ui";
import { Modal } from "../components/Modal";
import {
  candidateQuery,
  meetingBase,
  meetingDateTime,
  meetingStartsAt,
  meetingStatusLabels,
  meetingTimeZone,
  type MeetingCandidate,
  type MeetingDetail,
  type MeetingGroup,
  type MeetingGroupTarget,
  type MeetingPage,
} from "../lib/meetings";
import "./Meetings.css";

const departmentsKey = "DEPARTMENTS";
const advancedFilterKeys = ["groupKey", "status", "from", "to"];

export function Meetings() {
  const context = useOrganization();
  const auth = useAuth();
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const reference = params.get("evento");
  const enabled = auth.meetingsEnabled === true;
  const allowed = hasOrganizationAction(context, "meeting.read");
  const events = useRemote<EventEdition[]>(
    enabled && allowed
      ? `/organizations/${context.organizationId}/events`
      : null,
  );
  const available =
    events.data?.filter((event) =>
      canOrganizationAction(context, "meeting.read", event.id),
    ) ?? [];
  const event = findEventByReference(available, reference);
  const firstReference = available[0] ? eventReference(available[0]) : "";
  useCanonicalEventSearch(event);
  useEffect(() => {
    if (reference || !firstReference) return;
    const next = new URLSearchParams(params);
    next.set("evento", firstReference);
    navigate({ search: `?${next}`, hash }, { replace: true });
  }, [reference, firstReference, params, hash, navigate]);
  if (!enabled)
    return (
      <Notice kind="info">O módulo de reuniões ainda não está ativado.</Notice>
    );
  if (!allowed)
    return (
      <Notice>
        Você não tem acesso à gestão de reuniões nesta organização.
      </Notice>
    );
  const eventField = (
    <Field label="Evento">
      <select
        value={event ? eventReference(event) : ""}
        disabled={events.loading}
        onChange={(event) => {
          const next = new URLSearchParams();
          if (event.target.value) next.set("evento", event.target.value);
          navigate({ search: next.size ? `?${next}` : "", hash });
        }}
      >
        <option value="">Selecione um evento</option>
        {available.map((event) => (
          <option key={event.id} value={eventReference(event)}>
            {event.name}
          </option>
        ))}
      </select>
    </Field>
  );
  return (
    <div className="meetings-page">
      <PageHeading title="Reuniões">
        Organize os encontros e registre a presença dos participantes.
      </PageHeading>
      {!event && (
        <section className="panel meetings-controls">{eventField}</section>
      )}
      {events.loading && <Loading />}
      {events.error && <Notice>{events.error}</Notice>}
      {!events.loading && events.data && !available.length && (
        <Empty title="Nenhum evento disponível">
          Seu vínculo atual não permite gerenciar reuniões de um evento.
        </Empty>
      )}
      {event && (
        <MeetingList
          key={`${context.organizationId}:${event.id}`}
          event={event}
          eventField={eventField}
        />
      )}
      {reference && events.data && !event && (
        <Notice>Evento indisponível para o seu acesso.</Notice>
      )}
    </div>
  );
}

function MeetingList({
  event,
  eventField,
}: {
  event: EventEdition;
  eventField: ReactNode;
}) {
  const context = useOrganization();
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const eventId = event.id;
  const linkParams = new URLSearchParams(params);
  linkParams.set("evento", eventReference(event));
  const returnContext = `?${linkParams}${hash}`;
  const [create, setCreate] = useState(false);
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [showFilters, setShowFilters] = useState(false);
  const activeFilterCount = advancedFilterKeys.filter((key) =>
    params.get(key),
  ).length;
  const base = meetingBase(context.organizationId, eventId);
  const options = useRemote<{ groups: MeetingGroup[] }>(
    `${base.replace(/\/meetings$/, "")}/meeting-options`,
  );
  const query = new URLSearchParams({ pageSize: "20" });
  for (const key of ["q", ...advancedFilterKeys, "page"]) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  const list = useRemote<MeetingPage>(`${base}?${query}`);
  useEffect(() => setSearch(params.get("q") ?? ""), [params.get("q")]);
  useEffect(() => {
    if (search === (params.get("q") ?? "")) return;
    const timer = window.setTimeout(() => filter("q", search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  function filter(key: string, value: string) {
    const next = new URLSearchParams(linkParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    navigate({ search: `?${next}`, hash }, { replace: key === "q" });
  }
  const page = list.data?.page ?? Math.max(1, Number(params.get("page")) || 1);
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 20));
  return (
    <>
      <section
        className="panel meetings-controls"
        aria-label="Pesquisa de reuniões"
      >
        <div className="meetings-search-fields">
          {eventField}
          <Field label="Pesquisar reunião">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Título da reunião"
            />
          </Field>
        </div>
        <div className="button-row meetings-filter-actions">
          <button
            type="button"
            className="button outline"
            aria-expanded={showFilters}
            aria-controls="meetings-more-filters"
            onClick={() => setShowFilters((visible) => !visible)}
          >
            <SlidersHorizontal size={17} aria-hidden="true" />
            Filtros{activeFilterCount > 0 && ` (${activeFilterCount})`}
          </button>
          <button
            type="button"
            className="button outline icon-button"
            aria-label="Atualizar reuniões"
            onClick={list.refresh}
          >
            <RefreshCw size={18} aria-hidden="true" />
          </button>
          {canOrganizationAction(context, "meeting.manage", eventId) && (
            <button
              type="button"
              className="button primary"
              disabled={!options.data?.groups.length}
              onClick={() => setCreate(true)}
            >
              <Plus size={18} aria-hidden="true" />
              Criar reunião
            </button>
          )}
        </div>
        <div
          id="meetings-more-filters"
          className="meetings-more-filters"
          hidden={!showFilters}
        >
          <Field label="Grupo">
            <select
              value={params.get("groupKey") ?? ""}
              onChange={(event) => filter("groupKey", event.target.value)}
            >
              <option value="">Todos os seus grupos</option>
              {options.data?.groups.map((group) => (
                <option key={group.key} value={group.key}>
                  {group.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Situação">
            <select
              value={params.get("status") ?? ""}
              onChange={(event) => filter("status", event.target.value)}
            >
              <option value="">Todas</option>
              {Object.entries(meetingStatusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="De">
            <input
              type="date"
              value={params.get("from") ?? ""}
              onChange={(event) => filter("from", event.target.value)}
            />
          </Field>
          <Field label="Até">
            <input
              type="date"
              min={params.get("from") || undefined}
              value={params.get("to") ?? ""}
              onChange={(event) => filter("to", event.target.value)}
            />
          </Field>
        </div>
      </section>
      {options.error && <Notice>{options.error}</Notice>}
      {list.error && <Notice>{list.error}</Notice>}
      {list.loading ? (
        <Loading />
      ) : (
        list.data && (
          <section
            className="panel meetings-list"
            aria-label="Reuniões do evento"
          >
            <div className="meetings-list-heading">
              <strong>
                {list.data.total}{" "}
                {list.data.total === 1
                  ? "reunião encontrada"
                  : "reuniões encontradas"}
              </strong>
              <small>Horário de Brasília</small>
            </div>
            {list.data.items.length ? (
              list.data.items.map((meeting) => (
                <Link
                  className="meeting-list-item"
                  key={meeting.id}
                  to={organizationPath(
                    context.organization ?? context.organizationId,
                    `/reunioes/${meeting.id}${returnContext}`,
                  )}
                >
                  <CalendarDays
                    className="meeting-list-icon"
                    size={22}
                    aria-hidden="true"
                  />
                  <div>
                    <h2>{meeting.title}</h2>
                    <p>
                      {meetingDateTime(meeting.startsAt)} · {meeting.groupLabel}
                    </p>
                  </div>
                  <div className="meeting-list-summary">
                    <span
                      className={`meeting-status meeting-status--${meeting.status.toLowerCase()}`}
                    >
                      {meetingStatusLabels[meeting.status]}
                    </span>
                    <small>
                      {meeting.counts.present} presentes ·{" "}
                      {meeting.counts.absent} ausentes ·{" "}
                      {meeting.counts.notMarked} sem marcação
                    </small>
                  </div>
                </Link>
              ))
            ) : (
              <Empty title="Nenhuma reunião encontrada">
                Crie uma reunião ou ajuste os filtros.
              </Empty>
            )}
            {pages > 1 && (
              <nav
                className="button-row meeting-pagination"
                aria-label="Páginas de reuniões"
              >
                <button
                  type="button"
                  className="button outline"
                  disabled={page <= 1}
                  onClick={() => filter("page", String(page - 1))}
                >
                  Anterior
                </button>
                <span>
                  Página {page} de {pages}
                </span>
                <button
                  type="button"
                  className="button outline"
                  disabled={page >= pages}
                  onClick={() => filter("page", String(page + 1))}
                >
                  Próxima
                </button>
              </nav>
            )}
          </section>
        )
      )}
      {create && options.data && (
        <CreateMeeting
          base={base}
          groups={options.data.groups}
          returnContext={returnContext}
          onClose={() => setCreate(false)}
        />
      )}
    </>
  );
}

function CreateMeeting({
  base,
  groups,
  returnContext,
  onClose,
}: {
  base: string;
  groups: MeetingGroup[];
  returnContext: string;
  onClose: () => void;
}) {
  const { organizationId, organization } = useOrganization();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [notes, setNotes] = useState("");
  const departments = groups.flatMap((group) =>
    group.groupKind === "DEPARTMENT" && group.departmentId
      ? [{ id: group.departmentId, label: group.label }]
      : [],
  );
  const otherGroups = groups.filter(
    (group) => group.groupKind !== "DEPARTMENT",
  );
  const groupOptions = departments.length
    ? [{ key: departmentsKey, label: "Departamentos" }, ...otherGroups]
    : otherGroups;
  const initialGroupKey = groupOptions.length === 1 ? groupOptions[0].key : "";
  const initialDepartmentId =
    initialGroupKey === departmentsKey && departments.length === 1
      ? departments[0].id
      : null;
  const [groupKey, setGroupKey] = useState(initialGroupKey);
  const [chosenDepartmentIds, setChosenDepartmentIds] = useState<string[]>(
    initialDepartmentId ? [initialDepartmentId] : [],
  );
  const [selection, setSelection] = useState<"all" | "selected">("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choosingDepartments = groupKey === departmentsKey;
  const selectedDepartments = departments.filter(({ id }) =>
    chosenDepartmentIds.includes(id),
  );
  const group = otherGroups.find((value) => value.key === groupKey);
  let target: MeetingGroupTarget | null = null;
  if (choosingDepartments && selectedDepartments.length) {
    target = {
      groupKind: "DEPARTMENT",
      departmentIds: selectedDepartments.map(({ id }) => id),
    };
  } else if (group) {
    target = {
      groupKind: group.groupKind,
      camperTeamId: group.camperTeamId ?? undefined,
    };
  }
  const allDepartmentsSelected =
    departments.length > 0 && selectedDepartments.length === departments.length;
  let departmentPickerLabel = "Selecionar departamentos";
  if (selectedDepartments.length === 1) {
    departmentPickerLabel = selectedDepartments[0].label;
  } else if (allDepartmentsSelected) {
    departmentPickerLabel = "Todos os departamentos";
  } else if (selectedDepartments.length > 1) {
    departmentPickerLabel = `${selectedDepartments.length} departamentos selecionados`;
  }
  const candidates = useRemote<{ items: MeetingCandidate[]; total: number }>(
    target
      ? `${base.replace(/\/meetings$/, "")}/meeting-options/candidates?${candidateQuery(target)}`
      : null,
  );
  const dirty = Boolean(
    title ||
    date ||
    time ||
    notes ||
    groupKey !== initialGroupKey ||
    chosenDepartmentIds.length !== (initialDepartmentId ? 1 : 0) ||
    selection === "selected",
  );
  const { markSaved } = useUnsavedChanges(dirty, { busy });
  async function submit(event: FormEvent) {
    event.preventDefault();
    const startsAt = meetingStartsAt(date, time);
    if (!target || !title.trim() || !startsAt) {
      setError("Informe o título, a data, o horário e o grupo da reunião.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const detail = await api<MeetingDetail>(`${base}?attendance=summary`, {
        method: "POST",
        body: {
          title: title.trim(),
          startsAt,
          timeZone: meetingTimeZone,
          ...target,
          notes,
          ...(target.groupKind === "COORDINATORS" && selection === "selected"
            ? { participantKeys: selected }
            : {}),
        },
      });
      markSaved();
      navigate(
        organizationPath(
          organization ?? organizationId,
          `/reunioes/${detail.meeting.id}${returnContext}`,
        ),
      );
    } catch (error) {
      setError(apiFieldErrorMessage(error) || (error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Criar reunião"
      onClose={() => {
        if (!busy) onClose();
      }}
      dirty={dirty}
    >
      <form onSubmit={(event) => void submit(event)} className="meetings-form">
        {error && <Notice>{error}</Notice>}
        <Field label="Título da reunião" required>
          <input
            required
            maxLength={180}
            value={title}
            disabled={busy}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <div className="meetings-two-fields">
          <Field label="Data" required>
            <input
              type="date"
              required
              value={date}
              disabled={busy}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
          <Field label="Horário" required hint="Horário de Brasília">
            <input
              type="time"
              required
              value={time}
              disabled={busy}
              onChange={(event) => setTime(event.target.value)}
            />
          </Field>
        </div>
        {initialGroupKey !== departmentsKey && (
          <Field label="Grupo" required>
            <select
              required
              value={groupKey}
              disabled={busy}
              onChange={(event) => {
                setGroupKey(event.target.value);
                setSelection("all");
                setSelected([]);
              }}
            >
              <option value="">Selecione o grupo</option>
              {groupOptions.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
        )}
        {choosingDepartments && (
          <details className="meeting-department-picker">
            <summary
              aria-label={
                selectedDepartments.length
                  ? `Selecionar departamentos: ${departmentPickerLabel}`
                  : undefined
              }
            >
              {departmentPickerLabel}
            </summary>
            <fieldset className="meeting-candidate-checks" disabled={busy}>
              <legend className="sr-only">Departamentos da reunião</legend>
              <label className="meeting-select-all">
                <input
                  type="checkbox"
                  checked={allDepartmentsSelected}
                  ref={(checkbox) => {
                    if (checkbox) {
                      checkbox.indeterminate =
                        selectedDepartments.length > 0 &&
                        !allDepartmentsSelected;
                    }
                  }}
                  onChange={(event) =>
                    setChosenDepartmentIds(
                      event.target.checked
                        ? departments.map(({ id }) => id)
                        : [],
                    )
                  }
                />
                <span>Selecionar todos</span>
              </label>
              {departments.map(({ id, label }) => (
                <label key={id}>
                  <input
                    type="checkbox"
                    checked={chosenDepartmentIds.includes(id)}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setChosenDepartmentIds((previous) =>
                        checked
                          ? [...previous, id]
                          : previous.filter((selectedId) => selectedId !== id),
                      );
                    }}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          </details>
        )}
        {candidates.loading && <Loading />}
        {candidates.error && <Notice>{candidates.error}</Notice>}
        {candidates.data && (
          <div className="meeting-candidates">
            <p>
              {candidates.data.total}{" "}
              {target?.groupKind === "COORDINATORS"
                ? "coordenadores disponíveis"
                : candidates.data.total === 1
                  ? "participante disponível para a chamada"
                  : "participantes disponíveis para a chamada"}
              .
            </p>
            {target?.groupKind === "COORDINATORS" && (
              <>
                <Field label="Participantes">
                  <select
                    value={selection}
                    disabled={busy}
                    onChange={(event) =>
                      setSelection(event.target.value as "all" | "selected")
                    }
                  >
                    <option value="all">Todos os coordenadores</option>
                    <option value="selected">Selecionar coordenadores</option>
                  </select>
                </Field>
                {selection === "selected" && (
                  <fieldset className="meeting-candidate-checks">
                    <legend>Coordenadores convidados</legend>
                    {candidates.data.items.map((person) => (
                      <label key={person.identityKey}>
                        <input
                          type="checkbox"
                          checked={selected.includes(person.identityKey)}
                          disabled={busy}
                          onChange={(event) =>
                            setSelected((previous) =>
                              event.target.checked
                                ? [...previous, person.identityKey]
                                : previous.filter(
                                    (key) => key !== person.identityKey,
                                  ),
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
              </>
            )}
          </div>
        )}
        <Field label="Observação geral">
          <textarea
            rows={3}
            maxLength={5000}
            value={notes}
            disabled={busy}
            onChange={(event) => setNotes(event.target.value)}
          />
        </Field>
        <div className="button-row">
          <button
            type="submit"
            className="button primary"
            disabled={
              busy || !target || candidates.loading || Boolean(candidates.error)
            }
          >
            {busy ? "Criando…" : "Criar reunião"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
