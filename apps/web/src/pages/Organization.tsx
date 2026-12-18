import { useDisclosureDismiss } from "../lib/useDisclosureDismiss";
import { useEffect, useId, useRef, useState } from "react";
import {
  Link,
  Navigate,
  NavLink,
  Outlet,
  useLocation,
  useMatch,
  useParams,
} from "react-router-dom";
import {
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  ShieldCheck,
  Users,
  Church,
  UserCog,
  MessageSquare,
  Menu,
  ChevronDown,
  CalendarCheck,
  ClipboardCheck,
  Medal,
} from "lucide-react";
import { useAuth } from "../lib/auth";

import { roleLabels } from "../lib/types";
import type { ScopeOrganization } from "../lib/types";
import { useRemote } from "../lib/hooks";
import {
  canOrganizationAction,
  hasOrganizationAction,
} from "../lib/organization-permissions";
import {
  Empty,
  Loading,
  Notice,
  OrganizationAvatar,
  PageHeading,
} from "../components/ui";
import { useOrganization, type OrgContext } from "../lib/organization-context";
import { organizationPath } from "../lib/organization-address";
import { fac2027AttendanceOrganizationId } from "../lib/event-attendance";
import { useOrganizationRoute } from "../components/OrganizationRoute";
export { useOrganization };
export type { OrgContext };
export { OrganizationDashboard } from "./OrganizationDashboard";
export { PlatformAdmin } from "./PlatformAdmin";
export { Members, AdminMembers } from "./Members";
export { Invitation } from "./Invitation";

export function OrganizationPicker() {
  const { access } = useAuth();
  if (!access) return <Loading />;
  const organizations = access.scopeOrganizations?.length
    ? access.scopeOrganizations.map((scope) => ({
        id: scope.organizationId,
        organization: scope.organization,
        label: scope.authorization.roleLabel,
      }))
    : access.organizations.map((member) => ({
        id: member.id,
        organization: member.organization,
        label: member.function?.name ?? roleLabels[member.role],
      }));
  if (organizations.length === 1)
    return (
      <Navigate replace to={organizationPath(organizations[0].organization)} />
    );
  return (
    <div className="narrow-shell">
      <PageHeading title="Suas paróquias">
        Selecione a paróquia que você deseja administrar.
      </PageHeading>
      {organizations.length ? (
        <div className="org-list">
          {organizations.map((m) => (
            <Link
              className="org-selection panel"
              key={m.id}
              to={organizationPath(m.organization)}
            >
              <OrganizationAvatar organization={m.organization} />
              <div>
                <h3>{m.organization.name}</h3>
                <p>
                  {m.organization.city} · {m.label}
                </p>
              </div>
              <span>→</span>
            </Link>
          ))}
        </div>
      ) : (
        <Empty title="Você ainda não tem uma paróquia">
          Aceite um convite para começar a organizar eventos.
        </Empty>
      )}
    </div>
  );
}

