import type { PrismaClient } from "@prisma/client";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";

const { createUser, getUser } = vi.hoisted(() => ({
  createUser: vi.fn(),
  getUser: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { admin: { createUser }, getUser } }),
}));
vi.mock("../src/config.js", async (importOriginal) => {
  const { config } = await importOriginal<typeof import("../src/config.js")>();
  return {
    config: {
      ...config,
      SUPABASE_URL: "https://accounts.example.test",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
    },
  };
});

const profile = {
  id: "bc04aac8-b4ab-4d3e-a248-57fbde4922fc",
  email: "conta@example.test",
  profile: {},
  createdAt: "2026-12-10T11:00:00.000Z",
};
const password = "senha fictícia 12!";
const invitationToken = "i".repeat(43);
const invitationId = "99536f93-b962-424f-a16d-a83464c39324";
const organizationId = "11a39e91-9159-4bec-9d54-815bebd05617";
const functionId = "b1bb5572-829c-4f54-98d5-9f06c7790e2b";
const upsert = vi.fn();
const findUniqueOrThrow = vi.fn();
const inviteLookup = vi.fn();
const consumeInvite = vi.fn();
const createMembership = vi.fn();
const writeAudit = vi.fn();
const transaction = {
  $queryRaw: vi.fn(),
  account: { upsert },
  invitation: { findUnique: inviteLookup, updateMany: consumeInvite },
  organizationFunction: { findFirst: vi.fn() },
  membership: { findUnique: vi.fn(), create: createMembership },
  auditLog: { findFirst: vi.fn(), create: writeAudit },
};
const db = {
  account: { upsert, findUniqueOrThrow },
  invitation: { findUnique: inviteLookup },
  $transaction: (action: (tx: typeof transaction) => Promise<unknown>) =>
    action(transaction),
} as unknown as PrismaClient;
const app = createApp({
  db,
  rateLimits: false,
  eventsEnabled: false,
  eventManagementEnabled: false,
  volunteerRegistrationsEnabled: false,
  camperRegistrationsEnabled: false,
  siteVisitTrackingEnabled: false,
});

beforeEach(() => {
  vi.resetAllMocks();
  createUser.mockResolvedValue({ data: { user: profile }, error: null });
  upsert.mockResolvedValue({ ...profile, platformAdmin: false });
  findUniqueOrThrow.mockResolvedValue({
    ...profile,
    createdAt: new Date(profile.createdAt),
  });
  inviteLookup.mockResolvedValue({
    id: invitationId,
    organizationId,
    functionId,
    email: profile.email,
    acceptedAt: null,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 60000),
    organization: { active: true },
  });
  transaction.organizationFunction.findFirst.mockResolvedValue({
    id: functionId,
    role: "SECRETARY",
  });
  consumeInvite.mockResolvedValue({ count: 1 });
  createMembership.mockResolvedValue({ organizationId });
});

