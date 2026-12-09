import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { createApp } from "../src/app.js";

const url = process.env.TEST_REGISTRATION_INVITATIONS_DATABASE_URL;
(url ? describe : describe.skip)(
  "Inscrições avulsas em PostgreSQL descartável",
  () => {
    if (
      url &&
      (!["127.0.0.1", "localhost"].includes(new URL(url).hostname) ||
        new URL(url).pathname !== "/fac_registration_invitations_tests")
    )
      throw new Error(
        "Use somente fac_registration_invitations_tests local e descartável.",
      );
    const db = new PrismaClient({
      datasourceUrl:
        url ??
        "postgresql://test@127.0.0.1:1/fac_registration_invitations_tests",
    });
    const users = Object.fromEntries(
      ["organizer", "other", "secretary", "admin", "general"].map((name) => [
        name,
        { id: randomUUID(), email: `${name}-${randomUUID()}@invitation.test` },
      ]),
    );
    const send = vi.fn(async () => "ENVIADA" as const);
    const storage = {
      upload: vi.fn(async () => {}),
      signedUrl: vi.fn(async (key: string) => `https://storage.test/${key}`),
      remove: vi.fn(async () => {}),
    };
    const app = createApp({
      db,
      eventsEnabled: true,
      scopedAccessEnabled: true,
      rateLimits: false,
      decisionNotificationsEnabled: true,
      decisionLinkSecret: "secret-of-isolated-registration-invitation-tests",
      decisionEmail: { send },
      storage,
      resolveIdentity: async (token) => users[token] ?? null,
    });
    const auth = (name = "organizer") => ({ Authorization: `Bearer ${name}` });
    let organizationId: string,
      otherOrganizationId: string,
      eventId: string,
      volunteerCampaign: string,
      camperCampaign: string,
      departmentId: string,
      otherDepartmentId: string,
      camperTeamId: string;
    const base = (campaign = volunteerCampaign, org = organizationId) =>
      `/api/v1/organizations/${org}/campaigns/${campaign}/registration-invitations`;
    const health = {
      hasAllergies: false,
      hasMedication: false,
      hasDiet: false,
      hasCondition: false,
      hasNeeds: false,
    };
    beforeAll(async () => {
      await db.account.createMany({
        data: Object.entries(users).map(([name, user]) => ({
          ...user,
          platformAdmin: name === "admin",
        })),
      });
      const organization = (name: string) =>
        db.organization.create({
          data: { name, city: "Loanda", state: "PR", contact: "Fictício" },
        });
      organizationId = (await organization("Organização avulsa")).id;
      otherOrganizationId = (await organization("Outra organização avulsa")).id;
      await db.membership.createMany({
        data: [
          { organizationId, accountId: users.organizer.id, role: "ORGANIZER" },
          { organizationId, accountId: users.secretary.id, role: "SECRETARY" },
          {
            organizationId: otherOrganizationId,
            accountId: users.other.id,
            role: "ORGANIZER",
          },
        ],
      });
      const type = await db.eventType.create({
        data: { organizationId, name: "FAC avulsa" },
      });
      const event = await db.event.create({
        data: {
          organizationId,
          typeId: type.id,
          name: "FAC fictício avulso",
          description: "Evento fictício para teste",
          location: "Local fictício",
          city: "Loanda",
          startsAt: new Date("2030-02-05"),
          endsAt: new Date("2030-02-09"),
          status: "PUBLISHED",
        },
      });
      eventId = event.id;
      for (const kind of ["VOLUNTEER", "CAMPER"] as const) {
        const campaign = await db.campaign.create({
          data: {
            eventId,
            kind,
            paused: true,
            opensAt: new Date("2020-01-01"),
            closesAt: new Date("2020-01-02"),
            capacity: 1,
          },
        });
        if (kind === "VOLUNTEER") volunteerCampaign = campaign.id;
        else camperCampaign = campaign.id;
        await db.formVersion.create({
          data: {
            campaignId: campaign.id,
            version: 1,
            publishedAt: new Date(),
            config: {
              askCpf: false,
              askAddress: false,
              askShirt: false,
              terms: "Termos fictícios da inscrição",
              questions: [],
            },
          },
        });
      }
      departmentId = (
        await db.team.create({
          data: { eventId, name: "SECRETARIA", capacity: 20 },
        })
      ).id;
      otherDepartmentId = (
        await db.team.create({ data: { eventId, name: "ANJOS", capacity: 20 } })
      ).id;
      camperTeamId = (
        await db.camperTeam.create({
          data: {
            campaignId: camperCampaign,
            name: "SECRETARIA",
            capacity: 20,
          },
        })
      ).id;
      await db.eventAccessGrant.create({
        data: {
          organizationId,
          eventId,
          accountId: users.general.id,
          role: "GENERAL_COORDINATOR",
          status: "ACTIVE",
          subjectKey: `account:${users.general.id}`,
          scopeKey: `GENERAL:${eventId}`,
          createdBy: users.organizer.id,
          updatedBy: users.organizer.id,
        },
      });
    });
    afterAll(async () => {
      await db.$disconnect();
    });
    async function create(
      options: {
        campaign?: string;
        teamId?: string;
        name?: string;
        phone?: string;
      } = {},
    ) {
      return (
        await request(app)
          .post(base(options.campaign))
          .set(auth())
          .send({
            name: options.name ?? `Pessoa ${randomUUID()}`,
            teamId: options.teamId ?? departmentId,
            ...(options.phone ? { phone: options.phone } : {}),
          })
          .expect(201)
      ).body;
    }
    async function open(
      invitation: { id: string },
      campaign = volunteerCampaign,
    ) {
      const share = (
        await request(app)
          .post(`${base(campaign)}/${invitation.id}/share`)
          .set(auth())
          .send({})
          .expect(200)
      ).body;
      const token = new URLSearchParams(new URL(share.link).hash.slice(1)).get(
        "token",
      )!;
      const result = (
        await request(app)
          .post(`/api/v1/public/registration-invitations/${invitation.id}/open`)
          .send({ token })
          .expect(200)
      ).body;
      return {
        ...result.credential,
        campaign,
        invitationId: invitation.id,
        share,
        openResult: result,
      };
    }
    async function fill(
      credential: { id: string; token: string },
      options: { name?: string; minor?: boolean } = {},
    ) {
      const asset = await db.mediaAsset.create({
        data: {
          organizationId,
          draftId: credential.id,
          objectKey: `tests/${randomUUID()}`,
          bucket: "private-tests",
          purpose: "REGISTRATION",
          mimeType: "image/webp",
          size: 10,
        },
      });
      const payload = {
        name: options.name ?? `Participante ${randomUUID()}`,
        birthDate: options.minor ? "2020-01-01" : "1990-01-01",
        phone: "44999999999",
        photoAssetId: asset.id,
        emergencyName: "Contato",
        emergencyPhone: "44988888888",
        emergencyRelationship: "Irmão",
        availability: "Disponível durante todo o evento",
        termsAccepted: true,
        imageAuthorized: false,
        answers: {},
        ...(options.minor
          ? {
              guardianName: "Responsável fictício",
              guardianPhone: "44977777777",
              guardianRelationship: "Mãe",
            }
          : {}),
      };
      await request(app)
        .put(`/api/v1/public/drafts/${credential.id}`)
        .set("X-Draft-Token", credential.token)
        .send({ payload, health })
        .expect(200);
      return payload;
    }
    const submit = (credential: { id: string; token: string }) =>
      request(app)
        .post(`/api/v1/public/drafts/${credential.id}/submit`)
        .set("X-Draft-Token", credential.token)
        .send({});

    it("mantém a tabela privada, com RLS e sem privilégios públicos", async () => {
      const [table] = await db.$queryRaw<
        { rowsecurity: boolean }[]
      >`SELECT rowsecurity FROM pg_tables WHERE schemaname='inscricoes' AND tablename='convites_inscricao'`;
      expect(table.rowsecurity).toBe(true);
      const grants = await db.$queryRaw<
        { grantee: string }[]
      >`SELECT grantee FROM information_schema.role_table_grants WHERE table_schema='inscricoes' AND table_name='convites_inscricao' AND grantee IN ('PUBLIC','anon','authenticated')`;
      expect(grants).toHaveLength(0);
    });
    it("somente administração e organização criam; coordenação geral e secretaria não", async () => {
      for (const user of ["other", "secretary", "general"])
        await request(app)
          .post(base())
          .set(auth(user))
          .send({ name: "Pessoa sem acesso", teamId: departmentId })
          .expect(403);
      await request(app)
        .post(base())
        .send({ name: "Sem conta", teamId: departmentId })
        .expect(401);
      await request(app)
        .post(base())
        .set(auth("admin"))
        .send({ name: "Convidado administrativo", teamId: departmentId })
        .expect(201);
    });
    it("não cria pessoa, inscrição, reserva ou mensagem ao emitir convite", async () => {
      const counts = await Promise.all([
        db.person.count(),
        db.registration.count(),
      ]);
      const invitation = await create({ phone: "(44) 99999-9999" });
      expect(invitation).toMatchObject({
        status: "PENDING",
        teamId: departmentId,
        phone: "44999999999",
        registration: null,
      });
      expect(
        await Promise.all([db.person.count(), db.registration.count()]),
      ).toEqual(counts);
      expect(
        new Date(invitation.expiresAt).getTime() - Date.now(),
      ).toBeGreaterThan(14 * 86400000);
      expect(send).not.toHaveBeenCalled();
      const shared = await open(invitation);
      expect(shared.share.whatsappLink).toContain(
        "https://wa.me/5544999999999",
      );
      expect(shared.openResult.campaign.open).toBe(false);
      expect(shared.openResult.draft.payload.name).toBe(invitation.name);
    });
    it("isola públicos e organizações e exige nome e destino válidos", async () => {
      await request(app)
        .post(base())
        .set(auth())
        .send({ name: "Pessoa", teamId: camperTeamId })
        .expect(422);
      await request(app)
        .post(base(camperCampaign))
        .set(auth())
        .send({ name: "Pessoa", teamId: departmentId })
        .expect(422);
      await request(app)
        .post(base())
        .set(auth())
        .send({ name: "P" })
        .expect(422);
      await request(app)
        .post(base(volunteerCampaign, otherOrganizationId))
        .set(auth("other"))
        .send({ name: "Pessoa", teamId: departmentId })
        .expect(404);
    });
    it("bloqueia o público comum em campanha pausada sem bloquear o convite individual", async () => {
      await request(app)
        .post(`/api/v1/public/campaigns/${volunteerCampaign}/drafts`)
        .send({})
        .expect(409);
      const invitation = await create();
      const credential = await open(invitation);
      await submit(credential).expect(422);
      await fill(credential);
      const result = (await submit(credential).expect(200)).body;
      expect(result).toMatchObject({
        status: "APPROVED",
        teamId: departmentId,
        team: { id: departmentId },
      });
      const stored = await db.registration.findUniqueOrThrow({
        where: { id: result.id },
        include: { consent: true, history: true },
      });
      expect(stored.origin).toBe("ADMIN_INVITE");
      expect(stored.accountId).toBe(null);
      expect(stored.consent?.accepted).toBe(true);
      expect(stored.history).toHaveLength(1);
      expect((await submit(credential).expect(200)).body.id).toBe(result.id);
      await request(app)
        .put(`/api/v1/public/drafts/${credential.id}`)
        .set("X-Draft-Token", credential.token)
        .send({ payload: { name: "Troca" }, health: {} })
        .expect(409);
      const list = (await request(app).get(base()).set(auth()).expect(200))
        .body;
      expect(JSON.stringify(list)).not.toMatch(
        /tokenHash|hash_token|guardian|allergies|#token=/,
      );
      expect(
        list.items.find((item: { id: string }) => item.id === invitation.id)
          .status,
      ).toBe("COMPLETED");
      const filtered = await request(app)
        .get(
          `/api/v1/organizations/${organizationId}/registrations?campaignId=${volunteerCampaign}&origin=ADMIN_INVITE&completeness=COMPLETE`,
        )
        .set(auth())
        .expect(200);
      expect(JSON.stringify(filtered.body)).toContain(result.id);
      expect(send).not.toHaveBeenCalled();
    });
    it("abre convite no modo atual de preparação, com eventos públicos desabilitados", async () => {
      const managed = createApp({
        db,
        eventsEnabled: false,
        eventManagementEnabled: true,
        volunteerRegistrationsEnabled: true,
        camperRegistrationsEnabled: true,
        rateLimits: false,
        scopedAccessEnabled: true,
        decisionLinkSecret: "secret-of-isolated-registration-invitation-tests",
        resolveIdentity: async (token) => users[token] ?? null,
        storage,
      });
      const invitation = await create();
      const credential = await open(invitation);
      await request(managed)
        .post(`/api/v1/public/registration-invitations/${invitation.id}/open`)
        .send({ token: credential.token })
        .expect(200);
      await request(managed)
        .post(`/api/v1/public/registration-invitations/${invitation.id}/open`)
        .send({ token: "a".repeat(43) })
        .expect(401);
    });
    it("campista conclui na equipe própria, sem virar preferência pública", async () => {
      const invitation = await create({
        campaign: camperCampaign,
        teamId: camperTeamId,
      });
      const credential = await open(invitation, camperCampaign);
      await fill(credential);
      const result = (await submit(credential).expect(200)).body;
      expect(result).toMatchObject({
        status: "APPROVED",
        teamId: camperTeamId,
        team: { name: "SECRETARIA" },
      });
      const stored = await db.registration.findUniqueOrThrow({
        where: { id: result.id },
      });
      expect(stored.teamId).toBeNull();
      expect(stored.camperTeamId).toBe(camperTeamId);
    });
    it("renova e revoga em todas as credenciais, preservando as respostas", async () => {
      const invitation = await create();
      const credential = await open(invitation);
      await fill(credential);
      const current = await db.registrationInvitation.findUniqueOrThrow({
        where: { id: invitation.id },
      });
      const renewed = (
        await request(app)
          .post(`${base()}/${invitation.id}/renew`)
          .set(auth())
          .send({ revision: current.revision })
          .expect(200)
      ).body;
      await request(app)
        .get(`/api/v1/public/drafts/${credential.id}`)
        .set("X-Draft-Token", credential.token)
        .expect(401);
      await request(app)
        .post(`/api/v1/public/registration-invitations/${invitation.id}/open`)
        .send({ token: credential.token })
        .expect(401);
      const next = await open(invitation);
      expect(next.token).not.toBe(credential.token);
      expect(next.openResult.draft.payload.termsAccepted).toBe(true);
      await request(app)
        .post(`${base()}/${invitation.id}/revoke`)
        .set(auth())
        .send({ revision: renewed.revision })
        .expect(200);
      await request(app)
        .get(`/api/v1/public/drafts/${next.id}`)
        .set("X-Draft-Token", next.token)
        .expect(401);
      await request(app)
        .post(`${base()}/${invitation.id}/renew`)
        .set(auth())
        .send({ revision: renewed.revision + 1 })
        .expect(409);
      expect(
        await db.draft.findUnique({ where: { id: next.id } }),
      ).not.toBeNull();
    });
    it("revalida destino alterado e rejeita revisão desatualizada", async () => {
      const invitation = await create();
      const credential = await open(invitation);
      await fill(credential);
      const current = await db.registrationInvitation.findUniqueOrThrow({
        where: { id: invitation.id },
      });
      await request(app)
        .patch(`${base()}/${invitation.id}`)
        .set(auth())
        .send({ teamId: otherDepartmentId, revision: current.revision })
        .expect(200);
      await request(app)
        .patch(`${base()}/${invitation.id}`)
        .set(auth())
        .send({ teamId: departmentId, revision: current.revision })
        .expect(409);
      expect((await submit(credential).expect(200)).body.teamId).toBe(
        otherDepartmentId,
      );
    });
    it("não ultrapassa a última vaga em conclusões concorrentes; preserva rascunho", async () => {
      const last = await db.team.create({
        data: { eventId, name: "Última vaga", capacity: 1 },
      });
      const credentials = await Promise.all(
        [create({ teamId: last.id }), create({ teamId: last.id })].map(
          async (pending) => open(await pending),
        ),
      );
      await Promise.all(credentials.map((credential) => fill(credential)));
      const results = await Promise.all(credentials.map(submit));
      expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
      expect(await db.registration.count({ where: { teamId: last.id } })).toBe(
        1,
      );
      const failed =
        credentials[results.findIndex((result) => result.status === 409)];
      const draft = await db.draft.findUniqueOrThrow({
        where: { id: failed.id },
        include: { registration: true, health: true },
      });
      expect(draft.registration).toBeNull();
      expect(draft.payload).toHaveProperty("termsAccepted", true);
      expect(draft.health).not.toBeNull();
    });
    it("não une automaticamente inscrição nativa ou avulsa duplicada", async () => {
      const name = `Duplicidade ${randomUUID()}`;
      const first = await open(await create());
      await fill(first, { name });
      await submit(first).expect(200);
      const second = await open(await create());
      await fill(second, { name });
      const result = await submit(second).expect(409);
      expect(result.body.error.code).toBe("DUPLICATE_REGISTRATION");
      expect(
        await db.registration.count({
          where: { campaignId: volunteerCampaign, person: { name } },
        }),
      ).toBe(1);
    });
    it("prepara responsável para menor sem fabricar assinatura ou disparar e-mail", async () => {
      const credential = await open(await create());
      await fill(credential, { minor: true });
      const result = (await submit(credential).expect(200)).body;
      const guardian = await db.guardianAuthorization.findUniqueOrThrow({
        where: { registrationId: result.id },
      });
      expect(guardian.signedAt).toBeNull();
      expect(guardian.signature).toBeNull();
      await request(app)
        .patch(
          `/api/v1/organizations/${organizationId}/registrations/${result.id}/status`,
        )
        .set(auth())
        .send({ status: "CONFIRMED", reason: "Confirmação de teste" })
        .expect(409);
      expect(send).not.toHaveBeenCalled();
    });
    it("bloqueia evento encerrado e link expirado, sem apagar rascunho", async () => {
      const invitation = await create();
      const credential = await open(invitation);
      await db.event.update({
        where: { id: eventId },
        data: { status: "COMPLETED" },
      });
      await request(app)
        .post(base())
        .set(auth())
        .send({ name: "Encerrado", teamId: departmentId })
        .expect(409);
      await request(app)
        .post(`/api/v1/public/registration-invitations/${invitation.id}/open`)
        .send({ token: credential.token })
        .expect(410);
      await db.event.update({
        where: { id: eventId },
        data: { status: "PUBLISHED" },
      });
      await db.registrationInvitation.update({
        where: { id: invitation.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await request(app)
        .post(`/api/v1/public/registration-invitations/${invitation.id}/open`)
        .send({ token: credential.token })
        .expect(410);
    });
  },
);
