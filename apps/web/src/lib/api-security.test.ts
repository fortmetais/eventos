import { afterEach, describe, expect, it, vi } from "vitest";
import { api, onSessionExpired, setAccessToken } from "./api";

let unsubscribe: (() => void) | undefined;
afterEach(() => {
  unsubscribe?.();
  setAccessToken(null);
  vi.unstubAllGlobals();
});

describe("Segurança da sessão no cliente", () => {
  it.each([
    [403, "ACCOUNT_BLOCKED"],
    [401, "SESSION_REVOKED"],
    [401, "SESSION_EXPIRED"],
  ])("encerra a sessão vigente para HTTP %s / %s", async (status, code) => {
    const endSession = vi.fn();
    unsubscribe = onSessionExpired(endSession);
    setAccessToken("current-token");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status,
        json: async () => ({ error: { code, message: "Acesso encerrado." } }),
      }),
    );
    await expect(api("/me/access")).rejects.toMatchObject({ code });
    expect(endSession).toHaveBeenCalledOnce();
    expect(endSession).toHaveBeenCalledWith("current-token", code);
  });
  it("preserva uma sessão nova quando chega a resposta de uma sessão anterior", async () => {
    const endSession = vi.fn();
    unsubscribe = onSessionExpired(endSession);
    let complete!: (value: unknown) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            complete = resolve;
          }),
      ),
    );
    setAccessToken("old-token");
    const response = api("/me/access");
    setAccessToken("new-token");
    complete({
      ok: false,
      status: 401,
      json: async () => ({
        error: { code: "SESSION_REVOKED", message: "Sessão anterior." },
      }),
    });
    await expect(response).rejects.toMatchObject({ code: "SESSION_REVOKED" });
    expect(endSession).not.toHaveBeenCalled();
  });
  it("não encerra a sessão quando falta uma permissão de recurso", async () => {
    const endSession = vi.fn();
    unsubscribe = onSessionExpired(endSession);
    setAccessToken("current-token");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({
          error: { code: "FORBIDDEN", message: "Sem permissão." },
        }),
      }),
    );
    await expect(api("/admin/summary")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(endSession).not.toHaveBeenCalled();
  });
});
