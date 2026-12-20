import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { LoadMore } from "../components/LoadMore";
import { RegistrationContactEmail } from "../components/RegistrationContactEmail";
import {
  Badge,
  Empty,
  Field,
  Loading,
  Notice,
  PageHeading,
} from "../components/ui";
import {
  eventReference,
  findEventByReference,
} from "../lib/event-presentation";
import { useRemote } from "../lib/hooks";
import { organizationPath } from "../lib/organization-address";
import {
  canOrganizationAction,
  hasOrganizationAction,
} from "../lib/organization-permissions";
import {
  registrationDecisionLabel,
  type EventEdition,
  type Page,
  type RegistrationStatus,
} from "../lib/types";
import { useCanonicalEventSearch } from "../lib/useCanonicalEventSearch";
import { useRemotePages } from "../lib/useRemotePages";
import { useOrganization } from "./Organization";
import "./VolunteerRegistrationsWithoutEmail.css";

type PendingEmail = {
  id: string;
  name: string;
  protocol: string;
  teamName: string | null;
  status: RegistrationStatus;
  updatedAt: string;
};

type DepartmentFilters = {
  departments: { id: string; name: string }[];
  canFilterUnassigned: boolean;
};

const permission = "registration.contactEmail.edit";
const searchLimit = 120;
const filterKeys = ["q", "status", "teamId"] as const;
const statusFilters = [
  { value: "APPROVED", label: "Aceitas" },
  { value: "REJECTED", label: "Recusadas" },
  { value: "CANCELLED", label: "Canceladas" },
] as const;

export function VolunteerRegistrationsWithoutEmail() {
  const context = useOrganization();
  const { organizationId, organization } = context;
  const [params] = useSearchParams();
  const eventReferenceParam = params.get("evento");
  const campaignId = params.get("campaign");
  const allowed = hasOrganizationAction(context, permission);
  const events = useRemote<EventEdition[]>(
    allowed && eventReferenceParam && campaignId
      ? `/organizations/${organizationId}/events`
      : null,
  );
  const event = findEventByReference(events.data, eventReferenceParam);
  const campaign = event?.campaigns.find((item) => item.id === campaignId);
  const canEdit = Boolean(
    event && canOrganizationAction(context, permission, event.id),
  );
  useCanonicalEventSearch(canEdit ? event : undefined);
  const returnTo = organizationPath(
    organization ?? organizationId,
    "/inscricoes",
  );

  if (events.loading) return <Loading />;
  if (!event || !campaign || campaign.kind !== "VOLUNTEER" || !canEdit) {
    return (
      <>
        <Link className="text-button" to={returnTo}>
          <ArrowLeft size={16} aria-hidden="true" /> Voltar às inscrições
        </Link>
        <Notice>
          {events.error ||
            "Abra uma campanha de servos em que você possa editar e-mails."}
        </Notice>
      </>
    );
  }

  const campaignParams = new URLSearchParams({
    evento: eventReference(event),
    campaign: campaign.id,
  });
  return (
    <PendingEmailList
      key={`${organizationId}:${campaign.id}`}
      organizationId={organizationId}
      campaignId={campaign.id}
      eventName={event.name}
      returnTo={`${returnTo}?${campaignParams}`}
    />
  );
}

