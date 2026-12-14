import {
  useId,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { useDisclosureDismiss } from "../lib/useDisclosureDismiss";
import { useRemote } from "../lib/hooks";
import { Medal } from "lucide-react";
import { fac2027AttendanceEventId } from "../lib/event-attendance";
import { PlatformAchievementArt } from "./PlatformAchievementArt";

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

type MedalDisclosureProps = {
  disclosure: Disclosure;
  setDisclosure: Dispatch<SetStateAction<Disclosure>>;
};

type PlatformAchievement = {
  id: string;
  key: string;
  title: string;
  description: string;
  kind: "ACCOUNT_CREATED" | "VOLUNTEER_EVENTS" | "CAMPER_EVENTS";
  milestones: readonly number[];
  imageUrl: string | null;
  earned: boolean;
  count: number | null;
};

type PlatformAchievements = {
  pioneer: boolean;
  volunteerEvents: number;
  camperEvents: number;
  items?: PlatformAchievement[];
};

const defaultMilestones = [1, 3, 5, 10, 25] as const;

function defaultAchievements(
  data: PlatformAchievements,
): PlatformAchievement[] {
  return [
    {
      id: "pioneer",
      key: "pioneer",
      title: "Pioneiro",
      description: "Para quem criou sua conta em 2026",
      kind: "ACCOUNT_CREATED",
      milestones: [],
      imageUrl: null,
      earned: data.pioneer,
      count: null,
    },
    {
      id: "volunteer",
      key: "volunteer",
      title: "Servo",
      description: "Progresso em eventos com serviço validado.",
      kind: "VOLUNTEER_EVENTS",
      milestones: defaultMilestones,
      imageUrl: null,
      earned: data.volunteerEvents > 0,
      count: data.volunteerEvents,
    },
    {
      id: "camper",
      key: "camper",
      title: "Campista",
      description: "Progresso em eventos com participação validada.",
      kind: "CAMPER_EVENTS",
      milestones: defaultMilestones,
      imageUrl: null,
      earned: data.camperEvents > 0,
      count: data.camperEvents,
    },
  ];
}

function eventCount(count: number) {
  return count === 1 ? "1 evento" : `${count} eventos`;
}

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
  const { data: achievements } = useRemote<PlatformAchievements>(
    "/me/platform-achievements",
  );
  const [disclosure, setDisclosure] = useState<Disclosure>(null);
  const disclosureProps = { disclosure, setDisclosure };
  const platformMedals = achievements
    ? (achievements.items ?? defaultAchievements(achievements)).filter(
        (item) => item.kind !== "ACCOUNT_CREATED" || item.earned,
      )
    : [];
  const medals = (Array.isArray(data) ? data : []).filter(
    ({ mode }) => mode === "LIVE" || (platformAdmin && mode === "TEST"),
  );
  if (!platformAdmin && platformMedals.length === 0 && medals.length === 0)
    return null;

  return (
    <section className="profile-medals">
      <h2>Medalhas em destaque</h2>
      {(platformAdmin || platformMedals.length > 0) && (
        <div className="profile-medals-group">
          <h3>Da plataforma</h3>
          <div className="profile-medals-list">
            {platformAdmin && (
              <ProfileMedal
                {...disclosureProps}
                medalId="platform-admin"
                label="Administrador da plataforma"
                image={adminMedal}
                description="Medalha concedida aos administradores da plataforma."
              />
            )}
            {platformMedals.map((item) => (
              <ProfilePlatformMedal
                {...disclosureProps}
                key={item.id}
                item={item}
              />
            ))}
          </div>
        </div>
      )}
      {medals.length > 0 && (
        <div className="profile-medals-group">
          <h3>Dos eventos</h3>
          <div className="profile-medals-list">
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
                    {...disclosureProps}
                    key={medalId}
                    medalId={medalId}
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
        </div>
      )}
    </section>
  );
}

function ProfilePlatformMedal({
  item,
  ...disclosureProps
}: MedalDisclosureProps & { item: PlatformAchievement }) {
  const { id, key, title, description, imageUrl } = item;
  const medalId = `platform-achievement:${id}`;
  if (item.kind === "ACCOUNT_CREATED") {
    return (
      <ProfileMedal
        {...disclosureProps}
        medalId={medalId}
        label={title}
        image={imageUrl}
        art={
          !imageUrl && key === "pioneer" ? (
            <PlatformAchievementArt kind="pioneer" />
          ) : undefined
        }
        description={description}
      />
    );
  }

  const count = item.count ?? 0;
  const milestones = [...item.milestones].sort((a, b) => a - b);
  const tier = milestones.filter((goal) => count >= goal).at(-1);
  const next = milestones.find((goal) => count < goal);
  const kind = item.kind === "VOLUNTEER_EVENTS" ? "volunteer" : "camper";
  const qualified =
    kind === "volunteer" ? "com serviço validado" : "com participação validada";
  return (
    <ProfileMedal
      {...disclosureProps}
      medalId={medalId}
      label={`${title} · ${tier ? eventCount(tier) : `Meta de ${eventCount(next ?? 1)}`}`}
      art={
        imageUrl ? (
          <span className="profile-medal-custom-art" aria-hidden="true">
            <img src={imageUrl} width={56} height={56} alt="" />
            {tier && <span className="profile-medal-level">{tier}</span>}
          </span>
        ) : (
          <PlatformAchievementArt
            kind={kind}
            tier={tier}
            milestoneArtwork={key === kind}
          />
        )
      }
      goal={!tier}
      description={description}
      progress={next ? { current: count, target: next } : undefined}
      maximum={Boolean(tier && !next)}
      participation={`Você tem ${eventCount(count)} ${qualified}.`}
    />
  );
}

function ProfileMedal({
  medalId,
  disclosure,
  setDisclosure,
  label,
  art,
  image,
  description,
  test = false,
  goal = false,
  progress,
  maximum = false,
  participation,
}: MedalDisclosureProps & {
  medalId: string;
  label: string;
  art?: ReactNode;
  image?: string | null;
  description: string;
  test?: boolean;
  goal?: boolean;
  progress?: { current: number; target: number };
  maximum?: boolean;
  participation?: string;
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
        className={`profile-medal-trigger${goal ? " profile-medal-goal" : ""}`}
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
        {art ??
          (image ? (
            <img src={image} width={56} height={56} alt="" />
          ) : (
            <Medal size={42} aria-hidden="true" />
          ))}
        {goal && (
          <span className="profile-medal-goal-label" aria-hidden="true">
            Meta
          </span>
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
        {participation && <p>{participation}</p>}
        {progress && (
          <div className="profile-medal-progress">
            <p>Próxima meta de {eventCount(progress.target)}</p>
            <progress
              aria-label={`Progresso para ${eventCount(progress.target)}`}
              value={progress.current}
              max={progress.target}
            >
              {progress.current} de {progress.target}
            </progress>
          </div>
        )}
        {maximum && <p>Meta máxima alcançada.</p>}
      </div>
    </div>
  );
}
