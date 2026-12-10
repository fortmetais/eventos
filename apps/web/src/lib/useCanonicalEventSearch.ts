import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { eventReference } from "./event-presentation";

// Reescreve links antigos depois que o evento foi resolvido no contexto autorizado.
export function useCanonicalEventSearch(event?: {
  id: string;
  slug?: string | null;
}) {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const id = event?.id;
  const reference = event ? eventReference(event) : undefined;

  useEffect(() => {
    if (!id || !reference || id === reference) return;
    const params = new URLSearchParams(search);
    if (params.get("evento") !== id) return;
    params.set("evento", reference);
    void navigate(
      { pathname, search: `?${params}`, hash },
      { replace: true, state },
    );
  }, [id, reference, pathname, search, hash, state, navigate]);
}
