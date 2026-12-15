import { CalendarDays, MapPin } from "lucide-react";
import { Link } from "react-router-dom";
import { eventReference } from "../lib/event-presentation";
import { organizationPath } from "../lib/organization-address";
import { adminEventStatus, type AdminEvent } from "../lib/platform-admin";
import { date } from "../lib/types";
import { AdminBadge } from "./AdminUi";
import { EventCardArtwork } from "./EventCardArtwork";
import "./PlatformEventCard.css";

export function PlatformEventCard({ event }: { event: AdminEvent }) {
  const reference = encodeURIComponent(eventReference(event));
  const titleId = `platform-event-title-${event.id}`;

  return (
    <article
      className="review-event-card platform-event-card"
      aria-labelledby={titleId}
    >
      <EventCardArtwork event={event}>
        <div className="platform-event-card-status">
          <AdminBadge>
            {adminEventStatus[event.status] ?? event.status}
          </AdminBadge>
        </div>
      </EventCardArtwork>
      <div className="review-event-card-body platform-event-card-body">
        {event.typeName && <small>{event.typeName}</small>}
        <h2 id={titleId}>{event.name}</h2>
        <p>{event.organization.name}</p>
        <p>
          <CalendarDays size={15} aria-hidden="true" />
          <span>
            {date(event.startDate)} a {date(event.endDate)}
          </span>
        </p>
        {event.city && (
          <p>
            <MapPin size={15} aria-hidden="true" />
            <span>{event.city}</span>
          </p>
        )}
        <p className="platform-event-card-count">
          {event.registrations} inscrições
        </p>
        <footer className="platform-event-card-actions">
          <Link
            className="button text"
            to={`${organizationPath(event.organization)}?evento=${reference}`}
          >
            Visão geral
          </Link>
          <Link
            className="button text"
            to={`${organizationPath(event.organization, "/inscricoes")}?evento=${reference}`}
          >
            Inscrições
          </Link>
          <Link
            className="button text"
            to={organizationPath(event.organization, "/eventos")}
          >
            Gerir evento
          </Link>
        </footer>
      </div>
    </article>
  );
}