function PendingEmailList({
  organizationId,
  campaignId,
  eventName,
  returnTo,
}: {
  organizationId: string;
  campaignId: string;
  eventName: string;
  returnTo: string;
}) {
  const [params, setParams] = useSearchParams();
  const [savedName, setSavedName] = useState("");
  const query = params.get("q")?.trim().slice(0, searchLimit) ?? "";
  const status =
    statusFilters.find((filter) => filter.value === params.get("status"))
      ?.value ?? "";
  const teamId = params.get("teamId") ?? "";
  const path = `/organizations/${organizationId}/campaigns/${campaignId}/registrations-without-email`;
  const departmentFilters = useRemote<DepartmentFilters>(`${path}/departments`);
  const departments = departmentFilters.data?.departments ?? [];
  const unassigned = departmentFilters.data?.canFilterUnassigned;
  const unavailableTeam =
    teamId &&
    !(teamId === "unassigned" && unassigned) &&
    !departments.some((department) => department.id === teamId);
  const filters = new URLSearchParams();
  if (query) filters.set("q", query);
  if (status) filters.set("status", status);
  if (teamId) filters.set("teamId", teamId);
  const filterQuery = filters.toString();
  const list = useRemotePages<Page<PendingEmail>>(
    filterQuery ? `${path}?${filterQuery}` : path,
  );
  const entries = [
    ...new Map(
      list.pages.flatMap((page) =>
        page.items.map((entry) => [entry.id, entry] as const),
      ),
    ).values(),
  ];

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const next = new URLSearchParams(params);
    for (const key of filterKeys) {
      const value = fields.get(key);
      if (typeof value !== "string") continue;
      const text = value.trim();
      if (text) next.set(key, text);
      else next.delete(key);
    }
    if (next.toString() !== params.toString()) setParams(next);
  }

  function clearFilters() {
    const next = new URLSearchParams(params);
    filterKeys.forEach((key) => next.delete(key));
    setParams(next);
  }

  return (
    <div className="pending-email-page">
      <Link className="text-button" to={returnTo}>
        <ArrowLeft size={16} aria-hidden="true" /> Voltar às inscrições
      </Link>
      <PageHeading
        title="Servos sem e-mail"
        action={
          <button
            className="button outline"
            type="button"
            disabled={list.loading || list.refreshing}
            onClick={() => {
              list.refresh();
              departmentFilters.refreshInBackground();
            }}
          >
            <RefreshCw size={16} aria-hidden="true" /> Atualizar
          </button>
        }
      >
        {eventName} · Servos
      </PageHeading>

      <form
        key={filterQuery}
        className="panel pending-email-search"
        onSubmit={applyFilters}
      >
        <Field label="Pesquisar servo">
          <input
            name="q"
            type="search"
            defaultValue={query}
            maxLength={searchLimit}
            placeholder="Nome ou número da inscrição"
          />
        </Field>
        <Field label="Situação">
          <select name="status" defaultValue={status}>
            <option value="">Todas as situações</option>
            {statusFilters.map((filter) => (
              <option key={filter.value} value={filter.value}>
                {filter.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Departamento">
          <select
            key={departmentFilters.data ? "ready" : "pending"}
            name="teamId"
            defaultValue={teamId}
            disabled={
              departmentFilters.loading || Boolean(departmentFilters.error)
            }
          >
            <option value="">
              {departmentFilters.loading
                ? "Carregando…"
                : "Todos os departamentos"}
            </option>
            {unavailableTeam && (
              <option value={teamId} hidden>
                Departamento indisponível
              </option>
            )}
            {unassigned && <option value="unassigned">Sem departamento</option>}
            {departments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="pending-email-filter-actions">
          <button className="button outline" type="submit">
            Filtrar
          </button>
          {filterKeys.some((key) => params.has(key)) && (
            <button
              className="text-button"
              type="button"
              onClick={clearFilters}
            >
              Limpar filtros
            </button>
          )}
        </div>
        {departmentFilters.error && (
          <Notice>
            Não foi possível carregar os departamentos. Use Atualizar para
            tentar de novo.
          </Notice>
        )}
      </form>

      {savedName && (
        <Notice kind="success">E-mail de {savedName} salvo.</Notice>
      )}
      {list.error && <Notice>{list.error}</Notice>}
      {list.loading && <Loading />}
      {!list.loading && !list.error && entries.length === 0 && (
        <Empty title="Nenhuma ficha de servo sem e-mail encontrada" />
      )}
      {!!entries.length && (
        <section
          className="panel pending-email-results"
          aria-labelledby="missing-emails-heading"
          aria-busy={list.refreshing}
        >
          <h2 id="missing-emails-heading">
            {list.total}{" "}
            {list.total === 1 ? "ficha sem e-mail" : "fichas sem e-mail"}
          </h2>
          <ul>
            {entries.map((entry) => (
              <li key={entry.id} className="pending-email-row">
                <div className="pending-email-person">
                  <strong>{entry.name}</strong>
                  <small>
                    {entry.protocol} · {entry.teamName ?? "Sem departamento"}
                  </small>
                  <Badge
                    status={entry.status}
                    label={registrationDecisionLabel(entry.status, "VOLUNTEER")}
                  />
                </div>
                <RegistrationContactEmail
                  inlineFor={entry.name}
                  value=""
                  updatedAt={entry.updatedAt}
                  path={`/organizations/${organizationId}/registrations/${entry.id}/contact-email`}
                  disabled={list.refreshing || Boolean(list.error)}
                  onSaved={() => {
                    setSavedName(entry.name);
                    list.refresh();
                  }}
                  onConflict={list.refresh}
                />
              </li>
            ))}
          </ul>
          <LoadMore
            hasMore={list.hasMore && !list.refreshing && !list.error}
            busy={list.loadingMore}
            error={list.moreError}
            onLoad={list.loadMore}
            label="servos"
          />
        </section>
      )}
    </div>
  );
}
