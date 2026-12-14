import { useEffect, useState } from "react";
import { CalendarDays, Plus, RefreshCw } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useOrganizationRoute } from "../components/OrganizationRoute";
import { Empty, Field, Loading, Notice, PageHeading } from "../components/ui";
import {
  MedalDesignImage,
  MedalRequestDialog,
  MedalReviewDialog,
} from "../components/MedalWorkflowDialogs";
import { useRemote } from "../lib/hooks";
import { useAuth } from "../lib/auth";
import { organizationPath } from "../lib/organization-address";
import { date, dateTime } from "../lib/types";
import {
  medalKindLabels,
  medalRequestLabels,
  medalWorkflowLabels,
  type AdminMedalsData,
  type MedalEvent,
  type MedalKind,
  type MedalWorkflow,
  type MedalWorkflowStatus,
  type OrganizationMedalsData,
} from "../lib/medal-workflows";
import "./EventMedals.css";

function StatusTag({ status }: { status: MedalWorkflowStatus }) {
  return (
    <span
      className={`medal-workflow-status medal-workflow-status--${status.toLowerCase()}`}
    >
      {medalWorkflowLabels[status]}
    </span>
  );
}

function dateRange(event: MedalEvent) {
  const first = date(event.startsAt);
  const last = date(event.endsAt);
  return first === last ? first : `${first} a ${last}`;
}

function WorkflowList({
  items,
  busy,
  admin = false,
  onOpen,
}: {
  items: MedalWorkflow[];
  busy: boolean;
  admin?: boolean;
  onOpen: (workflow: MedalWorkflow) => void;
}) {
  if (!items.length) return <Empty title="Nenhuma solicitação encontrada" />;
  return (
    <ul className="medal-workflow-list panel">
      {items.map((item) => (
        <li key={item.id} className="medal-workflow-item">
          <div>
            <h3>{item.title}</h3>
            <p>
              {item.event.name} · {medalKindLabels[item.kind]}
              {admin && ` · ${item.organization.name}`}
            </p>
            <small>
              {medalRequestLabels[item.requestType]} ·{" "}
              {dateTime(item.updatedAt)}
            </small>
          </div>
          <StatusTag status={item.status} />
          <button
            type="button"
            className="button outline"
            disabled={busy}
            onClick={() => onOpen(item)}
            aria-label={`Abrir solicitação de ${medalKindLabels[item.kind]} para ${item.event.name}`}
          >
            Abrir solicitação
          </button>
        </li>
      ))}
    </ul>
  );
}

export function OrganizationMedals() {
  const organizationId = useOrganizationRoute()?.id;
  const { access } = useAuth();
  if (!organizationId || !access?.account.platformAdmin)
    return <Notice>Acesso restrito ao administrador da plataforma.</Notice>;
  return (
    <OrganizationMedalWorkspace
      key={organizationId}
      organizationId={organizationId}
    />
  );
}

