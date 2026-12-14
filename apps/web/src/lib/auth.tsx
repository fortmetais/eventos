import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  createClient,
  type AuthChangeEvent,
  type SupabaseClient,
  type Session,
} from "@supabase/supabase-js";
import { api, onSessionExpired, setAccessToken } from "./api";
import type { Access } from "./types";
interface AuthState {
  client: SupabaseClient | null;
  session: Session | null;
  access: Access | null;
  loading: boolean;
  error: string;
  sessionExpired?: boolean;
  sessionNotice?: string;
  eventsEnabled: boolean;
  eventManagementEnabled?: boolean;
  volunteerRegistrationsEnabled?: boolean;
  volunteerRegistrationsReady?: boolean;
  camperRegistrationsEnabled?: boolean;
  camperRegistrationsReady?: boolean;
  registrationPrefillEnabled?: boolean;
  scopedAccessEnabled?: boolean;
  meetingsEnabled?: boolean;
  meetingsReady?: boolean;
  registrationInvitationsReady?: boolean;
  temporaryHome?: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}
const AuthContext = createContext<AuthState | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const temporaryHome =
    document.documentElement.dataset.temporaryHome === "true";
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sessionExpired, setSessionExpired] = useState(false);
  const [sessionNotice, setSessionNotice] = useState("");
  const [eventsEnabled, setEventsEnabled] = useState(false);
  const [eventManagementEnabled, setEventManagementEnabled] = useState(false);
  const [volunteerRegistrationsEnabled, setVolunteerRegistrationsEnabled] =
    useState(false);
  const [volunteerRegistrationsReady, setVolunteerRegistrationsReady] =
    useState(false);
  const [camperRegistrationsEnabled, setCamperRegistrationsEnabled] =
    useState(false);
  const [camperRegistrationsReady, setCamperRegistrationsReady] =
    useState(false);
  const [registrationPrefillEnabled, setRegistrationPrefillEnabled] =
    useState(false);
  const [scopedAccessEnabled, setScopedAccessEnabled] = useState(false);
  const [meetingsEnabled, setMeetingsEnabled] = useState(false);
  const [meetingsReady, setMeetingsReady] = useState(false);
  const [registrationInvitationsReady, setRegistrationInvitationsReady] =
    useState(false);
  const accessRequest = useRef<AbortController | null>(null);
  const currentClient = useRef<SupabaseClient | null>(null);
  const currentSession = useRef<Session | null>(null);
  const expiring = useRef(false);

  const clearAccess = useCallback(() => {
    accessRequest.current?.abort();
    setAccess(null);
    setSessionExpiresAt(undefined);
    setError("");
  }, []);
  const clearSession = useCallback(() => {
    currentSession.current = null;
    setSession(null);
    setAccessToken(null);
    clearAccess();
  }, [clearAccess]);
  const expireSession = useCallback(
    (expiredToken: string, reasonCode?: string) => {
      const supabase = currentClient.current;
      if (!supabase || currentSession.current?.access_token !== expiredToken)
        return;

      expiring.current = true;
      clearSession();
      setSessionExpired(true);
      setSessionNotice(
        reasonCode === "ACCOUNT_BLOCKED"
          ? "Sua conta está bloqueada. Procure a administração da plataforma."
          : reasonCode === "SESSION_REVOKED"
            ? "Suas sessões foram encerradas pela administração. Entre novamente para continuar."
            : "Sua sessão expirou. Entre novamente para continuar.",
      );
      setLoading(true);
      void supabase.auth
        .signOut({ scope: "local" })
        .catch(() => {})
        .finally(() => {
          if (currentClient.current !== supabase) return;
          expiring.current = false;
          setLoading(false);
        });
    },
    [clearSession],
  );
  const refresh = useCallback(async () => {
    const requestToken = currentSession.current?.access_token;
    if (!requestToken) return;
    accessRequest.current?.abort();
    const request = new AbortController();
    accessRequest.current = request;
    const isCurrent = () =>
      !request.signal.aborted &&
      currentSession.current?.access_token === requestToken;
    try {
      const result = await api<Access>("/me/access", {
        signal: request.signal,
      });
      if (!isCurrent()) return;
      setAccess(result);
      setSessionExpiresAt(result.sessionExpiresAt);
      setError("");
    } catch (e) {
      if (!isCurrent()) return;
      setAccess(null);
      setError((e as Error).message);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    const stopListeningForExpiration = onSessionExpired(expireSession);
    async function setup() {
      try {
        const settings = await api<{
          supabaseUrl: string | null;
          supabaseAnonKey: string | null;
          eventsEnabled?: boolean;
          eventManagementEnabled?: boolean;
          volunteerRegistrationsEnabled?: boolean;
          volunteerRegistrationsReady?: boolean;
          camperRegistrationsEnabled?: boolean;
          camperRegistrationsReady?: boolean;
          registrationPrefillEnabled?: boolean;
          scopedAccessEnabled?: boolean;
          meetingsEnabled?: boolean;
          meetingsReady?: boolean;
          registrationInvitationsReady?: boolean;
        }>("/config");
        if (!active) return;
        setEventsEnabled(settings.eventsEnabled ?? true);
        setScopedAccessEnabled(settings.scopedAccessEnabled ?? false);
        setMeetingsEnabled(settings.meetingsEnabled ?? false);
        setMeetingsReady(settings.meetingsReady ?? false);
        setRegistrationInvitationsReady(
          settings.registrationInvitationsReady ?? false,
        );
        setVolunteerRegistrationsEnabled(
          settings.volunteerRegistrationsEnabled ?? false,
        );
        setVolunteerRegistrationsReady(
          settings.volunteerRegistrationsReady ?? false,
        );
        setCamperRegistrationsEnabled(
          settings.camperRegistrationsEnabled ?? false,
        );
        setCamperRegistrationsReady(settings.camperRegistrationsReady ?? false);
        setRegistrationPrefillEnabled(
          settings.registrationPrefillEnabled ?? false,
        );
        setEventManagementEnabled(
          settings.eventManagementEnabled ?? settings.eventsEnabled ?? true,
        );
        if (!settings.supabaseUrl || !settings.supabaseAnonKey) {
          setLoading(false);
          return;
        }
        const supabase = createClient(
          settings.supabaseUrl,
          settings.supabaseAnonKey,
        );
        currentClient.current = supabase;
        setClient(supabase);
        const sync = async (event: AuthChangeEvent, next: Session | null) => {
          if (!active || expiring.current) return;
          if (!next) {
            clearSession();
            setLoading(false);
            return;
          }
          const previous = currentSession.current;
          const tokenChanged = next.access_token !== previous?.access_token;
          if (!tokenChanged && event !== "USER_UPDATED") return;
          if (
            previous?.user.id !== next.user.id ||
            (tokenChanged && event !== "TOKEN_REFRESHED")
          ) {
            clearAccess();
            setLoading(true);
          }
          currentSession.current = next;
          setSessionExpired(false);
          setSessionNotice("");
          setSession(next);
          setAccessToken(next.access_token);
          await refresh();
        };
        let authEventReceived = false;
        const {
          data: { subscription },
        } = supabase.auth.onAuthStateChange((event, next) => {
          authEventReceived = true;
          void sync(event, next);
        });
        unsubscribe = () => subscription.unsubscribe();
        const { data } = await supabase.auth.getSession();
        if (!authEventReceived) await sync("INITIAL_SESSION", data.session);
      } catch {
        if (active) {
          setError("Não foi possível conectar ao acesso.");
          setLoading(false);
        }
      }
    }
    void setup();
    return () => {
      active = false;
      unsubscribe?.();
      stopListeningForExpiration();
      currentClient.current = null;
      currentSession.current = null;
      expiring.current = false;
      accessRequest.current?.abort();
      setAccessToken(null);
    };
  }, [clearAccess, clearSession, expireSession, refresh]);
  useEffect(() => {
    const token = session?.access_token;
    const deadline = Date.parse(sessionExpiresAt ?? "");
    if (!token || !Number.isFinite(deadline)) return;

    let timer: number | undefined;
    const checkExpiration = () => {
      window.clearTimeout(timer);
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        expireSession(token);
      } else {
        timer = window.setTimeout(checkExpiration, remaining);
      }
    };
    checkExpiration();
    window.addEventListener("pageshow", checkExpiration);
    document.addEventListener("visibilitychange", checkExpiration);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", checkExpiration);
      document.removeEventListener("visibilitychange", checkExpiration);
    };
  }, [expireSession, session?.access_token, sessionExpiresAt]);
  async function logout() {
    try {
      await client?.auth.signOut();
    } finally {
      clearSession();
    }
  }
  return (
    <AuthContext.Provider
      value={{
        client,
        session,
        access,
        loading,
        error,
        sessionExpired,
        sessionNotice,
        eventsEnabled,
        eventManagementEnabled,
        volunteerRegistrationsEnabled,
        volunteerRegistrationsReady,
        camperRegistrationsEnabled,
        camperRegistrationsReady,
        registrationPrefillEnabled,
        scopedAccessEnabled,
        meetingsEnabled,
        meetingsReady,
        registrationInvitationsReady,
        temporaryHome,
        refresh,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider ausente.");
  return value;
}
