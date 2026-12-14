import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarCheck, Medal, RefreshCw, Search } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useRemote } from "../lib/hooks";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import {
  date,
  registrationDecisionLabel,
  type RegistrationStatus,
} from "../lib/types";
import {
  fac2027AttendanceEventId,
  fac2027AttendanceOrganizationId,
} from "../lib/event-attendance";
import { Modal } from "../components/Modal";
import { useOrganizationRoute } from "../components/OrganizationRoute";
import {
  Badge,
  Empty,
  Field,
  Loading,
  Notice,
  PageHeading,
} from "../components/ui";
import "./EventAttendance.css";

type Kind = "VOLUNTEER" | "CAMPER";
type Decision = "APPROVED" | "DENIED";
type DailyMark = {
  date: string;
  arrival: boolean;
  participation: boolean;
  absent: boolean;
  evidence: string | null;
};
type Attendee = {
  registrationId: string;
  name: string;
  protocol: string;
  groupName: string | null;
  status: RegistrationStatus;
  hasAccount: boolean;
  days: DailyMark[];
  eligibility: "ELIGIBLE" | "INCOMPLETE" | "ABSENT";
  review: Decision | null;
  reviewReason: string | null;
  releasedAt: string | null;
  duplicate?: boolean;
};
type Attendance = {
  event: { id: string; name: string; startsAt: string; endsAt: string };
  mode: "TEST" | "LIVE";
  kind: Kind;
  today: string;
  dates: string[];
  revision: number;
  canRelease: boolean;
  medalDesignId: string | null;
  medalAvailable: boolean;
  items: Attendee[];
};
type Editor = Pick<Attendance, "mode" | "revision"> &
  (
    | { type: "day"; attendee: Attendee; day: string }
    | { type: "review"; attendee: Attendee }
    | { type: "release"; count: number; medalDesignId: string | null }
  );
type MutationResult = {
  revision: number;
  released?: number;
  skippedDuplicates?: number;
};

const kindLabels: Record<Kind, string> = {
  VOLUNTEER: "Servos",
  CAMPER: "Campistas",
};
const eligibleLabel = "Participação comprovada";
const emptyMark = {
  arrival: false,
  participation: false,
  absent: false,
  evidence: "",
};
type MarkInput = typeof emptyMark;
type ReviewFilter =
  "" | "pending" | "approved" | "denied" | "released" | "duplicate";

function normalizeSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function markFor(attendee: Attendee, day: string) {
  return attendee.days.find((item) => item.date === day);
}

function markStatus(mark?: DailyMark): "present" | "absent" | "pending" {
  if (mark?.arrival || mark?.participation) return "present";
  return mark?.absent ? "absent" : "pending";
}

function markLabel(mark: DailyMark | undefined, kind: Kind) {
  if (mark?.absent) return "Ausente";
  if (kind === "VOLUNTEER" && mark?.participation)
    return "Turno ou tarefa cumprida";
  if (mark?.arrival && mark.participation) return "Chegada e atividade";
  if (mark?.arrival) return "Chegada registrada";
  if (mark?.participation) return "Atividade registrada";
  return "Sem marcação";
}

function reviewStatus(attendee: Attendee): Exclude<ReviewFilter, ""> {
  if (attendee.releasedAt) return "released";
  if (attendee.duplicate) return "duplicate";
  if (attendee.review === "APPROVED") return "approved";
  if (attendee.review === "DENIED") return "denied";
  return "pending";
}

const reviewLabels: Record<Exclude<ReviewFilter, "">, string> = {
  pending: "Pendente de revisão",
  approved: "Aprovada para liberação",
  denied: "Medalha não aprovada",
  released: "Medalha liberada",
  duplicate: "Medalha já registrada nesta categoria",
};

const testReviewLabels = {
  ...reviewLabels,
  released: "Liberação simulada",
  duplicate: "Medalha já simulada nesta categoria",
};

type EditorControls = {
  disabled: boolean;
  busy: boolean;
  notices: ReactNode;
  onClose: () => void;
};