function OrganizationMedalWorkspace({
  organizationId,
}: {
  organizationId: string;
}) {
  const [params] = useSearchParams();
  const [eventFilter, setEventFilter] = useState<string | undefined>();
  const [section, setSection] = useState<"board" | "requests">("board");
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [submission, setSubmission] = useState<{
    workflow?: MedalWorkflow;
  } | null>(null);
  const [feedback, setFeedback] = useState("");
  const base = `/organizations/${organizationId}/medals`;
  const remote = useRemote<OrganizationMedalsData>(base);
  const events = remote.data?.events ?? [];
  const items = remote.data?.items ?? [];
  const requestedEvent = params.get("evento");
  const contextEvent = events.find(
    (event) => event.id === requestedEvent || event.slug === requestedEvent,
  );
  const eventId = eventFilter ?? contextEvent?.id ?? "";
  const kind = params.get("tipo");
  const canSubmit = events.some(
    (event) => event.status !== "CANCELLED" && event.kinds.length > 0,
  );
  const matchingItems = eventId
    ? items.filter((item) => item.event.id === eventId)
    : items;
  const board = matchingItems.flatMap((item) =>
    item.publishedDesign ? [{ item, design: item.publishedDesign }] : [],
  );
  const pending = matchingItems.filter(
    (item) => item.status === "ORG_REVIEW" || item.status === "ORG_CHANGES",
  ).length;
  const reviewing = items.find((item) => item.id === reviewId);

  function finish(message: string) {
    setReviewId(null);
    setSubmission(null);
    setFeedback(message);
    remote.refresh();
  }

  return (
    <div className="medal-workspace">
      <PageHeading
        title="Medalhas dos eventos"
        action={
          <button
            type="button"
            className="button primary"
            disabled={remote.loading || !canSubmit}
            onClick={() => {
              setFeedback("");
              setSubmission({});
            }}
          >
            <Plus size={17} aria-hidden="true" /> Nova solicitação
          </button>
        }
      >
        Teste os pedidos e a aprovação dos modelos de Servo e Campista no quadro
        da organização.
      </PageHeading>
      <Notice kind="info">
        Somente administradores da plataforma podem simular as duas etapas de
        aprovação.
      </Notice>
      {feedback && <Notice kind="success">{feedback}</Notice>}
      <div className="medal-workspace-tools panel">
        <Field label="Evento">
          <select
            value={eventId}
            onChange={(event) => setEventFilter(event.target.value)}
          >
            <option value="">Todos os eventos</option>
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.name} · {dateRange(event)}
              </option>
            ))}
          </select>
        </Field>
        <button
          type="button"
          className="button outline"
          onClick={remote.refresh}
          disabled={remote.loading}
        >
          <RefreshCw size={16} aria-hidden="true" /> Atualizar
        </button>
      </div>
      <div
        className="button-row medal-workspace-views"
        role="group"
        aria-label="Exibição de medalhas"
      >
        <button
          type="button"
          className={`button ${section === "board" ? "primary" : "outline"}`}
          aria-pressed={section === "board"}
          onClick={() => setSection("board")}
        >
          Quadro de medalhas
        </button>
        <button
          type="button"
          className={`button ${section === "requests" ? "primary" : "outline"}`}
          aria-pressed={section === "requests"}
          onClick={() => setSection("requests")}
        >
          Solicitações{pending > 0 && ` (${pending} para a organização)`}
        </button>
      </div>
      {remote.loading ? (
        <Loading />
      ) : remote.error ? (
        <Notice>{remote.error}</Notice>
      ) : section === "board" ? (
        board.length ? (
          <section className="medal-board" aria-label="Modelos aprovados">
            {board.map(({ item, design }) => (
              <article className="panel medal-board-card" key={item.id}>
                <MedalDesignImage
                  design={design}
                  onRefresh={remote.refreshInBackground}
                />
                <div>
                  <h2>{design.label}</h2>
                  <p>
                    {item.event.name} · {medalKindLabels[item.kind]}
                  </p>
                  <span className="medal-board-date">
                    <CalendarDays size={15} aria-hidden="true" />
                    {dateRange(item.event)}
                  </span>
                  <span className="medal-board-approved">Modelo aprovado</span>
                </div>
                <button
                  type="button"
                  className="button outline"
                  onClick={() => {
                    setReviewId(item.id);
                    remote.refreshInBackground();
                  }}
                >
                  Ver solicitação
                </button>
              </article>
            ))}
          </section>
        ) : (
          <Empty title="Nenhum modelo aprovado neste quadro">
            {canSubmit
              ? "As artes aprovadas ficam disponíveis aqui para a etapa de distribuição."
              : "Cadastre uma ficha de Servo ou Campista em Eventos e fichas para solicitar uma medalha."}
          </Empty>
        )
      ) : (
        <WorkflowList
          items={matchingItems}
          busy={remote.loading}
          onOpen={(item) => {
            setReviewId(item.id);
            remote.refreshInBackground();
          }}
        />
      )}
      {submission && (
        <MedalRequestDialog
          base={base}
          events={events}
          eventId={eventId}
          kind={kind === "VOLUNTEER" || kind === "CAMPER" ? kind : undefined}
          items={items}
          workflow={submission.workflow}
          onClose={() => setSubmission(null)}
          onSaved={(message) => {
            setSection("requests");
            finish(message);
          }}
          onConflict={remote.refreshInBackground}
        />
      )}
      {reviewing && (
        <MedalReviewDialog
          key={reviewing.id}
          base={base}
          workflow={reviewing}
          onClose={() => setReviewId(null)}
          onSaved={finish}
          onConflict={remote.refreshInBackground}
          onResubmit={() => {
            setReviewId(null);
            setFeedback("");
            setSubmission({ workflow: reviewing });
          }}
        />
      )}
    </div>
  );
}

