import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { api, ApiError } from "../lib/api";
import { dateTime } from "../lib/types";
import type {
  Campaign,
  RegistrationHistoryActorKind,
  RegistrationHistoryKind,
  RegistrationHistorySource,
  RegistrationHistoryType,
} from "../lib/types";
import {
  correctionHistoryLabels,
  correctionReceiptName,
  historyActorFilter,
  historyActorName,
  historyChangeValue,
  historyEntryKey,
  historyEventContext,
  registrationHistoryTypes,
} from "../lib/registration-history";
export {
  correctionFieldValue,
  correctionHistoryLabels,
  correctionReceiptName,
} from "../lib/registration-history";
import { Empty, Field, Loading, Notice } from "./ui";
import "./RegistrationCorrectionsHistory.css";

export interface CorrectionHistoryFilters {
  q: string;
  from: string;
  to: string;
  registrationId: string;
  type?: RegistrationHistoryType | "";
  responsible?: string;
}

interface CorrectionSummary {
  id: string;
  registrationId: string;
  participantName: string;
  protocol: string;
  actorName: string;
  createdAt: string;
  fields: string[];
  key?: string;
  source?: RegistrationHistorySource;
  kind?: RegistrationHistoryKind;
  types?: RegistrationHistoryType[];
  actorKind?: RegistrationHistoryActorKind;
  actorId?: string | null;
  receiptName?: string;
}

interface CorrectionPage {
  items: CorrectionSummary[];
  nextCursor: string | null;
}

interface HistoryActor {
  actorKind: RegistrationHistoryActorKind;
  actorId: string | null;
  name: string;
}

interface CorrectionDetail {
  id: string;
  kind?: RegistrationHistoryKind;
  receiptName?: string;
  changes: {
    field: string;
    label: string;
    before: unknown;
    after: unknown;
    beforeKnown?: boolean;
    afterKnown?: boolean;
  }[];
  origin?: string;
  cause?: string;
  spiritualityAt?: string | null;
}

const emptyFilters: CorrectionHistoryFilters = {
  q: "",
  from: "",
  to: "",
  registrationId: "",
  type: "",
  responsible: "",
};

export function RegistrationHistoryChanges({
  entry,
  campaignKind,
}: {
  entry: Pick<
    CorrectionDetail,
    "changes" | "kind" | "receiptName" | "origin" | "cause" | "spiritualityAt"
  >;
  campaignKind?: Campaign["kind"];
}) {
  const labels = correctionHistoryLabels(entry.kind);
  if (labels.receipt)
    return (
      <div className="correction-history-receipt">
        <h4>{labels.action}</h4>
        <p>{correctionReceiptName(entry)}</p>
      </div>
    );
  return (
    <>
      {historyEventContext(entry.origin, entry.cause) && (
        <p>{historyEventContext(entry.origin, entry.cause)}</p>
      )}
      {entry.spiritualityAt && (
        <p>Espiritualidade de {dateTime(entry.spiritualityAt)}</p>
      )}
      {entry.changes.map((change) => (
        <div className="correction-history-change" key={change.field}>
          <h4>{change.label}</h4>
          <dl>
            <div>
              <dt>Antes</dt>
              <dd>
                {historyChangeValue(
                  change,
                  change.before,
                  "before",
                  campaignKind,
                )}
              </dd>
            </div>
            <div>
              <dt>Depois</dt>
              <dd>
                {historyChangeValue(
                  change,
                  change.after,
                  "after",
                  campaignKind,
                )}
              </dd>
            </div>
          </dl>
        </div>
      ))}
    </>
  );
}

function isDenied(error: unknown) {
  return error instanceof ApiError && [401, 403].includes(error.status);
}

function CorrectionChanges({
  id,
  path,
  onDenied,
  kind,
  receiptName,
  campaignKind,
}: {
  id: string;
  path: string;
  onDenied: () => void;
  kind?: RegistrationHistoryKind;
  receiptName?: string;
  campaignKind?: Campaign["kind"];
}) {
  const [detail, setDetail] = useState<CorrectionDetail | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    void api<CorrectionDetail>(path, { signal: request.signal })
      .then((result) => {
        if (!request.signal.aborted) setDetail(result);
      })
      .catch((error: unknown) => {
        if (request.signal.aborted) return;
        if (isDenied(error)) onDenied();
        else setError(true);
      });
    return () => request.abort();
  }, [path, attempt, onDenied]);

  return (
    <div className="correction-history-changes" id={id}>
      {error ? (
        <>
          <Notice>Não foi possível carregar os valores da edição.</Notice>
          <button
            type="button"
            className="button outline"
            onClick={() => {
              setError(false);
              setAttempt(attempt + 1);
            }}
          >
            Tentar novamente
          </button>
        </>
      ) : detail ? (
        <RegistrationHistoryChanges
          entry={{
            ...detail,
            kind: detail.kind ?? kind,
            receiptName: detail.receiptName ?? receiptName,
          }}
          campaignKind={campaignKind}
        />
      ) : (
        <Loading />
      )}
    </div>
  );
}

