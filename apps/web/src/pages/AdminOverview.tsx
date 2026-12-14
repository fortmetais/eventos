import { Link } from "react-router-dom";
import {
  CalendarDays,
  Church,
  ClipboardList,
  ShieldCheck,
  Users,
} from "lucide-react";
import { PageHeading, Loading, Notice } from "../components/ui";
import { AdminBadge, AdminRefresh } from "../components/AdminUi";
import { useRemote } from "../lib/hooks";
import {
  adminDate,
  adminRegistrationStatus,
  useVisibleAdminRefresh,
  type AdminSummary,
} from "../lib/platform-admin";

export function AdminOverview() {
  const state = useRemote<AdminSummary>("/admin/summary");
  useVisibleAdminRefresh(state.refreshInBackground);
  const value = state.data;
  return (
    <>
      <PageHeading
        title="Visão geral"
        action={<AdminRefresh onClick={state.refresh} busy={state.loading} />}
      >
        Acompanhe as comunidades e os acampamentos de toda a plataforma.
      </PageHeading>
      {state.error && <Notice>{state.error}</Notice>}
      {state.loading && !value && <Loading />}
      {value && (
        <>
          <div className="platform-admin-metrics">
            {[
              {
                label: "Organizações ativas",
                value: value.organizations.active,
                to: "/admin/organizacoes?status=active",
                Icon: Church,
              },
              {
                label: "Contas da plataforma",
                value: value.accounts.total,
                to: "/admin/usuarios",
                Icon: Users,
              },
              {
                label: "Eventos publicados",
                value: value.events.published,
                to: "/admin/eventos?status=PUBLISHED",
                Icon: CalendarDays,
              },
              {
                label: "Inscrições nos eventos",
                value: value.registrations.total,
                to: "/admin/eventos",
                Icon: ClipboardList,
              },
            ].map(({ label, value: count, to, Icon }) => (
              <Link className="panel platform-admin-metric" to={to} key={label}>
                <Icon size={20} aria-hidden="true" />
                <span>{label}</span>
                <strong>{count.toLocaleString("pt-BR")}</strong>
                <small>Consultar →</small>
              </Link>
            ))}
          </div>
          <div className="platform-admin-overview-grid">
            <section className="panel">
              <h2>Situação das inscrições</h2>
              <p className="muted">
                Mesmas situações administrativas utilizadas nas organizações.
              </p>
              <dl className="platform-admin-count-list">
                {Object.entries(value.registrations.byStatus).map(
                  ([status, count]) => (
                    <div key={status}>
                      <dt>{adminRegistrationStatus[status] ?? status}</dt>
                      <dd>{count.toLocaleString("pt-BR")}</dd>
                    </div>
                  ),
                )}
              </dl>
              <Link className="text-button" to="/admin/eventos">
                Consultar eventos
              </Link>
            </section>
            <section className="panel">
              <h2>Acompanhamento administrativo</h2>
              <div className="platform-admin-status-line">
                <span>Organizações suspensas</span>
                <AdminBadge
                  tone={value.organizations.suspended ? "warning" : "neutral"}
                >
                  {value.organizations.suspended}
                </AdminBadge>
              </div>
              <div className="platform-admin-status-line">
                <span>Contas bloqueadas</span>
                <Link to="/admin/usuarios?status=blocked">
                  <AdminBadge
                    tone={value.accounts.blocked ? "danger" : "neutral"}
                  >
                    {value.accounts.blocked}
                  </AdminBadge>
                </Link>
              </div>
              <div className="platform-admin-status-line">
                <span>Eventos em andamento</span>
                <AdminBadge tone="success">{value.events.ongoing}</AdminBadge>
              </div>
              <div className="button-row">
                <Link className="button outline" to="/admin/acessos">
                  <ShieldCheck size={16} />
                  Gestão de acessos
                </Link>
                <Link className="button outline" to="/admin/solicitacoes">
                  Solicitações
                </Link>
              </div>
            </section>
          </div>
          <p className="muted platform-admin-updated">
            Atualizado em {adminDate(value.updatedAt)} · atualização automática
            enquanto esta página estiver visível.
          </p>
        </>
      )}
    </>
  );
}
