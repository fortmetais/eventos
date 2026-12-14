import {
  useId,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useDisclosureDismiss } from "../lib/useDisclosureDismiss";
import { useRemote } from "../lib/hooks";
import { Medal } from "lucide-react";
import { fac2027AttendanceEventId } from "../lib/event-attendance";

const adminMedal = new URL(
  "../assets/medalha-administrador.webp",
  import.meta.url,
).href;

type EventMedal = {
  eventId: string;
  eventName: string;
  kind: "VOLUNTEER" | "CAMPER";
  mode: "LIVE" | "TEST";
  title?: string;
  imageUrl?: string | null;
  legacyArtwork?: boolean;
};

type Disclosure = { medalId: string; pinned: boolean } | null;

const eventMedals = {
  VOLUNTEER: {
    name: "Servo",
    image: new URL("../assets/medalha-fac-2027-servo.webp", import.meta.url)
      .href,
    description: "Serviço prestado nesta edição e validado pela coordenação.",
  },
  CAMPER: {
    name: "Campista",
    image: new URL("../assets/medalha-fac-2027-campista.webp", import.meta.url)
      .href,
    description: "Participação nesta edição conferida pela coordenação.",
  },
};

export function ProfileMedals({ platformAdmin }: { platformAdmin: boolean }) {
  const { data } = useRemote<EventMedal[]>("/me/event-medals");
  const [disclosure, setDisclosure] = useState<Disclosure>(null);
  const medals = (Array.isArray(data) ? data : []).filter(
    ({ mode }) => mode === "LIVE" || (platformAdmin && mode === "TEST"),
  );
  if (!platformAdmin && medals.length === 0) return null;

  return (
    <section className="profile-medals">
      <h2>Medalhas em destaque</h2>
      <div className="profile-medals-list">
        {platformAdmin && (
          <ProfileMedal
            medalId="platform-admin"
            disclosure={disclosure}
            setDisclosure={setDisclosure}
            label="Administrador da plataforma"
            image={adminMedal}
            description="Medalha concedida aos administradores da plataforma."
          />
        )}
        {medals.map(
          ({
            eventId,
            eventName,
            kind,
            mode,
            title,
            imageUrl,
            legacyArtwork,
          }) => {
            const medal = eventMedals[kind];
            const medalId = `${eventId}:${kind}:${mode}`;
            return (
              <ProfileMedal
                key={medalId}
                medalId={medalId}
                disclosure={disclosure}
                setDisclosure={setDisclosure}
                label={`${title || medal.name} · ${eventName}`}
                image={
                  imageUrl ??
                  ((legacyArtwork ?? eventId === fac2027AttendanceEventId)
                    ? medal.image
                    : null)
                }
                description={medal.description}
                test={mode === "TEST"}
              />
            );
          },
        )}
      </div>
    </section>
  );
}

function ProfileMedal({
  medalId,
  disclosure,
  setDisclosure,
  label,
  image,
  description,
  test = false,
}: {
  medalId: string;
  disclosure: Disclosure;
  setDisclosure: Dispatch<SetStateAction<Disclosure>>;
  label: string;
  image: string | null;
  description: string;
  test?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const descriptionId = useId();
  const open = disclosure?.medalId === medalId;
  function close() {
    setDisclosure((current) => (current?.medalId === medalId ? null : current));
  }
  useDisclosureDismiss(open, close, trigger, root);

  function showPreview() {
    setDisclosure((current) =>
      current?.medalId === medalId ? current : { medalId, pinned: false },
    );
  }
  function hidePreview() {
    setDisclosure((current) =>
      current?.medalId === medalId && !current.pinned ? null : current,
    );
  }

  return (
    <div
      className="profile-medal"
      ref={root}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") showPreview();
      }}
      onPointerLeave={hidePreview}
    >
      <button
        className="profile-medal-trigger"
        ref={trigger}
        type="button"
        aria-label={test ? `${label} · Teste` : label}
        aria-expanded={open}
        aria-controls={descriptionId}
        aria-describedby={open ? descriptionId : undefined}
        onFocus={(event) => {
          if (!open && event.currentTarget.matches(":focus-visible"))
            showPreview();
        }}
        onBlur={close}
        onClick={() =>
          setDisclosure((current) =>
            current?.medalId === medalId && current.pinned
              ? null
              : { medalId, pinned: true },
          )
        }
      >
        {image ? (
          <img src={image} width={56} height={56} alt="" />
        ) : (
          <Medal size={42} aria-hidden="true" />
        )}
        {test && <span className="profile-medal-test">Teste</span>}
      </button>
      <div
        className="profile-medal-description"
        id={descriptionId}
        hidden={!open}
      >
        <strong>{label}</strong>
        <p>
          {test
            ? "Simulação de medalha para conferência da administração."
            : description}
        </p>
      </div>
    </div>
  );
}
