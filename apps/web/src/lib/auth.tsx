import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  createClient,
  type SupabaseClient,
  type Session,
} from "@supabase/supabase-js";
import { api, setAccessToken } from "./api";
import type { Access } from "./types";
interface AuthState {
  client: SupabaseClient | null;
  session: Session | null;
  access: Access | null;
  loading: boolean;
  error: string;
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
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

  function clearAccess() {
    accessRequest.current?.abort();
    setAccess(null);
    setError("");
  }
  async function refresh() {
    accessRequest.current?.abort();
    const request = new AbortController();
    accessRequest.current = request;
    try {
      const result = await api<Access>("/me/access", {
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      setAccess(result);
      setError("");
    } catch (e) {
      if (request.signal.aborted) return;
      setAccess(null);
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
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
        setClient(supabase);
        const sync = async (next: Session | null) => {
          if (!active) return;
          setSession(next);
          setAccessToken(next?.access_token ?? null);
          if (next) await refresh();
          else clearAccess();
          if (active) setLoading(false);
        };
        const {
          data: { subscription },
        } = supabase.auth.onAuthStateChange((_event, next) => {
          void sync(next);
        });
        unsubscribe = () => subscription.unsubscribe();
        const { data } = await supabase.auth.getSession();
        await sync(data.session);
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
      accessRequest.current?.abort();
      setAccessToken(null);
    };
  }, []);
  async function logout() {
    try {
      await client?.auth.signOut();
    } finally {
      setSession(null);
      clearAccess();
      setAccessToken(null);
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
