import { useUnsavedChanges } from "../lib/unsaved-changes";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CalendarDays, Plus } from "lucide-react";
import { useOrganization } from "./Organization";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useRemote } from "../lib/hooks";
import { api, apiFieldErrorMessage } from "../lib/api";
import { EventPresentationEditor } from "../components/EventPresentationEditor";
import { normalizeEventSlug, publicEventPath } from "../lib/event-presentation";
import { date, dateTime, type EventEdition } from "../lib/types";
import { canOrganizationAction } from "../lib/organization-permissions";
import { Empty, Field, Loading, Notice, PageHeading } from "../components/ui";
import {
  DepartmentsEditor,
  departmentRows,
  departmentPayload,
} from "../components/DepartmentsEditor";

const blank = {
  typeName: "FAC",
  name: "",
  slug: "",
  description: "",
  location: "",
  city: "",
  startsAt: "",
  endsAt: "",
};
type Periods = Record<
  "VOLUNTEER" | "CAMPER",
  { open: string; close: string; capacity: string; waitlist: boolean }
>;
const blankPeriods: Periods = {
  VOLUNTEER: { open: "", close: "", capacity: "", waitlist: false },
  CAMPER: { open: "", close: "", capacity: "", waitlist: false },
};
function localTime(value: string) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(new Date(value))
    .replace(" ", "T");
}

