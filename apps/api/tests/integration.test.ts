import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID, createHash } from "node:crypto";
import request from "supertest";
import sharp from "sharp";
import { PrismaClient } from "@prisma/client";
import { createApp } from "../src/app.js";
import type { PrivateStorage } from "../src/core/supabase.js";
import { AppError } from "../src/core/errors.js";
import { cleanupProfilePhoto } from "../src/modules/media/profile-photo-cleanup.js";
const url = process.env.TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
integration(
  "Fluxos com PostgreSQL real e serviços externos substituídos somente nos testes",
  () => {
    if (url && new URL(url).pathname !== "/fac_tests")
      throw new Error("Os testes exigem um banco exclusivo chamado fac_tests.");
    const db = new PrismaClient({
      datasourceUrl: url ?? "postgresql://fac_test@127.0.0.1:1/fac_tests",
    });
    const identities = {
      admin: { id: randomUUID(), email: "admin@example.test" },
      organizer: { id: randomUUID(), email: "organizer@example.test" },
      other: { id: randomUUID(), email: "other@example.test" },
      secretary: { id: randomUUID(), email: "secretary@example.test" },
      health: { id: randomUUID(), email: "health@example.test" },
      participant: { id: randomUUID(), email: "participant@example.test" },
      invited: { id: randomUUID(), email: "invited@example.test" },
      newMember: { id: randomUUID(), email: "new-member@example.test" },
    };
    const images = new Map<string, Buffer>();
    const storage: PrivateStorage = {
      async upload(key, buffer) {
        images.set(key, buffer);
      },
      async signedUrl(key) {
        if (!images.has(key)) throw new Error("Missing test image");
        return `https://private.example.test/${key}?expires=120`;
      },
      async remove(key) {
        images.delete(key);
      },
    };
    const sentInvitations: string[] = [];
    const pendingAccountEmailIds = new Set<string>();
    const app = createApp({
      db,
      storage,
      resolveIdentity: async (token) =>
        identities[token as keyof typeof identities] ?? null,
      passwordAccountCreator: async (email) =>
        email === identities.newMember.email ? identities.newMember.id : null,
      accessAccountVerifier: async (accountId, email) =>
        !pendingAccountEmailIds.has(accountId) &&
        Object.values(identities).some(
          (identity) =>
            identity.id === accountId &&
            (email === undefined || identity.email === email),
        ),
      mail: {
        async send(_email, _org, link) {
          sentInvitations.push(link);
          return true;
        },
      },
      rateLimits: false,
      eventsEnabled: true,
      invitationLinkSecret:
        "segredo ficcional exclusivo dos testes descartáveis",
      decisionLinkSecret: "segredo ficcional das autorizações dos testes",
      decisionEmail: {
        async send() {
          return "SEM_CONFIGURACAO";
        },
      },
    });
    const auth = (name: keyof typeof identities) => ({
      Authorization: `Bearer ${name}`,
    });
    let orgA: string,
      orgB: string,
      eventA: string,
      eventB: string,
      camper: string,
      volunteer: string,
      formId: string;
    let photo: Buffer;
    let first: {
      id: string;
      token: string;
      registrationId: string;
      protocol: string;
    };
    const config = {
      askCpf: false,
      askAddress: false,
      askShirt: true,
      questions: [],
      terms: "Termos fictícios para o teste de consentimento desta inscrição.",
    };
    const health = {
      hasAllergies: false,
      hasMedication: true,
      medication: "Medicamento reservado do teste",
      hasDiet: false,
      hasCondition: false,
      hasNeeds: false,
    };
    const payload = (name: string, phone: string) => ({
      name,
      phone,
      birthDate: "1990-01-01",
      email: "participant@example.test",
      emergencyName: "Contato de emergência",
      emergencyPhone: "44999991111",
      emergencyRelationship: "Amigo",
      termsAccepted: true,
      imageAuthorized: false,
      availability: "Disponível durante todo o evento",
      answers: {},
    });
    async function draft(campaignId: string, name: string, phone: string) {
      const created = await request(app)
        .post(`/api/v1/public/campaigns/${campaignId}/drafts`)
        .expect(201);
      const { id, token } = created.body;
      const uploaded = await request(app)
        .post(`/api/v1/public/drafts/${id}/photo`)
        .set("X-Draft-Token", token)
        .attach("photo", photo, {
          filename: "selfie.jpg",
          contentType: "image/jpeg",
        })
        .expect(201);
      const data = { ...payload(name, phone), photoAssetId: uploaded.body.id };
      await request(app)
        .put(`/api/v1/public/drafts/${id}`)
        .set("X-Draft-Token", token)
        .send({ payload: data, health })
        .expect(200);
      return { id, token, data, assetId: uploaded.body.id };
    }
    async function submit(campaignId: string, name: string, phone: string) {
      const created = await draft(campaignId, name, phone);
      const result = await request(app)
        .post(`/api/v1/public/drafts/${created.id}/submit`)
        .set("X-Draft-Token", created.token)
        .expect(200);
      return {
        ...created,
        registrationId: result.body.id,
        protocol: result.body.protocol,
      };
    }
    async function status(id: string, state: string) {
      return request(app)
        .patch(`/api/v1/organizations/${orgA}/registrations/${id}/status`)
        .set(auth("organizer"))
        .send({ status: state, reason: "Análise realizada pela organização" });
    }
    beforeAll(async () => {
      await db.$connect();
      for (const [name, user] of Object.entries(identities))
        await db.account.create({
          data: { ...user, platformAdmin: name === "admin" },
        });
      const createOrg = async (name: string) => {
        const res = await request(app)
          .post("/api/v1/admin/organizations")
          .set(auth("admin"))
          .send({
            name,
            kind: "PARISH",
            city: "Toledo",
            state: "PR",
            contact: "Contato fictício",
          })
          .expect(201);
        return res.body.id as string;
      };
      orgA = await createOrg("Paróquia A de teste");
      orgB = await createOrg("Paróquia B de teste");
      for (const [organizationId, key, role] of [
        [orgA, "organizer", "ORGANIZER"],
        [orgA, "secretary", "SECRETARY"],
        [orgA, "health", "HEALTH"],
        [orgB, "other", "ORGANIZER"],
      ] as const)
        await db.membership.create({
          data: { organizationId, accountId: identities[key].id, role },
        });
      const createEvent = async (org: string, key: keyof typeof identities) => {
        const res = await request(app)
          .post(`/api/v1/organizations/${org}/events`)
          .set(auth(key))
          .send({
            typeName: "FAC",
            name: "FAC de teste",
            description: "Evento demonstrativo para os testes de fluxo.",
            location: "Local de teste",
            city: "Toledo",
            startsAt: "2027-05-01",
            endsAt: "2027-05-04",
          })
          .expect(201);
        return res.body.id as string;
      };
      eventA = await createEvent(orgA, "organizer");
      eventB = await createEvent(orgB, "other");
      for (const kind of ["CAMPER", "VOLUNTEER"]) {
        const res = await request(app)
          .put(`/api/v1/organizations/${orgA}/events/${eventA}/campaigns`)
          .set(auth("organizer"))
          .send({
            kind,
            opensAt: new Date(Date.now() - 3600000).toISOString(),
            closesAt: new Date(Date.now() + 86400000).toISOString(),
            capacity: kind === "CAMPER" ? 1 : null,
            allowWaitlist: true,
          })
          .expect(200);
        const campaignId = res.body.id;
        if (kind === "CAMPER") camper = campaignId;
        else volunteer = campaignId;
        const form = await request(app)
          .post(`/api/v1/organizations/${orgA}/campaigns/${campaignId}/forms`)
          .set(auth("organizer"))
          .send(config)
          .expect(201);
        if (kind === "CAMPER") formId = form.body.id;
        await request(app)
          .post(
            `/api/v1/organizations/${orgA}/campaigns/${campaignId}/forms/${form.body.id}/publish`,
          )
          .set(auth("organizer"))
          .expect(200);
      }
      await request(app)
        .patch(`/api/v1/organizations/${orgA}/events/${eventA}/status`)
        .set(auth("organizer"))
        .send({ status: "PUBLISHED" })
        .expect(200);
      photo = await sharp({
        create: { width: 900, height: 700, channels: 3, background: "#675bca" },
      })
        .jpeg()
        .toBuffer();
    }, 30000);
    afterAll(async () => {
      await db.$disconnect();
    });
    it("cadastra paróquias somente com administrador e não aceita papel enviado pelo cliente", async () => {
      await request(app)
        .post("/api/v1/admin/organizations")
        .set(auth("organizer"))
        .send({ name: "Outra paróquia" })
        .expect(403);
      await request(app).get("/api/v1/admin/organizations").expect(401);
    });
    it("isola eventos e identificadores entre organizações", async () => {
      await request(app)
        .get(`/api/v1/organizations/${orgB}/events`)
        .set(auth("organizer"))
        .expect(403);
      await request(app)
        .put(`/api/v1/organizations/${orgA}/events/${eventB}`)
        .set(auth("organizer"))
        .send({
          typeName: "FAC",
          name: "Tentativa",
          description: "Teste de isolamento entre organizações",
          location: "Local",
          city: "Toledo",
          startsAt: "2027-05-01",
          endsAt: "2027-05-04",
        })
        .expect(404);
    });
    it("lista ambos os botões apenas para campanhas abertas e filtra por paróquia/cidade", async () => {
      const list = await request(app)
        .get("/api/v1/public/events?city=Toledo")
        .expect(200);
      expect(list.body.total).toBe(1);
      expect(
        list.body.items[0].campaigns.filter((c: { open: boolean }) => c.open),
      ).toHaveLength(2);
      expect(list.body.items[0].organization.contact).toBeUndefined();
      const empty = await request(app)
        .get(`/api/v1/public/events?organizationId=${orgB}`)
        .expect(200);
      expect(empty.body.total).toBe(0);
    });
    it("envia convite, exige o e-mail correto e impede reutilização concorrente", async () => {
      const invitation = await request(app)
        .post(`/api/v1/organizations/${orgA}/invitations`)
        .set(auth("organizer"))
        .send({ email: identities.invited.email, role: "SECRETARY" })
        .expect(201);
      expect(invitation.body.delivery).toBe("sent");
      expect(sentInvitations).toHaveLength(1);
      const token = new URL(invitation.body.link).pathname.split("/").at(-1);
      await request(app)
        .post(`/api/v1/invitations/${token}/accept`)
        .set(auth("participant"))
        .expect(403);
      const results = await Promise.all([
        request(app)
          .post(`/api/v1/invitations/${token}/accept`)
          .set(auth("invited")),
        request(app)
          .post(`/api/v1/invitations/${token}/accept`)
          .set(auth("invited")),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 410]);
    });
    it("cadastra por convite individual e libera somente a função em escopo", async () => {
      const invite = await request(app)
        .post(`/api/v1/organizations/${orgA}/invitations`)
        .set(auth("organizer"))
        .send({ email: identities.newMember.email, role: "SECRETARY" })
        .expect(201);
      const invitationToken = new URL(invite.body.link).pathname
        .split("/")
        .at(-1);
      const signup = {
        email: identities.newMember.email,
        password: "Senha de teste do FAC!",
        invitationToken,
      };
      await request(app)
        .post("/api/v1/public/accounts")
        .send(signup)
        .expect(201, { email: signup.email, organizationId: orgA });
      const bindings = await db.membership.findMany({
        where: { accountId: identities.newMember.id },
      });
      expect(bindings).toHaveLength(1);
      expect(bindings[0]).toMatchObject({
        organizationId: orgA,
        role: "SECRETARY",
      });
      await request(app)
        .post("/api/v1/public/accounts")
        .send(signup)
        .expect(410);
    });
    it("bloqueia o membro suspenso mesmo com a mesma sessão", async () => {
      const member = await db.membership.findUniqueOrThrow({
        where: {
          organizationId_accountId: {
            organizationId: orgA,
            accountId: identities.invited.id,
          },
        },
      });
      await request(app)
        .patch(`/api/v1/organizations/${orgA}/members/${member.id}`)
        .set(auth("organizer"))
        .send({ role: "SECRETARY", active: false, healthEventIds: [] })
        .expect(200);
      await request(app)
        .get(`/api/v1/organizations/${orgA}/registrations`)
        .set(auth("invited"))
        .expect(403);
    });
    it("não permite suspender o último organizador", async () => {
      const member = await db.membership.findUniqueOrThrow({
        where: {
          organizationId_accountId: {
            organizationId: orgA,
            accountId: identities.organizer.id,
          },
        },
      });
      await request(app)
        .patch(`/api/v1/organizations/${orgA}/members/${member.id}`)
        .set(auth("organizer"))
        .send({ role: "ORGANIZER", active: false, healthEventIds: [] })
        .expect(409);
    });
    it("retoma rascunho somente pela credencial e guarda foto otimizada privada", async () => {
      const created = await draft(camper, "Campista Primeiro", "44988881111");
      await request(app).get(`/api/v1/public/drafts/${created.id}`).expect(401);
      const resumed = await request(app)
        .get(`/api/v1/public/drafts/${created.id}`)
        .set("X-Draft-Token", created.token)
        .expect(200);
      expect(resumed.body.payload.name).toBe("Campista Primeiro");
      const saved = await db.draft.findUniqueOrThrow({
        where: { id: created.id },
      });
      expect(saved.tokenHash).not.toBe(created.token);
      expect(JSON.stringify(saved.payload)).not.toContain(
        "Medicamento reservado",
      );
      const asset = await db.mediaAsset.findUniqueOrThrow({
        where: { id: created.assetId },
      });
      const optimized = await sharp(images.get(asset.objectKey)!).metadata();
      expect(optimized.width).toBe(500);
      expect(optimized.height).toBe(500);
      expect(optimized.format).toBe("webp");
      const result = await request(app)
        .post(`/api/v1/public/drafts/${created.id}/submit`)
        .set("X-Draft-Token", created.token)
        .expect(200);
      first = {
        id: created.id,
        token: created.token,
        registrationId: result.body.id,
        protocol: result.body.protocol,
      };
    });
    it("reenvio simultâneo devolve o mesmo protocolo, sem duplicar", async () => {
      const results = await Promise.all([
        request(app)
          .post(`/api/v1/public/drafts/${first.id}/submit`)
          .set("X-Draft-Token", first.token),
        request(app)
          .post(`/api/v1/public/drafts/${first.id}/submit`)
          .set("X-Draft-Token", first.token),
      ]);
      expect(
        results.every(
          (r) => r.status === 200 && r.body.protocol === first.protocol,
        ),
      ).toBe(true);
      expect(
        await db.registration.count({ where: { draftId: first.id } }),
      ).toBe(1);
    });
    it("não revela saúde nas respostas comuns nem concede saúde ao administrador global", async () => {
      const result = await request(app)
        .get(
          `/api/v1/organizations/${orgA}/registrations/${first.registrationId}`,
        )
        .set(auth("secretary"))
        .expect(200);
      expect(JSON.stringify(result.body)).not.toContain(
        "Medicamento reservado",
      );
      expect(result.body.health).toBeUndefined();
      await request(app)
        .get(
          `/api/v1/organizations/${orgA}/registrations/${first.registrationId}/health`,
        )
        .set(auth("admin"))
        .expect(403);
      await request(app)
        .get(
          `/api/v1/organizations/${orgA}/registrations/${first.registrationId}/health`,
        )
        .set(auth("health"))
        .expect(403);
    });
    it("autoriza saúde por evento e audita a leitura", async () => {
      const member = await db.membership.findUniqueOrThrow({
        where: {
          organizationId_accountId: {
            organizationId: orgA,
            accountId: identities.health.id,
          },
        },
      });
      await request(app)
        .patch(`/api/v1/organizations/${orgA}/members/${member.id}`)
        .set(auth("organizer"))
        .send({ role: "HEALTH", active: true, healthEventIds: [eventB] })
        .expect(422);
      await request(app)
        .patch(`/api/v1/organizations/${orgA}/members/${member.id}`)
        .set(auth("organizer"))
        .send({ role: "HEALTH", active: true, healthEventIds: [eventA] })
        .expect(200);
      const result = await request(app)
        .get(
          `/api/v1/organizations/${orgA}/registrations/${first.registrationId}/health`,
        )
        .set(auth("health"))
        .expect(200);
      expect(result.body.medication).toBe("Medicamento reservado do teste");
      expect(
        await db.auditLog.count({
          where: { action: "HEALTH_VIEWED", entityId: first.registrationId },
        }),
      ).toBe(1);
      await request(app)
        .get(`/api/v1/organizations/${orgA}/registrations`)
        .set(auth("health"))
        .expect(403);
    });
    it("isola fotos por organização e por credencial de rascunho", async () => {
      const asset = await db.mediaAsset.findFirstOrThrow({
        where: { draftId: first.id },
      });
      const page = await request(app)
        .get(`/api/v1/organizations/${orgA}/registrations`)
        .set(auth("organizer"))
        .expect(200);
      const item = page.body.items.find(
        (row: { id: string }) => row.id === first.registrationId,
      );
      expect(item.photo).toMatchObject({ available: true, version: asset.id });
      expect(item).not.toHaveProperty("account");
      expect(JSON.stringify(page.body)).not.toContain("private.example.test");
      await request(app)
        .get(
          `/api/v1/organizations/${orgB}/registrations/${first.registrationId}/photo`,
        )
        .set(auth("other"))
        .expect(404);
      const another = await request(app)
        .post(`/api/v1/public/campaigns/${camper}/drafts`)
        .expect(201);
      await request(app)
        .get(`/api/v1/public/drafts/${another.body.id}/photos/${asset.id}`)
        .set("X-Draft-Token", another.body.token)
        .expect(404);
    });
    it("exige e-mail verificado e credencial para vincular somente a inscrição comprovada", async () => {
      await request(app)
        .post(`/api/v1/me/drafts/${first.id}/claim`)
        .set(auth("other"))
        .set("X-Draft-Token", first.token)
        .expect(403);
      await request(app)
        .post(`/api/v1/me/drafts/${first.id}/claim`)
        .set(auth("participant"))
        .expect(401);
      await request(app)
        .post(`/api/v1/me/drafts/${first.id}/claim`)
        .set(auth("participant"))
        .set("X-Draft-Token", first.token)
        .expect(200);
      const list = await request(app)
        .get("/api/v1/me/registrations")
        .set(auth("participant"))
        .expect(200);
      expect(list.body.map((r: { id: string }) => r.id)).toEqual([
        first.registrationId,
      ]);
      expect(list.body[0].campaign.event).toMatchObject({
        id: eventA,
        organization: { id: orgA },
      });
      expect(list.body[0].campaign.event).toHaveProperty("slug");
      expect(list.body[0].campaign.event.organization).toHaveProperty("slug");
      expect(JSON.stringify(list.body)).not.toContain("Medicamento reservado");
      const other = await request(app)
        .get("/api/v1/me/registrations")
        .set(auth("other"))
        .expect(200);
      expect(other.body).toHaveLength(0);
    });
    it("atualizar perfil não altera a ficha histórica nem permite elevar permissões", async () => {
      const before = await db.registration.findUniqueOrThrow({
        where: { id: first.registrationId },
      });
      await request(app)
        .put("/api/v1/me/profile")
        .set(auth("participant"))
        .send({ name: "Nome Atualizado", city: "Cianorte" })
        .expect(200);
      const after = await db.registration.findUniqueOrThrow({
        where: { id: first.registrationId },
      });
      expect(after.snapshot).toEqual(before.snapshot);
      await request(app)
        .put("/api/v1/me/profile")
        .set(auth("participant"))
        .send({ name: "Nome", platformAdmin: true })
        .expect(422);
    });
    it("confirmação de foto da câmera fica salva em perfil vazio sem outro salvamento", async () => {
      const profileApp = createApp({
        db,
        storage,
        eventsEnabled: false,
        camperRegistrationsEnabled: false,
        volunteerRegistrationsEnabled: true,
        rateLimits: false,
        resolveIdentity: async (token) =>
          identities[token as keyof typeof identities] ?? null,
      });
      const before = await request(profileApp)
        .get("/api/v1/me/profile")
        .set(auth("invited"))
        .expect(200);
      expect(before.body.profile).toEqual({});
      const uploaded = await request(profileApp)
        .post("/api/v1/me/photo")
        .set(auth("invited"))
        .attach("photo", photo, {
          filename: "camera.jpg",
          contentType: "image/jpeg",
        })
        .expect(201);
      const reloaded = await request(profileApp)
        .get("/api/v1/me/profile")
        .set(auth("invited"))
        .expect(200);
      expect(reloaded.body.profile).toEqual({ photoAssetId: uploaded.body.id });
      const asset = await db.mediaAsset.findUniqueOrThrow({
        where: { id: uploaded.body.id },
      });
      expect(asset).toMatchObject({
        accountId: identities.invited.id,
        purpose: "PROFILE",
        mimeType: "image/webp",
      });
      const optimized = await sharp(images.get(asset.objectKey)!).metadata();
      expect(optimized).toMatchObject({
        width: 500,
        height: 500,
        format: "webp",
      });
      const displayed = await request(profileApp)
        .get(`/api/v1/me/photos/${reloaded.body.profile.photoAssetId}`)
        .set(auth("invited"))
        .expect(200);
      expect(displayed.body.url).toBe(uploaded.body.url);
    });
    it("arquivo escolhido substitui a foto e preserva os outros dados do perfil", async () => {
      const previous = await request(app)
        .get("/api/v1/me/profile")
        .set(auth("invited"))
        .expect(200);
      const oldAsset = await db.mediaAsset.findUniqueOrThrow({
        where: { id: previous.body.profile.photoAssetId },
      });
      const fields = {
        name: "Perfil de teste",
        phone: "44988889999",
        birthDate: "1990-07-01",
        city: "Loanda",
      };
      await request(app)
        .put("/api/v1/me/profile")
        .set(auth("invited"))
        .send(fields)
        .expect(200);
      const png = await sharp(photo).png().toBuffer();
      const replacement = await request(app)
        .post("/api/v1/me/photo")
        .set(auth("invited"))
        .attach("photo", png, {
          filename: "arquivo.png",
          contentType: "image/png",
        })
        .expect(201);
      expect(replacement.body.id).not.toBe(previous.body.profile.photoAssetId);
      expect(
        await db.mediaAsset.findUnique({ where: { id: oldAsset.id } }),
      ).toBeNull();
      expect(images.has(oldAsset.objectKey)).toBe(false);
      await request(app)
        .get(`/api/v1/me/photos/${oldAsset.id}`)
        .set(auth("invited"))
        .expect(404);
      const reloaded = await request(app)
        .get("/api/v1/me/profile")
        .set(auth("invited"))
        .expect(200);
      expect(reloaded.body.profile).toEqual({
        ...fields,
        photoAssetId: replacement.body.id,
      });
      await request(app)
        .get(`/api/v1/me/photos/${replacement.body.id}`)
        .set(auth("invited"))
        .expect(200);
    });
    it.each(["draft", "registration"])(
      "preserva uma foto anterior ainda referenciada em %s",
      async (kind) => {
        const before = await request(app)
          .get("/api/v1/me/profile")
          .set(auth("invited"))
          .expect(200);
        const id = before.body.profile.photoAssetId;
        const asset = await db.mediaAsset.findUniqueOrThrow({ where: { id } });
        const draft = await db.draft.findUniqueOrThrow({
          where: { id: first.id },
        });
        const registration = await db.registration.findUniqueOrThrow({
          where: { id: first.registrationId },
        });
        let copiedDraftId: string | undefined,
          copiedRegistrationId: string | undefined;
        try {
          if (kind === "draft")
            await db.draft.update({
              where: { id: draft.id },
              data: {
                payload: { ...(draft.payload as object), photoAssetId: id },
              },
            });
          else {
            const copiedDraft = await db.draft.create({
              data: {
                ...draft,
                id: randomUUID(),
                tokenHash: createHash("sha256")
                  .update(randomUUID())
                  .digest("hex"),
                payload: {},
              },
            });
            copiedDraftId = copiedDraft.id;
            const copied = await db.registration.create({
              data: {
                ...registration,
                id: randomUUID(),
                protocol: randomUUID(),
                draftId: copiedDraft.id,
                snapshot: {
                  ...(registration.snapshot as object),
                  photoAssetId: id,
                },
              },
            });
            copiedRegistrationId = copied.id;
          }
          await request(app)
            .post("/api/v1/me/photo")
            .set(auth("invited"))
            .attach("photo", photo, {
              filename: "foto.jpg",
              contentType: "image/jpeg",
            })
            .expect(201);
          expect(
            await db.mediaAsset.findUnique({ where: { id } }),
          ).not.toBeNull();
          expect(images.has(asset.objectKey)).toBe(true);
          expect(await cleanupProfilePhoto(db, storage, id, true)).toBe(false);
        } finally {
          await db.draft.update({
            where: { id: draft.id },
            data: { payload: draft.payload! },
          });
          if (copiedRegistrationId)
            await db.registration.delete({
              where: { id: copiedRegistrationId },
            });
          if (copiedDraftId)
            await db.draft.delete({ where: { id: copiedDraftId } });
        }
        expect(await cleanupProfilePhoto(db, storage, id, true)).toBe(true);
        expect(images.has(asset.objectKey)).toBe(true);
        expect(await cleanupProfilePhoto(db, storage, id)).toBe(true);
        expect(images.has(asset.objectKey)).toBe(false);
      },
    );
    it("falha na limpeza não desfaz a nova foto e permite nova tentativa", async () => {
      const before = await request(app)
        .get("/api/v1/me/profile")
        .set(auth("invited"))
        .expect(200);
      const asset = await db.mediaAsset.findUniqueOrThrow({
        where: { id: before.body.profile.photoAssetId },
      });
      const cleanupFailureApp = createApp({
        db,
        storage: {
          ...storage,
          async remove() {
            throw new Error("Falha temporária");
          },
        },
        resolveIdentity: async (token) =>
          identities[token as keyof typeof identities] ?? null,
        rateLimits: false,
        eventsEnabled: true,
      });
      const uploaded = await request(cleanupFailureApp)
        .post("/api/v1/me/photo")
        .set(auth("invited"))
        .attach("photo", photo, {
          filename: "foto.jpg",
          contentType: "image/jpeg",
        })
        .expect(201);
      const account = await db.account.findUniqueOrThrow({
        where: { id: identities.invited.id },
      });
      expect((account.profile as { photoAssetId: string }).photoAssetId).toBe(
        uploaded.body.id,
      );
      expect(
        await db.mediaAsset.findUnique({ where: { id: asset.id } }),
      ).not.toBeNull();
      expect(await cleanupProfilePhoto(db, storage, asset.id)).toBe(true);
    });
    it("substituições simultâneas preservam somente a foto vigente", async () => {
      const uploaded = await Promise.all(
        [1, 2].map(() =>
          request(app)
            .post("/api/v1/me/photo")
            .set(auth("invited"))
            .attach("photo", photo, {
              filename: "foto.jpg",
              contentType: "image/jpeg",
            })
            .expect(201),
        ),
      );
      const current = await request(app)
        .get("/api/v1/me/profile")
        .set(auth("invited"))
        .expect(200);
      const assets = await db.mediaAsset.findMany({
        where: { accountId: identities.invited.id, purpose: "PROFILE" },
      });
      expect(assets.map((a) => a.id)).toEqual([
        current.body.profile.photoAssetId,
      ]);
      expect(
        uploaded.some((r) => r.body.id === current.body.profile.photoAssetId),
      ).toBe(true);
      expect(images.has(assets[0].objectKey)).toBe(true);
    });
    it("salvar dados sem photoAssetId mantém a foto já confirmada e campos omitidos", async () => {
      const before = await request(app)
        .get("/api/v1/me/profile")
        .set(auth("invited"))
        .expect(200);
      const saved = await request(app)
        .put("/api/v1/me/profile")
        .set(auth("invited"))
        .send({ name: "Nome atualizado" })
        .expect(200);
      expect(saved.body.profile).toEqual({
        ...before.body.profile,
        name: "Nome atualizado",
      });
      await request(app)
        .get(`/api/v1/me/photos/${saved.body.profile.photoAssetId}`)
        .set(auth("invited"))
        .expect(200);
    });
    it("outra conta não consegue ler nem associar a foto de perfil alheia", async () => {
      const owner = await request(app)
        .get("/api/v1/me/profile")
        .set(auth("invited"))
        .expect(200);
      const otherBefore = await request(app)
        .get("/api/v1/me/profile")
        .set(auth("other"))
        .expect(200);
      await request(app)
        .get(`/api/v1/me/photos/${owner.body.profile.photoAssetId}`)
        .set(auth("other"))
        .expect(404);
      await request(app)
        .put("/api/v1/me/profile")
        .set(auth("other"))
        .send({
          name: "Outro perfil",
          photoAssetId: owner.body.profile.photoAssetId,
        })
        .expect(422);
      const otherAfter = await request(app)
        .get("/api/v1/me/profile")
        .set(auth("other"))
        .expect(200);
      expect(otherAfter.body.profile).toEqual(otherBefore.body.profile);
    });
    it("falha ao guardar foto conserva a anterior e não cria referência nova", async () => {
      const before = await db.account.findUniqueOrThrow({
        where: { id: identities.invited.id },
      });
      const count = await db.mediaAsset.count({
        where: { accountId: identities.invited.id },
      });
      const failureApp = createApp({
        db,
        eventsEnabled: true,
        rateLimits: false,
        resolveIdentity: async () => identities.invited,
        storage: {
          ...storage,
          async upload() {
            throw new AppError(503, "Armazenamento indisponível no teste.");
          },
        },
      });
      await request(failureApp)
        .post("/api/v1/me/photo")
        .set(auth("invited"))
        .attach("photo", photo, "camera.jpg")
        .expect(503);
      const after = await db.account.findUniqueOrThrow({
        where: { id: identities.invited.id },
      });
      expect(after.profile).toEqual(before.profile);
      expect(
        await db.mediaAsset.count({
          where: { accountId: identities.invited.id },
        }),
      ).toBe(count);
    });
    it("falha de URL antes do commit remove o novo arquivo e preserva foto e dados anteriores", async () => {
      const before = await db.account.findUniqueOrThrow({
        where: { id: identities.invited.id },
      });
      const count = await db.mediaAsset.count({
        where: { accountId: identities.invited.id },
      });
      const objectKeys = [...images.keys()].sort();
      const failureApp = createApp({
        db,
        eventsEnabled: true,
        rateLimits: false,
        resolveIdentity: async () => identities.invited,
        storage: {
          ...storage,
          async signedUrl() {
            throw new AppError(503, "URL indisponível no teste.");
          },
        },
      });
      await request(failureApp)
        .post("/api/v1/me/photo")
        .set(auth("invited"))
        .attach("photo", photo, "camera.jpg")
        .expect(503);
      const after = await db.account.findUniqueOrThrow({
        where: { id: identities.invited.id },
      });
      expect(after.profile).toEqual(before.profile);
      expect(
        await db.mediaAsset.count({
          where: { accountId: identities.invited.id },
        }),
      ).toBe(count);
      expect([...images.keys()].sort()).toEqual(objectKeys);
    });
    it("salvamentos concorrentes de foto e dados preservam ambas as alterações", async () => {
      const before = await request(app)
        .get("/api/v1/me/profile")
        .set(auth("invited"))
        .expect(200);
      const [uploaded] = await Promise.all([
        request(app)
          .post("/api/v1/me/photo")
          .set(auth("invited"))
          .attach("photo", photo, "camera.jpg")
          .expect(201),
        request(app)
          .put("/api/v1/me/profile")
          .set(auth("invited"))
          .send({ name: "Nome concorrente", city: "Nova cidade" })
          .expect(200),
      ]);
      const reloaded = await request(app)
        .get("/api/v1/me/profile")
        .set(auth("invited"))
        .expect(200);
      expect(reloaded.body.profile).toEqual({
        ...before.body.profile,
        name: "Nome concorrente",
        city: "Nova cidade",
        photoAssetId: uploaded.body.id,
      });
    });
    it("não duplica inscrição ativa usando os mesmos dados sem expor o cadastro existente", async () => {
      const duplicate = await draft(camper, "Campista Primeiro", "44988881111");
      const result = await request(app)
        .post(`/api/v1/public/drafts/${duplicate.id}/submit`)
        .set("X-Draft-Token", duplicate.token)
        .expect(409);
      expect(result.body.error.code).toBe("DUPLICATE_REGISTRATION");
      expect(JSON.stringify(result.body)).not.toContain(first.registrationId);
    });
    it("confirmações simultâneas respeitam a capacidade e geram lista de espera", async () => {
      const second = await submit(camper, "Campista Segundo", "44988882222");
      for (const candidate of [first, second]) {
        expect((await status(candidate.registrationId, "REVIEW")).status).toBe(
          200,
        );
        const approved = await status(candidate.registrationId, "APPROVED");
        expect(approved.status).toBe(200);
      }
      const results = await Promise.all([
        status(first.registrationId, "CONFIRMED"),
        status(second.registrationId, "CONFIRMED"),
      ]);
      expect(results.every((r) => r.status === 200)).toBe(true);
      expect(results.map((r) => r.body.status).sort()).toEqual([
        "CONFIRMED",
        "WAITLIST",
      ]);
      expect(
        await db.registration.count({
          where: { campaignId: camper, status: "CONFIRMED" },
        }),
      ).toBe(1);
    });
    it("servo exige aprovação e equipe pertencente à sua edição", async () => {
      const candidate = await submit(
        volunteer,
        "Servo de Teste",
        "44988883333",
      );
      expect((await status(candidate.registrationId, "CONFIRMED")).status).toBe(
        409,
      );
      expect((await status(candidate.registrationId, "REVIEW")).status).toBe(
        200,
      );
      expect((await status(candidate.registrationId, "APPROVED")).status).toBe(
        200,
      );
      expect((await status(candidate.registrationId, "CONFIRMED")).status).toBe(
        409,
      );
      const wrongTeam = await db.team.create({
        data: { eventId: eventB, name: "Equipe de outra paróquia" },
      });
      await request(app)
        .put(
          `/api/v1/organizations/${orgA}/registrations/${candidate.registrationId}/team`,
        )
        .set(auth("organizer"))
        .send({ teamId: wrongTeam.id })
        .expect(422);
      const team = await request(app)
        .post(`/api/v1/organizations/${orgA}/events/${eventA}/teams`)
        .set(auth("organizer"))
        .send({ name: "Cozinha", capacity: 2 })
        .expect(201);
      await request(app)
        .put(
          `/api/v1/organizations/${orgA}/registrations/${candidate.registrationId}/team`,
        )
        .set(auth("organizer"))
        .send({ teamId: team.body.id })
        .expect(200);
      expect((await status(candidate.registrationId, "CONFIRMED")).status).toBe(
        200,
      );
    });
    it("preserva a versão antiga quando uma nova ficha é publicada", async () => {
      const old = await draft(camper, "Campista Terceiro", "44988884444");
      const created = await request(app)
        .post(`/api/v1/organizations/${orgA}/campaigns/${camper}/forms`)
        .set(auth("organizer"))
        .send({
          ...config,
          questions: [
            {
              id: "new_required",
              label: "Nova pergunta obrigatória",
              type: "text",
              required: true,
              options: [],
            },
          ],
        })
        .expect(201);
      await request(app)
        .post(
          `/api/v1/organizations/${orgA}/campaigns/${camper}/forms/${created.body.id}/publish`,
        )
        .set(auth("organizer"))
        .expect(200);
      await request(app)
        .post(`/api/v1/public/drafts/${old.id}/submit`)
        .set("X-Draft-Token", old.token)
        .expect(200);
      const registration = await db.registration.findUniqueOrThrow({
        where: { draftId: old.id },
      });
      expect(registration.formVersionId).toBe(formId);
      const newer = await draft(camper, "Campista Quarto", "44988885555");
      await request(app)
        .post(`/api/v1/public/drafts/${newer.id}/submit`)
        .set("X-Draft-Token", newer.token)
        .expect(422);
      expect(
        await db.formVersion.findUnique({ where: { id: formId } }),
      ).toMatchObject({ config });
    });
    it("campanha que fecha durante preenchimento preserva rascunho e impede envio", async () => {
      const created = await draft(volunteer, "Servo Segundo", "44988886666");
      await db.campaign.update({
        where: { id: volunteer },
        data: { paused: true },
      });
      const result = await request(app)
        .post(`/api/v1/public/drafts/${created.id}/submit`)
        .set("X-Draft-Token", created.token)
        .expect(409);
      expect(result.body.error.code).toBe("CAMPAIGN_CLOSED");
      const restored = await request(app)
        .get(`/api/v1/public/drafts/${created.id}`)
        .set("X-Draft-Token", created.token)
        .expect(200);
      expect(restored.body.payload.name).toBe("Servo Segundo");
      await db.campaign.update({
        where: { id: volunteer },
        data: { paused: false },
      });
    });
    it("não apaga ou reprograma um evento com inscrições", async () => {
      await request(app)
        .delete(`/api/v1/organizations/${orgA}/events/${eventA}`)
        .set(auth("organizer"))
        .expect(404);
      await request(app)
        .patch(`/api/v1/organizations/${orgA}/events/${eventA}/status`)
        .set(auth("organizer"))
        .send({ status: "DRAFT" })
        .expect(409);
    });
    it("menor exige responsável e autorização também na API", async () => {
      const created = await draft(volunteer, "Servo Menor", "44977771111");
      const data = { ...created.data, birthDate: "2015-01-01" };
      await request(app)
        .put(`/api/v1/public/drafts/${created.id}`)
        .set("X-Draft-Token", created.token)
        .send({ payload: data, health })
        .expect(200);
      await request(app)
        .post(`/api/v1/public/drafts/${created.id}/submit`)
        .set("X-Draft-Token", created.token)
        .expect(422);
      await request(app)
        .put(`/api/v1/public/drafts/${created.id}`)
        .set("X-Draft-Token", created.token)
        .send({
          payload: {
            ...data,
            guardianName: "Responsável de Teste",
            guardianPhone: "44977772222",
            guardianRelationship: "Mãe",
            guardianAuthorization: true,
          },
          health,
        })
        .expect(200);
      await request(app)
        .post(`/api/v1/public/drafts/${created.id}/submit`)
        .set("X-Draft-Token", created.token)
        .expect(200);
    });
    it("inscrição sem e-mail não cria conta e só ganha vínculo por revisão autorizada", async () => {
      const created = await draft(volunteer, "Servo Sem Email", "44977773333");
      const { email: _, ...data } = created.data;
      await request(app)
        .put(`/api/v1/public/drafts/${created.id}`)
        .set("X-Draft-Token", created.token)
        .send({ payload: data, health })
        .expect(200);
      const sent = await request(app)
        .post(`/api/v1/public/drafts/${created.id}/submit`)
        .set("X-Draft-Token", created.token)
        .expect(200);
      const record = await db.registration.findUniqueOrThrow({
        where: { id: sent.body.id },
      });
      expect(record.accountId).toBeNull();
      await request(app)
        .post(`/api/v1/me/drafts/${created.id}/claim`)
        .set(auth("participant"))
        .set("X-Draft-Token", created.token)
        .expect(403);
      const body = {
        email: identities.other.email,
        reason: "Identidade conferida pela coordenação no teste",
      };
      await request(app)
        .post(`/api/v1/organizations/${orgA}/registrations/${record.id}/link`)
        .set(auth("secretary"))
        .send(body)
        .expect(403);
      await request(app)
        .post(`/api/v1/organizations/${orgB}/registrations/${record.id}/link`)
        .set(auth("other"))
        .send(body)
        .expect(404);
      pendingAccountEmailIds.add(identities.other.id);
      const blocked = await request(app)
        .post(`/api/v1/organizations/${orgA}/registrations/${record.id}/link`)
        .set(auth("organizer"))
        .send(body)
        .expect(422);
      expect(blocked.body.error.code).toBe(
        "ACCOUNT_EMAIL_VERIFICATION_REQUIRED",
      );
      expect(
        (await db.registration.findUniqueOrThrow({ where: { id: record.id } }))
          .accountId,
      ).toBeNull();
      pendingAccountEmailIds.delete(identities.other.id);
      await request(app)
        .post(`/api/v1/organizations/${orgA}/registrations/${record.id}/link`)
        .set(auth("organizer"))
        .send(body)
        .expect(200);
      expect(
        (await db.registration.findUniqueOrThrow({ where: { id: record.id } }))
          .accountId,
      ).toBe(identities.other.id);
      expect(
        await db.auditLog.count({
          where: {
            entityId: record.id,
            action: "REGISTRATION_LINKED_BY_REVIEW",
          },
        }),
      ).toBe(1);
    });
    it("link de cadastro libera só a ficha indicada, mesmo com e-mail repetido", async () => {
      const selected = await submit(
        volunteer,
        "Pessoa do convite",
        "44977776121",
      );
      const unrelated = await submit(
        volunteer,
        "Outra ficha com o mesmo contato",
        "44977776122",
      );
      const path = `/registrations/${selected.registrationId}/account-invitation`;
      const email = identities.participant.email;
      await request(app)
        .post(`/api/v1/organizations/${orgB}${path}`)
        .set(auth("other"))
        .send({ email })
        .expect(404);
      const before = Date.now();
      const invite = await request(app)
        .post(`/api/v1/organizations/${orgA}${path}`)
        .set(auth("organizer"))
        .send({ email })
        .expect(200);
      expect(invite.body.email).toBe(email);
      expect(
        Math.abs(
          Date.parse(invite.body.expiresAt) - before - 90 * 24 * 60 * 60 * 1000,
        ),
      ).toBeLessThan(30000);
      const link = new URL(invite.body.link);
      const invitationId = link.pathname.split("/").at(-1);
      const token = new URLSearchParams(link.hash.slice(1)).get("token");
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const preview = `/api/v1/public/registration-account-invitations/${invitationId}/read`;
      const accept = `/api/v1/me/registration-account-invitations/${invitationId}/accept`;
      await request(app).post(preview).send({ token }).expect(200);
      await request(app)
        .post(accept)
        .set(auth("other"))
        .send({ token })
        .expect(403);
      await request(app)
        .post(accept)
        .set(auth("participant"))
        .send({ token })
        .expect(200);
      const records = await db.registration.findMany({
        where: {
          id: { in: [selected.registrationId, unrelated.registrationId] },
        },
      });
      expect(
        records.find((record) => record.id === selected.registrationId),
      ).toMatchObject({
        accountId: identities.participant.id,
        protocol: selected.protocol,
      });
      expect(
        records.find((record) => record.id === unrelated.registrationId)
          ?.accountId,
      ).toBeNull();
      await request(app).post(preview).send({ token }).expect(410);
    });
    it("migrations habilitam RLS em todas as tabelas de negócio", async () => {
      const tables = await db.$queryRaw<
        { tablename: string; rowsecurity: boolean }[]
      >`SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname IN ('public', 'acesso', 'organizacoes', 'pessoas', 'eventos', 'inscricoes', 'saude', 'arquivos') AND tablename <> '_prisma_migrations'`;
      expect(tables.length).toBe(52);
      expect(tables.map((table) => table.tablename)).toEqual(
        expect.arrayContaining([
          "concessoes_evento",
          "configuracoes_acesso_evento",
          "historico_permissoes",
          "revisoes_permissoes_conta",
          "equipes_campistas",
          "mensagens_aceite_campistas",
          "reunioes",
          "fotos_reuniao",
          "participantes_reuniao",
          "departamentos_reuniao",
          "convites_inscricao",
          "comprovantes_pagamento",
          "enderecos",
          "conferencias_presenca",
          "conferencias_participantes",
          "conferencias_dias",
          "fluxos_medalha",
          "modelos_medalha",
          "conquistas_plataforma",
          "configuracoes_plataforma",
          "tipos_evento_plataforma",
          "modelos_mensagem_plataforma",
          "historico_plataforma",
        ]),
      );
      expect(tables.map((table) => table.tablename)).toContain(
        "mensagens_aceite",
      );
      expect(tables.map((table) => table.tablename)).toContain("funcoes");
      expect(tables.map((table) => table.tablename)).toContain(
        "autorizacoes_responsavel",
      );
      expect(tables.map((table) => table.tablename)).toContain(
        "termos_responsavel",
      );
      expect(tables.every((table) => table.rowsecurity)).toBe(true);
    });
  },
);
