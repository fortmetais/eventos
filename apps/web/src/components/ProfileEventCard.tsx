import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, Church } from "lucide-react";
import { date, type OwnRegistration } from "../lib/types";
import { Badge } from "./ui";
import "./ProfileEventCard.css";

export function ProfileEventCard({
  registration,
  to,
  action,
}: {
  registration: OwnRegistration;
  to: string;
  action: string;
}) {
  const event = registration.campaign.event;
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const artwork = [
    event.imageThumbnailUrl,
    event.imageUrl,
    event.mobileImageUrl,
  ].find((url) => url && !failedImages.includes(url));
  const statusId = `profile-event-status-${registration.id}`;
  return (
    <Link
      className="review-event-card profile-event-card"
      to={to}
      aria-label={`${action}: ${event.name}`}
      aria-describedby={statusId}
    >
      <div className="review-event-art">
        {artwork ? (
          <img
            src={artwork}
            alt={`Capa do evento ${event.name}`}
            loading="lazy"
            decoding="async"
            onError={() =>
              setFailedImages((previous) =>
                previous.includes(artwork) ? previous : [...previous, artwork],
              )
            }
          />
        ) : (
          <CalendarDays size={38} aria-hidden="true" />
        )}
        <span className="profile-event-card-status" id={statusId}>
          <span className="sr-only">Situação da inscrição: </span>
          <Badge status={registration.status} />
        </span>
      </div>
      <div className="review-event-card-body profile-event-card-body">
        <span className="profile-event-kind">
          {registration.campaign.kind === "CAMPER" ? "Campista" : "Servo"}
          {registration.team ? ` · ${registration.team.name}` : ""}
        </span>
        <h3>{event.name}</h3>
        <p>
          <CalendarDays size={15} aria-hidden="true" />
          <span>
            {date(event.startsAt)} até {date(event.endsAt)}
          </span>
        </p>
        <p>
          <Church size={15} aria-hidden="true" />
          <span>{event.organization.name}</span>
        </p>
        <small className="profile-event-protocol">
          {registration.protocol}
        </small>
        <footer className="review-event-card-footer profile-event-card-footer">
          <span>{action}</span>
          <ArrowRight size={17} aria-hidden="true" />
        </footer>
      </div>
    </Link>
  );
}
