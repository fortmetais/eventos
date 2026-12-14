import { useState } from "react";
import { date } from "../lib/types";
import {
  coordinationRoleLabels,
  grantStatusLabels,
} from "../lib/access-management";
import { roleLabels } from "../lib/types";
import { medalWorkflowLabels, medalKindLabels } from "../lib/medal-workflows";
import { Link } from "react-router-dom";
import { CalendarDays, ShieldCheck } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useRemote } from "../lib/hooks";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import { organizationPath } from "../lib/organization-address";
import { eventReference } from "../lib/event-presentation";
import {
  adminDate,
  adminAuditActionLabel,
  adminAuditFieldLabels,
  adminEventStatus,
  adminQuery,
  useAdminFilters,
  useAdminPages,
  type AdminAccount,
  type AdminAccountDetail,
  type AdminEvent,
  type AdminAudit,
  type AdminPage,
  type AdminOrganizationRef,
  type AdminRequests,
  type AdminRequest,
} from "../lib/platform-admin";
import {
  AdminBadge,
  AdminListState,
  AdminRefresh,
  AdminSearch,
} from "../components/AdminUi";
import { Empty, Field, Loading, Notice, PageHeading } from "../components/ui";
import { Modal } from "../components/Modal";

export function AdminOrganizationFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [search, setSearch] = useState("");
  const organizations = useRemote<AdminPage<AdminOrganizationRef>>(
    `/admin/organization-directory?pageSize=50&q=${encodeURIComponent(search)}`,
  );
  return (
    <div className="platform-admin-organization-filter">
      <Field label="Pesquisar organização">
        <input
          type="search"
          placeholder="Nome da comunidade"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </Field>
      <Field label="Organização">
        <select
          value={value}
          aria-busy={organizations.loading}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Todas as organizações</option>
          {value &&
            !organizations.data?.items.some((item) => item.id === value) && (
              <option value={value}>Organização selecionada</option>
            )}
          {organizations.data?.items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Field>
      {organizations.error && (
        <Notice>
          Não foi possível carregar as opções de organização.{" "}
          {organizations.error}
        </Notice>
      )}
    </div>
  );
}
export function AdminUsers() {
  const { params, setFilter } = useAdminFilters();
  const state = useAdminPages<AdminAccount>(
    `/admin/accounts?${adminQuery(params, ["q", "status", "organizationId"])}`,
  );
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <>
      <PageHeading
        title="Usuários"
        action={<AdminRefresh onClick={state.refresh} busy={state.loading} />}
      >
        Contas e vínculos em todas as organizações, sem criar pessoas ou contas
        duplicadas.
      </PageHeading>
      <div className="panel platform-admin-filters">
        <AdminSearch
          value={params.get("q") ?? ""}
          onChange={(value) => setFilter("q", value)}
          placeholder="Nome ou e-mail"
          label="Pesquisar usuário"
        />
        <Field label="Situação">
          <select
            value={params.get("status") ?? ""}
            onChange={(event) => setFilter("status", event.target.value)}
          >
            <option value="">Todas</option>
            <option value="active">Ativas</option>
            <option value="blocked">Bloqueadas</option>
            <option value="admin">Administradores</option>
          </select>
        </Field>
        <AdminOrganizationFilter
          value={params.get("organizationId") ?? ""}
          onChange={(value) => setFilter("organizationId", value)}
        />
      </div>
      <section className="panel platform-admin-list-panel">
        <div className="platform-admin-list-heading">
          <strong>{state.total} contas encontradas</strong>
        </div>
        <AdminListState
          {...state}
          count={state.items.length}
          onMore={state.loadMore}
        >
          {state.items.map((account) => (
            <article className="platform-admin-row" key={account.id}>
              <button
                type="button"
                className="platform-admin-row-link"
                onClick={() => setSelected(account.id)}
              >
                <strong>{account.name || account.email}</strong>
                <span>{account.email}</span>
                <small>
                  {account.organizations.map((item) => item.name).join(" · ") ||
                    "Sem vínculo com organização"}
                </small>
              </button>
              <div className="platform-admin-row-badges">
                {account.platformAdmin && (
                  <AdminBadge>Administrador</AdminBadge>
                )}
                <AdminBadge tone={account.blockedAt ? "danger" : "success"}>
                  {account.blockedAt ? "Bloqueada" : "Ativa"}
                </AdminBadge>
                {account.authSyncPending && (
                  <AdminBadge tone="warning">Sincronização pendente</AdminBadge>
                )}
              </div>
            </article>
          ))}
        </AdminListState>
      </section>
      {selected && (
        <AccountDetails
          key={selected}
          id={selected}
          onClose={() => setSelected(null)}
          onChanged={state.refresh}
        />
      )}
    </>
  );
}
function AccountDetails({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const auth = useAuth(),
    detail = useRemote<AdminAccountDetail>(
      `/admin/accounts/${encodeURIComponent(id)}`,
    );
  const [tab, setTab] = useState("links"),
    [action, setAction] = useState(""),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(
      null,
    );
  const { run } = useUnsavedChanges(Boolean(reason.trim()), { busy });
  const account = detail.data;
  async function apply() {
    if (!account || busy || detail.loading || !reason.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await api<{ authSyncPending: boolean }>(
        `/admin/accounts/${encodeURIComponent(id)}/security`,
        {
          method: "PATCH",
          body: { action, reason: reason.trim(), revision: account.revision },
        },
      );
      setReason("");
      setAction("");
      setFeedback({
        error: result.authSyncPending,
        text: result.authSyncPending
          ? "A proteção local está aplicada. A sincronização com o provedor está pendente; você pode repetir a sincronização."
          : "Ação registrada com sucesso.",
      });
      detail.refresh();
      onChanged();
      if (action === "revoke_sessions" && id === auth.access?.account.id)
        await auth.refresh();
    } catch (error) {
      setFeedback({
        error: true,
        text:
          error instanceof Error
            ? error.message
            : "Não foi possível concluir esta ação.",
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={account?.name || "Detalhes da conta"}
      onClose={() => {
        if (!busy) onClose();
      }}
      dirty={Boolean(reason.trim()) || busy}
    >
      {detail.loading && <Loading />}
      {detail.error && <Notice>{detail.error}</Notice>}
      {account && (
        <>
          <p>{account.email}</p>
          <div
            className="button-row platform-admin-tabs"
            role="group"
            aria-label="Detalhes do usuário"
          >
            {[
              ["links", "Vínculos"],
              ["security", "Segurança"],
              ["audit", "Histórico"],
            ].map(([key, label]) => (
              <button
                type="button"
                key={key}
                className={`button ${tab === key ? "subtle" : "text"}`}
                aria-pressed={tab === key}
                onClick={() => void run(() => setTab(key))}
              >
                {label}
              </button>
            ))}
          </div>
          {feedback && (
            <Notice kind={feedback.error ? "error" : "success"}>
              {feedback.text}
              {feedback.error && (
                <button
                  type="button"
                  className="button text"
                  disabled={busy || detail.loading}
                  onClick={detail.refresh}
                >
                  Atualizar dados da conta
                </button>
              )}
            </Notice>
          )}
          {tab === "links" && (
            <>
              <h3>Organizações</h3>
              {account.organizations.length ? (
                account.organizations.map((item) => (
                  <div
                    className="platform-admin-detail-line"
                    key={`${item.id}-${item.role}`}
                  >
                    <Link to={organizationPath(item)}>{item.name}</Link>
                    <span>
                      {roleLabels[item.role as keyof typeof roleLabels] ??
                        item.role}
                    </span>
                  </div>
                ))
              ) : (
                <p className="muted">Nenhum vínculo com organização.</p>
              )}
              {account.grants.length > 0 && (
                <>
                  <h3>Cargos por evento</h3>
                  {account.grants.map((grant) => (
                    <p key={grant.id}>
                      {grant.eventName} ·{" "}
                      {coordinationRoleLabels[
                        grant.role as keyof typeof coordinationRoleLabels
                      ] ?? grant.role}
                      {grant.departmentName && ` · ${grant.departmentName}`}
                      {grant.teamName && ` · ${grant.teamName}`}{" "}
                      <AdminBadge>
                        {grantStatusLabels[
                          grant.status as keyof typeof grantStatusLabels
                        ] ?? grant.status}
                      </AdminBadge>
                    </p>
                  ))}
                </>
              )}
              <Link
                className="button outline"
                to={`/admin/acessos?pessoa=${encodeURIComponent(`ACCOUNT:${id}`)}`}
              >
                <ShieldCheck size={16} />
                Abrir Gestão de acessos
              </Link>
            </>
          )}
          {tab === "security" && (
            <>
              <div className="platform-admin-detail-line">
                <span>Situação</span>
                <AdminBadge tone={account.blockedAt ? "danger" : "success"}>
                  {account.blockedAt ? "Bloqueada" : "Ativa"}
                </AdminBadge>
              </div>
              {account.blockedAt && (
                <p>
                  Bloqueio em {adminDate(account.blockedAt)}.{" "}
                  {account.blockedReason}
                </p>
              )}
              {account.sessionsValidAfter && (
                <p>
                  Sessões anteriores a {adminDate(account.sessionsValidAfter)}{" "}
                  foram encerradas.
                </p>
              )}
              {account.authSyncPending && (
                <Notice kind="info">
                  Há sincronização pendente com o provedor de autenticação. O
                  bloqueio local continua sendo respeitado.
                </Notice>
              )}
              <div className="button-row">
                <button
                  type="button"
                  className="button outline"
                  disabled={
                    busy ||
                    detail.loading ||
                    (!account.blockedAt && id === auth.access?.account.id)
                  }
                  onClick={() =>
                    setAction(account.blockedAt ? "unblock" : "block")
                  }
                >
                  {account.blockedAt ? "Desbloquear conta" : "Bloquear conta"}
                </button>
                <button
                  type="button"
                  className="button outline"
                  disabled={busy || detail.loading}
                  onClick={() => setAction("revoke_sessions")}
                >
                  Encerrar sessões
                </button>
                {account.authSyncPending && (
                  <button
                    type="button"
                    className="button outline"
                    disabled={busy || detail.loading}
                    onClick={() => setAction("retry_provider")}
                  >
                    Repetir sincronização
                  </button>
                )}
              </div>
              {id === auth.access?.account.id && (
                <p className="muted">
                  Você não pode bloquear sua própria conta.
                </p>
              )}
              {action && (
                <form
                  className="platform-admin-security-confirm"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void apply();
                  }}
                >
                  <h3>
                    {action === "block"
                      ? "Confirmar bloqueio"
                      : action === "unblock"
                        ? "Confirmar desbloqueio"
                        : action === "revoke_sessions"
                          ? "Encerrar todas as sessões"
                          : "Repetir sincronização"}
                  </h3>
                  <p>
                    A ação será registrada para <strong>{account.email}</strong>
                    . Inscrições, equipes e históricos serão preservados.
                  </p>
                  <Field label="Motivo" required>
                    <textarea
                      required
                      minLength={3} maxLength={500}
                      value={reason}
                      disabled={busy}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </Field>
                  <div className="button-row">
                    <button
                      className="button primary"
                      disabled={busy || detail.loading || !reason.trim()}
                    >
                      {busy ? "Aplicando…" : "Confirmar ação"}
                    </button>
                    <button
                      type="button"
                      className="button outline"
                      disabled={busy}
                      onClick={() =>
                        void run(() => {
                          setAction("");
                          setReason("");
                        })
                      }
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
          {tab === "audit" && <AdminAuditRows items={account.audit} />}
        </>
      )}
    </Modal>
  );
}
export function AdminEvents() {
  const { params, setFilter } = useAdminFilters();
  const state = useAdminPages<AdminEvent>(
    `/admin/events?${adminQuery(params, ["q", "status", "organizationId", "from", "to"])}`,
  );
  return (
    <>
      <PageHeading
        title="Eventos"
        action={<AdminRefresh onClick={state.refresh} busy={state.loading} />}
      >
        Consulte os acampamentos e abra sua gestão na organização
        correspondente.
      </PageHeading>
      <div className="panel platform-admin-filters">
        <AdminSearch
          label="Pesquisar evento"
          value={params.get("q") ?? ""}
          onChange={(value) => setFilter("q", value)}
          placeholder="Nome do evento"
        />
        <Field label="Situação">
          <select
            value={params.get("status") ?? ""}
            onChange={(event) => setFilter("status", event.target.value)}
          >
            <option value="">Todas</option>
            {Object.entries(adminEventStatus).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <AdminOrganizationFilter
          value={params.get("organizationId") ?? ""}
          onChange={(value) => setFilter("organizationId", value)}
        />
        <Field label="De">
          <input
            type="date"
            value={params.get("from") ?? ""}
            onChange={(event) => setFilter("from", event.target.value)}
          />
        </Field>
        <Field label="Até">
          <input
            type="date"
            value={params.get("to") ?? ""}
            onChange={(event) => setFilter("to", event.target.value)}
          />
        </Field>
      </div>
      <section className="panel platform-admin-list-panel">
        <div className="platform-admin-list-heading">
          <strong>{state.total} eventos encontrados</strong>
        </div>
        <AdminListState
          {...state}
          count={state.items.length}
          onMore={state.loadMore}
        >
          {state.items.map((event) => (
            <article className="platform-admin-row" key={event.id}>
              <div className="platform-admin-row-main">
                <h2>{event.name}</h2>
                <p>{event.organization.name}</p>
                <small>
                  <CalendarDays size={14} aria-hidden="true" />
                  {date(event.startDate)} a {date(event.endDate)} · {event.city}
                </small>
                <div className="button-row">
                  <Link
                    className="button text"
                    to={`${organizationPath(event.organization)}?evento=${encodeURIComponent(eventReference(event))}`}
                  >
                    Visão geral
                  </Link>
                  <Link
                    className="button text"
                    to={`${organizationPath(event.organization, "/inscricoes")}?evento=${encodeURIComponent(eventReference(event))}`}
                  >
                    Inscrições
                  </Link>
                  <Link
                    className="button text"
                    to={organizationPath(event.organization, "/eventos")}
                  >
                    Gerir evento
                  </Link>
                </div>
              </div>
              <div className="platform-admin-row-badges">
                <AdminBadge>
                  {adminEventStatus[event.status] ?? event.status}
                </AdminBadge>
                <small>{event.registrations} inscrições</small>
              </div>
            </article>
          ))}
        </AdminListState>
      </section>
    </>
  );
}
const auditTargetLabels: Record<string, string> = { SETTINGS: "Plataforma", EVENT_TYPE_TEMPLATE: "Tipo de evento", MESSAGE_TEMPLATE: "Modelo de mensagem" };
export function AdminAuditRows({ items }: { items: AdminAudit[] }) {
  return items.length ? (
    <div className="platform-admin-audit-list">
      {items.map((item) => (
        <article className="platform-admin-audit-row" key={item.id}>
          <div>
            <strong>{adminAuditActionLabel(item.action)}</strong>
            <p>
              {item.actorName || "Sistema"}
              {item.targetName && ` · ${auditTargetLabels[item.targetName] ?? item.targetName}`}
            </p>
            <small>
              {[item.organizationName, item.eventName]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {item.changedFields.length > 0 && (
              <p className="muted">
                Campos: {adminAuditFieldLabels(item.changedFields).join(", ")}
              </p>
            )}
          </div>
          <time dateTime={item.createdAt}>{adminDate(item.createdAt)}</time>
        </article>
      ))}
    </div>
  ) : (
    <Empty title="Nenhum registro encontrado" />
  );
}
export function AdminAuditPage() {
  const { params, setFilter } = useAdminFilters();
  const state = useAdminPages<AdminAudit>(
    `/admin/audit?${adminQuery(params, ["q", "source", "actorId", "organizationId", "from", "to"])}`,
  );
  const [actorSearch, setActorSearch] = useState("");
  const actors = useRemote<AdminPage<AdminAccount>>(
    `/admin/accounts?q=${encodeURIComponent(actorSearch)}&pageSize=50`,
  );
  return (
    <>
      <PageHeading
        title="Auditoria"
        action={<AdminRefresh onClick={state.refresh} busy={state.loading} />}
      >
        Histórico consolidado com responsável, contexto e horário. Conteúdos
        protegidos permanecem nas áreas autorizadas.
      </PageHeading>
      <div className="panel platform-admin-filters">
        <AdminSearch
          value={params.get("q") ?? ""}
          onChange={(value) => setFilter("q", value)}
          placeholder="Ação ou descrição"
        />
        <Field label="Tipo">
          <select
            value={params.get("source") ?? ""}
            onChange={(event) => setFilter("source", event.target.value)}
          >
            <option value="">Todos</option>
            <option value="ORGANIZATION">Organizações e fichas</option>
            <option value="ACCESS">Acessos e segurança</option>
            <option value="PLATFORM">Configurações da plataforma</option>
          </select>
        </Field>
        <AdminOrganizationFilter
          value={params.get("organizationId") ?? ""}
          onChange={(value) => setFilter("organizationId", value)}
        />
        <Field label="Pesquisar responsável">
          <input
            type="search"
            value={actorSearch}
            onChange={(event) => setActorSearch(event.target.value)}
            placeholder="Nome ou e-mail"
          />
        </Field>
        <Field label="Responsável">
          <select
            value={params.get("actorId") ?? ""}
            aria-busy={actors.loading}
            onChange={(event) => setFilter("actorId", event.target.value)}
          >
            <option value="">Todos os responsáveis</option>
            {params.get("actorId") &&
              !actors.data?.items.some(
                (item) => item.id === params.get("actorId"),
              ) && (
                <option value={params.get("actorId")!}>
                  Responsável selecionado
                </option>
              )}
            {actors.data?.items.map((actor) => (
              <option key={actor.id} value={actor.id}>
                {actor.name || actor.email}
              </option>
            ))}
          </select>
        </Field>
        {actors.error && (
          <Notice>
            Não foi possível consultar os responsáveis. {actors.error}
          </Notice>
        )}
        <Field label="De">
          <input
            type="date"
            value={params.get("from") ?? ""}
            onChange={(event) => setFilter("from", event.target.value)}
          />
        </Field>
        <Field label="Até">
          <input
            type="date"
            value={params.get("to") ?? ""}
            onChange={(event) => setFilter("to", event.target.value)}
          />
        </Field>
      </div>
      <section className="panel platform-admin-list-panel">
        <div className="platform-admin-list-heading">
          <strong>{state.total} registros encontrados</strong>
        </div>
        <AdminListState
          {...state}
          count={state.items.length}
          onMore={state.loadMore}
        >
          {state.items.length > 0 && <AdminAuditRows items={state.items} />}
        </AdminListState>
      </section>
    </>
  );
}
export function AdminRequestsPage() {
  const { params, setFilter } = useAdminFilters();
  const path = `/admin/requests?${adminQuery(params, ["q", "status", "organizationId", "kind"])}`;
  const state = useAdminPages<AdminRequest>(path);
  const availability = useRemote<AdminRequests>(
    `${path}${path.includes("?") ? "&" : "?"}page=1&pageSize=1`,
  );
  return (
    <>
      <PageHeading
        title="Solicitações"
        action={
          <AdminRefresh
            onClick={() => {
              state.refresh();
              availability.refresh();
            }}
            busy={state.loading}
          />
        }
      >
        Aprovações administrativas dos módulos disponíveis na plataforma.
      </PageHeading>
      <div className="panel platform-admin-filters">
        <AdminSearch
          value={params.get("q") ?? ""}
          onChange={(value) => setFilter("q", value)}
          placeholder="Solicitação ou evento"
        />
        <Field label="Situação">
          <select
            value={params.get("status") ?? ""}
            onChange={(event) => setFilter("status", event.target.value)}
          >
            <option value="">Todas as situações</option>
            {Object.entries(medalWorkflowLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Público">
          <select
            value={params.get("kind") ?? ""}
            onChange={(event) => setFilter("kind", event.target.value)}
          >
            <option value="">Todos</option>
            {Object.entries(medalKindLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <AdminOrganizationFilter
          value={params.get("organizationId") ?? ""}
          onChange={(value) => setFilter("organizationId", value)}
        />
      </div>
      {availability.data?.available === false ? (
        <Notice kind="info">
          {availability.data.message || "Este módulo está em preparação."}
        </Notice>
      ) : (
        <section className="panel platform-admin-list-panel">
          <div className="platform-admin-list-heading">
            <strong>{state.total} solicitações encontradas</strong>
            <Link to="/admin/medalhas" className="text-button">
              Abrir medalhas dos eventos
            </Link>
          </div>
          <AdminListState
            {...state}
            count={state.items.length}
            onMore={state.loadMore}
          >
            {state.items.map((item) => (
              <article key={item.id} className="platform-admin-row">
                <div className="platform-admin-row-main">
                  <h2>{item.title}</h2>
                  <p>
                    {item.organization.name} · {item.event.name}
                  </p>
                  <small>{adminDate(item.updatedAt)}</small>
                  <Link
                    className="button text"
                    to={`/admin/medalhas?organizationId=${encodeURIComponent(item.organization.id)}&eventId=${encodeURIComponent(item.event.id)}&workflowId=${encodeURIComponent(item.id)}`}
                  >
                    Revisar solicitação
                  </Link>
                </div>
                <AdminBadge>
                  {medalWorkflowLabels[
                    item.status as keyof typeof medalWorkflowLabels
                  ] ?? item.status}
                </AdminBadge>
              </article>
            ))}
          </AdminListState>
        </section>
      )}
    </>
  );
}
