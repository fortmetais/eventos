import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "./api";
import type { Draft, DraftCredential, PublicCampaign } from "./types";

export interface RegistrationInvitationEntry {
  credential: DraftCredential;
  campaign: PublicCampaign;
  draft: Draft;
  invitation: {
    id: string;
    name: string;
    phone: string | null;
    teamId: string;
    team: { id: string; name: string };
    status: string;
    expiresAt: string;
    revision: number;
  };
}

export const invitationDraftKey = (id: string) => `fac:invitation-draft:${id}`;

function storedToken(id: string) {
  try {
    const stored = JSON.parse(
      sessionStorage.getItem(invitationDraftKey(id)) ?? "null",
    );
    return typeof stored?.token === "string" ? stored.token : null;
  } catch {
    return null;
  }
}

export function useRegistrationInvitation(invitationId?: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const fragment = new URLSearchParams(location.hash.slice(1));
  const token = invitationId
    ? (fragment.get("token") ?? storedToken(invitationId))
    : null;
  const [state, setState] = useState<{
    id?: string;
    data: RegistrationInvitationEntry | null;
    loading: boolean;
    error: string;
  }>({ data: null, loading: Boolean(invitationId), error: "" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!invitationId) return;
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      setState({
        id: invitationId,
        data: null,
        loading: false,
        error:
          "Abra o link pessoal completo enviado pela organização para preencher sua inscrição.",
      });
      return;
    }
    const controller = new AbortController();
    setState({ id: invitationId, data: null, loading: true, error: "" });
    api<RegistrationInvitationEntry>(
      `/public/registration-invitations/${invitationId}/open`,
      { method: "POST", body: { token }, signal: controller.signal },
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        // Keep the personal credential in this tab, separately from public drafts.
        // Without browser storage, retain the fragment so a refresh can still resume.
        try {
          sessionStorage.setItem(
            invitationDraftKey(invitationId),
            JSON.stringify({ token, credential: data.credential }),
          );
          if (fragment.has("token"))
            navigate(`/completar-inscricao/${invitationId}`, { replace: true });
        } catch {
          // Filling remains available when session storage is blocked.
        }
        setState({ id: invitationId, data, loading: false, error: "" });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted)
          setState({
            id: invitationId,
            data: null,
            loading: false,
            error: error.message,
          });
      });
    return () => controller.abort();
  }, [invitationId, token, navigate, attempt]);

  const current =
    state.id === invitationId
      ? state
      : { data: null, loading: Boolean(invitationId), error: "" };
  return { ...current, retry: () => setAttempt((value) => value + 1) };
}
