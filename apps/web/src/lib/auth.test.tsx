import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { AuthProvider, useAuth } from "./auth";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient }));

function session(id: string): Session {
  return {
    access_token: `token-${id}`,
    refresh_token: `refresh-${id}`,
    user: {
      id,
      aud: "authenticated",
      created_at: "2026-12-10T09:00:00Z",
      app_metadata: {},
      user_metadata: {},
    },
    expires_in: 3600,
    token_type: "bearer",
  };
}

const signOut = vi.fn().mockResolvedValue({ error: null });
const expiredResponse = () =>
  Response.json({ error: { code: "SESSION_EXPIRED" } }, { status: 401 });
let authChanged: (event: AuthChangeEvent, session: Session | null) => void;

function Status() {
  const auth = useAuth();
  return (
    <output>
      {auth.loading
        ? "Carregando"
        : auth.sessionExpired
          ? "Sessão expirada"
          : (auth.access?.account.id ?? (auth.error || "Desconectada"))}
    </output>
  );
}

function open(
  handle: (path: string, init: RequestInit) => Response | Promise<Response>,
) {
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    if (path.endsWith("/config"))
      return Promise.resolve(
        Response.json({
          supabaseUrl: "https://example.test",
          supabaseAnonKey: "test",
        }),
      );
    return Promise.resolve(handle(path, init));
  });
  render(
    <AuthProvider>
      <Status />
    </AuthProvider>,
  );
}

beforeEach(() => {
  signOut.mockClear();
  createClient.mockReturnValue({
    auth: {
      getSession: async () => ({
        data: { session: session("Primeira conta") },
      }),
      onAuthStateChange: (callback: typeof authChanged) => {
        authChanged = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      signOut,
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Expiração de sessão", () => {
  it("encerra a sessão local ao retornar à aba depois do prazo do servidor", async () => {
    const deadline = Date.now() + 60_000;
    open(() =>
      Response.json({
        account: { id: "Primeira conta" },
        sessionExpiresAt: new Date(deadline).toISOString(),
      }),
    );
    await screen.findByText("Primeira conta");

    vi.spyOn(Date, "now").mockReturnValue(deadline);
    fireEvent(document, new Event("visibilitychange"));

    await screen.findByText("Sessão expirada");
    expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });

  it("trata a expiração informada pela API ao recarregar a página", async () => {
    open(expiredResponse);

    await screen.findByText("Sessão expirada");
    expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });

  it("ignora a expiração de uma requisição da conta anterior", async () => {
    let finishPreviousRequest!: () => void;
    const previousRequest = new Promise<Response>((resolve) => {
      finishPreviousRequest = () => resolve(expiredResponse());
    });
    open((path, init) => {
      if (path.endsWith("/anterior")) return previousRequest;
      const authorization = new Headers(init.headers).get("Authorization");
      const id = authorization?.replace("Bearer token-", "");
      return Response.json({ account: { id } });
    });
    await screen.findByText("Primeira conta");
    const pending = api("/anterior").catch((error) => error);
    act(() => authChanged("SIGNED_IN", session("Outra conta")));
    await screen.findByText("Outra conta");

    finishPreviousRequest();
    await expect(pending).resolves.toMatchObject({ code: "SESSION_EXPIRED" });
    expect(screen.getByText("Outra conta")).toBeVisible();
    expect(signOut).not.toHaveBeenCalled();
  });
});
