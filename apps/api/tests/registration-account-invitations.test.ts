import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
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
      email: null as string | null,
      phone: "44999991111",
      birthDate: new Date("1995-08-04T00:00:00.000Z"),
    },
  };
  type Details = { state: string; [key: string]: unknown };
  type Audit = { id: string; details: Details; [key: string]: unknown };
  const audits = new Map<string, Audit>();
  const matches = [{ registrationId: registration.id, organizationId }];
  const db = {
    $queryRaw: vi.fn(async (query: TemplateStringsArray) =>
      query.join("").includes("LIMIT 2") ? matches : [],
    ),
    $transaction: async (execute: (tx: unknown) => Promise<unknown>) =>
      execute(db),
    account: { upsert: vi.fn(), createMany: vi.fn() },
    registration: {
      findFirst: async () => registration,
      updateMany: vi.fn(async ({ data }: { data: { accountId: string } }) => {
        registration.accountId = data.accountId;
        return { count: 1 };
      }),
    },
    auditLog: {
      findFirst: async ({ where }: { where: { id?: string } }) =>
        where.id
          ? (audits.get(where.id) ?? null)
          : ([...audits.values()]
              .reverse()
              .find((audit) => audit.details.delivery === "EMAIL") ?? null),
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
    matches,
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

describe("cadastro genérico por e-mail", () => {
  afterEach(() => vi.useRealTimers());
  const address = "participante@example.test";

  it("responde sem dados e permite conferir os dados básicos somente com o link enviado", async () => {
    const { service, registration, audits } = fixture();
    const send = vi
      .fn<(email: string, link: string) => Promise<boolean>>()
      .mockResolvedValue(true);
    registration.snapshot.contactEmail = address;
    await expect(
      service.requestPublicSignup(` ${address.toUpperCase()} `, send),
    ).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe(address);
    const { id, token } = credentials(send.mock.calls[0][1]);
    expect(audits.get(id)?.details).toMatchObject({
      state: "ACTIVE",
      delivery: "EMAIL",
    });
    expect(JSON.stringify([...audits.values()])).not.toContain(token);
    await expect(service.read(id, "A".repeat(43))).rejects.toMatchObject({
      status: 401,
    });
    await expect(service.read(id, token)).resolves.toEqual({
      email: address,
      name: "Participante de Teste",
      profile: { phone: "44999991111", birthDate: "1995-08-04" },
    });
    await expect(
      service.signup(id, token, "senha longa para teste"),
    ).resolves.toEqual({
      email: address,
      linked: true,
    });
    expect(registration.accountId).toBeTruthy();
    expect(audits.get(id)?.details).toMatchObject({
      state: "ACCEPTED",
      acceptedAccountId: registration.accountId,
    });
    await expect(service.read(id, token)).rejects.toMatchObject({
      status: 410,
    });
  });

  it("ignora endereços sem ficha, compartilhados ou divergentes de um e-mail corrigido", async () => {
    const { service, registration, matches, audits } = fixture();
    const send = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
    registration.snapshot = {
      contactEmail: "outro@example.test",
      email: address,
    };
    await service.requestPublicSignup(address, send);
    registration.snapshot.contactEmail = address;

    const original = matches[0];
    matches.push({ ...original, registrationId: randomUUID() });
    await service.requestPublicSignup(address, send);
    matches.length = 0;
    await service.requestPublicSignup(address, send);

    expect(send).not.toHaveBeenCalled();
    expect(audits.size).toBe(0);
  });

  it("limita os reenvios e preserva a validade independente do convite pessoal", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T15:00:00Z"));
    const { service, registration, issue, revoke } = fixture();
    const send = vi
      .fn<(email: string, link: string) => Promise<boolean>>()
      .mockResolvedValue(true);
    registration.person.email = address;
    const personal = credentials((await issue({})).link);
    await service.requestPublicSignup(address, send);
    await service.requestPublicSignup(address, send);
    expect(send).toHaveBeenCalledTimes(1);
    const emailed = credentials(send.mock.calls[0][1]);

    vi.advanceTimersByTime(2 * 60 * 1000);
    await service.requestPublicSignup(address, send);
    expect(send.mock.calls[1][1]).toBe(send.mock.calls[0][1]);
    const renewed = credentials((await issue({ renew: true })).link);
    await expect(
      service.read(personal.id, personal.token),
    ).rejects.toMatchObject({ status: 410 });
    await expect(
      service.read(emailed.id, emailed.token),
    ).resolves.toMatchObject({ email: address });

    vi.advanceTimersByTime(28 * 60 * 1000);
    await expect(service.read(emailed.id, emailed.token)).rejects.toMatchObject(
      { status: 410 },
    );
    await expect(service.read(renewed.id, renewed.token)).resolves.toEqual({
      email: address,
      name: "Participante de Teste",
    });

    await service.requestPublicSignup(address, send);
    const fresh = credentials(send.mock.calls[2][1]);
    await revoke();
    await expect(service.read(fresh.id, fresh.token)).rejects.toMatchObject({
      status: 410,
    });
  });

  it("revalida a correspondência no uso do link", async () => {
    const { service, registration, matches, createAccount } = fixture();
    const send = vi
      .fn<(email: string, link: string) => Promise<boolean>>()
      .mockResolvedValue(true);
    registration.person.email = address;
    await service.requestPublicSignup(address, send);
    const { id, token } = credentials(send.mock.calls[0][1]);
    matches.push({ ...matches[0], registrationId: randomUUID() });
    await expect(service.read(id, token)).rejects.toMatchObject({
      status: 410,
    });
    await expect(
      service.signup(id, token, "senha longa para teste"),
    ).rejects.toMatchObject({ status: 410 });
    expect(createAccount).not.toHaveBeenCalled();
  });
});

const databaseUrl = process.env.TEST_REGISTRATION_INVITATIONS_DATABASE_URL;
(databaseUrl ? describe : describe.skip)(
  "correspondência de cadastro no banco descartável",
  () => {
    if (
      databaseUrl &&
      (!["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname) ||
        new URL(databaseUrl).pathname !== "/fac_registration_invitations_tests")
    )
      throw new Error(
        "Use somente fac_registration_invitations_tests local e descartável.",
      );
    const db = new PrismaClient({
      datasourceUrl:
        databaseUrl ??
        "postgresql://fac_test@127.0.0.1:1/fac_registration_invitations_tests",
    });
    afterAll(async () => db.$disconnect());

    it("prioriza o e-mail de contato, reconhece importadas e ignora coincidências de endereços", async () => {
      const organization = await db.organization.create({
        data: {
          name: "Cadastro público fictício",
          city: "Loanda",
          state: "PR",
          contact: "Fictício",
        },
      });
      const type = await db.eventType.create({
        data: { organizationId: organization.id, name: "FAC" },
      });
      const event = await db.event.create({
        data: {
          organizationId: organization.id,
          typeId: type.id,
          name: "FAC fictício",
          city: "Loanda",
          location: "Fictício",
          description: "Evento fictício",
          status: "PUBLISHED",
          startsAt: new Date("2030-03-01"),
          endsAt: new Date("2030-03-03"),
        },
      });
      const campaign = await db.campaign.create({
        data: {
          eventId: event.id,
          kind: "VOLUNTEER",
          opensAt: new Date("2030-01-01"),
          closesAt: new Date("2030-01-31"),
        },
      });
      const form = await db.formVersion.create({
        data: {
          campaignId: campaign.id,
          version: 1,
          publishedAt: new Date(),
          config: {},
        },
      });
      const mail = `atual-${randomUUID()}@example.test`;
      const original = `anterior-${randomUUID()}@example.test`;
      const birthDate = new Date("1999-08-04");
      const phone = "44999995555";
      const addRegistration = (contactEmail: string) =>
        db.registration.create({
          data: {
            campaign: { connect: { id: campaign.id } },
            form: { connect: { id: form.id } },
            protocol: randomUUID(),
            origin: "IMPORT",
            importData: {},
            snapshot: { email: original, contactEmail },
            person: {
              create: {
                organizationId: organization.id,
                email: original,
                name: "Pessoa de teste",
                birthDate,
                phone,
              },
            },
          },
        });
      const imported = await addRegistration(` ${mail.toUpperCase()} `);
      const duplicate = await addRegistration(mail);
      const newAccountId = randomUUID();
      const service = new RegistrationAccountInvitationsService(
        db,
        "segredo exclusivo do teste local descartável",
        "https://fac.example.test",
        async () => newAccountId,
      );
      const send = vi
        .fn<(email: string, link: string) => Promise<boolean>>()
        .mockResolvedValue(true);
      await service.requestPublicSignup(original, send);
      await service.requestPublicSignup(mail, send);
      expect(send).not.toHaveBeenCalled();

      await db.registration.update({
        where: { id: duplicate.id },
        data: { status: "CANCELLED" },
      });
      await service.requestPublicSignup(mail, send);
      expect(send).toHaveBeenCalledTimes(1);
      const { id, token } = credentials(send.mock.calls[0][1]);
      await expect(service.read(id, token)).resolves.toEqual({
        email: mail,
        name: "Pessoa de teste",
        profile: { phone, birthDate: "1999-08-04" },
      });
      await expect(
        service.signup(id, token, "senha longa para teste"),
      ).resolves.toEqual({ email: mail, linked: true });
      await expect(
        db.registration.findUnique({ where: { id: imported.id } }),
      ).resolves.toMatchObject({ accountId: newAccountId });
      await expect(
        db.registration.findUnique({ where: { id: duplicate.id } }),
      ).resolves.toMatchObject({ accountId: null });
    });
  },
);
