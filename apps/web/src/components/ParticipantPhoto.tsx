import { useEffect, useRef, useState } from "react";
import { Camera, UserRound } from "lucide-react";
import { SignedPhoto } from "./SignedPhoto";
import "./ParticipantPhoto.css";

export function ParticipantPhoto({
  name,
  endpoint,
  version,
  onEdit,
  disabled = false,
}: {
  name: string;
  endpoint?: string;
  version?: string;
  onEdit?: () => void;
  disabled?: boolean;
}) {
  const frame = useRef<HTMLSpanElement>(null);
  const editable = Boolean(onEdit);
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
  }, [editable]);
  const image = (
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
  if (!onEdit) return image;
  const label = `${endpoint ? "Trocar" : "Adicionar"} foto de ${name}`;
  return (
    <button
      type="button"
      className="participant-photo-trigger"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onEdit}
    >
      {image}
      <span className="participant-photo-edit">
        <Camera size={10} aria-hidden="true" />
      </span>
    </button>
  );
}