export function OrganizationLayout() {
  const { organizationId: reference } = useParams();
  const routeOrganization = useOrganizationRoute();
  const organizationId = routeOrganization?.id ?? reference;
  const location = useLocation();
  const eventPath = useMatch("/organizacao/:organizationId/eventos/:eventId/*");
  const auth = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuButton = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  useDisclosureDismiss(
    mobileMenuOpen,
    () => setMobileMenuOpen(false),
    mobileMenuButton,
    sidebar,
  );
  const navigationId = useId();
  const base = organizationPath(routeOrganization ?? organizationId ?? "");
  const platformAdmin = auth.access?.account.platformAdmin === true;
  const attendancePanelAvailable =
    platformAdmin && organizationId === fac2027AttendanceOrganizationId;
  const currentPath = location.pathname.replace(/\/$/, "");
  const selection = new URLSearchParams(location.search);
  const context = new URLSearchParams();
  for (const key of ["evento", "campaign"]) {
    const value =
      key === "evento"
        ? (eventPath?.params.eventId ?? selection.get(key))
        : selection.get(key);
    if (value) context.set(key, value);
  }
  const campaignQuery = context.size ? `?${context}` : "";
  const compactMobileNavigation = [
    base,
    `${base}/inscricoes`,
    `${base}/inscricoes/sem-email`,
  ].includes(currentPath);
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);
  const legacyMembership = auth.access?.organizations.find(
    (m) => m.organizationId === organizationId,
  );
  const scope = auth.access?.scopeOrganizations?.find(
    (value) => value.organizationId === organizationId,
  );
  const scoped =
    auth.access?.scopedAccessEnabled === true ||
    auth.scopedAccessEnabled === true;
  const remoteScope = useRemote<ScopeOrganization>(
    scoped && !scope && organizationId
      ? `/organizations/${organizationId}/authorization-context`
      : null,
  );
  const currentScope = scope ?? remoteScope.data;
  const membership = scoped
    ? (currentScope?.membership ?? null)
    : (legacyMembership ?? null);
  const organization =
    currentScope?.organization ?? legacyMembership?.organization;
  const authorization = currentScope?.authorization;
  const permissions = { membership, authorization };
  const canAny = (action: string) =>
    hasOrganizationAction(permissions, action, auth);
  if (scoped && !scope && remoteScope.loading) return <Loading />;
  if (
    platformAdmin &&
    [`${base}/presencas`, `${base}/medalhas`].includes(currentPath) &&
    (!organization || (!membership && !authorization) || remoteScope.error)
  )
    return (
      <div className="wide-shell">
        <Link className="text-button" to="/admin">
          Voltar para Administração
        </Link>
        <Outlet />
      </div>
    );
  if (scoped && remoteScope.error)
    return (
      <div className="narrow-shell">
        <Notice>{remoteScope.error}</Notice>
        <Link to="/organizacao">Selecionar outra paróquia</Link>
      </div>
    );
  if (!organization || (!membership && !authorization))
    return (
      <div className="narrow-shell">
        <Notice>Você não tem acesso a esta paróquia.</Notice>
        <Link to="/organizacao">Selecionar outra paróquia</Link>
      </div>
    );
  return (
    <div
      className={`admin-shell admin-shell--mobile-navigation${compactMobileNavigation ? " admin-shell--registrations" : ""}`}
    >
      <aside
        className={`sidebar${mobileMenuOpen ? " mobile-organization-open" : ""}`}
        ref={sidebar}
      >
        <button
          ref={mobileMenuButton}
          className="organization-mobile-toggle"
          type="button"
          aria-label="Menu da paróquia"
          aria-expanded={mobileMenuOpen}
          aria-controls={navigationId}
          onClick={() => setMobileMenuOpen((value) => !value)}
        >
          <Menu size={21} aria-hidden="true" />
          <span className="organization-mobile-toggle-copy">
            <small>Menu da paróquia</small>
            <strong>{organization.name}</strong>
          </span>
          <ChevronDown
            size={19}
            className="organization-mobile-chevron"
            aria-hidden="true"
          />
        </button>
        <div className="sidebar-org">
          <OrganizationAvatar organization={organization} />
          <h3>{organization.name}</h3>
          <small>
            {authorization?.roleLabel ??
              membership?.function?.name ??
              (membership ? roleLabels[membership.role] : "")}
          </small>
        </div>
        <nav
          id={navigationId}
          aria-label="Paróquia"
          onClick={(event) => {
            if ((event.target as Element).closest("a"))
              setMobileMenuOpen(false);
          }}
        >
          <NavLink
            className="organization-mobile-primary"
            end
            to={`${base}${campaignQuery}`}
          >
            <LayoutDashboard size={18} />
            Visão geral
          </NavLink>
          {(auth.eventsEnabled || auth.eventManagementEnabled) &&
            canAny("event.read") &&
            (membership?.role !== "HEALTH" || authorization?.scopedRole) && (
              <>
                <NavLink to={`${base}/eventos`}>
                  <CalendarDays size={18} />
                  {auth.eventsEnabled ? "Eventos e fichas" : "Eventos"}
                </NavLink>
                {(auth.eventsEnabled ||
                  auth.volunteerRegistrationsEnabled ||
                  auth.camperRegistrationsEnabled) &&
                  canAny("registration.read") && (
                    <NavLink
                      className="organization-mobile-primary"
                      to={`${base}/inscricoes${campaignQuery}`}
                    >
                      <ClipboardList size={18} />
                      {auth.eventsEnabled || auth.camperRegistrationsEnabled
                        ? "Inscrições"
                        : "Candidaturas de servos"}
                    </NavLink>
                  )}
              </>
            )}
          {canOrganizationAction(permissions, "organization.manage") && (
            <NavLink to={`${base}/funcoes`}>
              <UserCog size={18} />
              Funções
            </NavLink>
          )}
          {auth.meetingsEnabled && canAny("meeting.read") && (
            <NavLink
              className="organization-mobile-primary"
              to={`${base}/reunioes${campaignQuery}`}
            >
              <CalendarCheck size={18} />
              Reuniões
            </NavLink>
          )}
          {attendancePanelAvailable && (
            <NavLink to={`${base}/presencas`}>
              <ClipboardCheck size={18} aria-hidden="true" />
              Presença e medalhas
            </NavLink>
          )}
          {platformAdmin && (
            <NavLink to={`${base}/medalhas${campaignQuery}`}>
              <Medal size={18} aria-hidden="true" />
              Medalhas
            </NavLink>
          )}
          {canOrganizationAction(permissions, "message.manage") && (
            <NavLink to={`${base}/mensagens${campaignQuery}`}>
              <MessageSquare size={18} />
              Mensagens
            </NavLink>
          )}
          {canOrganizationAction(permissions, "import.manage") && (
            <NavLink to={`${base}/cadastros-anteriores`}>
              <Users size={18} />
              Cadastros anteriores
            </NavLink>
          )}
          {canOrganizationAction(permissions, "organization.manage") && (
            <NavLink to={`${base}/membros`}>
              <Users size={18} />
              Membros e convites
            </NavLink>
          )}
          {authorization?.canManageAccess && (
            <NavLink to={`${base}/acessos${campaignQuery}`}>
              <ShieldCheck size={18} /> Gestão de acessos
            </NavLink>
          )}
          {(auth.eventsEnabled ||
            auth.volunteerRegistrationsReady ||
            auth.camperRegistrationsReady) &&
            canAny("health.read") && (
              <NavLink to={`${base}/saude${campaignQuery}`}>
                <ShieldCheck size={18} />
                Cuidados de saúde
              </NavLink>
            )}
          {Math.max(
            auth.access?.organizations.length ?? 0,
            auth.access?.scopeOrganizations?.length ?? 0,
          ) >= 2 && (
            <Link to="/organizacao">
              <Church size={18} />
              Trocar paróquia
            </Link>
          )}
        </nav>
      </aside>
      <div className="admin-main">
        <Outlet
          context={
            {
              organizationId: organizationId!,
              membership,
              organization,
              authorization,
            } satisfies OrgContext
          }
        />
      </div>
    </div>
  );
}