function MarkEditor({
  editor,
  kind,
  disabled,
  busy,
  notices,
  onClose,
  onSave,
}: EditorControls & {
  editor: Extract<Editor, { type: "day" }>;
  kind: Kind;
  onSave: (value: MarkInput) => void;
}) {
  const previous = markFor(editor.attendee, editor.day);
  const initial = previous
    ? {
        arrival: previous.arrival,
        participation: previous.participation,
        absent: previous.absent,
        evidence: previous.evidence ?? "",
      }
    : emptyMark;
  const [mark, setMark] = useState(initial);
  const dirty =
    initial.arrival !== mark.arrival ||
    initial.participation !== mark.participation ||
    initial.absent !== mark.absent ||
    initial.evidence !== mark.evidence;
  useUnsavedChanges(dirty);
  function submit(event: FormEvent) {
    event.preventDefault();
    onSave(mark);
  }
  return (
    <Modal title="Presença do dia" onClose={onClose} dirty={dirty && !busy}>
      {notices}
      <form onSubmit={submit} className="attendance-editor">
        <p>
          <strong>{editor.attendee.name}</strong> · {date(editor.day)}
        </p>
        <fieldset className="attendance-checks" disabled={disabled}>
          <legend>Marcação do dia</legend>
          {kind === "CAMPER" && (
            <label>
              <input
                type="checkbox"
                checked={mark.arrival}
                onChange={(event) => {
                  const arrival = event.target.checked;
                  setMark((value) => ({
                    ...value,
                    arrival,
                    absent: arrival ? false : value.absent,
                  }));
                }}
              />
              Chegada registrada
            </label>
          )}
          <label>
            <input
              type="checkbox"
              checked={mark.participation}
              onChange={(event) => {
                const participation = event.target.checked;
                setMark((value) => ({
                  ...value,
                  participation,
                  absent: participation ? false : value.absent,
                }));
              }}
            />
            {kind === "CAMPER"
              ? "Participou de atividade principal"
              : "Cumpriu turno ou entregou tarefa"}
          </label>
          <label>
            <input
              type="checkbox"
              checked={mark.absent}
              onChange={(event) => {
                const absent = event.target.checked;
                setMark((value) =>
                  absent
                    ? { ...value, absent, arrival: false, participation: false }
                    : { ...value, absent },
                );
              }}
            />
            Ausente
          </label>
        </fieldset>
        <Field
          label="Referência do registro"
          hint="Ex.: lista assinada da atividade ou turno cumprido."
        >
          <textarea
            rows={2}
            maxLength={500}
            disabled={disabled}
            value={mark.evidence}
            onChange={(event) =>
              setMark({ ...mark, evidence: event.target.value })
            }
          />
        </Field>
        <div className="attendance-editor-actions">
          <button type="submit" className="button primary" disabled={disabled}>
            {busy ? "Salvando…" : "Salvar marcação"}
          </button>
          {previous && (
            <button
              type="button"
              className="button outline"
              disabled={disabled}
              onClick={() => onSave(emptyMark)}
            >
              Limpar marcação
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

function ReviewEditor({
  attendee,
  kind,
  dates,
  disabled,
  busy,
  notices,
  onClose,
  onSave,
}: EditorControls & {
  attendee: Attendee;
  kind: Kind;
  dates: string[];
  onSave: (decision: Decision, reason: string) => void;
}) {
  const [reason, setReason] = useState(attendee.reviewReason ?? "");
  const dirty = reason !== (attendee.reviewReason ?? "");
  useUnsavedChanges(dirty);
  return (
    <Modal title="Revisão da medalha" onClose={onClose} dirty={dirty && !busy}>
      {notices}
      <div className="attendance-editor">
        <p>
          <strong>{attendee.name}</strong> · {attendee.protocol}
        </p>
        <ul className="attendance-evidence">
          {dates.map((day) => {
            const mark = markFor(attendee, day);
            return (
              <li key={day}>
                <strong>{date(day)}</strong> · {markLabel(mark, kind)}
                {mark?.evidence && <span>{mark.evidence}</span>}
              </li>
            );
          })}
        </ul>
        {attendee.eligibility !== "ELIGIBLE" && (
          <Notice kind="info">
            A aprovação fica disponível após registrar a participação exigida.
          </Notice>
        )}
        <Field
          label="Justificativa da decisão"
          hint="Obrigatória se a medalha não for aprovada."
        >
          <textarea
            rows={2}
            maxLength={500}
            disabled={disabled}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        <div className="attendance-editor-actions">
          <button
            type="button"
            className="button primary"
            disabled={disabled || attendee.eligibility !== "ELIGIBLE"}
            onClick={() => onSave("APPROVED", reason)}
          >
            Aprovar medalha
          </button>
          <button
            type="button"
            className="button outline"
            disabled={disabled || reason.trim().length < 3}
            onClick={() => onSave("DENIED", reason)}
          >
            Não aprovar
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function EventAttendance() {
  const organizationId = useOrganizationRoute()?.id;
  const { access } = useAuth();
  const [params] = useSearchParams();
  const eventId =
    params.get("evento") ??
    (organizationId === fac2027AttendanceOrganizationId
      ? fac2027AttendanceEventId
      : null);
  const initialKind = params.get("tipo") === "CAMPER" ? "CAMPER" : "VOLUNTEER";
  if (!access?.account.platformAdmin || !organizationId || !eventId)
    return (
      <Notice>
        Abra a conferência de um evento pelo quadro de medalhas na
        Administração.
      </Notice>
    );
  return (
    <AttendancePanel
      key={`${organizationId}:${eventId}:${initialKind}`}
      organizationId={organizationId}
      eventId={eventId}
      initialKind={initialKind}
    />
  );
}

function AttendancePanel({
  organizationId,
  eventId,
  initialKind,
}: {
  organizationId: string;
  eventId: string;
  initialKind: Kind;
}) {
  const [kind, setKind] = useState<Kind>(initialKind);
  const [view, setView] = useState<"day" | "review">("day");
  const [selectedDay, setSelectedDay] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ReviewFilter>("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const inFlight = useRef(false);
  useUnsavedChanges(false, { busy });
  const base = `/organizations/${organizationId}/events/${encodeURIComponent(eventId)}/attendance`;
  const path = `${base}?kind=${kind}`;
  const remote = useRemote<Attendance>(path);
  const attendance = remote.data;
  const items = attendance?.items ?? [];
  const day = attendance?.dates.includes(selectedDay)
    ? selectedDay
    : attendance?.dates.includes(attendance.today)
      ? attendance.today
      : (attendance?.dates[0] ?? "");
  const dayEditable =
    attendance?.mode === "TEST" ||
    Boolean(attendance && day <= attendance.today);
  const testMode = attendance?.mode === "TEST";
  const currentReviewLabels = testMode ? testReviewLabels : reviewLabels;
  const lastDay = attendance?.dates.at(-1);
  const approved = items.filter(
    (item) =>
      reviewStatus(item) === "approved" && item.eligibility === "ELIGIBLE",
  ).length;
  const released = items.filter((item) => Boolean(item.releasedAt)).length;
  const query = normalizeSearch(search);
  const visibleItems = items.filter(
    (item) =>
      (!query ||
        normalizeSearch(
          `${item.name} ${item.protocol} ${item.groupName ?? ""}`,
        ).includes(query)) &&
      (view !== "review" || !filter || reviewStatus(item) === filter),
  );
  const dayCounts = { present: 0, absent: 0, pending: 0 };
  for (const item of items) dayCounts[markStatus(markFor(item, day))]++;
  const stale = Boolean(
    editor &&
    (editor.revision !== attendance?.revision ||
      editor.mode !== attendance.mode ||
      (editor.type === "release" &&
        editor.medalDesignId !== (attendance.medalDesignId ?? null))),
  );
  const disabled = busy || remote.loading || Boolean(remote.error);
  const editorNotices = (
    <>
      {error && <Notice>{error}</Notice>}
      {remote.error && (
        <Notice>
          {remote.error}{" "}
          <button
            type="button"
            className="text-button"
            onClick={remote.refresh}
          >
            Atualizar lista
          </button>
        </Notice>
      )}
      {stale && (
        <Notice kind="info">
          A lista mudou. Feche esta janela e confira a marcação atual antes de
          tentar novamente.
        </Notice>
      )}
    </>
  );
  const editorControls: EditorControls = {
    disabled: disabled || stale,
    busy,
    notices: editorNotices,
    onClose: () => {
      if (!inFlight.current) {
        setEditor(null);
        setError("");
      }
    },
  };

  function selectKind(value: Kind) {
    setKind(value);
    setFilter("");
    setError("");
    setFeedback("");
  }

  function open(value: Editor) {
    setEditor(value);
    setError("");
    setFeedback("");
  }

  async function mutate(
    relative: string,
    method: "PUT" | "POST",
    body: object,
    success: (result: MutationResult) => string,
  ) {
    if (!editor || stale || disabled || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<MutationResult>(`${base}/${relative}`, {
        method,
        body: { ...body, mode: editor.mode, revision: editor.revision },
      });
      setEditor(null);
      setFeedback(success(result));
      remote.refresh();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Não foi possível salvar.",
      );
      if (failure instanceof ApiError && failure.status === 409)
        remote.refresh();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="event-attendance">
      <PageHeading
        eyebrow={attendance?.event.name ?? "MEDALHAS DO EVENTO"}
        title="Presença e medalhas"
        action={
          <button
            type="button"
            className="button outline attendance-refresh"
            disabled={disabled || Boolean(editor)}
            onClick={remote.refresh}
          >
            <RefreshCw size={16} aria-hidden="true" /> Atualizar
          </button>
        }
      >
        {attendance &&
          `${date(attendance.event.startsAt)} a ${date(attendance.event.endsAt)}`}
      </PageHeading>
      {testMode && (
        <Notice kind="info">
          <strong>Modo de teste.</strong> As marcações e medalhas simuladas
          ficam disponíveis somente para administradores.
        </Notice>
      )}
      {feedback && <Notice kind="success">{feedback}</Notice>}
      {remote.error && !editor && (
        <Notice>
          {remote.error}{" "}
          <button
            type="button"
            className="text-button"
            onClick={remote.refresh}
          >
            Tentar novamente
          </button>
        </Notice>
      )}

      <section
        className="panel attendance-controls"
        aria-label="Conferência de presença"
      >
        <div className="attendance-options" role="group" aria-label="Categoria">
          {(["VOLUNTEER", "CAMPER"] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={`button ${kind === value ? "primary" : "outline"}`}
              aria-pressed={kind === value}
              disabled={busy}
              onClick={() => selectKind(value)}
            >
              {kindLabels[value]}
            </button>
          ))}
        </div>
        <div className="attendance-options" role="group" aria-label="Etapa">
          <button
            type="button"
            className={`button ${view === "day" ? "subtle" : "outline"}`}
            aria-pressed={view === "day"}
            disabled={busy}
            onClick={() => setView("day")}
          >
            <CalendarCheck size={17} aria-hidden="true" /> Chamada diária
          </button>
          <button
            type="button"
            className={`button ${view === "review" ? "subtle" : "outline"}`}
            aria-pressed={view === "review"}
            disabled={busy}
            onClick={() => setView("review")}
          >
            <Medal size={17} aria-hidden="true" /> Revisar medalhas
          </button>
        </div>
        {attendance && (
          <div className="attendance-fields">
            {view === "day" ? (
              <Field label="Dia do evento">
                <select
                  value={day}
                  disabled={busy}
                  onChange={(event) => setSelectedDay(event.target.value)}
                >
                  {attendance.dates.map((value) => (
                    <option value={value} key={value}>
                      {date(value)}
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <Field label="Situação da revisão">
                <select
                  value={filter}
                  disabled={busy}
                  onChange={(event) =>
                    setFilter(event.target.value as ReviewFilter)
                  }
                >
                  <option value="">Todas</option>
                  {Object.entries(currentReviewLabels).map(([key, name]) => (
                    <option value={key} key={key}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className="attendance-search">
              <Field label="Buscar na lista">
                <input
                  type="search"
                  value={search}
                  placeholder="Nome, protocolo ou grupo"
                  onChange={(event) => setSearch(event.target.value)}
                />
              </Field>
              <Search size={17} aria-hidden="true" />
            </div>
          </div>
        )}
      </section>

      {remote.loading && <Loading />}
      {attendance && (
        <>
          <div className="attendance-summary">
            {view === "day" ? (
              <>
                <div className="attendance-stat">
                  <strong>{dayCounts.present}</strong>
                  <span>Com presença registrada</span>
                </div>
                <div className="attendance-stat">
                  <strong>{dayCounts.absent}</strong>
                  <span>Ausentes</span>
                </div>
                <div className="attendance-stat">
                  <strong>{dayCounts.pending}</strong>
                  <span>Sem marcação</span>
                </div>
              </>
            ) : (
              <>
                <div className="attendance-stat">
                  <strong>{approved}</strong>
                  <span>Aprovadas para liberar</span>
                </div>
                <div className="attendance-stat">
                  <strong>{released}</strong>
                  <span>
                    {testMode ? "Liberações simuladas" : "Medalhas liberadas"}
                  </span>
                </div>
                <button
                  type="button"
                  className="button primary"
                  disabled={!attendance.canRelease || disabled}
                  onClick={() =>
                    open({
                      type: "release",
                      revision: attendance.revision,
                      mode: attendance.mode,
                      count: approved,
                      medalDesignId: attendance.medalDesignId ?? null,
                    })
                  }
                >
                  <Medal size={17} aria-hidden="true" />{" "}
                  {testMode ? "Simular liberação" : "Liberar medalhas"}
                </button>
              </>
            )}
          </div>
          {view === "review" && (
            <p className="attendance-rule">
              {kind === "CAMPER"
                ? "Campistas precisam de chegada registrada e presença em pelo menos uma atividade principal a partir da chegada."
                : "Servos precisam de um turno cumprido ou uma tarefa entregue."}{" "}
              Revise as marcações antes de aprovar.
              {attendance.medalAvailable === false &&
                " Aprove o modelo desta categoria no quadro de medalhas antes de liberar."}
              {!testMode &&
                lastDay &&
                attendance.today <= lastDay &&
                " A liberação oficial fica disponível após o evento."}
            </p>
          )}
          {!dayEditable && view === "day" && (
            <Notice kind="info">
              A chamada deste dia estará disponível na data selecionada.
            </Notice>
          )}
          {!visibleItems.length ? (
            <Empty
              title={items.length ? "Nenhum resultado" : "A lista está vazia"}
            >
              {items.length
                ? "Ajuste a busca ou o filtro para encontrar a pessoa."
                : "As inscrições aceitas ou confirmadas aparecerão aqui."}
            </Empty>
          ) : (
            <ul
              className="attendance-roster"
              aria-label={
                view === "day"
                  ? "Lista da chamada diária"
                  : "Lista para revisão de medalhas"
              }
            >
              {visibleItems.map((item) => {
                const mark = markFor(item, day);
                const status = reviewStatus(item);
                return (
                  <li className="attendance-row" key={item.registrationId}>
                    <div>
                      <strong>{item.name}</strong>
                      <small>
                        {[item.protocol, item.groupName]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                      <Badge
                        status={item.status}
                        label={registrationDecisionLabel(item.status, kind)}
                      />
                    </div>
                    <div className="attendance-row-state">
                      {view === "day" ? (
                        <span className={`attendance-tag ${markStatus(mark)}`}>
                          {markLabel(mark, kind)}
                        </span>
                      ) : (
                        <>
                          <span
                            className={`attendance-tag ${item.eligibility === "ELIGIBLE" ? "present" : item.eligibility === "ABSENT" ? "absent" : "pending"}`}
                          >
                            {item.eligibility === "ELIGIBLE"
                              ? eligibleLabel
                              : item.eligibility === "ABSENT"
                                ? "Ausência em todos os dias"
                                : "Sem comprovação suficiente"}
                          </span>
                          <small>{currentReviewLabels[status]}</small>
                          {!item.hasAccount && (
                            <small>Sem conta vinculada</small>
                          )}
                        </>
                      )}
                    </div>
                    {view === "day" ? (
                      <button
                        type="button"
                        className="button outline"
                        aria-label={`Marcar dia de ${item.name}`}
                        disabled={
                          disabled || !dayEditable || Boolean(item.releasedAt)
                        }
                        onClick={() =>
                          open({
                            type: "day",
                            attendee: item,
                            day,
                            revision: attendance.revision,
                            mode: attendance.mode,
                          })
                        }
                      >
                        {item.releasedAt
                          ? "Registro liberado"
                          : mark
                            ? "Editar dia"
                            : "Marcar dia"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="button outline"
                        aria-label={`Revisar medalha de ${item.name}`}
                        disabled={
                          disabled ||
                          status === "released" ||
                          status === "duplicate"
                        }
                        onClick={() =>
                          open({
                            type: "review",
                            attendee: item,
                            revision: attendance.revision,
                            mode: attendance.mode,
                          })
                        }
                      >
                        Revisar
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {editor?.type === "day" && (
        <MarkEditor
          {...editorControls}
          editor={editor}
          kind={kind}
          onSave={(mark) =>
            void mutate(
              `${editor.attendee.registrationId}/days/${editor.day}`,
              "PUT",
              mark,
              () => "Chamada atualizada.",
            )
          }
        />
      )}
      {editor?.type === "review" && attendance && (
        <ReviewEditor
          {...editorControls}
          attendee={editor.attendee}
          kind={kind}
          dates={attendance.dates}
          onSave={(decision, reason) =>
            void mutate(
              `${editor.attendee.registrationId}/review`,
              "PUT",
              { decision, reason },
              () => "Revisão registrada.",
            )
          }
        />
      )}
      {editor?.type === "release" && (
        <Modal
          title={testMode ? "Simular liberação" : "Liberar medalhas"}
          onClose={editorControls.onClose}
        >
          {editorNotices}
          <div className="attendance-editor">
            <p>
              {editor.count}{" "}
              {editor.count === 1 ? "medalha aprovada" : "medalhas aprovadas"}{" "}
              em {kindLabels[kind].toLowerCase()}.
            </p>
            <p>
              {testMode
                ? "Administradores podem conferir as próprias medalhas simuladas na Minha área."
                : "As medalhas serão exibidas na Minha área de quem tiver uma conta vinculada."}
            </p>
            <button
              type="button"
              className="button primary"
              disabled={disabled || stale}
              onClick={() =>
                void mutate(
                  "release",
                  "POST",
                  { kind, medalDesignId: editor.medalDesignId },
                  ({ released = 0, skippedDuplicates }) => {
                    const count =
                      released === 1 ? "1 medalha" : `${released} medalhas`;
                    const verb = testMode
                      ? released === 1
                        ? "simulada"
                        : "simuladas"
                      : released === 1
                        ? "liberada"
                        : "liberadas";
                    const duplicates =
                      skippedDuplicates === 1
                        ? " 1 registro já contemplado."
                        : skippedDuplicates
                          ? ` ${skippedDuplicates} registros já contemplados.`
                          : "";
                    return `${count} ${verb}.${duplicates}`;
                  },
                )
              }
            >
              {busy
                ? "Processando…"
                : testMode
                  ? "Confirmar simulação"
                  : "Confirmar liberação"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
