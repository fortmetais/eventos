import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  ArrowRight,
  CalendarDays,
  Church,
  Heart,
  MapPin,
  Search,
  Users,
} from "lucide-react";
import { useRemote } from "../lib/hooks";
import { useAuth } from "../lib/auth";
import { organizationDestination, pendingInvitation } from "../lib/navigation";
import type { EventEdition, Page } from "../lib/types";
import { date } from "../lib/types";
import { publicEventPath } from "../lib/event-presentation";
import { Empty, Loading, Notice, OrganizationAvatar } from "../components/ui";
import "./Explore.css";

const exploreHero = new URL(
  "../assets/explore-hero-caminhada.webp",
  import.meta.url,
).href;
export function EventCard({ event }: { event: EventEdition }) {
  const organization = event.organization!;
  const [unavailableArtwork, setUnavailableArtwork] = useState<string[]>([]);
  const artwork = [
    event.imageThumbnailUrl,
    event.imageUrl,
    event.mobileImageUrl,
  ].find((url) => url && !unavailableArtwork.includes(url));
  const openCampaigns = event.campaigns.filter((campaign) => campaign.open);
  const pendingOpening = event.campaigns.some(
    (campaign) => !campaign.paused && Date.parse(campaign.opensAt) > Date.now(),
  );
  const registrationStatus = openCampaigns.length
    ? "Inscrições abertas"
    : pendingOpening
      ? "Inscrições em breve"
      : "Inscrições fechadas";
  const place = [event.location, event.city, organization.state]
    .filter(Boolean)
    .join(" · ");
  const titleId = `public-event-title-${event.id}`;
  return (
    <article
      className="event-card review-event-card public-event-card"
      aria-labelledby={titleId}
    >
      <div className="review-event-art public-event-card-art">
        {artwork ? (
          <img
            src={artwork}
            alt={`Capa do evento ${event.name}`}
            loading="lazy"
            decoding="async"
            onError={() =>
              setUnavailableArtwork((previous) =>
                previous.includes(artwork) ? previous : [...previous, artwork],
              )
            }
          />
        ) : (
          <OrganizationAvatar organization={organization} />
        )}
        <span
          className={`review-event-status public-event-registration-status ${openCampaigns.length ? "is-open" : pendingOpening ? "is-upcoming" : "is-closed"}`}
        >
          {registrationStatus}
        </span>
      </div>
      <div className="review-event-card-body public-event-card-body">
        <header>
          <small className="public-event-type">{event.type.name}</small>
          <Link to={publicEventPath(event)}>
            <h3 id={titleId}>{event.name}</h3>
          </Link>
        </header>
        <div className="public-event-facts">
          <p>
            <CalendarDays size={15} aria-hidden="true" />
            <span>
              {date(event.startsAt)} até {date(event.endsAt)}
            </span>
          </p>
          <p>
            <Church size={15} aria-hidden="true" />
            <span>{organization.name}</span>
          </p>
          {place && (
            <p>
              <MapPin size={15} aria-hidden="true" />
              <span>{place}</span>
            </p>
          )}
        </div>
        <div className="public-event-card-bottom">
          {openCampaigns.length > 0 && (
            <div className="event-actions public-event-signup-actions">
              {openCampaigns.map((c) => (
                <Link
                  className={`button ${c.kind === "CAMPER" ? "primary" : "outline"}`}
                  key={c.id}
                  to={`/inscricao/${c.id}`}
                >
                  {c.kind === "CAMPER" ? (
                    <Users size={17} aria-hidden="true" />
                  ) : (
                    <Heart size={17} aria-hidden="true" />
                  )}{" "}
                  {c.kind === "CAMPER"
                    ? "Participar do evento"
                    : "Trabalhar na equipe"}
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              ))}
            </div>
          )}
          <footer className="review-event-card-footer public-event-card-footer">
            <Link className="public-event-details" to={publicEventPath(event)}>
              Ver detalhes do evento <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </footer>
        </div>
      </div>
    </article>
  );
}
export function Explore() {
  const auth = useAuth();
  if (auth.loading)
    return (
      <div className="narrow-shell">
        <Loading />
      </div>
    );
  if (
    !auth.eventsEnabled &&
    !auth.volunteerRegistrationsReady &&
    !auth.camperRegistrationsReady
  ) {
    if (auth.session && !auth.access)
      return (
        <div className="narrow-shell">
          {auth.error ? (
            <>
              <Notice>{auth.error}</Notice>
              <button
                className="button outline"
                onClick={() => void auth.refresh()}
              >
                Tentar novamente
              </button>
            </>
          ) : (
            <Loading />
          )}
        </div>
      );
    const invitation = pendingInvitation();
    if (auth.session && invitation) return <Navigate replace to={invitation} />;
    if (auth.access?.organizations.length && !auth.access.account.platformAdmin)
      return <Navigate replace to={organizationDestination(auth.access)} />;
    const admin = auth.access?.account.platformAdmin;
    return (
      <div className="narrow-shell">
        <section className="panel">
          <span className="eyebrow">BEM-VINDO AO FAC</span>
          <h1>{admin ? "Comece pela sua comunidade." : "Bem-vindo ao FAC."}</h1>
          <p>
            {admin
              ? "Cadastre as paróquias, convide os responsáveis e organize quem vai cuidar dos próximos encontros."
              : auth.session
                ? "Para acessar o painel de uma organização, abra o link do convite recebido e confirme o aceite com o e-mail convidado."
                : "Entre para acessar sua área pessoal ou o painel da sua organização."}
          </p>
          <Link
            className="button primary"
            to={admin ? "/admin" : auth.session ? "/meu-perfil" : "/entrar"}
          >
            {admin
              ? "Administrar organizações"
              : auth.session
                ? "Minha área"
                : "Entrar"}
          </Link>
          <p>
            Os eventos e as inscrições serão disponibilizados na próxima etapa.
          </p>
        </section>
      </div>
    );
  }
  return <EventExplore />;
}
function EventExplore() {
  const [query, setQuery] = useState("");
  const [city, setCity] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(query);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);
  const params = new URLSearchParams({
    page: String(page),
    pageSize: "9",
    ...(search ? { q: search } : {}),
    ...(city ? { city } : {}),
  });
  const events = useRemote<Page<EventEdition>>(`/public/events?${params}`);
  return (
    <div className="public-shell">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">
            <span className="little-dot" />
            COMUNIDADE EM MOVIMENTO
          </span>
          <h1>
            Seu próximo encontro{" "}
            <br className="desktop-only" />
            pode <em>transformar você.</em>
          </h1>
          <p>
            Encontre um acampamento, viva uma nova experiência
            <br className="desktop-only" /> ou coloque seus dons a serviço de
            uma comunidade.
          </p>
          <a className="hero-link" href="#eventos">
            Encontre seu próximo evento <ArrowRight size={17} />
          </a>
          <div className="hero-notes">
            <span>
              <Users size={16} /> Para participar
            </span>
            <span>
              <Heart size={16} /> Para servir
            </span>
            <span>
              <Church size={16} /> Para pertencer
            </span>
          </div>
        </div>
        <img
          className="hero-art"
          src={exploreHero}
          width={1440}
          height={810}
          alt=""
          fetchPriority="high"
          decoding="async"
        />
      </section>
      <section id="eventos" className="events-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">ESCOLHA SUA PRÓXIMA EXPERIÊNCIA</span>
            <h2>
              Próximos eventos{" "}
              <span className="count">{events.data?.total ?? "—"}</span>
            </h2>
          </div>
        </div>
        <div className="filter-bar">
          <label className="search-field">
            <Search size={20} />
            <input
              aria-label="Buscar evento ou paróquia"
              placeholder="Buscar evento ou paróquia…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label className="city-field">
            <MapPin size={18} />
            <input
              aria-label="Filtrar por cidade"
              placeholder="Todas as cidades"
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setPage(1);
              }}
            />
          </label>
          {(query || city) && (
            <button
              className="text-button"
              onClick={() => {
                setQuery("");
                setCity("");
              }}
            >
              Limpar filtros
            </button>
          )}
        </div>
        {events.loading ? (
          <Loading />
        ) : events.error ? (
          <>
            <Notice>Não foi possível carregar os eventos agora.</Notice>
            <button className="button outline" onClick={events.refresh}>
              Tentar novamente
            </button>
          </>
        ) : events.data?.items.length ? (
          <div className="events-grid">
            {events.data.items.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        ) : (
          <Empty
            title={
              search || city
                ? "Nenhum evento encontrado"
                : "Novos encontros estão chegando"
            }
          >
            {search || city
              ? "Tente outro nome ou cidade."
              : "Os encontros publicados aparecerão aqui."}
          </Empty>
        )}
        {events.data && events.data.total > 9 && (
          <div className="pagination">
            <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              Anterior
            </button>
            <span>
              Página {page} de {Math.ceil(events.data.total / 9)}
            </span>
            <button
              disabled={page * 9 >= events.data.total}
              onClick={() => setPage((p) => p + 1)}
            >
              Próxima
            </button>
          </div>
        )}
      </section>
      <section className="community-banner">
        <span className="banner-icon">
          <Heart size={28} />
        </span>
        <div>
          <h3>Cada encontro começa com um sim.</h3>
          <p>
            Participe como campista ou faça parte da equipe que torna tudo
            possível.
          </p>
        </div>
        <span className="banner-star" aria-hidden="true">
          ✦
        </span>
      </section>
    </div>
  );
}
