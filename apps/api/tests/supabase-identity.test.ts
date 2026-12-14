import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { getUser } = vi.hoisted(() => ({ getUser: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser } }),
}));
vi.mock("../src/config.js", () => ({
  config: {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
  },
}));
import {
  emailVerificationPendingKey,
  resolveSupabaseIdentity,
} from "../src/core/supabase.js";
import { passwordSessionIsCurrent } from "../src/core/password-session.js";

const identity = {
  id: "bc04aac8-b4ab-4d3e-a248-57fbde4922fc",
  email: "account@example.test",
  email_confirmed_at: "2026-11-12T00:00:00Z",
};
function token(payload: unknown) {
  return `header.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.signature`;
}
const loginAt = Date.parse("2026-11-12T15:00:00Z");
const expiresAt = Date.parse("2026-11-12T20:00:00Z");
const passwordMethod = { method: "password", timestamp: loginAt / 1000 };
const sessionExpiresAt = new Date(expiresAt).toISOString();
const verifiedIdentity = {
  id: identity.id,
  email: identity.email,
  sessionExpiresAt,
  passwordAuthenticatedAt: new Date(loginAt).toISOString(),
};

beforeEach(() => vi.spyOn(Date, "now").mockReturnValue(loginAt + 3600000));
afterEach(() => vi.restoreAllMocks());

function passwordToken(payload: Record<string, unknown> = {}) {
  return token({ amr: [passwordMethod], ...payload });
}
function returnedUser(app_metadata: object = {}, user_metadata: object = {}) {
  getUser.mockResolvedValue({
    data: { user: { ...identity, app_metadata, user_metadata } },
    error: null,
  });
}

describe("identidade verificada para troca obrigatória", () => {
  beforeEach(() => getUser.mockReset());

  it("confia na flag atual de app_metadata retornada pelo servidor", async () => {
    returnedUser({ must_change_password: true });
    const jwt = passwordToken({
      app_metadata: { must_change_password: false },
    });
    expect(await resolveSupabaseIdentity(jwt)).toEqual({
      ...verifiedIdentity,
      passwordChangeRequired: true,
    });
    expect(getUser).toHaveBeenCalledExactlyOnceWith(jwt);
  });

  it("não confia em user_metadata ou em metadados antigos do JWT", async () => {
    returnedUser({}, { must_change_password: true });
    expect(
      await resolveSupabaseIdentity(
        passwordToken({ app_metadata: { must_change_password: true } }),
      ),
    ).toEqual(verifiedIdentity);
  });

  it("reconhece a confirmação automática como acesso básico sem comprovação", async () => {
    returnedUser(
      { [emailVerificationPendingKey]: true },
      { [emailVerificationPendingKey]: false },
    );
    const jwt = passwordToken({
      app_metadata: { [emailVerificationPendingKey]: false },
    });
    expect(await resolveSupabaseIdentity(jwt)).toEqual({
      ...verifiedIdentity,
      emailVerificationPending: true,
    });
  });

  it("recusa sessões anteriores à troca e aceita login posterior", async () => {
    returnedUser({ pw_changed_after: "2026-11-12T15:40:20.123Z" });
    const previous = Math.floor(Date.parse("2026-11-12T15:40:20Z") / 1000);
    expect(
      await resolveSupabaseIdentity(passwordToken({ iat: previous })),
    ).toBeNull();
    expect(
      await resolveSupabaseIdentity(passwordToken({ iat: previous + 1 })),
    ).toEqual(verifiedIdentity);
  });

  it("aceita novo login emitido no mesmo segundo do corte", async () => {
    returnedUser({ pw_changed_after: "2026-11-12T15:40:20.000Z" });
    const changedAt = Date.parse("2026-11-12T15:40:20Z") / 1000;
    expect(
      await resolveSupabaseIdentity(passwordToken({ iat: changedAt - 1 })),
    ).toBeNull();
    expect(
      await resolveSupabaseIdentity(passwordToken({ iat: changedAt })),
    ).toEqual(verifiedIdentity);
  });

  it("não aceita token quando a verificação do Supabase falha", async () => {
    getUser.mockResolvedValue({
      data: { user: identity },
      error: { message: "invalid token" },
    });
    expect(
      await resolveSupabaseIdentity(passwordToken({ iat: 9999999999 })),
    ).toBeNull();
  });
});