function CorrectionCard({
  correction,
  detailPath,
  onDenied,
  onOpenRegistration,
  campaignKind,
}: {
  correction: CorrectionSummary;
  detailPath: string;
  onDenied: () => void;
  onOpenRegistration: (id: string) => void;
  campaignKind?: Campaign["kind"];
}) {
  const [expanded, setExpanded] = useState(false);
  const detailId = useId();
  const labels = correctionHistoryLabels(correction.kind);
  return (
    <li className="correction-history-entry">
      <div>
        <h3>{correction.participantName}</h3>
        <p>{correction.protocol}</p>
      </div>
      <div>
        <p>{labels.actor}</p>
        <strong>
          {historyActorName(correction.actorKind, correction.actorName)}
        </strong>
        <p>
          <time dateTime={correction.createdAt}>
            {dateTime(correction.createdAt)}
          </time>
        </p>
      </div>
      <div className="correction-history-fields">
        {labels.receipt ? (
          <>
            <strong>{labels.action}</strong>
            <p>{correctionReceiptName(correction)}</p>
          </>
        ) : (
          <>
            {correction.kind && correction.kind !== "DATA_CORRECTION" && (
              <strong>{labels.action}</strong>
            )}
            <p>{correction.fields.join(" · ")}</p>
          </>
        )}
        {correction.types && correction.types.length > 1 && (
          <p className="correction-history-types">
            {correction.types
              .map(
                (type) =>
                  registrationHistoryTypes.find((item) => item.value === type)
                    ?.label ?? type,
              )
              .join(" · ")}
          </p>
        )}
      </div>
      <div className="correction-history-actions">
        <button
          type="button"
          className="button outline"
          aria-expanded={expanded}
          aria-controls={expanded ? detailId : undefined}
          aria-label={`${expanded ? "Ocultar" : "Ver"} alterações de ${correction.participantName}`}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Ocultar alterações" : "Ver alterações"}
        </button>
        <button
          type="button"
          className="button outline"
          aria-label={`Abrir ficha de ${correction.participantName}`}
          onClick={() => onOpenRegistration(correction.registrationId)}
        >
          Abrir ficha
        </button>
      </div>
      {expanded && (
        <CorrectionChanges
          id={detailId}
          path={detailPath}
          onDenied={onDenied}
          kind={correction.kind}
          receiptName={correction.receiptName}
          campaignKind={campaignKind}
        />
      )}
    </li>
  );
}

