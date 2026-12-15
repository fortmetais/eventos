import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { useState } from "react";
import {
  CalendarDays,
  Church,
  MapPin,
  Backpack,
  MessageCircle,
  BookOpen,
  ChevronRight,
  Image,
} from "lucide-react";
import { useRemote } from "../lib/hooks";
import { eventReference, publicEventPath } from "../lib/event-presentation";
import type { Campaign, EventEdition } from "../lib/types";
import { date, dateTime } from "../lib/types";
import { BackLink, Loading, Notice } from "../components/ui";
import {
  EventInformationDialog,
  type EventInformationSection,
} from "../components/EventInformationDialog";
import "./EventDetail.css";
export function EventDetail() {
  const { id } = useParams();
  const { search, hash, state: locationState } = useLocation();
  const state = useRemote<EventEdition>(
    id ? `/public/events/${encodeURIComponent(id)}` : null,
  );
  if (state.loading) return <Loading />;
  if (state.error)
    return (
      <div className="narrow-shell">
        <Notice>{state.error}</Notice>
      </div>
    );
  const event = state.data;
  if (!event) return null;
  if (id !== eventReference(event))
    return (
      <Navigate
        replace
        to={{ pathname: publicEventPath(event), search, hash }}
        state={locationState}
      />
    );
  return <EventDetailContent key={event.id} event={event} />;
}

function campaignAvailability(campaign: Campaign) {
  if (campaign.open) return "Inscrições abertas";
  if (campaign.paused) return "Inscrições pausadas";
  return Date.parse(campaign.opensAt) > Date.now()
    ? "Inscrições em breve"
    : "Inscrições indisponíveis";
}

const informationLinks = [
  {
    section: "location",
    title: "Local e horários",
    description: "Veja onde será o encontro e os horários informados.",
    icon: MapPin,
  },
  {
    section: "packing",
    title: "O que levar",
    description: "Confira uma lista simples com o essencial.",
    icon: Backpack,
  },
  {
    section: "contact",
    title: "Fale com a organização",
    description: "Tire suas dúvidas com a equipe do encontro.",
    icon: MessageCircle,
  },
  {
    section: "preparation",
    title: "Prepare-se para o encontro",
    description: "Um breve guia para viver bem estes dias.",
    icon: BookOpen,
  },
] as const;

function EventDetailContent({ event }: { event: EventEdition }) {
  const [section, setSection] = useState<EventInformationSection | null>(null);
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const artwork = [
    event.imageUrl,
    event.mobileImageUrl,
    event.imageThumbnailUrl,
  ].find((url) => url && !failedImages.includes(url));
  const mobileArtwork =
    event.mobileImageUrl && !failedImages.includes(event.mobileImageUrl)
      ? event.mobileImageUrl
      : null;
  const campaigns = [...event.campaigns].sort(
    (a, b) => Number(a.kind === "CAMPER") - Number(b.kind === "CAMPER"),
  );
  return (
    <div className="event-detail-page">
      <section
        className={`event-detail-hero${artwork ? "" : " event-detail-hero-empty"}`}
        data-mobile-art={Boolean(mobileArtwork)}
        aria-label="Apresentação do evento"
      >
        <BackLink to="/eventos">Todos os eventos</BackLink>
        {artwork ? (
          <picture className="event-banner">
            {mobileArtwork && (
              <source media="(max-width: 767px)" srcSet={mobileArtwork} />
            )}
            <img
              className="event-cover"
              src={artwork}
              alt={event.name}
              fetchPriority="high"
              decoding="async"
              onError={(error) => {
                const image = error.currentTarget;
                const failed =
                  [mobileArtwork, artwork].find(
                    (url) =>
                      url &&
                      new URL(url, document.baseURI).href ===
                        (image.currentSrc || image.src),
                  ) || artwork;
                setFailedImages((previous) =>
                  previous.includes(failed) ? previous : [...previous, failed],
                );
              }}
            />
          </picture>
        ) : (
          <Image
            className="event-detail-placeholder"
            size={56}
            aria-hidden="true"
          />
        )}
        {campaigns.length > 0 && (
          <div
            className="event-detail-signups"
            aria-label="Inscrições para o evento"
          >
            {campaigns.map((campaign) => {
              const label =
                campaign.kind === "CAMPER"
                  ? "Quero participar"
                  : "Quero servir";
              const className = `button ${campaign.kind === "CAMPER" ? "primary" : "outline"} event-detail-signup`;
              const statusId = `event-campaign-status-${campaign.id}`;
              return campaign.open ? (
                <Link
                  key={campaign.id}
                  className={className}
                  to={`/inscricao/${campaign.id}`}
                  aria-describedby={statusId}
                >
                  {label}
                </Link>
              ) : (
                <button
                  key={campaign.id}
                  type="button"
                  className={`${className} is-closed`}
                  disabled
                  aria-describedby={statusId}
                  title={campaignAvailability(campaign)}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </section>
      <div className="event-detail-content">
        <section
          className="panel event-detail-overview"
          aria-labelledby="event-title"
        >
          <header>
            <span className="eyebrow">{event.type.name}</span>
            <h1 id="event-title">{event.name}</h1>
            {event.organization?.name && (
              <p className="event-detail-parish">
                <Church size={18} aria-hidden="true" />
                {event.organization.name}
              </p>
            )}
          </header>
          <div className="event-detail-facts">
            <div>
              <CalendarDays size={20} aria-hidden="true" />
              <span>
                <small>Quando</small>
                <strong>
                  {date(event.startsAt)} até {date(event.endsAt)}
                </strong>
              </span>
            </div>
            <div>
              <MapPin size={20} aria-hidden="true" />
              <span>
                <small>Onde</small>
                <strong>{event.location || "Local a confirmar"}</strong>
                {event.city && <span>{event.city}</span>}
              </span>
            </div>
          </div>
          {event.description && (
            <p className="description">{event.description}</p>
          )}
          {campaigns.length > 0 && (
            <div className="event-detail-periods">
              {campaigns.map((campaign) => (
                <div key={campaign.id}>
                  <strong>
                    {campaign.kind === "CAMPER" ? "Campistas" : "Servos"}
                  </strong>
                  <span id={`event-campaign-status-${campaign.id}`}>
                    {campaignAvailability(campaign)}
                  </span>
                  <small>
                    Inscrições de {dateTime(campaign.opensAt)} até{" "}
                    {dateTime(campaign.closesAt)}.
                  </small>
                </div>
              ))}
            </div>
          )}
        </section>
        <section
          className="event-detail-guide"
          aria-labelledby="event-guide-title"
        >
          <h2 id="event-guide-title">Antes de ir</h2>
          <p className="muted">
            Informações para se preparar e viver bem o encontro.
          </p>
          <div className="event-detail-shortcuts">
            {informationLinks.map((item) => (
              <button
                key={item.section}
                type="button"
                className={`event-detail-shortcut event-detail-shortcut-${item.section}`}
                aria-haspopup="dialog"
                onClick={() => setSection(item.section)}
              >
                <item.icon size={28} aria-hidden="true" />
                <span>
                  <strong>{item.title}</strong>
                  <small>{item.description}</small>
                </span>
                <ChevronRight size={19} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      </div>
      {section && (
        <EventInformationDialog
          event={event}
          section={section}
          onClose={() => setSection(null)}
        />
      )}
    </div>
  );
}