describe("método de autenticação da sessão", () => {
  beforeEach(() => {
    getUser.mockReset();
    returnedUser();
  });

  it.each([
    { amr: undefined },
    { amr: null },
    { amr: [] },
    { amr: [null, "password", {}] },
    { amr: { method: "password" } },
    { amr: [{ method: "otp", timestamp: 1794441600 }] },
    { amr: [{ method: "recovery", timestamp: 1794441600 }] },
    { amr: [{ method: "magiclink", timestamp: 1794441600 }] },
  ])("recusa a sessão sem autenticação por senha: $amr", async ({ amr }) => {
    expect(await resolveSupabaseIdentity(token({ amr }))).toBeNull();
  });

  it("preserva sessões com senha e fator adicional", async () => {
    const jwt = passwordToken({
      amr: [
        { method: "totp", timestamp: loginAt / 1000 + 100 },
        passwordMethod,
      ],
    });
    expect(await resolveSupabaseIdentity(jwt)).toEqual(verifiedIdentity);
  });
});

describe("limite de cinco horas desde o login", () => {
  beforeEach(() => {
    getUser.mockReset();
    returnedUser();
  });

  it("preserva o prazo ao renovar o token e expira no limite", async () => {
    const jwt = passwordToken({ iat: (expiresAt - 60000) / 1000 });
    vi.mocked(Date.now).mockReturnValue(expiresAt - 1);
    expect(await resolveSupabaseIdentity(jwt)).toEqual(verifiedIdentity);

    vi.mocked(Date.now).mockReturnValue(expiresAt);
    await expect(resolveSupabaseIdentity(jwt)).rejects.toMatchObject({
      status: 401,
      code: "SESSION_EXPIRED",
    });
  });

  it("calcula o prazo próprio de um novo login", async () => {
    vi.mocked(Date.now).mockReturnValue(expiresAt);
    await expect(
      resolveSupabaseIdentity(
        passwordToken({
          iat: expiresAt / 1000,
          amr: [{ method: "password", timestamp: expiresAt / 1000 }],
        }),
      ),
    ).resolves.toMatchObject({
      sessionExpiresAt: "2026-11-13T01:00:00.000Z",
      passwordAuthenticatedAt: "2026-11-12T20:00:00.000Z",
    });
  });

  it.each([undefined, null, "1794495600", 0, 1.5, Number.MAX_SAFE_INTEGER])(
    "recusa login sem horário de autenticação válido: %s",
    async (timestamp) => {
      await expect(
        resolveSupabaseIdentity(
          passwordToken({ amr: [{ method: "password", timestamp }] }),
        ),
      ).resolves.toBeNull();
    },
  );
});

describe("corte das sessões com a senha temporária", () => {
  it("preserva contas sem corte configurado", () => {
    expect(passwordSessionIsCurrent("opaque-valid-token", undefined)).toBe(
      true,
    );
  });

  it.each([
    ["bad-token", "2026-11-12T00:00:00Z"],
    [token({}), "2026-11-12T00:00:00Z"],
    [token({ iat: "1794441600" }), "2026-11-12T00:00:00Z"],
    [token(null), "2026-11-12T00:00:00Z"],
    [token({ iat: 9999999999 }), "not-a-date"],
    [token({ iat: 9999999999 }), true],
    [token({ iat: 9999999999 }), null],
    ["header.!!!.signature", "2026-11-12T00:00:00Z"],
  ])("recusa sessão/corte inválido", (jwt, cutoff) => {
    expect(passwordSessionIsCurrent(jwt, cutoff)).toBe(false);
  });
});
