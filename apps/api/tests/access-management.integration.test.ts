import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import express from "express";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { authentication } from "../src/core/auth.js";
import { errorHandler } from "../src/core/errors.js";
import { accessManagementRoutes } from "../src/modules/access-management/access-management.routes.js";
import { AccessManagementService } from "../src/modules/access-management/access-management.service.js";
import { camperTemplate } from "../src/modules/events/camper-template.js";
import { RegistrationsService } from "../src/modules/registrations/registrations.service.js";
import { RegistrationsRepository } from "../src/modules/registrations/registrations.repository.js";
import { CampaignTeamsService } from "../src/modules/registrations/campaign-teams.service.js";
import { EventSetupsService } from "../src/modules/events/event-setups.service.js";
import { EventSetupsRepository } from "../src/modules/events/event-setups.repository.js";

const url = process.env.TEST_ACCESS_MANAGEMENT_DATABASE_URL;
(url ? describe : describe.skip)(
  "Gestão de acessos: banco descartável e isolamento",
  () => {
    if (
      url &&
      (!["localhost", "127.0.0.1"].includes(new URL(url).hostname) ||
        new URL(url).pathname !== "/fac_scoped_access_tests")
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
        "admin",
        "organizer",
        "general",
        "angel",
        "department",
        "camper",
        "future",
        "other",
      ].map((key) => [
        key,
        { id: randomUUID(), email: `${key}-${randomUUID()}@access.test` },
      ]),
    );
    const app = express();
    app.use(express.json());
    const auth = authentication(db, async (token) => users[token] ?? null);
    app.use(
      "/api/v1",
      accessManagementRoutes(db, auth, (_req, _res, next) => next(), {
        enabled: true,
        verifyAccount: async () => true,
      }),
    );
    app.use(errorHandler);
    const as = (key = "organizer") => ({ Authorization: `Bearer ${key}` });
    let org: string,
      otherOrg: string,
      event: string,
      otherEvent: string,
      volunteerCampaign: string,
      camperCampaign: string,
      form: string,
      angels: string,
      guardians: string,
      kitchen: string,
      blue: string;
    let generalRegistration: string,
      angelRegistration: string,
      departmentRegistration: string,
      pendingRegistration: string,
      camperRegistration: string;
    const grants = (eventId = event, organizationId = org) =>
      `/api/v1/organizations/${organizationId}/events/${eventId}/access-grants`;
    const query = () => `?organizationId=${org}&eventId=${event}`;
    const coordination = (registrationId = departmentRegistration) =>
      `/api/v1/organizations/${org}/registrations/${registrationId}/department-coordination`;
    async function registration(
      name: string,
      accountId: string | null,
      teamId: string | null,
      kind: "VOLUNTEER" | "CAMPER" = "VOLUNTEER",
    ) {
      const person = await db.person.create({
        data: {
          organizationId: org,
          name,
          birthDate: new Date("1990-01-01"),
          phone: "44999999999",
        },
      });
      const campaignId =
        kind === "VOLUNTEER" ? volunteerCampaign : camperCampaign;
      const version =
        kind === "VOLUNTEER"
          ? form
          : (await db.formVersion.findFirstOrThrow({ where: { campaignId } }))
              .id;
      return (
        await db.registration.create({
          data: {
            protocol: `ACCESS-${randomUUID()}`,
            personId: person.id,
            campaignId,
            formVersionId: version,
            accountId,
            teamId: kind === "VOLUNTEER" ? teamId : null,
            camperTeamId: kind === "CAMPER" ? blue : null,
            origin: "IMPORT",
            importData: {
              pending: ["Adicionar foto"],
              original: { privateSentinel: "NAO_EXPOR_RESPOSTAS_TOKEN_SAUDE" },
            },
            snapshot: { privateSentinel: "NAO_EXPOR_RESPOSTAS_TOKEN_SAUDE" },
            status: "RECEIVED",
          },
        })
      ).id;
    }
    async function createGeneral() {
      return (
        await request(app)
          .post(grants())
          .set(as())
          .send({
            role: "GENERAL_COORDINATOR",
            sourceRegistrationId: generalRegistration,
            status: "ACTIVE",
          })
          .expect(201)
      ).body;
    }
    beforeEach(async () => {
      for (const [key, user] of Object.entries(users)) {
        user.id = randomUUID();
        user.email = `${key}-${randomUUID()}@access.test`;
        await db.account.create({
          data: { ...user, platformAdmin: key === "admin" },
        });
      }
      org = (
        await db.organization.create({
          data: {
            name: `Acessos ${randomUUID()}`,
            city: "Loanda",
            state: "PR",
            contact: "Teste",
          },
        })
      ).id;
      otherOrg = (
        await db.organization.create({
          data: {
            name: `Outra organização ${randomUUID()}`,
            city: "Loanda",
            state: "PR",
            contact: "Teste",
          },
        })
      ).id;
      await db.membership.createMany({
        data: [
          {
            organizationId: org,
            accountId: users.organizer.id,
            role: "ORGANIZER",
          },
          {
            organizationId: otherOrg,
            accountId: users.other.id,
            role: "ORGANIZER",
          },
        ],
      });
      const type = await db.eventType.create({
        data: { organizationId: org, name: "FAC Acessos" },
      });
      const data = {
        organizationId: org,
        typeId: type.id,
        name: "Evento Acessos",
        description: "Dados fictícios",
        location: "Chácara",
        city: "Loanda",
        startsAt: new Date("2027-01-01"),
        endsAt: new Date("2027-01-03"),
        status: "PUBLISHED" as const,
      };
      event = (await db.event.create({ data })).id;
      otherEvent = (
        await db.event.create({ data: { ...data, name: "Outro evento" } })
      ).id;
      for (const kind of ["VOLUNTEER", "CAMPER"] as const) {
        const campaign = await db.campaign.create({
          data: {
            eventId: event,
            kind,
            opensAt: new Date("2026-01-01"),
            closesAt: new Date("2027-01-01"),
            capacity: 40,
            paused: kind === "CAMPER",
          },
        });
        const version = await db.formVersion.create({
          data: {
            campaignId: campaign.id,
            version: 1,
            publishedAt: new Date(),
            config: camperTemplate("FAC"),
          },
        });
        if (kind === "VOLUNTEER") {
          volunteerCampaign = campaign.id;
          form = version.id;
        } else camperCampaign = campaign.id;
      }
      angels = (
        await db.team.create({
          data: { eventId: event, name: "ANJOS", capacity: 10 },
        })
      ).id;
      guardians = (
        await db.team.create({
          data: { eventId: event, name: "ANJOS GUARDIÕES", capacity: 10 },
        })
      ).id;
      kitchen = (
        await db.team.create({
          data: { eventId: event, name: "COZINHA", capacity: 10 },
        })
      ).id;
      blue = (
        await db.camperTeam.create({
          data: { campaignId: camperCampaign, name: "AZUL", capacity: 10 },
        })
      ).id;
      await db.eventAccessSettings.create({
        data: {
          eventId: event,
          angelsDepartmentId: angels,
          updatedBy: users.organizer.id,
        },
      });
      generalRegistration = await registration(
        "Coordenação Geral",
        users.general.id,
        null,
      );
      angelRegistration = await registration(
        "Anjo Coordenador",
        users.angel.id,
        angels,
      );
      departmentRegistration = await registration(
        "Servo Cozinha",
        users.department.id,
        kitchen,
      );
      pendingRegistration = await registration(
        "Servo sem conta",
        null,
        kitchen,
      );
      camperRegistration = await registration(
        "Campista",
        users.camper.id,
        null,
        "CAMPER",
      );
    });
    afterAll(async () => {
      await db.$disconnect();
    });
    it("filtra árvore antes da paginação e não inclui respostas ou credenciais", async () => {
      const result = await request(app)
        .get(`/api/v1/access-management${query()}&pageSize=2`)
        .set(as())
        .expect(200);
      expect(result.body.participants).toHaveLength(2);
      expect(result.body.pagination.total).toBe(5);
      expect(
        result.body.organizations.map((value: { id: string }) => value.id),
      ).toEqual([org]);
      expect(JSON.stringify(result.body)).not.toContain(
        "NAO_EXPOR_RESPOSTAS_TOKEN_SAUDE",
      );
      await request(app)
        .get(`/api/v1/access-management?organizationId=${otherOrg}`)
        .set(as())
        .expect(404);
      await request(app)
        .get(`/api/v1/access-management${query()}`)
        .set(as("other"))
        .expect(404);
    });

    it("omite inscrições por opção e preserva vínculos ativos, pendentes e revogados", async () => {
      const general = await createGeneral();
      const pending = (
        await request(app)
          .post(grants())
          .set(as())
          .send({
            role: "DEPARTMENT_COORDINATOR",
            sourceRegistrationId: pendingRegistration,
            departmentId: kitchen,
            status: "PENDING_ACCOUNT",
          })
          .expect(201)
      ).body;
      const team = (
        await request(app)
          .post(grants())
          .set(as())
          .send({
            role: "TEAM_COORDINATOR",
            sourceRegistrationId: angelRegistration,
            camperTeamId: blue,
            status: "ACTIVE",
          })
          .expect(201)
      ).body;
      await request(app)
        .delete(`${grants()}/${team.id}`)
        .set(as())
        .send({ revision: team.revision })
        .expect(200);

      const path = `/api/v1/access-management${query()}`;
      const compact = (
        await request(app)
          .get(`${path}&includeRegistrations=false&q=Campista&pageSize=2`)
          .set(as("admin"))
          .expect(200)
      ).body;
      expect(compact.participants).toEqual([]);
      expect(compact.pagination).toEqual({ total: 0, page: 1, pageSize: 2 });
      expect(compact.grants).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: general.id,
            status: "ACTIVE",
            name: "Coordenação Geral",
          }),
          expect.objectContaining({
            id: pending.id,
            status: "PENDING_ACCOUNT",
            name: "Servo sem conta",
          }),
          expect.objectContaining({
            id: team.id,
            status: "REVOKED",
            name: "Anjo Coordenador",
          }),
        ]),
      );
      expect(compact.members).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ accountId: users.organizer.id }),
        ]),
      );
      expect(compact.administrators).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: users.admin.id }),
        ]),
      );

      const full = (
        await request(app)
          .get(`${path}&includeRegistrations=true&q=Campista&pageSize=2`)
          .set(as("general"))
          .expect(200)
      ).body;
      expect(full.participants).toMatchObject([
        { id: camperRegistration, kind: "CAMPER" },
      ]);
      expect(full.pagination).toEqual({ total: 1, page: 1, pageSize: 2 });
      expect(full.events.map(({ id }: { id: string }) => id)).toEqual([event]);
      const legacy = (
        await request(app)
          .get(`${path}&q=Campista&pageSize=2`)
          .set(as("general"))
          .expect(200)
      ).body;
      expect(full).toEqual(legacy);
      const paged = (
        await request(app)
          .get(`${path}&includeRegistrations=true&page=2&pageSize=2`)
          .set(as("general"))
          .expect(200)
      ).body;
      expect(paged.participants).toHaveLength(2);
      expect(paged.pagination).toEqual({ total: 5, page: 2, pageSize: 2 });

      await request(app)
        .get(`${path}&includeRegistrations=invalid`)
        .set(as())
        .expect(422);
      await request(app)
        .get(`${path}&includeRegistrations=true`)
        .set(as("other"))
        .expect(404);
    });
    it("resolve o nome curto somente entre os eventos autorizados e aplica o mesmo escopo nas fichas de acesso", async () => {
      const slug = `fac-${randomUUID()}`;
      const otherSlug = `fac-${randomUUID()}`;
      await db.event.update({ where: { id: event }, data: { slug } });
      await db.event.update({
        where: { id: otherEvent },
        data: { slug: otherSlug },
      });
      await createGeneral();
      const legacy = query();
      const short = `?organizationId=${org}&eventReference=${slug}`;
      const base = "/api/v1/access-management";
      const previous = await request(app)
        .get(`${base}${legacy}&pageSize=2`)
        .set(as("general"))
        .expect(200);
      const current = await request(app)
        .get(`${base}${short}&pageSize=2`)
        .set(as("general"))
        .expect(200);
      expect(current.body).toEqual(previous.body);
      expect(current.body.events[0]).toMatchObject({ id: event, slug });
      const subject = `${base}/subjects/REGISTRATION/${pendingRegistration}`;
      const byId = await request(app)
        .get(subject + legacy)
        .set(as())
        .expect(200);
      const bySlug = await request(app)
        .get(subject + short)
        .set(as())
        .expect(200);
      expect(bySlug.body).toEqual(byId.body);
      const forbidden = `?organizationId=${org}&eventReference=${otherSlug}`;
      await request(app)
        .get(base + forbidden)
        .set(as("general"))
        .expect(404);
      await request(app)
        .get(subject + forbidden)
        .set(as("general"))
        .expect(404);
      await request(app)
        .get(base + short)
        .set(as("other"))
        .expect(404);
    });
    it("Coordenação Geral gerencia somente subordinados no próprio evento", async () => {
      await createGeneral();
      const result = await request(app)
        .get(`/api/v1/access-management${query()}`)
        .set(as("general"))
        .expect(200);
      expect(
        result.body.events.map((value: { id: string }) => value.id),
      ).toEqual([event]);
      expect(result.body.members).toEqual([]);
      expect(result.body.administrators).toEqual([]);
      await request(app)
        .get(
          `/api/v1/access-management?organizationId=${org}&eventId=${otherEvent}`,
        )
        .set(as("general"))
        .expect(404);
      await request(app)
        .post(grants())
        .set(as("general"))
        .send({
          role: "GENERAL_COORDINATOR",
          sourceRegistrationId: generalRegistration,
          status: "ACTIVE",
        })
        .expect(403);
      await request(app)
        .post(grants(otherEvent))
        .set(as("general"))
        .send({
          role: "GENERAL_COORDINATOR",
          accountId: users.general.id,
          status: "ACTIVE",
        })
        .expect(403);
      await request(app)
        .put(`/api/v1/organizations/${org}/events/${event}/access-settings`)
        .set(as("general"))
        .send({ angelsDepartmentId: guardians, revision: 0 })
        .expect(403);
      await request(app)
        .patch(`/api/v1/admin/accounts/${users.general.id}/platform-access`)
        .set(as("general"))
        .send({ platformAdmin: true, revision: 0, confirmed: true })
        .expect(403);
      await request(app)
        .post(grants())
        .set(as("general"))
        .send({
          role: "DEPARTMENT_COORDINATOR",
          departmentId: kitchen,
          sourceRegistrationId: departmentRegistration,
          status: "ACTIVE",
        })
        .expect(201);
      await request(app)
        .get(`/api/v1/access-management${query()}`)
        .set(as("department"))
        .expect(403);
    });
    it("reserva sem conta não concede acesso e exige ativação explícita após o vínculo", async () => {
      const pending = (
        await request(app)
          .post(grants())
          .set(as())
          .send({
            role: "DEPARTMENT_COORDINATOR",
            departmentId: kitchen,
            sourceRegistrationId: pendingRegistration,
            status: "PENDING_ACCOUNT",
          })
          .expect(201)
      ).body;
      expect(pending).toMatchObject({
        status: "PENDING_ACCOUNT",
        effective: false,
        accountId: null,
      });
      await request(app)
        .post(`${grants()}/${pending.id}/activate`)
        .set(as())
        .send({ revision: 0 })
        .expect(422);
      await db.registration.update({
        where: { id: pendingRegistration },
        data: { accountId: users.future.id },
      });
      expect(
        (
          await db.eventAccessGrant.findUniqueOrThrow({
            where: { id: pending.id },
          })
        ).status,
      ).toBe("PENDING_ACCOUNT");
      const subject = await request(app)
        .get(
          `/api/v1/access-management/subjects/ACCOUNT/${users.future.id}${query()}`,
        )
        .set(as())
        .expect(200);
      expect(
        subject.body.bindings.some(
          (value: { grantId: string }) => value.grantId === pending.id,
        ),
      ).toBe(true);
      const active = (
        await request(app)
          .post(`${grants()}/${pending.id}/activate`)
          .set(as())
          .send({ revision: 0 })
          .expect(200)
      ).body;
      expect(active).toMatchObject({
        status: "ACTIVE",
        effective: true,
        accountId: users.future.id,
        revision: 1,
      });
      expect(
        (
          await db.registration.findUniqueOrThrow({
            where: { id: pendingRegistration },
          })
        ).status,
      ).toBe("RECEIVED");
    });
    it("equipe exige servo de ANJOS do mesmo evento, mantendo os dois vínculos na mesma conta", async () => {
      await request(app)
        .post(grants())
        .set(as())
        .send({
          role: "TEAM_COORDINATOR",
          camperTeamId: blue,
          sourceRegistrationId: departmentRegistration,
          status: "ACTIVE",
        })
        .expect(422);
      await db.registration.update({
        where: { id: angelRegistration },
        data: { teamId: guardians },
      });
      await request(app)
        .post(grants())
        .set(as())
        .send({
          role: "TEAM_COORDINATOR",
          camperTeamId: blue,
          sourceRegistrationId: angelRegistration,
          status: "ACTIVE",
        })
        .expect(422);
      await db.registration.update({
        where: { id: angelRegistration },
        data: { teamId: angels },
      });
      const value = (
        await request(app)
          .post(grants())
          .set(as())
          .send({
            role: "TEAM_COORDINATOR",
            camperTeamId: blue,
            sourceRegistrationId: angelRegistration,
            status: "ACTIVE",
          })
          .expect(201)
      ).body;
      const subject = await request(app)
        .get(
          `/api/v1/access-management/subjects/ACCOUNT/${users.angel.id}${query()}`,
        )
        .set(as())
        .expect(200);
      expect(
        subject.body.bindings.some(
          (value: { kind: string; role: string }) =>
            value.kind === "PARTICIPATION" && value.role === "VOLUNTEER",
        ),
      ).toBe(true);
      expect(
        subject.body.bindings.some(
          (item: { grantId: string }) => item.grantId === value.id,
        ),
      ).toBe(true);
      expect(
        subject.body.permissions.find(
          (item: { label: string }) => item.label === "Consultar saúde",
        ).allowed,
      ).toBe(false);
      expect(await db.account.count({ where: { id: users.angel.id } })).toBe(1);
      await request(app)
        .get(`/api/v1/access-management${query()}`)
        .set(as("angel"))
        .expect(403);
    });
    it("mudança da origem suspende sem reativação automática e registra antes/depois verdadeiros", async () => {
      const value = (
        await request(app)
          .post(grants())
          .set(as())
          .send({
            role: "TEAM_COORDINATOR",
            camperTeamId: blue,
            sourceRegistrationId: angelRegistration,
            status: "ACTIVE",
          })
          .expect(201)
      ).body;
      await db.registration.update({
        where: { id: angelRegistration },
        data: { teamId: kitchen },
      });
      const suspended = await db.eventAccessGrant.findUniqueOrThrow({
        where: { id: value.id },
      });
      expect(suspended).toMatchObject({ status: "SUSPENDED", revision: 1 });
      const audit = await db.accessAudit.findFirstOrThrow({
        where: { grantId: value.id, origin: "SYSTEM" },
      });
      expect(audit.before).toEqual({ status: "ACTIVE", revision: 0 });
      expect(audit.after).toEqual({ status: "SUSPENDED", revision: 1 });
      await db.registration.update({
        where: { id: angelRegistration },
        data: { teamId: angels },
      });
      expect(
        (
          await db.eventAccessGrant.findUniqueOrThrow({
            where: { id: value.id },
          })
        ).status,
      ).toBe("SUSPENDED");
      await request(app)
        .post(`${grants()}/${value.id}/activate`)
        .set(as())
        .send({ revision: 1 })
        .expect(200);
      await db.registration.update({
        where: { id: angelRegistration },
        data: { status: "CANCELLED" },
      });
      expect(
        (
          await db.eventAccessGrant.findUniqueOrThrow({
            where: { id: value.id },
          })
        ).status,
      ).toBe("SUSPENDED");
    });
    it("duas alterações da mesma revisão não sobrescrevem uma à outra", async () => {
      const value = (
        await request(app)
          .post(grants())
          .set(as())
          .send({
            role: "DEPARTMENT_COORDINATOR",
            departmentId: angels,
            sourceRegistrationId: angelRegistration,
            status: "ACTIVE",
          })
          .expect(201)
      ).body;
      const results = await Promise.all([
        request(app)
          .patch(`${grants()}/${value.id}`)
          .set(as())
          .send({ revision: 0, role: "GENERAL_COORDINATOR" }),
        request(app)
          .patch(`${grants()}/${value.id}`)
          .set(as())
          .send({ revision: 0, role: "TEAM_COORDINATOR", camperTeamId: blue }),
      ]);
      expect(results.map((value) => value.status).sort()).toEqual([200, 409]);
      expect(
        (
          await db.eventAccessGrant.findUniqueOrThrow({
            where: { id: value.id },
          })
        ).revision,
      ).toBe(1);
    });
    it("mudar ANJOS suspende somente coordenações de equipe, com revisão anterior preservada", async () => {
      const teamGrant = (
        await request(app)
          .post(grants())
          .set(as())
          .send({
            role: "TEAM_COORDINATOR",
            camperTeamId: blue,
            sourceRegistrationId: angelRegistration,
          })
          .expect(201)
      ).body;
      const general = await createGeneral();
      await request(app)
        .put(`/api/v1/organizations/${org}/events/${event}/access-settings`)
        .set(as())
        .send({ angelsDepartmentId: guardians, revision: 0 })
        .expect(200);
      expect(
        await db.eventAccessGrant.findUniqueOrThrow({
          where: { id: teamGrant.id },
        }),
      ).toMatchObject({ status: "SUSPENDED", revision: 1 });
      expect(
        await db.eventAccessGrant.findUniqueOrThrow({
          where: { id: general.id },
        }),
      ).toMatchObject({ status: "ACTIVE", revision: 0 });
      const audit = await db.accessAudit.findFirstOrThrow({
        where: { grantId: teamGrant.id, origin: "SYSTEM" },
      });
      expect(audit.before).toEqual({ status: "ACTIVE", revision: 0 });
      expect(audit.after).toEqual({ status: "SUSPENDED", revision: 1 });
    });
    it("troca de conta da origem suspende e preserva o vínculo histórico sem abortar a correção", async () => {
      const grant = await createGeneral();
      await db.registration.update({
        where: { id: generalRegistration },
        data: { accountId: users.future.id },
      });
      expect(
        await db.eventAccessGrant.findUniqueOrThrow({
          where: { id: grant.id },
        }),
      ).toMatchObject({
        status: "SUSPENDED",
        accountId: users.general.id,
        sourceRegistrationId: generalRegistration,
        revision: 1,
      });
      expect(
        await db.registration.findUniqueOrThrow({
          where: { id: generalRegistration },
        }),
      ).toMatchObject({ accountId: users.future.id });
      await request(app)
        .post(`${grants()}/${grant.id}/activate`)
        .set(as())
        .send({ revision: 1 })
        .expect(422);
    });
    it("configuração de ANJOS detecta revisão concorrente sem sobrescrever a escolha salva", async () => {
      const endpoint = `/api/v1/organizations/${org}/events/${event}/access-settings`;
      const first = await request(app)
        .put(endpoint)
        .set(as())
        .send({ angelsDepartmentId: guardians, revision: 0 })
        .expect(200);
      expect(first.body).toMatchObject({
        angelsDepartmentId: guardians,
        revision: 1,
      });
      const stale = await request(app)
        .put(endpoint)
        .set(as())
        .send({ angelsDepartmentId: kitchen, revision: 0 })
        .expect(409);
      expect(stale.body.error.code).toBe("ACCESS_REVISION_CONFLICT");
      expect(
        await db.eventAccessSettings.findUniqueOrThrow({
          where: { eventId: event },
        }),
      ).toMatchObject({ angelsDepartmentId: guardians, revision: 1 });
      expect(
        await db.accessAudit.count({
          where: { eventId: event, action: "ANGELS_DEPARTMENT_CONFIGURED" },
        }),
      ).toBe(1);
      const context = await request(app)
        .get(`/api/v1/access-management${query()}`)
        .set(as())
        .expect(200);
      expect(
        context.body.events.find((value: { id: string }) => value.id === event),
      ).toMatchObject({
        angelsDepartmentId: guardians,
        accessSettingsRevision: 1,
      });
    });
    it("desativar membro suspende concessões atuais sem alterar as inscrições", async () => {
      const member = await db.membership.create({
        data: {
          organizationId: org,
          accountId: users.general.id,
          role: "SECRETARY",
        },
      });
      const grant = await createGeneral();
      await db.membership.update({
        where: { id: member.id },
        data: { active: false },
      });
      expect(
        await db.eventAccessGrant.findUniqueOrThrow({
          where: { id: grant.id },
        }),
      ).toMatchObject({ status: "SUSPENDED", revision: 1 });
      const audit = await db.accessAudit.findFirstOrThrow({
        where: { grantId: grant.id, action: "GRANT_MEMBERSHIP_SUSPENDED" },
      });
      expect(audit.before).toEqual({ status: "ACTIVE", revision: 0 });
      expect(audit.after).toEqual({ status: "SUSPENDED", revision: 1 });
      expect(
        await db.registration.findUniqueOrThrow({
          where: { id: generalRegistration },
        }),
      ).toMatchObject({ status: "RECEIVED", accountId: users.general.id });
      const pending = (
        await request(app)
          .post(grants())
          .set(as())
          .send({
            role: "DEPARTMENT_COORDINATOR",
            departmentId: kitchen,
            sourceRegistrationId: pendingRegistration,
            status: "PENDING_ACCOUNT",
          })
          .expect(201)
      ).body;
      await db.registration.update({
        where: { id: pendingRegistration },
        data: { accountId: users.future.id },
      });
      const pendingMember = await db.membership.create({
        data: {
          organizationId: org,
          accountId: users.future.id,
          role: "SECRETARY",
        },
      });
      await db.membership.update({
        where: { id: pendingMember.id },
        data: { active: false },
      });
      expect(
        await db.eventAccessGrant.findUniqueOrThrow({
          where: { id: pending.id },
        }),
      ).toMatchObject({ status: "SUSPENDED", revision: 1, accountId: null });
      const pendingAudit = await db.accessAudit.findFirstOrThrow({
        where: { grantId: pending.id, action: "GRANT_MEMBERSHIP_SUSPENDED" },
      });
      expect(pendingAudit.before).toEqual({
        status: "PENDING_ACCOUNT",
        revision: 0,
      });
      expect(pendingAudit.after).toEqual({ status: "SUSPENDED", revision: 1 });
    });
    it("detalhes preservam decisões da Secretaria e saúde explícita sem conceder alocação", async () => {
      await db.membership.create({
        data: {
          organizationId: org,
          accountId: users.department.id,
          role: "SECRETARY",
          healthEventIds: [event],
        },
      });
      const result = await request(app)
        .get(
          `/api/v1/access-management/subjects/ACCOUNT/${users.department.id}${query()}`,
        )
        .set(as())
        .expect(200);
      const allowed = (label: string) =>
        result.body.permissions.find(
          (permission: { label: string }) => permission.label === label,
        )?.allowed;
      expect(allowed("Decidir candidaturas")).toBe(true);
      expect(allowed("Consultar saúde")).toBe(true);
      expect(allowed("Alocar participantes e gerir equipes e vagas")).toBe(
        false,
      );
      expect(allowed("Gerenciar acessos")).toBe(false);
      expect(JSON.stringify(result.body)).not.toContain(
        "NAO_EXPOR_RESPOSTAS_TOKEN_SAUDE",
      );
    });
    it("integridade do banco também bloqueia escopo cruzado e origem incompatível", async () => {
      const base = {
        organizationId: org,
        eventId: event,
        accountId: users.department.id,
        sourceRegistrationId: departmentRegistration,
        role: "DEPARTMENT_COORDINATOR",
        status: "ACTIVE",
        departmentId: kitchen,
        subjectKey: `account:${users.department.id}`,
        scopeKey: `DEPARTMENT:${kitchen}`,
        createdBy: users.organizer.id,
        updatedBy: users.organizer.id,
      };
      await expect(
        db.eventAccessGrant.create({
          data: { ...base, organizationId: otherOrg },
        }),
      ).rejects.toThrow();
      await expect(
        db.eventAccessGrant.create({
          data: {
            ...base,
            departmentId: angels,
            scopeKey: `DEPARTMENT:${angels}`,
          },
        }),
      ).rejects.toThrow();
      expect(
        await db.eventAccessGrant.count({ where: { eventId: event } }),
      ).toBe(0);
    });
    it("exclusão informa conflito para ANJOS vazio ou equipe com coordenação histórica", async () => {
      const emptyTeam = await db.camperTeam.create({
        data: {
          campaignId: camperCampaign,
          name: "SEM CAMPISTAS",
          capacity: 10,
        },
      });
      const historical = (
        await request(app)
          .post(grants())
          .set(as())
          .send({
            role: "TEAM_COORDINATOR",
            camperTeamId: emptyTeam.id,
            sourceRegistrationId: angelRegistration,
          })
          .expect(201)
      ).body;
      await request(app)
        .delete(`${grants()}/${historical.id}`)
        .set(as())
        .send({ revision: 0 })
        .expect(200);
      await expect(
        new CampaignTeamsService(db).remove(
          org,
          camperCampaign,
          emptyTeam.id,
          users.organizer.id,
        ),
      ).rejects.toMatchObject({
        status: 409,
        code: "CAMPER_TEAM_ACCESS_IN_USE",
      });
      expect(
        await db.camperTeam.findUnique({ where: { id: emptyTeam.id } }),
      ).not.toBeNull();
      const emptyDepartment = await db.team.create({
        data: { eventId: event, name: "ANJOS SEM INSCRIÇÕES", capacity: 10 },
      });
      await request(app)
        .put(`/api/v1/organizations/${org}/events/${event}/access-settings`)
        .set(as())
        .send({ angelsDepartmentId: emptyDepartment.id, revision: 0 })
        .expect(200);
      const registrations = new RegistrationsService(
        new RegistrationsRepository(db),
      );
      await expect(
        registrations.deleteDepartment(
          org,
          event,
          emptyDepartment.id,
          users.organizer.id,
        ),
      ).rejects.toMatchObject({
        status: 409,
        code: "DEPARTMENT_ACCESS_IN_USE",
      });
      expect(
        await db.team.findUnique({ where: { id: emptyDepartment.id } }),
      ).not.toBeNull();
      const unused = await db.team.create({
        data: { eventId: event, name: "SEM VÍNCULO DE ACESSO", capacity: 5 },
      });
      expect(
        await registrations.deleteDepartment(
          org,
          event,
          unused.id,
          users.organizer.id,
        ),
      ).toEqual({ deleted: true });
    });
    it("edição do evento preserva ANJOS referenciado e desfaz as demais mudanças da transação", async () => {
      const current = await db.event.findUniqueOrThrow({
        where: { id: event },
      });
      const draft = await db.event.create({
        data: {
          organizationId: org,
          typeId: current.typeId,
          name: "Evento em preparação",
          description: "Descrição do evento de teste",
          location: "Chácara de teste",
          city: "Loanda",
          startsAt: current.startsAt,
          endsAt: current.endsAt,
          status: "DRAFT",
        },
      });
      const [configured, retained] = await Promise.all([
        db.team.create({
          data: { eventId: draft.id, name: "ANJOS", capacity: 10 },
        }),
        db.team.create({
          data: { eventId: draft.id, name: "APOIO", capacity: 10 },
        }),
      ]);
      await db.eventAccessSettings.create({
        data: { eventId: draft.id, angelsDepartmentId: configured.id },
      });
      const service = new EventSetupsService(new EventSetupsRepository(db), {
        upload: async () => {
          throw new Error("Este teste não envia arquivos.");
        },
        remove: async () => {},
      });
      await expect(
        service.save(
          org,
          users.organizer.id,
          {
            event: {
              typeName: "FAC Acessos",
              name: "Título não deve ser salvo",
              description: draft.description,
              location: draft.location,
              city: draft.city,
              startsAt: "2027-01-01",
              endsAt: "2027-01-03",
            },
            departments: [
              { id: retained.id, name: retained.name, capacity: 10 },
            ],
            campaigns: ["VOLUNTEER", "CAMPER"].map((kind) => ({
              kind,
              opensAt: "2026-12-01T00:00:00Z",
              closesAt: "2026-12-31T00:00:00Z",
              capacity: 20,
            })),
          },
          undefined,
          draft.id,
        ),
      ).rejects.toMatchObject({
        status: 409,
        code: "DEPARTMENT_ACCESS_IN_USE",
      });
      expect(
        await db.event.findUniqueOrThrow({ where: { id: draft.id } }),
      ).toMatchObject({ name: draft.name });
      expect(await db.team.count({ where: { eventId: draft.id } })).toBe(2);
      expect(await db.campaign.count({ where: { eventId: draft.id } })).toBe(0);
    });
    it("revogar é idempotente e revogação do gestor não apaga cargos já concedidos", async () => {
      const general = await createGeneral();
      const subordinate = (
        await request(app)
          .post(grants())
          .set(as("general"))
          .send({
            role: "DEPARTMENT_COORDINATOR",
            departmentId: kitchen,
            sourceRegistrationId: departmentRegistration,
            status: "ACTIVE",
          })
          .expect(201)
      ).body;
      await request(app)
        .delete(`${grants()}/${general.id}`)
        .set(as())
        .send({ revision: 0 })
        .expect(200);
      await request(app)
        .delete(`${grants()}/${general.id}`)
        .set(as())
        .send({ revision: 0 })
        .expect(200);
      await request(app)
        .get(`/api/v1/access-management${query()}`)
        .set(as("general"))
        .expect(403);
      expect(
        (
          await db.eventAccessGrant.findUniqueOrThrow({
            where: { id: subordinate.id },
          })
        ).status,
      ).toBe("ACTIVE");
      expect(
        await db.accessAudit.count({
          where: { grantId: general.id, action: "GRANT_REVOKED" },
        }),
      ).toBe(1);
    });
    describe("opções de coordenação por evento", () => {
      const options = (
        role = "GENERAL_COORDINATOR",
        eventId = event,
        organizationId = org,
      ) =>
        `/api/v1/organizations/${organizationId}/events/${eventId}/coordination-options?role=${role}`;
      it("combina membros e servos ativos, deduplica por conta antes da paginação e minimiza dados", async () => {
        await db.membership.create({
          data: {
            organizationId: org,
            accountId: users.angel.id,
            role: "SECRETARY",
          },
        });
        await db.account.update({
          where: { id: users.organizer.id },
          data: {
            profile: {
              name: "Zelia Membro",
              privateSentinel: "NAO_EXPOR_PERFIL",
            },
          },
        });
        await db.registration.update({
          where: { id: departmentRegistration },
          data: { status: "REJECTED" },
        });
        const result = (
          await request(app)
            .get(`${options()}&pageSize=2`)
            .set(as())
            .expect(200)
        ).body;
        expect(result).toMatchObject({
          ready: true,
          canManage: true,
          canConfigureAngelsDepartment: true,
          angelsDepartmentId: angels,
          accessSettingsRevision: 0,
          candidatesPage: { total: 4, page: 1, pageSize: 2 },
        });
        expect(result.candidatesPage.items).toHaveLength(2);
        const all = (
          await request(app)
            .get(`${options()}&pageSize=100`)
            .set(as())
            .expect(200)
        ).body;
        expect(
          all.candidatesPage.items.filter(
            (value: { accountId: string }) =>
              value.accountId === users.angel.id,
          ),
        ).toHaveLength(1);
        expect(
          all.candidatesPage.items.find(
            (value: { accountId: string }) =>
              value.accountId === users.angel.id,
          ),
        ).toMatchObject({
          kind: "REGISTRATION",
          id: angelRegistration,
          accountLinked: true,
        });
        expect(
          all.candidatesPage.items.find(
            (value: { accountId: string }) =>
              value.accountId === users.organizer.id,
          ),
        ).toMatchObject({
          kind: "ACCOUNT",
          id: users.organizer.id,
          name: "Zelia Membro",
          protocol: null,
          accountLinked: true,
        });
        expect(
          all.candidatesPage.items.some((value: { id: string }) =>
            [camperRegistration, departmentRegistration].includes(value.id),
          ),
        ).toBe(false);
        const second = (
          await request(app)
            .get(`${options()}&pageSize=2&page=2`)
            .set(as())
            .expect(200)
        ).body;
        expect(second.candidatesPage.total).toBe(4);
        expect(
          new Set(
            [
              ...result.candidatesPage.items,
              ...second.candidatesPage.items,
            ].map((value: { id: string }) => value.id),
          ).size,
        ).toBe(4);
        const serialized = JSON.stringify(all);
        expect(serialized).not.toContain("NAO_EXPOR");
        for (const user of Object.values(users))
          expect(serialized).not.toContain(user.email);
        expect(serialized).not.toMatch(
          /token|snapshot|birthDate|phone|importData|health/i,
        );
      });
      it("pesquisa antes da paginação, trata caracteres literalmente e mantém total fora da última página", async () => {
        const joao = await registration("João Antunes", null, angels);
        const nfd = await registration("Joa\u0303o Barros", null, angels);
        const accented = (
          await request(app)
            .get(`${options()}&q=joao&pageSize=1`)
            .set(as())
            .expect(200)
        ).body;
        expect(accented.candidatesPage).toMatchObject({
          total: 2,
          items: [expect.objectContaining({ id: joao })],
        });
        const accentedSecond = (
          await request(app)
            .get(`${options()}&q=JO%C3%83O&pageSize=1&page=2`)
            .set(as())
            .expect(200)
        ).body;
        expect(accentedSecond.candidatesPage).toMatchObject({
          total: 2,
          items: [expect.objectContaining({ id: nfd })],
        });
        const result = (
          await request(app)
            .get(`${options()}&q=sem%20conta&pageSize=1`)
            .set(as())
            .expect(200)
        ).body;
        expect(result.candidatesPage).toMatchObject({
          total: 1,
          page: 1,
          pageSize: 1,
        });
        expect(result.candidatesPage.items).toEqual([
          expect.objectContaining({
            id: pendingRegistration,
            kind: "REGISTRATION",
            accountLinked: false,
            accountId: null,
          }),
        ]);
        const absent = (
          await request(app).get(`${options()}&q=%25`).set(as()).expect(200)
        ).body;
        expect(absent.candidatesPage).toMatchObject({ total: 0, items: [] });
        const beyond = (
          await request(app)
            .get(`${options()}&q=sem%20conta&pageSize=1&page=10`)
            .set(as())
            .expect(200)
        ).body;
        expect(beyond.candidatesPage).toMatchObject({ total: 1, items: [] });
      });
      it("busca para equipe somente ANJOS ativo do mesmo evento, sem confundir guardiões ou outro público", async () => {
        const guardian = await registration("Anjo guardião", null, guardians);
        const cancelled = await registration("Anjo cancelado", null, angels);
        await db.registration.update({
          where: { id: cancelled },
          data: { status: "CANCELLED" },
        });
        const otherCampaign = await db.campaign.create({
          data: {
            eventId: otherEvent,
            kind: "VOLUNTEER",
            opensAt: new Date("2026-01-01"),
            closesAt: new Date("2027-01-01"),
            capacity: 40,
          },
        });
        const foreignForm = await db.formVersion.create({
          data: {
            campaignId: otherCampaign.id,
            version: 1,
            publishedAt: new Date(),
            config: camperTemplate("FAC"),
          },
        });
        const foreignAngels = await db.team.create({
          data: { eventId: otherEvent, name: "ANJOS", capacity: 10 },
        });
        const foreignPerson = await db.person.create({
          data: {
            organizationId: org,
            name: "Anjo outro evento",
            birthDate: new Date("1990-01-01"),
            phone: "44999999999",
          },
        });
        const foreignSource = (
          await db.registration.create({
            data: {
              protocol: `ACCESS-${randomUUID()}`,
              personId: foreignPerson.id,
              campaignId: otherCampaign.id,
              formVersionId: foreignForm.id,
              teamId: foreignAngels.id,
              origin: "IMPORT",
              importData: {
                pending: ["Adicionar foto"],
                original: {
                  privateSentinel: "NAO_EXPOR_RESPOSTAS_TOKEN_SAUDE",
                },
              },
              snapshot: {},
              status: "RECEIVED",
            },
          })
        ).id;
        const response = (
          await request(app)
            .get(`${options("TEAM_COORDINATOR")}&camperTeamId=${blue}`)
            .set(as())
            .expect(200)
        ).body;
        expect(response.candidatesPage).toMatchObject({
          total: 1,
          items: [expect.objectContaining({ id: angelRegistration })],
        });
        expect(JSON.stringify(response.candidatesPage)).not.toContain(guardian);
        expect(JSON.stringify(response.candidatesPage)).not.toContain(
          cancelled,
        );
        expect(JSON.stringify(response.candidatesPage)).not.toContain(
          foreignSource,
        );
      });
      it("carrega todos os vínculos de equipes em lote e restringe ao alvo quando informado", async () => {
        const red = await db.camperTeam.create({
          data: { campaignId: camperCampaign, name: "VERMELHA", capacity: 10 },
        });
        for (const camperTeamId of [blue, red.id])
          await request(app)
            .post(grants())
            .set(as())
            .send({
              role: "TEAM_COORDINATOR",
              sourceRegistrationId: angelRegistration,
              camperTeamId,
            })
            .expect(201);
        await createGeneral();
        const all = (
          await request(app)
            .get(options("TEAM_COORDINATOR"))
            .set(as())
            .expect(200)
        ).body;
        expect(all.grants).toHaveLength(2);
        expect(
          new Set(
            all.grants.map(
              (value: { camperTeamId: string }) => value.camperTeamId,
            ),
          ),
        ).toEqual(new Set([blue, red.id]));
        expect(
          all.grants.every(
            (value: { role: string; email: null }) =>
              value.role === "TEAM_COORDINATOR" && value.email === null,
          ),
        ).toBe(true);
        const selected = (
          await request(app)
            .get(`${options("TEAM_COORDINATOR")}&camperTeamId=${blue}`)
            .set(as())
            .expect(200)
        ).body;
        expect(selected.grants).toHaveLength(1);
        expect(selected.grants[0].camperTeamId).toBe(blue);
        const general = (
          await request(app).get(options()).set(as()).expect(200)
        ).body;
        expect(general.grants).toHaveLength(1);
        expect(general.grants[0]).toMatchObject({
          role: "GENERAL_COORDINATOR",
          email: null,
        });
      });
      it("não infere ANJOS pelo nome e conserva vínculos suspensos quando a configuração muda", async () => {
        const grant = (
          await request(app)
            .post(grants())
            .set(as())
            .send({
              role: "TEAM_COORDINATOR",
              sourceRegistrationId: angelRegistration,
              camperTeamId: blue,
            })
            .expect(201)
        ).body;
        await db.eventAccessSettings.update({
          where: { eventId: event },
          data: { angelsDepartmentId: null },
        });
        const result = (
          await request(app)
            .get(options("TEAM_COORDINATOR"))
            .set(as())
            .expect(200)
        ).body;
        expect(result).toMatchObject({
          angelsDepartmentId: null,
          candidatesPage: { total: 0, items: [] },
        });
        expect(result.grants[0]).toMatchObject({
          id: grant.id,
          status: "SUSPENDED",
          effective: false,
        });
        expect(result.grants[0].ineligibilityReason).toBeTruthy();
        expect(result.departments).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ id: angels, name: "ANJOS" }),
          ]),
        );
      });
      it("coordenação geral consulta gerais sem poder gerir e administra apenas equipes do seu evento", async () => {
        const current = await createGeneral();
        const readonly = (
          await request(app).get(options()).set(as("general")).expect(200)
        ).body;
        expect(readonly).toMatchObject({
          canManage: false,
          canConfigureAngelsDepartment: false,
          candidatesPage: { items: [], total: 0 },
        });
        expect(readonly.grants).toEqual([
          expect.objectContaining({
            id: current.id,
            canEdit: false,
            email: null,
          }),
        ]);
        await request(app)
          .post(grants())
          .set(as("general"))
          .send({
            role: "GENERAL_COORDINATOR",
            sourceRegistrationId: pendingRegistration,
          })
          .expect(403);
        await request(app)
          .delete(`${grants()}/${current.id}`)
          .set(as("general"))
          .send({ revision: current.revision })
          .expect(403);
        const team = (
          await request(app)
            .get(options("TEAM_COORDINATOR"))
            .set(as("general"))
            .expect(200)
        ).body;
        expect(team).toMatchObject({
          canManage: true,
          canConfigureAngelsDepartment: false,
        });
        expect(team.candidatesPage.items).toHaveLength(1);
        await request(app)
          .get(options("TEAM_COORDINATOR", otherEvent))
          .set(as("general"))
          .expect(403);
        await request(app)
          .get(options("TEAM_COORDINATOR", event, otherOrg))
          .set(as("general"))
          .expect(403);
        await request(app)
          .get(options("TEAM_COORDINATOR"))
          .set(as("department"))
          .expect(403);
        await request(app)
          .get(options("TEAM_COORDINATOR"))
          .set(as("camper"))
          .expect(403);
      });
      it("valida alvo e query, bloqueia flags desligadas e rejeita equipe fora do evento", async () => {
        const foreignCampaign = await db.campaign.create({
          data: {
            eventId: otherEvent,
            kind: "CAMPER",
            opensAt: new Date("2026-01-01"),
            closesAt: new Date("2027-01-01"),
            capacity: 40,
          },
        });
        const foreign = await db.camperTeam.create({
          data: { campaignId: foreignCampaign.id, name: "Outra", capacity: 10 },
        });
        await request(app)
          .get(`${options("TEAM_COORDINATOR")}&camperTeamId=${foreign.id}`)
          .set(as())
          .expect(404);
        await request(app)
          .get(`${options("TEAM_COORDINATOR")}&camperTeamId=${kitchen}`)
          .set(as())
          .expect(404);
        await request(app)
          .get(`${options()}&camperTeamId=${blue}`)
          .set(as())
          .expect(422);
        await request(app)
          .get(`${options()}&pageSize=101`)
          .set(as())
          .expect(422);
        await request(app)
          .get(`${options()}&accountId=${users.other.id}`)
          .set(as())
          .expect(422);
        const disabled = express();
        disabled.use(
          accessManagementRoutes(db, auth, (_req, _res, next) => next(), {
            enabled: false,
          }),
        );
        disabled.use(errorHandler);
        await request(disabled)
          .get(
            `/organizations/${org}/events/${event}/coordination-options?role=GENERAL_COORDINATOR`,
          )
          .set(as())
          .expect(503);
      });
      it("reutiliza reserva, ativação e revogação auditadas, sem retirar outros coordenadores ou cargos", async () => {
        const pendingAngel = await registration("Anjo sem conta", null, angels);
        const pending = (
          await request(app)
            .post(grants())
            .set(as())
            .send({
              role: "TEAM_COORDINATOR",
              sourceRegistrationId: pendingAngel,
              camperTeamId: blue,
            })
            .expect(201)
        ).body;
        expect(pending.status).toBe("PENDING_ACCOUNT");
        const beforeLink = (
          await request(app)
            .get(options("TEAM_COORDINATOR"))
            .set(as())
            .expect(200)
        ).body;
        expect(beforeLink.candidatesPage.items).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ id: pendingAngel, accountLinked: false }),
          ]),
        );
        await db.registration.update({
          where: { id: pendingAngel },
          data: { accountId: users.future.id },
        });
        const linked = (
          await request(app)
            .get(options("TEAM_COORDINATOR"))
            .set(as())
            .expect(200)
        ).body.grants.find((value: { id: string }) => value.id === pending.id);
        const active = (
          await request(app)
            .post(`${grants()}/${pending.id}/activate`)
            .set(as())
            .send({ revision: linked.revision })
            .expect(200)
        ).body;
        expect(active).toMatchObject({
          status: "ACTIVE",
          accountId: users.future.id,
        });
        const second = (
          await request(app)
            .post(grants())
            .set(as())
            .send({
              role: "TEAM_COORDINATOR",
              sourceRegistrationId: angelRegistration,
              camperTeamId: blue,
            })
            .expect(201)
        ).body;
        const general = await createGeneral();
        const noVerifier = vi.fn(async () => false);
        const service = new AccessManagementService(db, {
          enabled: true,
          verifyAccount: noVerifier,
        });
        await service.change(
          users.organizer.id,
          org,
          event,
          active.id,
          { revision: active.revision },
          "revoke",
        );
        expect(noVerifier).not.toHaveBeenCalled();
        const result = (
          await request(app)
            .get(options("TEAM_COORDINATOR"))
            .set(as())
            .expect(200)
        ).body;
        expect(
          result.grants.find((value: { id: string }) => value.id === active.id)
            .status,
        ).toBe("REVOKED");
        expect(
          result.grants.find((value: { id: string }) => value.id === second.id)
            .status,
        ).toBe("ACTIVE");
        const revoked = result.grants.find(
          (value: { id: string }) => value.id === active.id,
        );
        await expect(
          service.change(
            users.organizer.id,
            org,
            event,
            revoked.id,
            { revision: revoked.revision },
            "activate",
          ),
        ).rejects.toMatchObject({ code: "ACCESS_ACCOUNT_NOT_VERIFIED" });
        expect(
          (
            await db.eventAccessGrant.findUniqueOrThrow({
              where: { id: revoked.id },
            })
          ).status,
        ).toBe("REVOKED");
        expect(
          (
            await db.eventAccessGrant.findUniqueOrThrow({
              where: { id: general.id },
            })
          ).status,
        ).toBe("ACTIVE");
        const audit = await db.accessAudit.findMany({
          where: { grantId: pending.id },
          orderBy: { createdAt: "asc" },
        });
        expect(audit.map((value) => value.action)).toEqual(
          expect.arrayContaining([
            "GRANT_CREATED",
            "GRANT_ACTIVATED",
            "GRANT_REVOKED",
          ]),
        );
      });
    });
    describe("checkbox de coordenação na inscrição de servo", () => {
      const initial = () => ({
        enabled: true,
        departmentId: kitchen,
        grantId: null,
        revision: null,
      });
      it("concede e revoga pelo departamento atual, auditando sem alterar inscrição ou criar conta", async () => {
        const before = await db.registration.findUniqueOrThrow({
          where: { id: departmentRegistration },
        });
        const accounts = await db.account.count();
        const granted = (
          await request(app)
            .put(coordination())
            .set(as())
            .send(initial())
            .expect(200)
        ).body;
        expect(granted).toMatchObject({
          ready: true,
          canManage: true,
          checked: true,
          status: "ACTIVE",
          departmentId: kitchen,
          revision: 0,
        });
        const stored = await db.eventAccessGrant.findUniqueOrThrow({
          where: { id: granted.grantId },
        });
        expect(stored).toMatchObject({
          accountId: users.department.id,
          sourceRegistrationId: departmentRegistration,
          departmentId: kitchen,
          role: "DEPARTMENT_COORDINATOR",
        });
        const revoked = (
          await request(app)
            .put(coordination())
            .set(as())
            .send({
              ...initial(),
              enabled: false,
              grantId: granted.grantId,
              revision: granted.revision,
            })
            .expect(200)
        ).body;
        expect(revoked).toMatchObject({
          checked: false,
          status: "REVOKED",
          revision: 1,
          grantId: granted.grantId,
        });
        expect(
          await db.accessAudit.count({ where: { grantId: granted.grantId } }),
        ).toBe(2);
        expect(
          await db.registration.findUniqueOrThrow({
            where: { id: departmentRegistration },
          }),
        ).toEqual(before);
        expect(await db.account.count()).toBe(accounts);
      });
      it("reserva sem conta e reutiliza o mesmo vínculo revogado no próximo clique", async () => {
        const reserved = (
          await request(app)
            .put(coordination(pendingRegistration))
            .set(as())
            .send(initial())
            .expect(200)
        ).body;
        expect(reserved).toMatchObject({
          checked: true,
          status: "PENDING_ACCOUNT",
        });
        expect(
          await db.eventAccessGrant.findUniqueOrThrow({
            where: { id: reserved.grantId },
          }),
        ).toMatchObject({ accountId: null });
        const revoked = (
          await request(app)
            .put(coordination(pendingRegistration))
            .set(as())
            .send({
              ...initial(),
              enabled: false,
              grantId: reserved.grantId,
              revision: reserved.revision,
            })
            .expect(200)
        ).body;
        const again = (
          await request(app)
            .put(coordination(pendingRegistration))
            .set(as())
            .send({
              ...initial(),
              grantId: revoked.grantId,
              revision: revoked.revision,
            })
            .expect(200)
        ).body;
        expect(again).toMatchObject({
          grantId: reserved.grantId,
          checked: true,
          status: "PENDING_ACCOUNT",
          revision: 2,
        });
        expect(
          await db.eventAccessGrant.count({
            where: {
              sourceRegistrationId: pendingRegistration,
              role: "DEPARTMENT_COORDINATOR",
            },
          }),
        ).toBe(1);
      });
      it("desmarcar preserva a coordenação geral e de equipe da mesma pessoa", async () => {
        const general = (
          await request(app)
            .post(grants())
            .set(as())
            .send({
              role: "GENERAL_COORDINATOR",
              sourceRegistrationId: angelRegistration,
            })
            .expect(201)
        ).body;
        const team = (
          await request(app)
            .post(grants())
            .set(as())
            .send({
              role: "TEAM_COORDINATOR",
              sourceRegistrationId: angelRegistration,
              camperTeamId: blue,
            })
            .expect(201)
        ).body;
        const payload = { ...initial(), departmentId: angels };
        const department = (
          await request(app)
            .put(coordination(angelRegistration))
            .set(as())
            .send(payload)
            .expect(200)
        ).body;
        await request(app)
          .put(coordination(angelRegistration))
          .set(as())
          .send({
            ...payload,
            enabled: false,
            grantId: department.grantId,
            revision: department.revision,
          })
          .expect(200);
        expect(
          await db.eventAccessGrant.findUniqueOrThrow({
            where: { id: general.id },
          }),
        ).toMatchObject({ status: "ACTIVE", revision: 0 });
        expect(
          await db.eventAccessGrant.findUniqueOrThrow({
            where: { id: team.id },
          }),
        ).toMatchObject({ status: "ACTIVE", revision: 0 });
      });
      it("nega escopo de outra organização, coordenação de outro evento e leitura de departamento", async () => {
        await request(app)
          .put(coordination())
          .set(as("other"))
          .send(initial())
          .expect(403);
        await request(app)
          .post(grants(otherEvent))
          .set(as("admin"))
          .send({ role: "GENERAL_COORDINATOR", accountId: users.general.id })
          .expect(201);
        await request(app)
          .put(coordination())
          .set(as("general"))
          .send(initial())
          .expect(403);
        await request(app)
          .put(coordination())
          .set(as())
          .send(initial())
          .expect(200);
        await request(app)
          .put(coordination(pendingRegistration))
          .set(as("department"))
          .send(initial())
          .expect(403);
      });
      it("coordenação geral pode conceder no seu evento e perde a ação após revogação", async () => {
        const general = await createGeneral();
        await request(app)
          .put(coordination())
          .set(as("general"))
          .send(initial())
          .expect(200);
        await request(app)
          .delete(`${grants()}/${general.id}`)
          .set(as())
          .send({ revision: 0 })
          .expect(200);
        await request(app)
          .put(coordination(pendingRegistration))
          .set(as("general"))
          .send(initial())
          .expect(403);
      });
      it("detecta mudança de departamento, criação concorrente e revisão obsoleta sem duplicar", async () => {
        const first = (
          await request(app)
            .put(coordination())
            .set(as())
            .send(initial())
            .expect(200)
        ).body;
        await request(app)
          .put(coordination())
          .set(as())
          .send(initial())
          .expect(409);
        const current = {
          ...initial(),
          grantId: first.grantId,
          revision: first.revision,
        };
        await request(app)
          .put(coordination())
          .set(as())
          .send(current)
          .expect(200);
        expect(
          await db.accessAudit.count({ where: { grantId: first.grantId } }),
        ).toBe(1);
        await db.registration.update({
          where: { id: departmentRegistration },
          data: { teamId: angels },
        });
        const changed = await request(app)
          .put(coordination())
          .set(as())
          .send(current)
          .expect(409);
        expect(changed.body.error.code).toBe("ACCESS_DEPARTMENT_CHANGED");
        expect(
          await db.eventAccessGrant.findUniqueOrThrow({
            where: { id: first.grantId },
          }),
        ).toMatchObject({ status: "SUSPENDED" });
      });
      it("não concede em campista ou servo recusado e não aceita campos extras", async () => {
        await request(app)
          .put(coordination(camperRegistration))
          .set(as())
          .send(initial())
          .expect(422);
        await db.registration.update({
          where: { id: departmentRegistration },
          data: { status: "REJECTED" },
        });
        await request(app)
          .put(coordination())
          .set(as())
          .send(initial())
          .expect(422);
        await request(app)
          .put(coordination(pendingRegistration))
          .set(as())
          .send({ ...initial(), role: "GENERAL_COORDINATOR" })
          .expect(422);
        expect(
          await db.eventAccessGrant.count({ where: { organizationId: org } }),
        ).toBe(0);
      });
      it("revoga mesmo se o provedor de verificação de conta estiver indisponível", async () => {
        const granted = (
          await request(app)
            .put(coordination())
            .set(as())
            .send(initial())
            .expect(200)
        ).body;
        const verifyAccount = vi.fn(async () => false);
        const service = new AccessManagementService(db, {
          enabled: true,
          verifyAccount,
        });
        const revoked = await service.setDepartmentCoordination(
          users.organizer.id,
          org,
          departmentRegistration,
          {
            ...initial(),
            enabled: false,
            grantId: granted.grantId,
            revision: granted.revision,
          },
        );
        expect(revoked).toMatchObject({ checked: false, status: "REVOKED" });
        expect(verifyAccount).not.toHaveBeenCalled();
        await expect(
          service.setDepartmentCoordination(
            users.organizer.id,
            org,
            departmentRegistration,
            {
              ...initial(),
              grantId: revoked.grantId,
              revision: revoked.revision,
            },
          ),
        ).rejects.toMatchObject({
          status: 422,
          code: "ACCESS_ACCOUNT_NOT_VERIFIED",
        });
        expect(
          await db.eventAccessGrant.findUniqueOrThrow({
            where: { id: granted.grantId },
          }),
        ).toMatchObject({ status: "REVOKED", revision: revoked.revision });
      });
      it("dois gestores marcando o mesmo estado criam um só vínculo e uma só auditoria", async () => {
        const results = await Promise.all([
          request(app).put(coordination()).set(as()).send(initial()),
          request(app).put(coordination()).set(as("admin")).send(initial()),
        ]);
        expect(results.map((value) => value.status).sort()).toEqual([200, 409]);
        expect(
          await db.eventAccessGrant.count({
            where: {
              organizationId: org,
              departmentId: kitchen,
              role: "DEPARTMENT_COORDINATOR",
            },
          }),
        ).toBe(1);
        expect(
          await db.accessAudit.count({
            where: { organizationId: org, action: "GRANT_CREATED" },
          }),
        ).toBe(1);
      });
      it("desmarca reservas e vínculo ativo da mesma conta no departamento sem deixar acesso residual", async () => {
        const reservation = (
          await request(app)
            .put(coordination(pendingRegistration))
            .set(as())
            .send(initial())
            .expect(200)
        ).body;
        await db.registration.update({
          where: { id: pendingRegistration },
          data: { accountId: users.department.id },
        });
        const active = (
          await request(app)
            .post(grants())
            .set(as())
            .send({
              role: "DEPARTMENT_COORDINATOR",
              sourceRegistrationId: departmentRegistration,
              departmentId: kitchen,
              status: "ACTIVE",
            })
            .expect(201)
        ).body;
        await request(app)
          .put(coordination())
          .set(as())
          .send({
            ...initial(),
            enabled: false,
            grantId: active.id,
            revision: active.revision,
          })
          .expect(200);
        expect(
          await db.eventAccessGrant.count({
            where: {
              id: { in: [reservation.grantId, active.id] },
              status: "REVOKED",
            },
          }),
        ).toBe(2);
        expect(
          await db.eventAccessGrant.count({
            where: {
              organizationId: org,
              departmentId: kitchen,
              status: { in: ["ACTIVE", "PENDING_ACCOUNT"] },
            },
          }),
        ).toBe(0);
      });
    });
  },
);
