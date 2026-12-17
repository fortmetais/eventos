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
      ["organizer", "other", "secretary", "admin", "general", "department"].map(
        (name) => [
          name,
          {
            id: randomUUID(),
            email: `${name}-${randomUUID()}@invitation.test`,
          },
        ],
      ),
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
      meetingsEnabled: true,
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
    it("permite copiar o link avulso de servo apenas no escopo atual do coordenador", async () => {
      const form = await db.formVersion.findFirstOrThrow({
        where: { campaignId: volunteerCampaign },
      });
      const person = await db.person.create({
        data: {
          organizationId,
          name: "Coordenação de teste",
          birthDate: new Date("1990-01-01"),
          phone: "44999999999",
        },
      });
      const source = await db.registration.create({
        data: {
          protocol: `COPY-${randomUUID()}`,
          personId: person.id,
          campaignId: volunteerCampaign,
          formVersionId: form.id,
          accountId: users.department.id,
          teamId: departmentId,
          status: "RECEIVED",
          origin: "IMPORT",
          importData: {},
          snapshot: {},
        },
      });
      await db.eventAccessGrant.create({
        data: {
          organizationId,
          eventId,
          accountId: users.department.id,
          sourceRegistrationId: source.id,
          role: "DEPARTMENT_COORDINATOR",
          status: "ACTIVE",
          departmentId,
          subjectKey: `account:${users.department.id}`,
          scopeKey: `DEPARTMENT:${departmentId}`,
          createdBy: users.organizer.id,
          updatedBy: users.organizer.id,
        },
      });
      const invitation = await create({ phone: "44999999999" });
      const path = `${base()}/${invitation.id}`;
      const copy = `${path}/copy-link`;
      const share = await request(app)
        .post(`${path}/share`)
        .set(auth())
        .expect(200);
      const expected = {
        link: share.body.link,
        expiresAt: invitation.expiresAt,
      };
      for (const actor of ["organizer", "admin", "general", "department"])
        await request(app)
          .post(copy)
          .set(auth(actor))
          .expect("Cache-Control", "no-store")
          .expect(200, expected);
      await request(app).post(copy).expect(401);
      await request(app).post(copy).set(auth("other")).expect(403);
      await request(app).post(copy).set(auth("secretary")).expect(404);
      await request(app)
        .post(`${path}/share`)
        .set(auth("department"))
        .expect(403);
      await request(app)
        .post(`${path}/renew`)
        .set(auth("department"))
        .send({ revision: invitation.revision })
        .expect(403);

      const list = (actor: string, campaignId = volunteerCampaign) =>
        request(app)
          .get(`/api/v1/organizations/${organizationId}/registrations`)
          .query({ campaignId, includePendingInvitations: "true" })
          .set(auth(actor))
          .expect(200);
      const visible = await list("department");
      expect(visible.body.pendingInvitations).toContainEqual(
        expect.objectContaining({ id: invitation.id, canCopyLink: true }),
      );
      expect(JSON.stringify(visible.body)).not.toMatch(/#token=|tokenHash/);
      const secretary = await list("secretary");
      expect(secretary.body.pendingInvitations).toContainEqual(
        expect.objectContaining({ id: invitation.id, canCopyLink: false }),
      );

      await request(app)
        .patch(path)
        .set(auth())
        .send({ teamId: otherDepartmentId, revision: invitation.revision })
        .expect(200);
      await request(app).post(copy).set(auth("department")).expect(404);
      await request(app).post(copy).set(auth("general")).expect(200, expected);
      await request(app)
        .post(
          `${base(volunteerCampaign, otherOrganizationId)}/${invitation.id}/copy-link`,
        )
        .set(auth("admin"))
        .expect(404);

      const event = await db.event.findUniqueOrThrow({
        where: { id: eventId },
      });
      const otherEvent = await db.event.create({
        data: {
          organizationId,
          typeId: event.typeId,
          name: "Outro evento da mesma organização",
          description: event.description,
          location: event.location,
          city: event.city,
          startsAt: event.startsAt,
          endsAt: event.endsAt,
          status: "PUBLISHED",
        },
      });
      const otherCampaign = await db.campaign.create({
        data: {
          eventId: otherEvent.id,
          kind: "VOLUNTEER",
          opensAt: new Date("2020-01-01"),
          closesAt: new Date("2020-01-02"),
          forms: {
            create: {
              version: 1,
              publishedAt: new Date(),
              config: { terms: "Termos fictícios", questions: [] },
            },
          },
        },
      });
      const otherEventTeam = await db.team.create({
        data: { eventId: otherEvent.id, name: "SECRETARIA", capacity: 20 },
      });
      const otherEventInvitation = await create({
        campaign: otherCampaign.id,
        teamId: otherEventTeam.id,
      });
      for (const actor of ["general", "department"])
        await request(app)
          .post(
            `${base(otherCampaign.id)}/${otherEventInvitation.id}/copy-link`,
          )
          .set(auth(actor))
          .expect(404);

      const camper = await create({
        campaign: camperCampaign,
        teamId: camperTeamId,
      });
      await request(app)
        .post(`${base(camperCampaign)}/${camper.id}/copy-link`)
        .set(auth())
        .expect(404);
      expect(
        (await list("organizer", camperCampaign)).body.pendingInvitations,
      ).toContainEqual(
        expect.objectContaining({ id: camper.id, canCopyLink: false }),
      );
    });
    it("impede copiar links vencidos, revogados ou de fichas já concluídas", async () => {
      const expired = await create();
      await db.registrationInvitation.update({
        where: { id: expired.id },
        data: { expiresAt: new Date("2020-01-01") },
      });
      const revoked = await create();
      await request(app)
        .post(`${base()}/${revoked.id}/revoke`)
        .set(auth())
        .send({ revision: revoked.revision })
        .expect(200);
      for (const invitation of [expired, revoked])
        await request(app)
          .post(`${base()}/${invitation.id}/copy-link`)
          .set(auth("general"))
          .expect(410);

      const invitation = await create();
      const credential = await open(invitation);
      const copying = `${base()}/${invitation.id}/copy-link`;
      await request(app).post(copying).set(auth("general")).expect(200);
      await fill(credential);
      const completed = await submit(credential).expect(200);
      await request(app).post(copying).set(auth("general")).expect(409);
      const review = await request(app)
        .get(`/api/v1/organizations/${organizationId}/registrations`)
        .query({
          campaignId: volunteerCampaign,
          includePendingInvitations: "true",
          pageSize: 100,
        })
        .set(auth("general"))
        .expect(200);
      expect(review.body.items).toContainEqual(
        expect.objectContaining({ id: completed.body.id }),
      );
      expect(review.body.pendingInvitations).not.toContainEqual(
        expect.objectContaining({ id: invitation.id }),
      );
      expect(review.body.pendingInvitations).toContainEqual(
        expect.objectContaining({
          id: expired.id,
          status: "EXPIRED",
          canCopyLink: false,
        }),
      );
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
      const participantName = "Nome completo informado na ficha";
      await fill(credential, { name: participantName });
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
        list.items.find((item: { id: string }) => item.id === invitation.id),
      ).toMatchObject({ status: "COMPLETED", name: participantName });
      const byName = await request(app)
        .get(base())
        .query({ q: participantName.toUpperCase() })
        .set(auth())
        .expect(200);
      expect(byName.body.items).toContainEqual(
        expect.objectContaining({ id: invitation.id, name: participantName }),
      );
      const byOriginalName = await request(app)
        .get(base())
        .query({ q: invitation.name })
        .set(auth())
        .expect(200);
      expect(byOriginalName.body.items).not.toContainEqual(
        expect.objectContaining({ id: invitation.id }),
      );
      const filtered = await request(app)
        .get(
          `/api/v1/organizations/${organizationId}/registrations?campaignId=${volunteerCampaign}&origin=ADMIN_INVITE&completeness=COMPLETE`,
        )
        .set(auth())
        .expect(200);
      expect(JSON.stringify(filtered.body)).toContain(result.id);
      expect(filtered.body.items).toContainEqual(
        expect.objectContaining({
          id: result.id,
          person: expect.objectContaining({ name: participantName }),
        }),
      );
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
      const going = await request(app)
        .get(`/api/v1/organizations/${organizationId}/registrations`)
        .query({ campaignId: camperCampaign, presence: "VOU" })
        .set(auth())
        .expect(200);
      expect(going.body.items).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: result.id })]),
      );
      const confirmed = await request(app)
        .patch(
          `/api/v1/organizations/${organizationId}/registrations/${result.id}/status`,
        )
        .set(auth())
        .send({ status: "CONFIRMED", reason: "Confirmação pela organização" })
        .expect(200);
      expect(confirmed.body.status).toBe("CONFIRMED");
    });
    it("considera a avulsa concluída na presença padrão e prioriza a recusa explícita", async () => {
      const register = `/api/v1/organizations/${organizationId}/registrations`;
      const dashboard = async () =>
        (
          await request(app)
            .get(
              `/api/v1/organizations/${organizationId}/events/${eventId}/registration-summary`,
            )
            .set(auth())
            .expect(200)
        ).body;
      const list = async (presence: "VOU" | "NAO_IREI" | "SEM_RESPOSTA") =>
        (
          await request(app)
            .get(register)
            .query({
              campaignId: volunteerCampaign,
              origin: "ADMIN_INVITE",
              presence,
            })
            .set(auth())
            .expect(200)
        ).body.items;
      const initial = await dashboard();
      const credential = await open(await create());
      await fill(credential);
      const { id } = (await submit(credential).expect(200)).body;

      const { notice } = (
        await request(app)
          .get(`${register}/${id}/decision-notice`)
          .set(auth())
          .expect(200)
      ).body;
      expect(notice).toMatchObject({ confirmedAt: null, declinedAt: null });
      const matchingRegistration = expect.objectContaining({ id });
      expect(await list("VOU")).toContainEqual(matchingRegistration);
      expect(await list("SEM_RESPOSTA")).not.toContainEqual(
        matchingRegistration,
      );
      expect((await dashboard()).totals.candidateGoing).toBe(
        initial.totals.candidateGoing + 1,
      );

      const token = new URLSearchParams(new URL(notice.link).hash.slice(1)).get(
        "token",
      );
      await request(app)
        .post(`/api/v1/public/decision-responses/${notice.id}`)
        .send({ token, resposta: "NAO_IREI" })
        .expect(200);
      await db.decisionNotice.update({
        where: { id: notice.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect(await list("NAO_IREI")).toContainEqual(matchingRegistration);
      expect(await list("VOU")).not.toContainEqual(matchingRegistration);
      expect(await list("SEM_RESPOSTA")).not.toContainEqual(
        matchingRegistration,
      );
      expect((await dashboard()).totals.candidateGoing).toBe(
        initial.totals.candidateGoing,
      );
      const blocked = await request(app)
        .patch(`${register}/${id}/status`)
        .set(auth())
        .send({ status: "CONFIRMED", reason: "Conferência da organização" })
        .expect(409);
      expect(blocked.body.error.code).toBe("CANDIDATE_CONFIRMATION_REQUIRED");
      expect(send).not.toHaveBeenCalled();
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
    it("inclui avulsas pendentes nas reuniões e mantém a mesma presença após o envio da ficha", async () => {
      const eventPath = `/api/v1/organizations/${organizationId}/events/${eventId}`;
      const meetings = `${eventPath}/meetings`;
      const group = { groupKind: "DEPARTMENT", departmentId };
      const name = "Convidado para reunião";
      const first = await create({ name, phone: "43998881234" });
      const second = await create({ name });
      const anotherGroup = await create({ teamId: otherDepartmentId });
      const revoked = await create();
      await request(app)
        .post(`${base()}/${revoked.id}/revoke`)
        .set(auth())
        .send({ revision: revoked.revision })
        .expect(200);
      await db.registrationInvitation.update({
        where: { id: second.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

      const options = await request(app)
        .get(`${eventPath}/meeting-options/candidates`)
        .set(auth())
        .query(group)
        .expect(200);
      const pendingKeys = [first.id, second.id].map((id) => `invitation:${id}`);
      expect(options.body.items).toEqual(
        expect.arrayContaining(
          pendingKeys.map((identityKey) =>
            expect.objectContaining({
              name,
              identityKey,
              invitationPending: true,
            }),
          ),
        ),
      );
      expect(JSON.stringify(options.body)).not.toMatch(
        /43998881234|tokenHash|#token=/,
      );
      expect(JSON.stringify(options.body)).not.toContain(anotherGroup.id);
      expect(JSON.stringify(options.body)).not.toContain(revoked.id);
      const camper = await create({
        campaign: camperCampaign,
        teamId: camperTeamId,
      });
      const camperOptions = await request(app)
        .get(`${eventPath}/meeting-options/candidates`)
        .set(auth())
        .query({ groupKind: "CAMPER_TEAM", camperTeamId })
        .expect(200);
      expect(camperOptions.body.items).toContainEqual(
        expect.objectContaining({
          identityKey: `invitation:${camper.id}`,
          invitationPending: true,
        }),
      );
      expect(JSON.stringify(camperOptions.body)).not.toContain(first.id);

      const legacy = await db.eventMeeting.create({
        data: {
          ...group,
          organizationId,
          eventId,
          title: "Reunião aberta antes da atualização",
          startsAt: new Date("2030-01-10T20:30:00.000Z"),
          createdBy: users.organizer.id,
          updatedBy: users.organizer.id,
        },
      });
      expect(
        await db.meetingAttendee.count({ where: { meetingId: legacy.id } }),
      ).toBe(0);
      const [backfill] = await db.$queryRaw<{ meetings: bigint }[]>`
        SELECT eventos.incluir_avulsas_na_chamada(NULL) AS meetings
      `;
      expect(backfill.meetings).toBe(1n);
      const legacyAttendees = await db.meetingAttendee.findMany({
        where: { meetingId: legacy.id },
      });
      expect(legacyAttendees.map((row) => row.identityKey)).toEqual(
        expect.arrayContaining(pendingKeys),
      );
      const [secondBackfill] = await db.$queryRaw<{ meetings: bigint }[]>`
        SELECT eventos.incluir_avulsas_na_chamada(NULL) AS meetings
      `;
      expect(secondBackfill.meetings).toBe(0n);

      const created = await request(app)
        .post(meetings)
        .set(auth())
        .send({
          ...group,
          title: "Preparação dos servos",
          startsAt: "2030-01-12T17:30:00-03:00",
        })
        .expect(201);
      const meeting = created.body.meeting;
      const selected = created.body.attendees.find(
        (item: { identityKey: string }) => item.identityKey === pendingKeys[0],
      );
      expect(selected).toMatchObject({
        invitationPending: true,
        presence: "NOT_MARKED",
      });
      const marked = await request(app)
        .patch(`${meetings}/${meeting.id}/attendees/${selected.id}`)
        .set(auth())
        .send({
          revision: selected.revision,
          presence: "PRESENT",
          notes: "Participou da preparação.",
        })
        .expect(200);
      expect(marked.body.attendees).toContainEqual(
        expect.objectContaining({ id: selected.id, presence: "PRESENT" }),
      );
      const attendancePath = `${meetings}/${meeting.id}/attendees`;
      const pendingPage = await request(app)
        .get(attendancePath)
        .query({ presence: "PRESENT" })
        .set(auth())
        .expect(200);
      expect(pendingPage.body).toMatchObject({
        total: 1,
        items: [
          { id: selected.id, invitationPending: true, presence: "PRESENT" },
        ],
      });

      const credential = await open(first);
      const participantName = "Nome completo na ficha da avulsa";
      await fill(credential, { name: participantName });
      const completed = (await submit(credential).expect(200)).body;
      const final = await request(app)
        .get(`${meetings}/${meeting.id}`)
        .set(auth())
        .expect(200);
      expect(final.body.attendees).toContainEqual(
        expect.objectContaining({
          id: selected.id,
          name: participantName,
          identityKey: pendingKeys[0],
          invitationPending: false,
          protocol: completed.protocol,
          presence: "PRESENT",
          notes: "Participou da preparação.",
          outsideGroup: false,
        }),
      );
      expect(
        final.body.attendees.filter(
          (item: { protocol: string }) => item.protocol === completed.protocol,
        ),
      ).toHaveLength(1);
      const finalPage = await request(app)
        .get(attendancePath)
        .query({ presence: "PRESENT" })
        .set(auth())
        .expect(200);
      expect(finalPage.body).toMatchObject({
        total: 1,
        items: [
          {
            id: selected.id,
            name: participantName,
            protocol: completed.protocol,
            invitationPending: false,
            outsideGroup: false,
          },
        ],
      });
      const searchByName = await request(app)
        .get(attendancePath)
        .query({ q: participantName.toUpperCase(), presence: "PRESENT" })
        .set(auth())
        .expect(200);
      expect(searchByName.body).toMatchObject({
        total: 1,
        items: [{ id: selected.id, name: participantName }],
      });
      const searchByOriginalName = await request(app)
        .get(attendancePath)
        .query({ q: name, presence: "PRESENT" })
        .set(auth())
        .expect(200);
      expect(searchByOriginalName.body).toMatchObject({ total: 0, items: [] });
      const changes = await request(app)
        .post(`${meetings}/${meeting.id}/roster-preview`)
        .set(auth())
        .send({ revision: final.body.meeting.revision })
        .expect(200);
      expect(changes.body.additions).toEqual([]);
      expect(changes.body.departures).toEqual([]);
      const addedAfterMeeting = await create();
      const openMeeting = await request(app)
        .get(`${meetings}/${meeting.id}`)
        .set(auth())
        .expect(200);
      expect(openMeeting.body.attendees).toContainEqual(
        expect.objectContaining({
          identityKey: `invitation:${addedAfterMeeting.id}`,
          invitationPending: true,
          presence: "NOT_MARKED",
        }),
      );
      await request(app)
        .post(`${meetings}/${meeting.id}/lifecycle`)
        .set(auth())
        .send({
          revision: openMeeting.body.meeting.revision,
          action: "complete",
        })
        .expect(200);
      const addedAfterCompletion = await create();
      const closedMeeting = await request(app)
        .get(`${meetings}/${meeting.id}`)
        .set(auth())
        .expect(200);
      expect(JSON.stringify(closedMeeting.body.attendees)).not.toContain(
        addedAfterCompletion.id,
      );
      expect(send).not.toHaveBeenCalled();
    });
  },
);
