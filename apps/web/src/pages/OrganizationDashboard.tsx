import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { CalendarDays, Users, Church, UserCog } from "lucide-react";
import { useAuth } from "../lib/auth";

import { useRemote } from "../lib/hooks";

import { OrganizationForm } from "../components/OrganizationForm";
import { OrganizationAddressForm } from "../components/OrganizationAddressForm";
import { organizationPath } from "../lib/organization-address";

import {
  EventRegistrationDashboard,
  registrationDashboardAvailable,
} from "../components/EventRegistrationDashboard";
import type { EventEdition } from "../lib/types";

import { Loading, Notice, PageHeading } from "../components/ui";
import { useOrganization } from "../lib/organization-context";
import {
  canOrganizationAction,
  hasOrganizationAction,
} from "../lib/organization-permissions";

export function OrganizationDashboard() {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const organizationContext = useOrganization();
  const { organizationId, membership, organization } = organizationContext;
  const managesOrganization = canOrganizationAction(
    organizationContext,
    "organization.manage",
  );
  const [editing, setEditing] = useState<"profile" | "address" | null>(null);
  const [busy, setBusy] = useState(false);
  const branchReadOnly = Boolean(
    organizationContext.authorization &&
    !organizationContext.authorization.permissions.includes(
      "registration.read",
    ) &&
    hasOrganizationAction(organizationContext, "registration.read") &&
    !hasOrganizationAction(organizationContext, "registration.decide"),
  );
  const showRegistrationDashboard = organizationContext.authorization
    ? hasOrganizationAction(organizationContext, "registration.read") &&
      (auth.eventsEnabled ||
        auth.volunteerRegistrationsReady ||
        auth.camperRegistrationsReady)
    : Boolean(
        membership &&
        membership.active !== false &&
        registrationDashboardAvailable(auth, membership.role),
      );
  if (branchReadOnly)
    return (
      <Navigate
        replace
        to={organizationPath(organization, `/inscricoes${location.search}`)}
      />
    );
  return (
    <>
      {showRegistrationDashboard ? (
        <EventRegistrationDashboard
          key={organizationId}
          organizationId={organizationId}
        />
      ) : !auth.eventsEnabled && auth.eventManagementEnabled ? (
        <EventPreparationDashboard />
      ) : (
        <FullOrganizationDashboard />
      )}
      {managesOrganization && (
        <>
          {editing === "address" ? (
            <OrganizationAddressForm
              key={organizationId}
              organization={organization}
              onBusyChange={setBusy}
              onClose={() => setEditing(null)}
              onSaved={(address) => {
                setEditing(null);
                void auth.refresh().then(() => {
                  void navigate(
                    {
                      pathname: organizationPath(address),
                      search: location.search,
                      hash: location.hash,
                    },
                    { replace: true, state: location.state },
                  );
                });
              }}
            />
          ) : editing === "profile" ? (
            <OrganizationForm
              key={organizationId}
              organization={organization}
              scope="organization"
              onBusyChange={setBusy}
              onClose={() => setEditing(null)}
              onSaved={() => {
                setEditing(null);
                void auth.refresh();
              }}
            />
          ) : (
            <section className="panel">
              <h2>Informações da organização</h2>
              <p>
                Atualize os dados de cadastro, o endereço e o logotipo da sua
                comunidade.
              </p>
              <div className="button-row">
                <button
                  className="button outline"
                  disabled={busy}
                  onClick={() => setEditing("profile")}
                >
                  Editar informações
                </button>
                <button
                  className="button outline"
                  disabled={busy}
                  onClick={() => setEditing("address")}
                >
                  Editar endereço personalizado
                </button>
              </div>
            </section>
          )}
        </>
      )}
      {managesOrganization && (
        <section className="panel">
          <h2>Funções da organização</h2>
          <p>
            Cadastre as funções dos responsáveis e defina o perfil de acesso
            usado em Membros e convites.
          </p>
          <Link
            className="button outline"
            to={organizationPath(organization, "/funcoes")}
          >
            <UserCog size={17} /> Gerenciar funções
          </Link>
        </section>
      )}
    </>
  );
}

