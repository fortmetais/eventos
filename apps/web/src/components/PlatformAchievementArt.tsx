import { HandHeart, TentTree } from "lucide-react";
import "./PlatformAchievementArt.css";

const pioneerMedal = new URL("../assets/medalha-pioneiro.webp", import.meta.url)
  .href;
const servoMedals: Partial<Record<number, string>> = {
  1: new URL("../assets/medalha-servo-1.webp", import.meta.url).href,
  3: new URL("../assets/medalha-servo-3.webp", import.meta.url).href,
  5: new URL("../assets/medalha-servo-5.webp", import.meta.url).href,
  10: new URL("../assets/medalha-servo-10.webp", import.meta.url).href,
  25: new URL("../assets/medalha-servo-25.webp", import.meta.url).href,
};
const camperMedals: Partial<Record<number, string>> = {
  1: new URL("../assets/medalha-campista-1.webp", import.meta.url).href,
  3: new URL("../assets/medalha-campista-3.webp", import.meta.url).href,
  5: new URL("../assets/medalha-campista-5.webp", import.meta.url).href,
  10: new URL("../assets/medalha-campista-10.webp", import.meta.url).href,
  25: new URL("../assets/medalha-campista-25.webp", import.meta.url).href,
};

const symbols = {
  volunteer: HandHeart,
  camper: TentTree,
};

type AchievementArtProps = { milestoneArtwork?: boolean } & (
  | { kind: "pioneer"; tier?: never }
  | { kind: "volunteer" | "camper"; tier?: number }
);

export function PlatformAchievementArt({
  kind,
  tier,
  milestoneArtwork,
}: AchievementArtProps) {
  if (kind === "pioneer")
    return <img src={pioneerMedal} width={56} height={56} alt="" />;
  const Symbol = symbols[kind];
  const medals = kind === "volunteer" ? servoMedals : camperMedals;
  const illustration = milestoneArtwork ? medals[tier ?? 1] : undefined;

  return (
    <span
      className="platform-medal-art"
      data-kind={kind}
      data-tier={tier}
      aria-hidden="true"
    >
      {illustration ? (
        <img src={illustration} width={56} height={56} alt="" />
      ) : (
        <span className="platform-medal-face">
          <Symbol size={20} strokeWidth={2.1} />
        </span>
      )}
      {tier && <span className="platform-medal-level">{tier}</span>}
    </span>
  );
}
