import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RegistrationAccountInvitationsService } from "../src/modules/registrations/registration-account-invitations.service.js";

vi.mock(
  "../src/modules/organizations/organization-functions.service.js",
  () => ({
    requireOrganizationManager: vi.fn(),
  }),
);

function fixture() {
  const actorId = randomUUID();
  const organizationId = randomUUID();
  const registration = {
    id: randomUUID(),
    accountId: null as string | null,
    snapshot: {} as { email?: string; contactEmail?: string },
    person: {
      name: "Participante de Teste",
      email: null,
      phone: "44999991111",
    },
  };
  type Details = { state: string; [key: string]: unknown };
  type Audit = { id: string; details: Details; [key: string]: unknown };
  const audits = new Map<string, Audit>();
  const db = {
    $queryRaw: vi.fn(),
    $transaction: async (execute: (tx: unknown) => Promise<unknown>) =>
      execute(db),
    account: { upsert: vi.fn() },
    registration: {
      findFirst: async () => registration,
      updateMany: vi.fn(async ({ data }: { data: { accountId: string } }) => {
        registration.accountId = data.accountId;
        return { count: 1 };
      }),
    },
    auditLog: {
      findFirst: async ({ where }: { where: { id: string } }) =>
        audits.get(where.id) ?? null,
      findMany: async () =>
        [...audits.values()].filter(
          (audit) => audit.details.state === "ACTIVE",
        ),
      create: async ({ data }: { data: Audit }) => {
        audits.set(data.id, data);
        return data;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { details: Details };
      }) => {
        const record = audits.get(where.id)!;
        audits.set(where.id, { ...record, details: data.details });
      },
    },
  };
  const createAccount = vi
    .fn<() => Promise<string | null>>()
    .mockResolvedValue(randomUUID());
  const service = new RegistrationAccountInvitationsService(
    db as unknown as PrismaClient,
    "secret-for-test-purposes-only-1234567890",
    "https://fac.example.test",
    createAccount,
  );
  return {
    service,
    registration,
    createAccount,
    audits,
    db,
    issue: (input: { email?: string; renew?: boolean }) =>
      service.issue(organizationId, registration.id, actorId, input),
    revoke: () => service.revoke(organizationId, registration.id, actorId),
  };
}

function credentials(link: string) {
  const url = new URL(link);
  return {
    id: url.pathname.split("/").pop()!,
    token: new URLSearchParams(url.hash.slice(1)).get("token")!,
  };
}

describe("convite pessoal da inscrição", () => {
  afterEach(() => vi.useRealTimers());

  it("reutiliza convite vigente e renova ou revoga de forma explícita", async () => {
    const { issue, service, revoke, audits } = fixture();
    const email = "participante@example.test";
    const initial = await issue({ email });
    const original = credentials(initial.link);
    expect(await issue({})).toEqual(initial);
    expect(JSON.stringify([...audits.values()])).not.toContain(original.token);
    await expect(
      service.read(
        original.id,
        `${original.token[0] === "A" ? "B" : "A"}${original.token.slice(1)}`,
      ),
    ).rejects.toMatchObject({ status: 401 });

    const renewed = credentials((await issue({ email, renew: true })).link);
    expect(renewed.id).not.toBe(original.id);
    await expect(
      service.read(original.id, original.token),
    ).rejects.toMatchObject({ status: 410 });
    await expect(service.read(renewed.id, renewed.token)).resolves.toEqual({
      email,
      name: "Participante de Teste",
    });
    await revoke();
    await expect(service.read(renewed.id, renewed.token)).rejects.toMatchObject(
      { status: 410 },
    );
  });

  it("impede uso no vencimento de 90 dias antes de criar a conta", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T15:00:00Z"));
    const { issue, service, createAccount } = fixture();
    const invitation = await issue({ email: "participante@example.test" });
    expect(invitation.expiresAt).toBe("2027-03-10T15:00:00.000Z");
    vi.setSystemTime(new Date(invitation.expiresAt));
    const { id, token } = credentials(invitation.link);
    await expect(
      service.signup(id, token, "exemplo de senha!"),
    ).rejects.toMatchObject({ status: 410 });
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("respeita endereço corrigido e invalida convite quando a ficha muda", async () => {
    const { issue, service, registration } = fixture();
    registration.snapshot = {
      email: "antigo@example.test",
      contactEmail: "atual@example.test",
    };
    await expect(issue({ email: "antigo@example.test" })).rejects.toMatchObject(
      { status: 422 },
    );
    const { id, token } = credentials((await issue({})).link);
    await expect(service.read(id, token)).resolves.toMatchObject({
      email: "atual@example.test",
    });
    registration.snapshot.contactEmail = "novo@example.test";
    await expect(service.read(id, token)).rejects.toMatchObject({
      status: 410,
    });
  });

  it("mantém convite ativo para conta existente e aceita somente o endereço vinculado", async () => {
    const { issue, service, db, createAccount, registration, audits } =
      fixture();
    const email = "participante@example.test";
    const { id, token } = credentials((await issue({ email })).link);
    createAccount.mockResolvedValue(null);
    await expect(
      service.signup(id, token, "senha informada!"),
    ).resolves.toEqual({ email });
    expect(db.registration.updateMany).not.toHaveBeenCalled();
    await expect(
      service.accept(id, token, {
        id: randomUUID(),
        email: "outro@example.test",
      }),
    ).rejects.toMatchObject({ status: 403 });

    const accountId = randomUUID();
    await expect(
      service.accept(id, token, { id: accountId, email }),
    ).resolves.toEqual({ email, linked: true });
    expect(registration.accountId).toBe(accountId);
    expect(audits.get(id)?.details).toMatchObject({
      state: "ACCEPTED",
      acceptedAccountId: accountId,
    });
    await expect(
      service.accept(id, token, { id: accountId, email }),
    ).rejects.toMatchObject({ status: 410 });
  });

  it("vincula a conta criada à inscrição exata antes de consumir o convite", async () => {
    const { issue, service, createAccount, db, registration } = fixture();
    const email = "participante@example.test";
    const accountId = randomUUID();
    const password = "senha escolhida!";
    createAccount.mockResolvedValue(accountId);
    const { id, token } = credentials((await issue({ email })).link);

    await expect(service.signup(id, token, password)).resolves.toEqual({
      email,
      linked: true,
    });
    expect(createAccount).toHaveBeenCalledExactlyOnceWith(email, password);
    expect(db.registration.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: expect.objectContaining({ id: registration.id, accountId: null }),
      data: { accountId },
    });
    await expect(service.signup(id, token, password)).rejects.toMatchObject({
      status: 410,
    });
    expect(createAccount).toHaveBeenCalledTimes(1);
  });
});
