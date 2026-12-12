import { useEffect, useRef, useState } from "react";
import { UserRound } from "lucide-react";
import { SignedPhoto } from "./SignedPhoto";
import "./ParticipantPhoto.css";

export function ParticipantPhoto({
  name,
  endpoint,
  version,
}: {
  name: string;
  endpoint?: string;
  version?: string;
}) {
  const frame = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(
    typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (!frame.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setVisible(true);
        observer.disconnect();
      },
      { rootMargin: "200px" },
    );
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  return (
    <span
      ref={frame}
      className="participant-photo"
      aria-label={!endpoint ? `Sem foto de ${name}` : undefined}
    >
      {endpoint && visible ? (
        <SignedPhoto
          key={`${endpoint}:${version ?? ""}`}
          endpoint={endpoint}
          alt={`Foto de ${name}`}
          compact
        />
      ) : (
        <UserRound size={20} aria-hidden="true" />
      )}
    </span>
  );
}
