import { useState, type ReactNode } from "react";
import { CalendarDays } from "lucide-react";

interface EventCardArtworkProps {
  event: {
    name: string;
    imageThumbnailUrl?: string | null;
    imageUrl?: string | null;
    mobileImageUrl?: string | null;
  };
  className?: string;
  fallback?: ReactNode;
  children?: ReactNode;
}

export function EventCardArtwork({
  event,
  className,
  fallback = <CalendarDays size={38} aria-hidden="true" />,
  children,
}: EventCardArtworkProps) {
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const artwork = [
    event.imageThumbnailUrl,
    event.imageUrl,
    event.mobileImageUrl,
  ].find((url) => url && !failedImages.includes(url));
  return (
    <div className={`review-event-art${className ? ` ${className}` : ""}`}>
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
        fallback
      )}
      {children}
    </div>
  );
}
