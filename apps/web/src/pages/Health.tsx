import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useOrganization } from "./Organization";
import { useRemote } from "../lib/hooks";
import type { EventEdition, Health as HealthData } from "../lib/types";
import { Empty, Field, Loading, Notice, PageHeading } from "../components/ui";
import { canOrganizationAction } from "../lib/organization-permissions";
import {
  eventReference,
  findEventByReference,
} from "../lib/event-presentation";
import { useCanonicalEventSearch } from "../lib/useCanonicalEventSearch";
export function Health() {
  const organizationContext = useOrganization();
  const { organizationId } = organizationContext;
  const events = useRemote<EventEdition[]>(
    `/organizations/${organizationId}/events`,
  );
  const [params, setParams] = useSearchParams();
  const authorizedEvents = events.data?.filter((event) =>
    canOrganizationAction(organizationContext, "health.read", event.id),
  );
  const event = findEventByReference(authorizedEvents, params.get("evento"));
  const eventId = event?.id ?? "";
  useCanonicalEventSearch(event);
  const [selection, setSelection] = useState({
    eventId: "",
    participantId: "",
  });
  const selected = selection.eventId === eventId ? selection.participantId : "";
  const [query, setQuery] = useState("");
  useEffect(() => {
    setSelection({ eventId: "", participantId: "" });
    setQuery("");
  }, [organizationId, eventId]);
  const people = useRemote<
    {
      id: string;
      protocol: string;
      person: { name: string };
      campaign: { kind: string };
    }[]
  >(
    eventId
      ? `/organizations/${organizationId}/events/${eventId}/health`
      : null,
  );
  const health = useRemote<HealthData>(
    selected
      ? `/organizations/${organizationId}/registrations/${selected}/health`
      : null,
  );
  const searchKey = (value: string) =>
    value
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLocaleLowerCase("pt-BR")
      .trim();
  const filteredPeople =
    people.data?.filter((person) =>
      searchKey(person.person.name).includes(searchKey(query)),
    ) ?? [];
  return (
    <>
      <PageHeading eyebrow="ACESSO RESTRITO" title="Cuidados de saúde">
        Consulte somente informações necessárias para o cuidado dos
        participantes.
      </PageHeading>
      <Notice kind="info">
        As consultas são registradas. Compartilhe informações somente com a
        equipe autorizada.
      </Notice>
      <Field label="Evento autorizado">
        <select
          value={event ? eventReference(event) : ""}
          onChange={(e) => {
            const reference = e.target.value;
            setParams((previous) => {
              const next = new URLSearchParams(previous);
              if (reference) next.set("evento", reference);
              else next.delete("evento");
              next.delete("campaign");
              return next;
            });
          }}
        >
          <option value="">Selecione</option>
          {authorizedEvents?.map((e) => (
            <option key={e.id} value={eventReference(e)}>
              {e.name}
            </option>
          ))}
        </select>
      </Field>
      {people.loading ? (
        <Loading />
      ) : people.error ? (
        <Notice>{people.error}</Notice>
      ) : people.data ? (
        <div className="health-layout">
          <section className="panel">
            <h2>Participantes</h2>
            <Field label="Pesquisar participante">
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Nome do participante"
                autoComplete="off"
              />
            </Field>
            <p className="health-participant-count" role="status">
              {filteredPeople.length} de {people.data.length} participantes
            </p>
            {filteredPeople.length ? (
              filteredPeople.map((p) => (
                <button
                  className={`person-button ${selected === p.id ? "selected" : ""}`}
                  key={p.id}
                  aria-pressed={selected === p.id}
                  onClick={() => setSelection({ eventId, participantId: p.id })}
                >
                  <strong>{p.person.name}</strong>
                  <small>
                    {p.campaign.kind === "CAMPER" ? "Campista" : "Servo"} ·{" "}
                    {p.protocol}
                  </small>
                </button>
              ))
            ) : (
              <Empty
                title={
                  query
                    ? "Nenhum participante encontrado"
                    : "Nenhum participante"
                }
              >
                {query && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setQuery("")}
                  >
                    Limpar pesquisa
                  </button>
                )}
              </Empty>
            )}
          </section>
          <section className="panel">
            {health.loading ? (
              <Loading />
            ) : health.error ? (
              <Notice>{health.error}</Notice>
            ) : health.data ? (
              <>
                <h2>
                  {people.data.find((p) => p.id === selected)?.person.name}
                </h2>
                {(
                  [
                    ["hasAllergies", "allergies", "Alergias"],
                    ["hasMedication", "medication", "Medicamentos"],
                    ["hasDiet", "diet", "Restrições alimentares"],
                    ["hasCondition", "condition", "Condições de saúde"],
                    ["hasNeeds", "needs", "Apoio e adaptações"],
                  ] as const
                ).map(([flag, detail, label]) => (
                  <div className="health-item" key={flag}>
                    <h3>{label}</h3>
                    <p>
                      {health.data![flag] === undefined
                        ? "Não perguntado"
                        : health.data![flag]
                          ? health.data![detail]
                          : "Não"}
                    </p>
                  </div>
                ))}
              </>
            ) : (
              <Empty title="Selecione uma pessoa">
                <ShieldCheck size={20} />
              </Empty>
            )}
          </section>
        </div>
      ) : (
        <Empty title="Escolha um evento autorizado" />
      )}
    </>
  );
}