export function EventSetups() {
  const auth = useAuth();
  const organizationContext = useOrganization();
  const { organizationId, organization } = organizationContext;
  const state = useRemote<EventEdition[]>(
    `/organizations/${organizationId}/event-setups`,
  );
  const [editor, setEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [detailsOnly, setDetailsOnly] = useState(false);
  const [datesLocked, setDatesLocked] = useState(false);
  const [values, setValues] = useState(blank);
  const [range, setRange] = useState(false);
  const [periods, setPeriods] = useState(blankPeriods);
  const [departments, setDepartments] = useState(() => departmentRows());
  const [artwork, setArtwork] = useState<File | null>(null);
  const [previousArt, setPreviousArt] = useState<string | null>(null);
  const [mobileArtwork, setMobileArtwork] = useState<File | null>(null);
  const [previousMobileArt, setPreviousMobileArt] = useState<string | null>(
    null,
  );
  const [removeMobileArtwork, setRemoveMobileArtwork] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [editorVersion, setEditorVersion] = useState(0);
  const editable = canOrganizationAction(
    organizationContext,
    "event.configure",
  );
  const initialDraft = useRef<string | null>(null);
  const currentDraft = JSON.stringify({
    values,
    range,
    periods,
    departments,
    removeMobileArtwork,
  });
  useEffect(() => {
    initialDraft.current = editor ? currentDraft : null;
  }, [editor, editorVersion]);
  const { run: discardDraft } = useUnsavedChanges(
    editor &&
      initialDraft.current !== null &&
      (initialDraft.current !== currentDraft ||
        Boolean(artwork || mobileArtwork)),
    { busy },
  );
  function begin(event?: EventEdition) {
    if (saving.current) return;
    setEditorVersion((value) => value + 1);
    setEditingId(event?.id ?? null);
    setDetailsOnly(Boolean(event && event.status !== "DRAFT"));
    setDatesLocked(
      Boolean(
        event?.hasRegistrations ||
        event?.campaigns.some((c) => (c._count?.registrations ?? 0) > 0),
      ),
    );
    setValues(
      event
        ? {
            typeName: event.type.name,
            name: event.name,
            slug: event.slug ?? "",
            description: event.description,
            location: event.location,
            city: event.city,
            startsAt: event.startsAt.slice(0, 10),
            endsAt: event.endsAt.slice(0, 10),
          }
        : { ...blank, city: organization.city },
    );
    setRange(Boolean(event && event.startsAt !== event.endsAt));
    const next = structuredClone(blankPeriods);
    for (const c of event?.campaigns ?? [])
      next[c.kind] = {
        open: localTime(c.opensAt),
        close: localTime(c.closesAt),
        capacity: c.capacity ? String(c.capacity) : "",
        waitlist: c.allowWaitlist,
      };
    setPeriods(next);
    setDepartments(departmentRows(event?.teams));
    setArtwork(null);
    setMobileArtwork(null);
    setRemoveMobileArtwork(false);
    setPreviousMobileArt(event?.mobileImageUrl ?? null);
    setPreviousArt(event?.imageUrl ?? null);
    setError("");
    setSuccess("");
    setEditor(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      const data = {
        event: {
          ...values,
          slug: normalizeEventSlug(values.slug) || null,
          endsAt: range ? values.endsAt : values.startsAt,
        },
        ...(removeMobileArtwork ? { removeMobileArtwork: true } : {}),
        ...(!detailsOnly
          ? {
              departments: departmentPayload(departments),
              campaigns: (["VOLUNTEER", "CAMPER"] as const).map((kind) => ({
                kind,
                opensAt: `${periods[kind].open}:00-03:00`,
                closesAt: `${periods[kind].close}:00-03:00`,
                capacity: periods[kind].capacity
                  ? Number(periods[kind].capacity)
                  : null,
                allowWaitlist: periods[kind].waitlist,
              })),
            }
          : {}),
      };
      for (const c of data.campaigns ?? [])
        if (Date.parse(c.closesAt) <= Date.parse(c.opensAt))
          throw new Error(
            `O encerramento das inscrições de ${c.kind === "CAMPER" ? "campistas" : "servos"} deve ser posterior à abertura.`,
          );
      if (data.event.endsAt < data.event.startsAt)
        throw new Error(
          "O término do evento deve ser igual ou posterior ao início.",
        );
      const body = new FormData();
      body.append("data", JSON.stringify(data));
      if (artwork) body.append("artwork", artwork);
      if (mobileArtwork) body.append("mobileArtwork", mobileArtwork);
      await api(
        `/organizations/${organizationId}/event-setups${editingId ? `/${editingId}${detailsOnly ? "/details" : ""}` : ""}`,
        {
          method: editingId ? "PUT" : "POST",
          body,
        },
      );
      setEditor(false);
      setArtwork(null);
      setMobileArtwork(null);
      setSuccess(
        detailsOnly
          ? "Dados do evento atualizados. Inscrições e fichas foram preservadas."
          : "Evento salvo em preparação, com departamentos, vagas e períodos de inscrição.",
      );
      state.refresh();
    } catch (error) {
      setError(apiFieldErrorMessage(error) || (error as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        title="Eventos"
        action={
          editable && !editor && !state.loading && !state.error ? (
            <button
              className="button primary"
              disabled={busy}
              onClick={() => begin()}
            >
              <Plus size={17} /> Novo evento
            </button>
          ) : undefined
        }
      >
        Prepare o evento, os departamentos e vagas, os períodos de inscrição e a
        arte de divulgação.
      </PageHeading>
      {success && <Notice kind="success">{success}</Notice>}
      {error && <Notice>{error}</Notice>}
      {editor && (
        <form
          className="panel event-setup-form"
          key={editorVersion}
          onSubmit={save}
        >
          <h2>{editingId ? "Editar evento" : "Novo evento"}</h2>
          {detailsOnly && (
            <Notice kind="info">
              Edite os dados e a arte de divulgação. O estado do evento, os
              períodos de inscrição, os departamentos e as fichas serão
              preservados.
            </Notice>
          )}
          {datesLocked && (
            <Notice kind="info">
              Este evento já possui inscrições. As datas estão protegidas; os
              demais dados e a arte podem ser alterados.
            </Notice>
          )}
          <fieldset disabled={busy}>
            <div className="form-grid">
              <Field label="Nome do evento" required>
                <input
                  required
                  minLength={3}
                  maxLength={150}
                  value={values.name}
                  onChange={(e) =>
                    setValues({ ...values, name: e.target.value })
                  }
                  placeholder="Ex.: FAC 2027"
                />
              </Field>
              <Field label="Tipo de evento" required>
                <input
                  required
                  minLength={2}
                  maxLength={80}
                  value={values.typeName}
                  onChange={(e) =>
                    setValues({ ...values, typeName: e.target.value })
                  }
                />
              </Field>
            </div>
            <label className="checkbox">
              <input
                type="checkbox"
                disabled={datesLocked}
                checked={range}
                onChange={(e) => setRange(e.target.checked)}
              />
              O evento dura mais de um dia
            </label>
            <div className="form-grid">
              <Field
                label={range ? "Data de início" : "Data do evento"}
                required
              >
                <input
                  type="date"
                  disabled={datesLocked}
                  required
                  value={values.startsAt}
                  onChange={(e) =>
                    setValues({ ...values, startsAt: e.target.value })
                  }
                />
              </Field>
              {range && (
                <Field label="Data de término" required>
                  <input
                    type="date"
                    disabled={datesLocked}
                    required
                    min={values.startsAt}
                    value={values.endsAt}
                    onChange={(e) =>
                      setValues({ ...values, endsAt: e.target.value })
                    }
                  />
                </Field>
              )}
              <Field label="Local do evento" required>
                <input
                  required
                  minLength={3}
                  maxLength={200}
                  value={values.location}
                  onChange={(e) =>
                    setValues({ ...values, location: e.target.value })
                  }
                />
              </Field>
              <Field label="Cidade" required>
                <input
                  required
                  minLength={2}
                  maxLength={100}
                  value={values.city}
                  onChange={(e) =>
                    setValues({ ...values, city: e.target.value })
                  }
                />
              </Field>
            </div>
            <Field label="Descrição" required>
              <textarea
                required
                minLength={10}
                maxLength={5000}
                value={values.description}
                onChange={(e) =>
                  setValues({ ...values, description: e.target.value })
                }
              />
            </Field>
            {!detailsOnly && (
              <>
                <h3>Períodos de inscrição</h3>
                <p>
                  Horários de Brasília (America/Sao_Paulo). Os períodos são
                  independentes e podem se sobrepor.
                </p>
                <div className="registration-periods">
                  {(["VOLUNTEER", "CAMPER"] as const).map((kind) => {
                    const label = kind === "VOLUNTEER" ? "Servos" : "Campistas";
                    const value = periods[kind];
                    const change = (changes: Partial<typeof value>) =>
                      setPeriods({
                        ...periods,
                        [kind]: { ...value, ...changes },
                      });
                    return (
                      <section className="period-panel" key={kind}>
                        <h4>{label}</h4>
                        <Field
                          label={`Abertura — ${label.toLowerCase()}`}
                          required
                        >
                          <input
                            type="datetime-local"
                            required
                            value={value.open}
                            onChange={(e) => change({ open: e.target.value })}
                          />
                        </Field>
                        <Field
                          label={`Encerramento — ${label.toLowerCase()}`}
                          required
                        >
                          <input
                            type="datetime-local"
                            required
                            min={value.open}
                            value={value.close}
                            onChange={(e) => change({ close: e.target.value })}
                          />
                        </Field>
                        {kind === "CAMPER" && (
                          <>
                            <Field label="Vagas de campistas (opcional nesta etapa)">
                              <input
                                type="number"
                                min={1}
                                max={100000}
                                step={1}
                                value={value.capacity}
                                onChange={(e) =>
                                  change({ capacity: e.target.value })
                                }
                              />
                            </Field>
                            <label className="checkbox">
                              <input
                                type="checkbox"
                                checked={value.waitlist}
                                onChange={(e) =>
                                  change({ waitlist: e.target.checked })
                                }
                              />{" "}
                              Permitir lista de espera
                            </label>
                          </>
                        )}
                      </section>
                    );
                  })}
                </div>
                <DepartmentsEditor
                  rows={departments}
                  onChange={setDepartments}
                />
              </>
            )}
            <EventPresentationEditor
              key={editorVersion}
              eventId={editingId}
              slug={values.slug}
              onSlug={(slug) => setValues((current) => ({ ...current, slug }))}
              desktopUrl={previousArt}
              mobileUrl={previousMobileArt}
              desktop={artwork}
              mobile={mobileArtwork}
              onDesktop={setArtwork}
              onMobile={setMobileArtwork}
              removeMobile={removeMobileArtwork}
              onRemoveMobile={setRemoveMobileArtwork}
              disabled={busy}
            />
            <p>
              {detailsOnly
                ? "As alterações serão aplicadas ao evento sem interromper as inscrições."
                : "Ao salvar, o evento fica em preparação. A publicação será liberada após a configuração das fichas."}
            </p>
            <div className="button-row">
              <button className="button primary" disabled={busy}>
                {busy ? "Salvando evento…" : "Salvar evento"}
              </button>
              <button
                type="button"
                className="button outline"
                onClick={() =>
                  void discardDraft(() => {
                    setEditor(false);
                    setArtwork(null);
                    setMobileArtwork(null);
                    setError("");
                  })
                }
              >
                Cancelar edição
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {editor ? null : state.loading ? (
        <Loading />
      ) : state.error ? (
        <>
          <Notice>{state.error}</Notice>
          <button className="button outline" onClick={state.refresh}>
            Atualizar eventos
          </button>
        </>
      ) : state.data?.length ? (
        state.data.map((event) => (
          <section className="panel event-preparation-card" key={event.id}>
            {event.imageUrl && (
              <img
                className="event-artwork-thumbnail"
                src={event.imageThumbnailUrl || event.imageUrl}
                loading="lazy"
                decoding="async"
                alt={`Arte de ${event.name}`}
              />
            )}
            <div className="event-preparation-info">
              <span className="eyebrow">
                {event.type.name} ·{" "}
                {event.status === "DRAFT"
                  ? "Em preparação"
                  : {
                      PUBLISHED: "Publicado",
                      CANCELLED: "Cancelado",
                      COMPLETED: "Realizado",
                    }[event.status]}
              </span>
              <h2>{event.name}</h2>
              <p>
                <CalendarDays size={15} /> {date(event.startsAt)}
                {event.startsAt !== event.endsAt
                  ? ` até ${date(event.endsAt)}`
                  : ""}{" "}
                · {event.city}
              </p>
              <p>{event.location}</p>
              {event.teams?.length > 0 && (
                <p className="department-summary">
                  {event.teams
                    .map(
                      (team) =>
                        `${team.name}: ${team.capacity == null ? "vagas a definir" : `${team.capacity} vagas`}`,
                    )
                    .join(" · ")}
                </p>
              )}
              {event.departmentsReady === false && (
                <Notice kind="info">
                  O cadastro de departamentos aguarda a atualização do banco
                  pelo SQL 08.
                </Notice>
              )}
              {event.campaigns.map((c) => (
                <div className="period-summary" key={c.id}>
                  <strong>
                    {c.kind === "VOLUNTEER" ? "Servos" : "Campistas"}
                  </strong>
                  <span>
                    {dateTime(c.opensAt)} até {dateTime(c.closesAt)}
                  </span>
                </div>
              ))}
              {editable && (
                <button
                  className="button outline"
                  disabled={busy}
                  onClick={() => begin(event)}
                >
                  Editar evento
                </button>
              )}
              {["PUBLISHED", "COMPLETED"].includes(event.status) && (
                <Link className="button outline" to={publicEventPath(event)}>
                  Ver página do evento
                </Link>
              )}
              {editable &&
                auth.volunteerRegistrationsEnabled &&
                ["DRAFT", "PUBLISHED"].includes(event.status) && (
                  <Link
                    className="button outline"
                    to={`/organizacao/${organizationId}/eventos/${event.id}/ficha-servos`}
                  >
                    Ficha de servos
                  </Link>
                )}
              {editable &&
                auth.camperRegistrationsEnabled &&
                ["DRAFT", "PUBLISHED"].includes(event.status) && (
                  <Link
                    className="button outline"
                    to={`/organizacao/${organizationId}/eventos/${event.id}/ficha-campistas`}
                  >
                    Ficha de campistas
                  </Link>
                )}
            </div>
          </section>
        ))
      ) : (
        <Empty title="Prepare seu primeiro evento">
          Cadastre o encontro e defina quando servos e campistas poderão se
          inscrever.
        </Empty>
      )}
    </>
  );
}
