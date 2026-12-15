import type { EventEdition } from "../lib/types";
import { date } from "../lib/types";
import { getEventPublicInformation } from "../lib/event-public-information";
import { Modal } from "./Modal";

export type EventInformationSection =
  "location" | "packing" | "contact" | "preparation";

const titles: Record<EventInformationSection, string> = {
  location: "Local e horários",
  packing: "O que levar",
  contact: "Fale com a organização",
  preparation: "Prepare-se para o encontro",
};

export function EventInformationDialog({
  event,
  section,
  onClose,
}: {
  event: EventEdition;
  section: EventInformationSection;
  onClose: () => void;
}) {
  const information = getEventPublicInformation(event);
  return (
    <Modal title={titles[section]} onClose={onClose}>
      <div className="event-information">
        <p className="muted">{event.name}</p>
        {section === "location" && (
          <>
            <dl className="event-information-facts">
              <div>
                <dt>Período do evento</dt>
                <dd>
                  {date(event.startsAt)} até {date(event.endsAt)}
                </dd>
              </div>
              <div>
                <dt>Local do encontro</dt>
                <dd>
                  {[event.location, event.city].filter(Boolean).join(" · ") ||
                    "Local ainda não informado."}
                </dd>
              </div>
              {information && (
                <div>
                  <dt>Saída para o acampamento</dt>
                  <dd>
                    {information.departure.date} às {information.departure.time}{" "}
                    (Brasília)
                  </dd>
                  <dd>{information.departure.location}</dd>
                </div>
              )}
            </dl>
            {!information && (
              <p>
                Os horários de chegada e saída ainda não foram divulgados nesta
                página.
              </p>
            )}
          </>
        )}
        {section === "packing" &&
          (information ? (
            <>
              <p>
                Confira a lista do cartaz do encontro antes de preparar sua
                mala.
              </p>
              <ul className="event-packing-list">
                {information.packingList.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </>
          ) : (
            <p>
              A organização ainda não divulgou a lista do que levar nesta
              página.
            </p>
          ))}
        {section === "contact" &&
          (information ? (
            <>
              <p>Tire suas dúvidas com a equipe responsável pelo encontro.</p>
              <a
                className="button outline event-contact-link"
                href={`mailto:${information.contactEmail}`}
              >
                {information.contactEmail}
              </a>
            </>
          ) : (
            <p>
              Os canais de contato deste evento ainda não foram divulgados nesta
              página.
            </p>
          ))}
        {section === "preparation" &&
          (information ? (
            <>
              <p>
                Estas são as orientações do cartaz para viver os dias do
                encontro com tranquilidade.
              </p>
              {information.preparation.map((item) => (
                <section key={item.title}>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </section>
              ))}
            </>
          ) : (
            <p>
              As orientações de preparação para este encontro serão divulgadas
              pela organização.
            </p>
          ))}
      </div>
    </Modal>
  );
}
