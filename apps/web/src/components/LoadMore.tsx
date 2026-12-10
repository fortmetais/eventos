import { useEffect, useRef } from "react";
import { Notice } from "./ui";
import "./LoadMore.css";

export function LoadMore({
  hasMore,
  busy,
  error,
  onLoad,
  label,
}: {
  hasMore: boolean;
  busy: boolean;
  error: string;
  onLoad: () => void;
  label: string;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  const observe = hasMore && !busy && !error;

  useEffect(() => {
    const element = sentinel.current;
    if (!observe || !element || typeof IntersectionObserver === "undefined")
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoad();
      },
      { rootMargin: "0px 0px 80px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [observe, onLoad]);

  if (!hasMore) return null;
  return (
    <div
      ref={sentinel}
      data-testid="load-more-sentinel"
      className="list-load-more"
      aria-busy={busy}
    >
      {error && <Notice>{error}</Notice>}
      <button
        type="button"
        className="button outline"
        disabled={busy}
        onClick={onLoad}
      >
        {busy
          ? "Carregando…"
          : error
            ? "Tentar novamente"
            : `Carregar mais ${label}`}
      </button>
    </div>
  );
}
