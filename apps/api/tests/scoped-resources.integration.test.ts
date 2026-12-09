import { randomBytes, randomUUID } from "node:crypto";
import { PrismaClient, type CampaignKind } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { resolveOrganizationAuthorization } from "../src/core/access-policy.js";
import { volunteerTemplate } from "../src/modules/events/volunteer-template.js";
import { camperTemplate } from "../src/modules/events/camper-template.js";
import { RegistrationsRepository } from "../src/modules/registrations/registrations.repository.js";
import { RegistrationsService } from "../src/modules/registrations/registrations.service.js";

const url = process.env.TEST_SCOPED_ACCESS_DATABASE_URL;
(url ? describe : describe.skip)(
  "Autorização HTTP dos recursos por evento, departamento e equipe",
  () => {
    if (
      url &&
      (new URL(url).pathname !== "/fac_scoped_access_tests" ||
        !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname))
    )
      throw new Error(
        "Use somente fac_scoped_access_tests local e descartável.",
      );
    const db = new PrismaClient({
      datasourceUrl:
        url ?? "postgresql://test@127.0.0.1:1/fac_scoped_access_tests",
    });
    const users = Object.fromEntries(
      [
        "organizer",
        "general",
        "department",
        "angel",
        "ordinary",
        "health",
        "admin",
        "other",
      ].map((name) => [
        name,
        { id: randomUUID(), email: `${randomUUID()}@scoped-resources.test` },
      ]),
    );
    const signedUrl = vi.fn(async () => "https://storage.example.test/photo");
    const email = vi.fn(async () => "ENVIADA" as const);
    const app = createApp({
      db,
      eventsEnabled: true,
      eventManagementEnabled: true,
      scopedAccessEnabled: true,
      volunteerRegistrationsEnabled: true,
      camperRegistrationsEnabled: true,
      rateLimits: false,
      decisionNotificationsEnabled: true,
      decisionLinkSecret: "scoped-resource-tests-personal-link-secret",
      decisionEmail: { send: email },
      accessAccountVerifier: async () => true,
      storage: { upload: vi.fn(), remove: vi.fn(), signedUrl },
      resolveIdentity: async (token) => users[token] ?? null,
    });
    const auth = (name: string) => ({ Authorization: `Bearer ${name}` });
    let organizationId: string,
      otherOrg: string,
      eventId: string,
      secondEventId: string;
    let volunteer: { id: string; formId: string },
      camper: { id: string; formId: string };
    let secondVolunteer: { id: string; formId: string };
    let kitchen: string, angels: string, blue: string, red: string;
    let ownDepartment: string,
      ownAngel: string,
      visible: string,
      hidden: string,
      blueCamper: string,
      redCamper: string,
      outsideEvent: string,
      departmentGrant: string;
    const base = () => `/api/v1/organizations/${organizationId}`;
    const ficha = (id: string) => `${base()}/registrations/${id}`;
    const list = (name: string, query: Record<string, string | number> = {}) =>
      request(app)
        .get(`${base()}/registrations`)
        .set(auth(name))
        .query({ eventId, sort: "NAME_ASC", includeClosed: "true", ...query });

    async function campaign(currentEventId: string, kind: CampaignKind) {
      const c = await db.campaign.create({
        data: {
          eventId: currentEventId,
          kind,
          opensAt: new Date(Date.now() - 86400000),
          closesAt: new Date(Date.now() + 86400000),
          capacity: 100,
          allowWaitlist: true,
        },
      });
      const form = await db.formVersion.create({
        data: {
          campaignId: c.id,
          version: 1,
          publishedAt: new Date(),
          config:
            kind === "CAMPER"
              ? camperTemplate("FAC")
              : volunteerTemplate("FAC"),
        },
      });
      return { id: c.id, formId: form.id };
    }
    async function candidate(
      name: string,
      target = volunteer,
      teamId?: string,
      accountId?: string,
      camperTeamId?: string,
      photo = false,
    ) {
      const person = await db.person.create({
        data: {
          organizationId,
          name,
          birthDate: new Date("1990-01-01"),
          phone: "44999999999",
        },
      });
      const draft = photo
        ? await db.draft.create({
            data: {
              campaignId: target.id,
              formVersionId: target.formId,
              tokenHash: randomBytes(32).toString("hex"),
              expiresAt: new Date(Date.now() + 86400000),
            },
          })
        : null;
      const asset = draft
        ? await db.mediaAsset.create({
            data: {
              draftId: draft.id,
              organizationId,
              bucket: "private",
              objectKey: `${randomUUID()}.webp`,
              purpose: "REGISTRATION",
              mimeType: "image/webp",
              size: 100,
            },
          })
        : null;
      return db.registration.create({
        data: {
          campaignId: target.id,
          formVersionId: target.formId,
          personId: person.id,
          accountId,
          teamId,
          camperTeamId,
          draftId: draft?.id,
          origin: draft ? "PUBLIC_FORM" : "IMPORT",
          protocol: `SCOPE-${randomUUID()}`,
          ...(!draft
            ? {
                importData: {
                  pending: ["Adicionar foto"],
                  original: { privateEvidence: "original privado" },
                },
              }
            : {}),
          snapshot: {
            name,
            birthDate: "1990-01-01",
            phone: "44999999999",
            answers: {},
            ...(asset ? { photoAssetId: asset.id } : {}),
          },
          health: { create: { data: { allergy: "informação protegida" } } },
        },
      });
    }
    async function grant(
      name: string,
      role: string,
      extra: Record<string, string> = {},
    ) {
      await request(app)
        .post(`${base()}/events/${eventId}/access-grants`)
        .set(auth("organizer"))
        .send({ role, accountId: users[name].id, status: "ACTIVE", ...extra })
        .expect(201);
      return (
        await db.eventAccessGrant.findFirstOrThrow({
          where: { accountId: users[name].id, eventId, role },
        })
      ).id;
    }
    beforeAll(async () => {
      await db.account.createMany({
        data: Object.entries(users).map(([name, user]) => ({
          ...user,
          platformAdmin: name === "admin",
        })),
      });
      const organization = () =>
        db.organization.create({
          data: {
            name: `FAC Recursos ${randomUUID()}`,
            city: "Loanda",
            state: "PR",
            contact: "Secretaria",
          },
        });
      organizationId = (await organization()).id;
      otherOrg = (await organization()).id;
      await db.membership.createMany({
        data: [
          { organizationId, accountId: users.organizer.id, role: "ORGANIZER" },
          {
            organizationId: otherOrg,
            accountId: users.other.id,
            role: "ORGANIZER",
          },
        ],
      });
      const type = await db.eventType.create({
        data: { organizationId, name: "FAC" },
      });
      const createEvent = () =>
        db.event.create({
          data: {
            organizationId,
            typeId: type.id,
            name: `FAC Escopos ${randomUUID()}`,
            description: "Dados fictícios",
            location: "Chácara",
            city: "Loanda",
            startsAt: new Date(Date.now() + 180 * 86400000),
            endsAt: new Date(Date.now() + 185 * 86400000),
            status: "PUBLISHED",
          },
        });
      eventId = (await createEvent()).id;
      secondEventId = (await createEvent()).id;
      volunteer = await campaign(eventId, "VOLUNTEER");
      camper = await campaign(eventId, "CAMPER");
      secondVolunteer = await campaign(secondEventId, "VOLUNTEER");
      kitchen = (
        await db.team.create({
          data: { eventId, name: "COZINHA", capacity: 100 },
        })
      ).id;
      angels = (
        await db.team.create({
          data: { eventId, name: "ANJOS", capacity: 100 },
        })
      ).id;
      blue = (
        await db.camperTeam.create({
          data: { campaignId: camper.id, name: "AZUL", capacity: 100 },
        })
      ).id;
      red = (
        await db.camperTeam.create({
          data: { campaignId: camper.id, name: "VERMELHA", capacity: 100 },
        })
      ).id;
      await request(app)
        .put(`${base()}/events/${eventId}/access-settings`)
        .set(auth("organizer"))
        .send({ angelsDepartmentId: angels, revision: 0 })
        .expect(200);
      ownDepartment = (
        await candidate(
          "Coordenador Cozinha",
          volunteer,
          kitchen,
          users.department.id,
        )
      ).id;
      ownAngel = (
        await candidate("Anjo coordenador", volunteer, angels, users.angel.id)
      ).id;
      visible = (
        await candidate(
          "Ana Cozinha",
          volunteer,
          kitchen,
          undefined,
          undefined,
          true,
        )
      ).id;
      hidden = (await candidate("Outro Servo Anjos", volunteer, angels)).id;
      for (let i = 0; i < 21; i++)
        await candidate(
          `Cozinha ${String(i).padStart(2, "0")}`,
          volunteer,
          kitchen,
        );
      blueCamper = (
        await candidate("Campista Azul", camper, undefined, undefined, blue)
      ).id;
      redCamper = (
        await candidate("Campista Vermelho", camper, undefined, undefined, red)
      ).id;
      outsideEvent = (await candidate("Outro evento", secondVolunteer)).id;
      await candidate(
        "Coordenador Geral",
        volunteer,
        undefined,
        users.general.id,
      );
      await grant("general", "GENERAL_COORDINATOR");
      departmentGrant = await grant("department", "DEPARTMENT_COORDINATOR", {
        sourceRegistrationId: ownDepartment,
        departmentId: kitchen,
      });
      await grant("angel", "TEAM_COORDINATOR", {
        sourceRegistrationId: ownAngel,
        camperTeamId: blue,
      });
      await db.membership.create({
        data: {
          organizationId,
          accountId: users.health.id,
          role: "HEALTH",
          healthEventIds: [eventId],
        },
      });
    }, 60000);
    afterAll(async () => {
      await db.$disconnect();
    });

    it("filtra antes da paginação, mantendo contagem e ordenação de todo o ramo", async () => {
      const first = await list("department", { page: 1, pageSize: 20 }).expect(
        200,
      );
      const second = await list("department", { page: 2, pageSize: 20 }).expect(
        200,
      );
      expect(first.body.total).toBe(23);
      expect(second.body.total).toBe(23);
      expect(first.body.items).toHaveLength(20);
      expect(second.body.items).toHaveLength(3);
      const rows = [...first.body.items, ...second.body.items];
      expect(new Set(rows.map((row) => row.id)).size).toBe(23);
      expect(rows.every((row) => row.teamId === kitchen)).toBe(true);
      expect(
        rows.every(
          (row) => row.importData === null && row.history.length === 0,
        ),
      ).toBe(true);
      expect(
        (await list("department", { q: "Outro Servo" }).expect(200)).body.total,
      ).toBe(0);
    });

    it("a coordenação de equipe lê sua ficha de servo e os campistas da equipe, sem os demais servos", async () => {
      const result = await list("angel").expect(200);
      expect(result.body.items.map((row) => row.id).sort()).toEqual(
        [ownAngel, blueCamper].sort(),
      );
      await request(app).get(ficha(ownAngel)).set(auth("angel")).expect(200);
      await request(app).get(ficha(hidden)).set(auth("angel")).expect(404);
      await request(app).get(ficha(redCamper)).set(auth("angel")).expect(404);
      const teams = await request(app)
        .get(`${base()}/campaigns/${camper.id}/teams`)
        .set(auth("angel"))
        .expect(200);
      expect(teams.body.map((team) => team.id)).toEqual([blue]);
    });

    it("URLs manipuladas não atravessam eventos, departamentos ou organizações", async () => {
      await request(app).get(ficha(hidden)).set(auth("department")).expect(404);
      await request(app)
        .get(ficha(outsideEvent))
        .set(auth("general"))
        .expect(404);
      await request(app)
        .get(`/api/v1/organizations/${otherOrg}/registrations/${visible}`)
        .set(auth("general"))
        .expect(403);
      await list("ordinary").expect(403);
      const events = await request(app)
        .get(`${base()}/events`)
        .set(auth("general"))
        .expect(200);
      expect(events.body.map((event) => event.id)).toEqual([eventId]);
    });

    it("coordenadores de ramo não decidem, corrigem, alocam, gerem equipes ou obtêm links pessoais", async () => {
      await request(app)
        .patch(`${ficha(visible)}/status`)
        .set(auth("department"))
        .send({ status: "APPROVED", reason: "Teste de acesso" })
        .expect(403);
      await request(app)
        .patch(`${ficha(visible)}/corrections`)
        .set(auth("department"))
        .send({})
        .expect(403);
      await request(app)
        .put(`${ficha(visible)}/team`)
        .set(auth("department"))
        .send({ teamId: kitchen })
        .expect(403);
      await request(app)
        .post(`${base()}/campaigns/${volunteer.id}/teams`)
        .set(auth("department"))
        .send({ name: "NOVA", capacity: 5 })
        .expect(403);
      await request(app)
        .get(`${ficha(visible)}/decision-notice`)
        .set(auth("department"))
        .expect(403);
      await request(app)
        .get(`${ficha(visible)}/guardian`)
        .set(auth("department"))
        .expect(403);
    });

    it("emite fotos somente das fichas autorizadas", async () => {
      await request(app)
        .get(`${ficha(visible)}/photo`)
        .set(auth("department"))
        .expect(200);
      expect(signedUrl).toHaveBeenCalledTimes(1);
      await request(app)
        .get(`${ficha(visible)}/photo`)
        .set(auth("angel"))
        .expect(404);
      expect(signedUrl).toHaveBeenCalledTimes(1);
    });

    it("coordenação geral decide e gerencia vagas do evento, sem alterar configuração ou modelos", async () => {
      await request(app)
        .patch(`${ficha(visible)}/status`)
        .set(auth("general"))
        .send({
          status: "APPROVED",
          reason: "Decisão explícita da coordenação",
        })
        .expect(200);
      expect(email).not.toHaveBeenCalled();
      await request(app)
        .post(`${base()}/campaigns/${camper.id}/teams`)
        .set(auth("general"))
        .send({ name: "NOVA CG", capacity: 5 })
        .expect(201);
      await request(app)
        .get(`${ficha(visible)}/decision-notice`)
        .set(auth("general"))
        .expect(200);
      await request(app)
        .patch(`${base()}/events/${eventId}/status`)
        .set(auth("general"))
        .send({ status: "COMPLETED" })
        .expect(403);
      await request(app)
        .get(`${base()}/events/${eventId}/accept-message`)
        .set(auth("general"))
        .expect(403);
      await request(app)
        .post(`${ficha(visible)}/link`)
        .set(auth("general"))
        .send({})
        .expect(403);
    });

    it("saúde exige atribuição própria; organizador e administrador mantêm acesso completo", async () => {
      for (const name of ["general", "department", "angel"])
        await request(app)
          .get(`${ficha(visible)}/health`)
          .set(auth(name))
          .expect(403);
      for (const name of ["health", "organizer", "admin"]) {
        const result = await request(app)
          .get(`${ficha(visible)}/health`)
          .set(auth(name))
          .expect(200);
        expect(result.body.allergy).toBe("informação protegida");
      }
      await request(app)
        .get(`${ficha(outsideEvent)}/health`)
        .set(auth("health"))
        .expect(404);
    });

    it("resumos não revelam a ocupação de ramos diferentes", async () => {
      const result = await request(app)
        .get(`${base()}/events/${eventId}/registration-summary`)
        .set(auth("department"))
        .expect(200);
      expect(result.body.totals.total).toBe(23);
      expect(result.body.departments.map((team) => team.id)).toEqual([kitchen]);
    });

    it("revalida a revogação dentro da transação, inclusive com contexto já resolvido", async () => {
      const saved = await resolveOrganizationAuthorization(
        db,
        users.general.id,
        organizationId,
        { enabled: true },
      );
      const current = await db.eventAccessGrant.findFirstOrThrow({
        where: { accountId: users.general.id, eventId },
      });
      await db.eventAccessGrant.update({
        where: { id: current.id },
        data: { status: "REVOKED", revokedAt: new Date() },
      });
      await expect(
        new RegistrationsService(new RegistrationsRepository(db)).transition(
          organizationId,
          hidden,
          users.general.id,
          { status: "REVIEW", reason: "Contexto desatualizado" },
          saved,
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(
        (await db.registration.findUniqueOrThrow({ where: { id: hidden } }))
          .status,
      ).toBe("RECEIVED");
      await list("general").expect(403);
    });

    it("troca de departamento invalida o cargo anterior na próxima consulta", async () => {
      await db.registration.update({
        where: { id: ownDepartment },
        data: { teamId: angels },
      });
      expect(
        (
          await db.eventAccessGrant.findUniqueOrThrow({
            where: { id: departmentGrant },
          })
        ).status,
      ).toBe("SUSPENDED");
      await list("department").expect(403);
    });
  },
);