export function AdminMedals() {
  const [params, setParams] = useSearchParams();
  const organizationId = params.get("organizationId") ?? "";
  const statusValue = params.get("status") ?? "";
  const status =
    statusValue in medalWorkflowLabels
      ? (statusValue as MedalWorkflowStatus)
      : "";
  const kindValue = params.get("kind") ?? "";
  const kind =
    kindValue === "VOLUNTEER" || kindValue === "CAMPER" ? kindValue : "";
  const eventId = params.get("eventId") ?? "";
  const workflowId = params.get("workflowId") ?? "";
  const [page, setPage] = useState(1);
  const [reviewId, setReviewId] = useState<string | null>(workflowId || null);
  useEffect(() => {
    setPage(1);
    setReviewId(workflowId || null);
  }, [organizationId, status, kind, eventId, workflowId]);
  function filter(key: string, value: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("eventId");
      next.delete("workflowId");
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });
    setPage(1);
    setReviewId(null);
  }
  const [feedback, setFeedback] = useState("");
  const query = new URLSearchParams({ page: String(page), pageSize: "20" });
  if (organizationId) query.set("organizationId", organizationId);
  if (status) query.set("status", status);
  if (kind) query.set("kind", kind);
  if (eventId) query.set("eventId", eventId);
  if (workflowId) query.set("workflowId", workflowId);
  const base = "/admin/medals";
  const remote = useRemote<AdminMedalsData>(`${base}?${query}`);
  const selectedOrganization = remote.data?.organizations?.find(
    (item) => item.id === organizationId,
  );
  const reviewing = remote.data?.items.find((item) => item.id === reviewId);
  const pages = remote.data
    ? Math.max(1, Math.ceil(remote.data.total / remote.data.pageSize))
    : 1;

  return (
    <div className="wide-shell medal-workspace">
      <Link className="text-button" to="/admin">
        Voltar para Administração
      </Link>
      <PageHeading title="Medalhas dos eventos">
        Analise as artes e envie propostas para a etapa de aprovação. O fluxo de
        teste é restrito à Administração da plataforma.
      </PageHeading>
      {feedback && <Notice kind="success">{feedback}</Notice>}
      <div className="medal-workspace-tools medal-workspace-tools--admin panel">
        <Field label="Organização">
          <select
            value={organizationId}
            onChange={(event) => {
              filter("organizationId", event.target.value);
            }}
          >
            <option value="">Todas as organizações</option>
            {remote.data?.organizations?.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Situação">
          <select
            value={status}
            onChange={(event) => {
              filter("status", event.target.value);
            }}
          >
            <option value="">Todas as situações</option>
            {Object.entries(medalWorkflowLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Ficha">
          <select
            value={kind}
            onChange={(event) => {
              filter("kind", event.target.value);
            }}
          >
            <option value="">Todas as fichas</option>
            {Object.entries(medalKindLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <button
          type="button"
          className="button outline"
          disabled={remote.loading}
          onClick={remote.refresh}
        >
          <RefreshCw size={16} aria-hidden="true" /> Atualizar
        </button>
      </div>
      {selectedOrganization && selectedOrganization.active !== false && (
        <Link
          className="text-button"
          to={organizationPath(selectedOrganization, "/medalhas")}
        >
          Abrir quadro de {selectedOrganization.name}
        </Link>
      )}
      {(eventId || workflowId) && (
        <p className="muted">
          Exibindo a solicitação selecionada.{" "}
          <button
            className="text-button"
            type="button"
            onClick={() => filter("workflowId", "")}
          >
            Ver outras solicitações desta organização
          </button>
        </p>
      )}
      {remote.loading ? (
        <Loading />
      ) : remote.error ? (
        <Notice>{remote.error}</Notice>
      ) : (
        remote.data && (
          <>
            <WorkflowList
              items={remote.data.items}
              admin
              busy={remote.loading}
              onOpen={(item) => {
                setFeedback("");
                setReviewId(item.id);
                remote.refreshInBackground();
              }}
            />
            {(pages > 1 || page > 1) && (
              <div
                className="button-row medal-workspace-pagination"
                aria-label="Páginas de solicitações"
              >
                <button
                  type="button"
                  className="button outline"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  Anterior
                </button>
                <span>
                  Página {Math.min(page, pages)} de {pages}
                </span>
                <button
                  type="button"
                  className="button outline"
                  disabled={page >= pages}
                  onClick={() => setPage(page + 1)}
                >
                  Próxima
                </button>
              </div>
            )}
          </>
        )
      )}
      {reviewing && (
        <MedalReviewDialog
          key={reviewing.id}
          base={base}
          workflow={reviewing}
          admin
          onClose={() => setReviewId(null)}
          onSaved={(message) => {
            setReviewId(null);
            setFeedback(message);
            if (page > 1 && remote.data?.items.length === 1) setPage(1);
            else remote.refresh();
          }}
          onConflict={remote.refreshInBackground}
          attendanceLink={
            reviewing.publishedDesign &&
            reviewing.event.status !== "CANCELLED" &&
            reviewing.event.status !== "DRAFT" &&
            reviewing.organization.active !== false
              ? organizationPath(
                  reviewing.organization,
                  `/presencas?evento=${encodeURIComponent(reviewing.event.id)}&tipo=${reviewing.kind}`,
                )
              : undefined
          }
        />
      )}
    </div>
  );
}