describe("cadastro por senha", () => {
  it("cria a conta com convite válido e libera a função destinada à pessoa", async () => {
    await request(app)
      .post("/api/v1/public/accounts")
      .send({ email: " Conta@Example.Test ", password, invitationToken })
      .expect(201, { email: profile.email, organizationId });

    expect(createUser).toHaveBeenCalledExactlyOnceWith({
      email: profile.email,
      password,
      email_confirm: true,
      app_metadata: {
        fac_email_verification_pending: true,
        fac_initial_invitation_id: invitationId,
      },
    });
    expect(upsert).toHaveBeenCalledOnce();
    expect(createMembership).toHaveBeenCalledExactlyOnceWith({
      data: {
        organizationId,
        accountId: profile.id,
        role: "SECRETARY",
        functionId,
      },
    });
    expect(writeAudit).toHaveBeenCalledExactlyOnceWith({
      data: {
        organizationId,
        actorId: profile.id,
        action: "INVITATION_ACCEPTED",
        entityId: invitationId,
      },
    });
  });

  it.each([
    { email: profile.email, password },
    { email: "endereço inválido", password, invitationToken },
    { email: profile.email, password: "curta", invitationToken },
    { email: profile.email, password: "x".repeat(129), invitationToken },
    {
      email: profile.email,
      password,
      invitationToken,
      app_metadata: { fac_email_verification_pending: false },
    },
    { email: profile.email, password, invitationToken, platformAdmin: true },
  ])(
    "recusa dados inválidos ou atributos de acesso adicionais",
    async (body) => {
      const response = await request(app)
        .post("/api/v1/public/accounts")
        .send(body)
        .expect(422);

      expect(response.body.error.code).toBe("VALIDATION");
      expect(createUser).not.toHaveBeenCalled();
    },
  );

  it.each(["email_exists", "user_already_exists"])(
    "mantém a mesma resposta de cadastro para %s",
    async (code) => {
      createUser.mockResolvedValue({ data: { user: null }, error: { code } });

      await request(app)
        .post("/api/v1/public/accounts")
        .send({ email: profile.email, password, invitationToken })
        .expect(201, { email: profile.email });

      expect(createUser).toHaveBeenCalledTimes(1);
      expect(upsert).not.toHaveBeenCalled();
      expect(consumeInvite).not.toHaveBeenCalled();
      expect(createMembership).not.toHaveBeenCalled();
    },
  );

  it("recusa o convite com um endereço diferente antes de tocar no Auth", async () => {
    await request(app)
      .post("/api/v1/public/accounts")
      .send({ email: "outro@example.test", password, invitationToken })
      .expect(403);
    expect(createUser).not.toHaveBeenCalled();
  });

  it("recusa um convite inexistente, expirado, revogado ou consumido antes de criar a conta", async () => {
    for (const state of [
      null,
      { expiresAt: new Date(0) },
      { revokedAt: new Date() },
      { acceptedAt: new Date() },
    ]) {
      if (state === null) inviteLookup.mockResolvedValueOnce(null);
      else {
        const invitation = await inviteLookup();
        inviteLookup
          .mockResolvedValueOnce(invitation)
          .mockResolvedValueOnce({ ...invitation, ...state });
      }
      await request(app)
        .post("/api/v1/public/accounts")
        .send({ email: profile.email, password, invitationToken })
        .expect(410);
    }
    expect(createUser).not.toHaveBeenCalled();
  });
});

it("conta básica usa o perfil próprio e aguarda verificação para vínculos", async () => {
  getUser.mockResolvedValue({
    data: {
      user: {
        id: profile.id,
        email: profile.email,
        email_confirmed_at: "2026-12-10T11:00:00Z",
        app_metadata: { fac_email_verification_pending: true },
      },
    },
    error: null,
  });
  const bearerAt = (timestamp: number) => {
    const claims = Buffer.from(
      JSON.stringify({ amr: [{ method: "password", timestamp }] }),
    ).toString("base64url");
    return `Bearer header.${claims}.signature`;
  };
  const now = Math.floor(Date.now() / 1000);
  const bearer = bearerAt(now);

  await request(app)
    .get("/api/v1/me/profile")
    .set("Authorization", bearer)
    .expect(200, profile);
  expect(findUniqueOrThrow).toHaveBeenCalledExactlyOnceWith({
    where: { id: profile.id },
    select: { id: true, email: true, profile: true, createdAt: true },
  });

  for (const path of [
    "/api/v1/invitations/convite-teste/accept",
    `/api/v1/me/drafts/${profile.id}/claim`,
  ]) {
    const response = await request(app)
      .post(path)
      .set("Authorization", bearer)
      .set("X-Draft-Token", "rascunho-teste")
      .expect(403);
    expect(response.body.error.code).toBe(
      "ACCOUNT_EMAIL_VERIFICATION_REQUIRED",
    );
  }
  const expired = await request(app)
    .get("/api/v1/me/profile")
    .set("Authorization", bearerAt(now - 5 * 60 * 60))
    .expect(401);
  expect(expired.body.error.code).toBe("SESSION_EXPIRED");
});
