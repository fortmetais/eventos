import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveSupabaseIdentity } from "../src/core/supabase.js";
import { platformAccountSecurityProvider } from "../src/modules/platform-admin/platform-account-security.service.js";

const { getUser, updateUser } = vi.hoisted(() => ({
  getUser: vi.fn(),
  updateUser: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: { getUser, admin: { updateUserById: updateUser } },
  }),
}));
vi.mock("../src/config.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/config.js")>();
  return {
    config: {
      ...actual.config,
      SUPABASE_URL: "https://security.example.test",
      SUPABASE_SERVICE_ROLE_KEY: "fixture-not-a-real-key",
    },
  };
});
beforeEach(() => vi.resetAllMocks());

describe("Adaptador de segurança do provedor", () => {
  it("transforma o bloqueio do provedor no mesmo erro de conta bloqueada da API", async () => {
    getUser.mockResolvedValue({
      data: { user: null },
      error: { code: "user_banned", message: "provider-private-details" },
    });
    await expect(
      resolveSupabaseIdentity("fixture-token"),
    ).rejects.toMatchObject({ status: 403, code: "ACCOUNT_BLOCKED" });
  });
  it("não divulga falhas de identidade nem aceita AMR de uma identidade inválida", async () => {
    getUser.mockResolvedValue({
      data: { user: null },
      error: { code: "invalid_token" },
    });
    expect(await resolveSupabaseIdentity("fixture-token")).toBeNull();
  });
  it("retorna a data original da senha somente depois de validar a identidade", async () => {
    const timestamp = Math.floor(Date.now() / 1000) - 20;
    const token = `fixture.${Buffer.from(JSON.stringify({ iat: timestamp + 10, amr: [{ method: "password", timestamp }] })).toString("base64url")}.fixture`;
    getUser.mockResolvedValue({
      data: {
        user: {
          id: "10000000-0000-4000-8000-000000000001",
          email: "pessoa@example.test",
          email_confirmed_at: new Date().toISOString(),
          app_metadata: {},
        },
      },
      error: null,
    });
    const identity = await resolveSupabaseIdentity(token);
    expect(identity?.passwordAuthenticatedAt).toBe(
      new Date(timestamp * 1000).toISOString(),
    );
    expect(Date.parse(identity!.sessionExpiresAt!) - timestamp * 1000).toBe(
      5 * 60 * 60 * 1000,
    );
    expect(getUser).toHaveBeenCalledWith(token);
  });
  it("usa somente o bloqueio suportado do provedor e preserva a conta", async () => {
    updateUser.mockResolvedValue({ data: { user: {} }, error: null });
    await platformAccountSecurityProvider.setBlocked("fixture-account", true);
    await platformAccountSecurityProvider.setBlocked("fixture-account", false);
    expect(updateUser.mock.calls).toEqual([
      ["fixture-account", { ban_duration: "876000h" }],
      ["fixture-account", { ban_duration: "none" }],
    ]);
  });
  it("não repassa o erro privado do provedor para as respostas ou históricos", async () => {
    updateUser.mockResolvedValue({
      data: null,
      error: { message: "private-provider-key" },
    });
    await expect(
      platformAccountSecurityProvider.setBlocked("fixture-account", true),
    ).rejects.toThrow("Não foi possível sincronizar");
    await expect(
      platformAccountSecurityProvider.setBlocked("fixture-account", true),
    ).rejects.not.toThrow("private-provider-key");
  });
});
