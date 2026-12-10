import type { ReactNode } from "react";
import { CalendarDays, ChevronDown, MapPin } from "lucide-react";
import { date, dateTime, type EventEdition } from "../lib/types";
import { Notice } from "./ui";
import "./AdminEventCard.css";

const statusLabels = {
  DRAFT: "Rascunho",
  PUBLISHED: "Publicado",
  CANCELLED: "Cancelado",
  COMPLETED: "Realizado",
};

interface AdminEventCardProps {
  event: EventEdition;
  draftLabel?: string;
  showCampaignDetails?: boolean;
  actions?: ReactNode;
  lifecycleActions?: ReactNode;
  configuration?: ReactNode;
}

export function AdminEventCard({
  event,
  draftLabel = statusLabels.DRAFT,
  showCampaignDetails = false,
  actions,
  lifecycleActions,
  configuration,
}: AdminEventCardProps) {
  const artwork = event.imageThumbnailUrl || event.imageUrl;
  const place = [event.location, event.city].filter(Boolean).join(" · ");
  const teams = event.teams ?? [];

  return (
    <article
      className={`review-event-card admin-event-card${configuration ? " admin-event-card-expanded" : ""}`}
      aria-labelledby={`admin-event-title-${event.id}`}
    >
      <div className="review-event-art">
        {artwork ? (
          <img src={artwork} loading="lazy" decoding="async" alt="" />
        ) : (
          <CalendarDays size={38} aria-hidden="true" />
        )}
        <span
          className={`review-event-status event-${event.status.toLowerCase()}`}
        >
          {event.status === "DRAFT" ? draftLabel : statusLabels[event.status]}
        </span>
      </div>
      <div className="review-event-card-body admin-event-card-body">
        <small>{event.type.name}</small>
        <h2 id={`admin-event-title-${event.id}`}>{event.name}</h2>
        <p>
          <CalendarDays size={15} aria-hidden="true" />
          <span>
            {date(event.startsAt)}
            {event.startsAt !== event.endsAt && ` a ${date(event.endsAt)}`}
          </span>
        </p>
        {place && (
          <p>
            <MapPin size={15} aria-hidden="true" />
            <span>{place}</span>
          </p>
        )}
        {event.campaigns.length > 0 && (
          <dl className="admin-event-campaigns">
            {event.campaigns.map((campaign) => (
              <div key={campaign.id}>
                <dt>
                  {campaign.kind === "VOLUNTEER" ? "Servos" : "Campistas"}
                </dt>
                <dd>
                  {dateTime(campaign.opensAt)} até {dateTime(campaign.closesAt)}
                </dd>
                {showCampaignDetails && (
                  <dd>
                    {campaign._count?.registrations ?? 0} inscritos ·{" "}
                    {campaign.paused
                      ? "Pausada"
                      : campaign.forms?.some((form) => form.publishedAt)
                        ? "Ficha publicada"
                        : "Sem ficha publicada"}
                  </dd>
                )}
              </div>
            ))}
          </dl>
        )}
        {teams.length > 0 && (
          <details className="admin-event-departments">
            <summary>
              {teams.length}{" "}
              {teams.length === 1 ? "departamento" : "departamentos"}
              <ChevronDown size={15} aria-hidden="true" />
            </summary>
            <ul>
              {teams.map((team) => (
                <li key={team.id}>
                  {team.name}:{" "}
                  {team.capacity == null
                    ? "vagas a definir"
                    : `${team.capacity} vagas`}
                </li>
              ))}
            </ul>
          </details>
        )}
        {event.departmentsReady === false && (
          <Notice kind="info">
            O cadastro de departamentos aguarda a atualização do banco pelo SQL
            08.
          </Notice>
        )}
        {(actions || lifecycleActions) && (
          <footer className="admin-event-actions">
            {actions}
            {lifecycleActions && (
              <div className="admin-event-lifecycle-actions">
                {lifecycleActions}
              </div>
            )}
          </footer>
        )}
        {configuration}
      </div>
    </article>
  );
}