export function RegistrationCorrectionsHistory({
  organizationId,
  eventId,
  campaignId,
  filters,
  onFilter,
  onOpenRegistration,
  campaignKind,
}: {
  organizationId: string;
  eventId: string;
  campaignId: string;
  filters: CorrectionHistoryFilters;
  onFilter: (filters: CorrectionHistoryFilters) => void;
  onOpenRegistration: (id: string) => void;
  campaignKind?: Campaign["kind"];
}) {
  const [draft, setDraft] = useState(filters);
  const [items, setItems] = useState<CorrectionSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [request, setRequest] = useState({ cursor: "" });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [denied, setDenied] = useState(false);
  const [actors, setActors] = useState<HistoryActor[]>([]);
  const [actorError, setActorError] = useState(false);
  const [actorAttempt, setActorAttempt] = useState(0);
  const [revision, setRevision] = useState(0);
  const [hasUpdates, setHasUpdates] = useState(false);
  const [probeError, setProbeError] = useState(false);
  const firstPage = useRef("");
  const mainLoading = useRef(true);
  mainLoading.current = loading;
  const clearAccess = useCallback(() => {
    setItems([]);
    setActors([]);
    setHasUpdates(false);
    setProbeError(false);
    setDenied(true);
  }, []);
  const base = `/organizations/${organizationId}/events/${eventId}/registration-corrections`;
  const params = new URLSearchParams({ campaignId });
  for (const [key, value] of Object.entries({
    q: filters.q,
    from: filters.from,
    to: filters.to,
    registrationId: filters.registrationId,
    type: filters.type,
    ...historyActorFilter(filters.responsible),
  })) {
    if (value) params.set(key, value);
  }
  const firstPath = `${base}?${params}`;
  if (request.cursor) params.set("cursor", request.cursor);
  const listPath = `${base}?${params}`;
  const actorParams = new URLSearchParams({
    campaignId,
    ...(filters.registrationId
      ? { registrationId: filters.registrationId }
      : {}),
  });
  const actorPath = `${base}/actors?${actorParams}`;

  useEffect(() => {
    if (denied) return;
    const abort = new AbortController();
    void api<{ items: HistoryActor[] }>(actorPath, { signal: abort.signal })
      .then((result) => {
        if (abort.signal.aborted) return;
        setActors(
          result.items.filter((item) =>
            ["USER", "SYSTEM", "PARTICIPANT_LINK", "UNKNOWN"].includes(
              item.actorKind,
            ),
          ),
        );
        setActorError(false);
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        if (
          isDenied(error) ||
          (error instanceof ApiError && error.status === 404)
        )
          clearAccess();
        else setActorError(true);
      });
    return () => abort.abort();
  }, [actorPath, actorAttempt, revision, denied, clearAccess]);

  useEffect(() => {
    if (denied) return;
    const abort = new AbortController();
    void api<CorrectionPage>(listPath, { signal: abort.signal })
      .then((result) => {
        if (abort.signal.aborted) return;
        setItems((current) =>
          request.cursor
            ? [
                ...current,
                ...result.items.filter(
                  (item) =>
                    !current.some(
                      (existing) =>
                        historyEntryKey(existing) === historyEntryKey(item),
                    ),
                ),
              ]
            : result.items,
        );
        if (!request.cursor) {
          firstPage.current = JSON.stringify(result.items);
          setHasUpdates(false);
          setProbeError(false);
        }
        setNextCursor(result.nextCursor);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        if (
          isDenied(error) ||
          (error instanceof ApiError && error.status === 404)
        ) {
          clearAccess();
        } else {
          setFailed(true);
        }
        setLoading(false);
      });
    return () => abort.abort();
  }, [listPath, request, revision, denied, clearAccess]);

  useEffect(() => {
    if (denied) return;
    let pending: AbortController | null = null;
    const check = () => {
      if (
        document.visibilityState !== "visible" ||
        pending ||
        mainLoading.current ||
        !firstPage.current
      )
        return;
      const abort = new AbortController();
      pending = abort;
      void api<CorrectionPage>(firstPath, { signal: abort.signal })
        .then((result) => {
          if (abort.signal.aborted) return;
          setHasUpdates(JSON.stringify(result.items) !== firstPage.current);
          setProbeError(false);
        })
        .catch((error: unknown) => {
          if (abort.signal.aborted) return;
          if (
            isDenied(error) ||
            (error instanceof ApiError && error.status === 404)
          )
            clearAccess();
          else setProbeError(true);
        })
        .finally(() => {
          if (pending === abort) pending = null;
        });
    };
    const timer = window.setInterval(check, 30_000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
      pending?.abort();
    };
  }, [firstPath, denied, clearAccess]);

  function loadPage(cursor: string) {
    setFailed(false);
    setLoading(true);
    setRequest({ cursor });
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onFilter({ ...draft, q: draft.q.trim() });
  }

  function refreshHistory() {
    setFailed(false);
    setLoading(true);
    setRequest({ cursor: "" });
    setRevision((current) => current + 1);
  }

  if (denied)
    return <Notice>Você não tem acesso ao histórico deste evento.</Notice>;

  return (
    <div className="panel correction-history">
      <div className="correction-history-header">
        <p>Dados, alocações, decisões e respostas dos participantes.</p>
        <button
          type="button"
          className="button outline"
          disabled={loading}
          onClick={refreshHistory}
        >
          Atualizar histórico
        </button>
      </div>
      {hasUpdates && (
        <Notice kind="info">
          Há novas alterações. Atualize para exibi-las.
        </Notice>
      )}
      {probeError && (
        <Notice kind="info">
          Não foi possível verificar novas alterações. Use Atualizar histórico
          para tentar novamente.
        </Notice>
      )}
      <form className="correction-history-filters" onSubmit={applyFilters}>
        <Field label="Nome ou protocolo">
          <input
            type="search"
            value={draft.q}
            maxLength={120}
            onChange={(event) => {
              const q = event.currentTarget.value;
              setDraft((current) => ({ ...current, q }));
            }}
          />
        </Field>
        <Field label="Tipo">
          <select
            value={draft.type ?? ""}
            onChange={(event) => {
              const type = event.currentTarget.value as
                RegistrationHistoryType | "";
              setDraft((current) => ({ ...current, type }));
            }}
          >
            <option value="">Todos</option>
            {registrationHistoryTypes.map((item) => (
              <option key={item.value} value={item.value}>
                {item.value === "ASSIGNMENT" && campaignKind
                  ? campaignKind === "CAMPER"
                    ? "Equipe"
                    : "Departamento"
                  : item.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Responsável">
          <select
            value={draft.responsible ?? ""}
            onChange={(event) => {
              const responsible = event.currentTarget.value;
              setDraft((current) => ({ ...current, responsible }));
            }}
          >
            <option value="">Todos</option>
            {actors.map((actor) => (
              <option
                key={`${actor.actorKind}:${actor.actorId ?? ""}`}
                value={
                  actor.actorKind === "USER"
                    ? `USER:${actor.actorId}`
                    : actor.actorKind
                }
              >
                {historyActorName(actor.actorKind, actor.name)}
              </option>
            ))}
            {draft.responsible &&
              !actors.some(
                (actor) =>
                  (actor.actorKind === "USER"
                    ? `USER:${actor.actorId}`
                    : actor.actorKind) === draft.responsible,
              ) && (
                <option value={draft.responsible}>
                  {draft.responsible.startsWith("USER:")
                    ? "Responsável selecionado"
                    : historyActorName(
                        draft.responsible as RegistrationHistoryActorKind,
                      )}
                </option>
              )}
          </select>
        </Field>
        <Field label="De">
          <input
            type="date"
            value={draft.from}
            max={draft.to || undefined}
            onChange={(event) => {
              const from = event.currentTarget.value;
              setDraft((current) => ({ ...current, from }));
            }}
          />
        </Field>
        <Field label="Até">
          <input
            type="date"
            value={draft.to}
            min={draft.from || undefined}
            onChange={(event) => {
              const to = event.currentTarget.value;
              setDraft((current) => ({ ...current, to }));
            }}
          />
        </Field>
        <div className="correction-history-actions">
          <button type="submit" className="button primary">
            Filtrar
          </button>
          <button
            type="button"
            className="button outline"
            onClick={() => {
              setDraft(emptyFilters);
              onFilter(emptyFilters);
            }}
          >
            Limpar filtros
          </button>
        </div>
      </form>
      {actorError && (
        <div className="correction-history-scope">
          <span>Não foi possível carregar os responsáveis.</span>
          <button
            type="button"
            className="text-button"
            onClick={() => setActorAttempt((current) => current + 1)}
          >
            Tentar novamente responsáveis
          </button>
        </div>
      )}
      {filters.registrationId && (
        <div className="correction-history-scope">
          <span>Histórico da ficha selecionada</span>
          <button
            type="button"
            className="text-button"
            onClick={() => onFilter({ ...filters, registrationId: "" })}
          >
            Ver todas as fichas
          </button>
        </div>
      )}
      {items.length > 0 && (
        <ol className="correction-history-list" aria-label="Edições de fichas">
          {items.map((correction) => (
            <CorrectionCard
              key={historyEntryKey(correction)}
              correction={correction}
              detailPath={`${base}/${correction.id}?${new URLSearchParams({ campaignId, ...(correction.source ? { source: correction.source } : {}) })}`}
              onDenied={clearAccess}
              onOpenRegistration={onOpenRegistration}
              campaignKind={campaignKind}
            />
          ))}
        </ol>
      )}
      {loading ? (
        <Loading />
      ) : failed ? (
        <>
          <Notice>Não foi possível carregar o histórico de edições.</Notice>
          <button
            type="button"
            className="button outline"
            onClick={() => loadPage(request.cursor)}
          >
            Tentar novamente
          </button>
        </>
      ) : !items.length ? (
        <Empty title="Nenhuma edição encontrada" />
      ) : nextCursor ? (
        <button
          type="button"
          className="button outline"
          onClick={() => loadPage(nextCursor)}
        >
          Carregar mais
        </button>
      ) : null}
    </div>
  );
}
