import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import { dateTime } from "../lib/types";
import type { Registration } from "../lib/types";
import { Empty, Field, Loading, Notice } from "./ui";
import "./RegistrationCorrectionsHistory.css";

export interface CorrectionHistoryFilters {
  q: string;
  from: string;
  to: string;
  registrationId: string;
}

interface CorrectionSummary {
  id: string;
  registrationId: string;
  participantName: string;
  protocol: string;
  actorName: string;
  createdAt: string;
  fields: string[];
  kind?: CorrectionKind;
  receiptName?: string;
}

interface CorrectionPage {
  items: CorrectionSummary[];
  nextCursor: string | null;
}

interface CorrectionDetail {
  id: string;
  kind?: CorrectionKind;
  receiptName?: string;
  changes: { field: string; label: string; before: unknown; after: unknown }[];
}

type CorrectionKind = NonNullable<Registration["corrections"]>[number]["kind"];

export function correctionHistoryLabels(kind?: CorrectionKind) {
  if (kind === "PAYMENT_RECEIPT_ADDED")
    return {
      action: "Comprovante adicionado",
      actor: "Adicionado por",
      receipt: true,
    };
  if (kind === "PAYMENT_RECEIPT_REMOVED")
    return {
      action: "Comprovante removido",
      actor: "Removido por",
      receipt: true,
    };
  return { action: "Dados corrigidos", actor: "Editado por", receipt: false };
}

export function correctionReceiptName(record: {
  receiptName?: string;
  changes?: { field: string; before: unknown; after: unknown }[];
}) {
  const change = record.changes?.find(
    (item) => item.field === "paymentReceipt",
  );
  const name = record.receiptName || change?.after || change?.before;
  return typeof name === "string" && name.trim()
    ? name
    : "Nome do arquivo não informado";
}

const emptyFilters: CorrectionHistoryFilters = {
  q: "",
  from: "",
  to: "",
  registrationId: "",
};

export function correctionFieldValue(value: unknown) {
  if (value == null || value === "" || (Array.isArray(value) && !value.length))
    return "Não informado";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (Array.isArray(value)) return value.join("; ");
  return String(value);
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
}: {
  id: string;
  path: string;
  onDenied: () => void;
  kind?: CorrectionKind;
  receiptName?: string;
}) {
  const [detail, setDetail] = useState<CorrectionDetail | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const labels = correctionHistoryLabels(detail?.kind ?? kind);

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
        labels.receipt ? (
          <div className="correction-history-receipt">
            <h4>{labels.action}</h4>
            <p>
              {correctionReceiptName({
                ...detail,
                receiptName: detail.receiptName ?? receiptName,
              })}
            </p>
          </div>
        ) : (
          detail.changes.map((change) => (
            <div className="correction-history-change" key={change.field}>
              <h4>{change.label}</h4>
              <dl>
                <div>
                  <dt>Antes</dt>
                  <dd>{correctionFieldValue(change.before)}</dd>
                </div>
                <div>
                  <dt>Depois</dt>
                  <dd>{correctionFieldValue(change.after)}</dd>
                </div>
              </dl>
            </div>
          ))
        )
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
}: {
  correction: CorrectionSummary;
  detailPath: string;
  onDenied: () => void;
  onOpenRegistration: (id: string) => void;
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
          {correction.actorName || "Responsável não identificado"}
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
          <p>{correction.fields.join(" · ")}</p>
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
}: {
  organizationId: string;
  eventId: string;
  campaignId: string;
  filters: CorrectionHistoryFilters;
  onFilter: (filters: CorrectionHistoryFilters) => void;
  onOpenRegistration: (id: string) => void;
}) {
  const [draft, setDraft] = useState(filters);
  const [items, setItems] = useState<CorrectionSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [request, setRequest] = useState({ cursor: "" });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [denied, setDenied] = useState(false);
  const clearAccess = useCallback(() => {
    setItems([]);
    setDenied(true);
  }, []);
  const base = `/organizations/${organizationId}/events/${eventId}/registration-corrections`;
  const params = new URLSearchParams({ campaignId });
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  if (request.cursor) params.set("cursor", request.cursor);
  const listPath = `${base}?${params}`;

  useEffect(() => {
    if (denied) return;
    const abort = new AbortController();
    void api<CorrectionPage>(listPath, { signal: abort.signal })
      .then((result) => {
        if (abort.signal.aborted) return;
        setItems((current) =>
          request.cursor ? [...current, ...result.items] : result.items,
        );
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
  }, [listPath, request, denied, clearAccess]);

  function loadPage(cursor: string) {
    setFailed(false);
    setLoading(true);
    setRequest({ cursor });
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onFilter({ ...draft, q: draft.q.trim() });
  }

  if (denied)
    return <Notice>Você não tem acesso ao histórico deste evento.</Notice>;

  return (
    <div className="panel correction-history">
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
              key={correction.id}
              correction={correction}
              detailPath={`${base}/${correction.id}?${new URLSearchParams({ campaignId })}`}
              onDenied={clearAccess}
              onOpenRegistration={onOpenRegistration}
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