function EventPreparationDashboard() {
  const organizationContext = useOrganization();
  const { organization } = organizationContext;
  const managesOrganization = canOrganizationAction(
    organizationContext,
    "organization.manage",
  );
  const healthOnly =
    !hasOrganizationAction(organizationContext, "registration.read") &&
    hasOrganizationAction(organizationContext, "health.read");
  return (
    <>
      <PageHeading
        eyebrow="SUA COMUNIDADE"
        title="Vamos preparar o próximo encontro"
      >
        Sua organização já pode preparar os eventos e seus períodos de
        inscrição.
      </PageHeading>
      <section className="panel">
        <h2>
          {managesOrganization
            ? "Cadastre o primeiro evento"
            : "Eventos da sua comunidade"}
        </h2>
        <p>
          Defina a data, os períodos de servos e campistas e a arte de
          divulgação. Os eventos ficam em preparação até a configuração das
          fichas.
        </p>
        {!healthOnly && (
          <Link
            className="button primary"
            to={organizationPath(organization, "/eventos")}
          >
            <CalendarDays size={18} />{" "}
            {managesOrganization ? "Preparar eventos" : "Consultar eventos"}
          </Link>
        )}
      </section>
      {managesOrganization && (
        <section className="panel">
          <h2>Responsáveis pela organização</h2>
          <p>
            Continue acompanhando os convites e as funções de cada responsável.
          </p>
          <Link
            className="button outline"
            to={organizationPath(organization, "/membros")}
          >
            Membros e convites
          </Link>
        </section>
      )}
    </>
  );
}

function FullOrganizationDashboard() {
  const organizationContext = useOrganization();
  const { organizationId, organization } = organizationContext;
  const managesOrganization = canOrganizationAction(
    organizationContext,
    "organization.manage",
  );
  const healthOnly =
    !hasOrganizationAction(organizationContext, "registration.read") &&
    hasOrganizationAction(organizationContext, "health.read");
  const auth = useAuth();
  const events = useRemote<EventEdition[]>(
    auth.eventsEnabled ? `/organizations/${organizationId}/events` : null,
  );
  return (
    <>
      <PageHeading
        eyebrow="SUA COMUNIDADE"
        title="Vamos preparar bons encontros"
      >
        Acompanhe os eventos e organize cada etapa com cuidado.
      </PageHeading>
      {!auth.eventsEnabled && (
        <section className="panel">
          <h2>Sua organização está pronta para começar.</h2>
          <p>
            Confira os responsáveis e os convites desta comunidade. Os eventos
            serão configurados na próxima etapa.
          </p>
          {managesOrganization && (
            <Link
              className="button primary"
              to={organizationPath(organization, "/membros")}
            >
              Membros e convites
            </Link>
          )}
        </section>
      )}
      {auth.eventsEnabled && events.error && <Notice>{events.error}</Notice>}
      {!auth.eventsEnabled ? null : events.loading ? (
        <Loading />
      ) : (
        <>
          <div className="stat-grid">
            <div className="stat-card">
              <CalendarDays />
              <strong>{events.data?.length ?? 0}</strong>
              <span>Eventos cadastrados</span>
            </div>
            <div className="stat-card">
              <Church />
              <strong>
                {events.data?.filter((e) => e.status === "PUBLISHED").length ??
                  0}
              </strong>
              <span>Eventos publicados</span>
            </div>
            <div className="stat-card">
              <Users />
              <strong>
                {events.data?.reduce(
                  (sum, e) =>
                    sum +
                    e.campaigns.reduce(
                      (n, c) => n + (c._count?.registrations ?? 0),
                      0,
                    ),
                  0,
                ) ?? 0}
              </strong>
              <span>Inscrições recebidas</span>
            </div>
          </div>
          <section className="panel">
            <h2>O próximo passo</h2>
            <p>
              {managesOrganization
                ? "Cadastre uma edição, configure os períodos e publique as fichas antes de divulgar o evento."
                : healthOnly
                  ? "Consulte os participantes dos eventos para os quais você recebeu autorização."
                  : "Acompanhe as inscrições e encaminhe cada pessoa pelo processo de análise."}
            </p>
            <Link
              className="button primary"
              to={
                healthOnly
                  ? organizationPath(organization, "/saude")
                  : organizationPath(
                      organization,
                      managesOrganization ? "/eventos" : "/inscricoes",
                    )
              }
            >
              Abrir{" "}
              {healthOnly
                ? "cuidados"
                : managesOrganization
                  ? "eventos"
                  : "inscrições"}{" "}
              →
            </Link>
          </section>
        </>
      )}
    </>
  );
}
