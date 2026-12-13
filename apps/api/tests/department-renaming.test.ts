import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { resolveOrganizationAuthorization } from "../src/core/access-policy.js";
import { departmentRenameSchema } from "../src/modules/events/departments.validation.js";
import { volunteerTemplate } from "../src/modules/events/volunteer-template.js";
import { RegistrationsRepository } from "../src/modules/registrations/registrations.repository.js";
import { RegistrationsService } from "../src/modules/registrations/registrations.service.js";

describe("Contrato de renomeação de departamentos", () => {
  it("normaliza o novo nome, preserva a referência exata e rejeita campos de outras operações", () => {
    expect(
      departmentRenameSchema.parse({
        name: "  acolhida   e orac\u0327a\u0303o  ",
        expectedName: "  Nome legado  ",
      }),
    ).toEqual({ name: "ACOLHIDA E ORAÇÃO", expectedName: "  Nome legado  " });
    for (const body of [
      { name: "A", expectedName: "ANTERIOR" },
      { name: "NOVO", expectedName: "" },
      { name: "NOVO" },
      { name: "NOVO", expectedName: "ANTERIOR", capacity: 10 },
      { name: "a".repeat(101), expectedName: "ANTERIOR" },
    ])
      expect(() => departmentRenameSchema.parse(body)).toThrow();
  });
});

const url = process.env.TEST_REGISTRATION_CORRECTIONS_DATABASE_URL;
(url ? describe : describe.skip)(
  "Renomeação isolada de departamentos em PostgreSQL descartável",
  () => {
    if (
      url &&
      (new URL(url).pathname !== "/fac_registration_corrections_tests" ||
        !["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname))
    )
      throw new Error(
        "Use somente o banco descartável fac_registration_corrections_tests no computador local.",
      );
    const db = new PrismaClient({
      datasourceUrl:
        url ??
        "postgresql://test@127.0.0.1:1/fac_registration_corrections_tests",
    });
    const users = Object.fromEntries(
      [
        "organizer",
        "admin",
        "secretary",
        "general",
        "department",
        "other",
        "health",
      ].map((role) => [
        role,
        {
          id: randomUUID(),
          email: `${role}-${randomUUID()}@department-renaming.test`,
        },
      ]),
    );
    const dependencies = {
      db,
      eventsEnabled: true,
      rateLimits: false,
      resolveIdentity: async (token: string) => users[token] ?? null,
    };
    const app = createApp({ ...dependencies, scopedAccessEnabled: true });
    const legacyApp = createApp({
      ...dependencies,
      scopedAccessEnabled: false,
    });
    const service = new RegistrationsService(new RegistrationsRepository(db));
    const auth = (who = "organizer") => ({ Authorization: `Bearer ${who}` });
    let org: string,
      otherOrg: string,
      eventId: string,
      typeId: string,
      campaignId: string,
      formId: string,
      angelsId: string,
      sourceId: string,
      camperTeamId: string,
      meetingId: string,
      assignmentAuditId: string;
    const endpoint = (teamId: string, event = eventId, organizationId = org) =>
      `/api/v1/organizations/${organizationId}/events/${event}/teams/${teamId}`;
    async function department(name: string, capacity = 7) {
      return db.team.create({ data: { eventId, name, capacity } });
    }
    async function event(
      status: "DRAFT" | "PUBLISHED" | "COMPLETED" | "CANCELLED" = "PUBLISHED",
      organizationId = org,
      eventType = typeId,
    ) {
      return db.event.create({
        data: {
          organizationId,
          typeId: eventType,
          name: `Evento ${randomUUID()}`,
          description: "Evento fictício de renomeação",
          location: "Local fictício",
          city: "Loanda",
          startsAt: new Date("2027-02-05"),
          endsAt: new Date("2027-02-09"),
          status,
        },
      });
    }
    beforeAll(async () => {
      await db.account.createMany({
        data: Object.entries(users).map(([role, user]) => ({
          ...user,
          platformAdmin: role === "admin",
          profile: { name: role },
        })),
      });
      const organizations = await Promise.all(
        ["Organização de renomeação", "Outra organização de renomeação"].map(
          (name) =>
            db.organization.create({
              data: {
                name,
                city: "Loanda",
                state: "PR",
                contact: "Contato fictício",
              },
            }),
        ),
      );
      [org, otherOrg] = organizations.map((item) => item.id);
      await db.membership.createMany({
        data: [
          {
            organizationId: org,
            accountId: users.organizer.id,
            role: "ORGANIZER",
          },
          {
            organizationId: org,
            accountId: users.secretary.id,
            role: "SECRETARY",
          },
          {
            organizationId: otherOrg,
            accountId: users.other.id,
            role: "ORGANIZER",
          },
          { organizationId: org, accountId: users.health.id, role: "HEALTH" },
        ],
      });
      typeId = (
        await db.eventType.create({
          data: { organizationId: org, name: "FAC" },
        })
      ).id;
      eventId = (await event()).id;
      await db.membership.update({
        where: {
          organizationId_accountId: {
            organizationId: org,
            accountId: users.health.id,
          },
        },
        data: { healthEventIds: [eventId] },
      });
      angelsId = (await department("ANJOS", 10)).id;
      const campaign = await db.campaign.create({
        data: {
          eventId,
          kind: "VOLUNTEER",
          opensAt: new Date("2026-01-01"),
          closesAt: new Date("2027-01-01"),
        },
      });
      campaignId = campaign.id;
      const config = volunteerTemplate("FAC", ["ANJOS"]);
      const form = await db.formVersion.create({
        data: {
          campaignId,
          version: 1,
          publishedAt: new Date(),
          config: JSON.parse(JSON.stringify(config)),
        },
      });
      formId = form.id;
      const draft = await db.draft.create({
        data: {
          campaignId,
          formVersionId: formId,
          tokenHash: randomUUID().replaceAll("-", "").repeat(2),
          expiresAt: new Date("2027-01-01"),
          payload: { name: "Coordenador de ANJOS" },
        },
      });
      const person = await db.person.create({
        data: {
          organizationId: org,
          name: "Coordenador de ANJOS",
          phone: "44999999999",
          birthDate: new Date("2000-01-01"),
        },
      });
      const source = await db.registration.create({
        data: {
          draftId: draft.id,
          campaignId,
          formVersionId: formId,
          personId: person.id,
          accountId: users.department.id,
          protocol: `RENAME-${randomUUID()}`,
          teamId: angelsId,
          status: "APPROVED",
          snapshot: {
            name: person.name,
            answers: { equipes_preferencia: ["ANJOS"] },
          },
        },
      });
      sourceId = source.id;
      const camperCampaign = await db.campaign.create({
        data: {
          eventId,
          kind: "CAMPER",
          opensAt: new Date("2026-01-01"),
          closesAt: new Date("2027-01-01"),
        },
      });
      camperTeamId = (
        await db.camperTeam.create({
          data: {
            campaignId: camperCampaign.id,
            name: "Equipe A",
            capacity: 5,
          },
        })
      ).id;
      await db.eventAccessSettings.create({
        data: {
          eventId,
          angelsDepartmentId: angelsId,
          updatedBy: users.organizer.id,
        },
      });
      await db.eventAccessGrant.createMany({
        data: [
          {
            organizationId: org,
            eventId,
            accountId: users.general.id,
            role: "GENERAL_COORDINATOR",
            status: "ACTIVE",
            subjectKey: `account:${users.general.id}`,
            scopeKey: `GENERAL:${eventId}`,
            createdBy: users.organizer.id,
            updatedBy: users.organizer.id,
          },
          {
            organizationId: org,
            eventId,
            accountId: users.department.id,
            sourceRegistrationId: sourceId,
            role: "DEPARTMENT_COORDINATOR",
            status: "ACTIVE",
            departmentId: angelsId,
            subjectKey: `account:${users.department.id}`,
            scopeKey: `DEPARTMENT:${angelsId}`,
            createdBy: users.organizer.id,
            updatedBy: users.organizer.id,
          },
          {
            organizationId: org,
            eventId,
            accountId: users.department.id,
            sourceRegistrationId: sourceId,
            role: "TEAM_COORDINATOR",
            status: "ACTIVE",
            camperTeamId,
            subjectKey: `account:${users.department.id}`,
            scopeKey: `TEAM:${camperTeamId}`,
            createdBy: users.organizer.id,
            updatedBy: users.organizer.id,
          },
        ],
      });
      const meeting = await db.eventMeeting.create({
        data: {
          organizationId: org,
          eventId,
          groupKind: "DEPARTMENT",
          departmentId: angelsId,
          title: "Reunião histórica",
          startsAt: new Date("2026-12-01T17:00:00Z"),
          status: "COMPLETED",
          createdBy: users.organizer.id,
          updatedBy: users.organizer.id,
        },
      });
      meetingId = meeting.id;
      await db.meetingAttendee.create({
        data: {
          meetingId,
          departmentId: angelsId,
          identityKey: `person:${person.id}`,
          personId: person.id,
          registrationId: sourceId,
          accountId: users.department.id,
          nameSnapshot: person.name,
          protocolSnapshot: source.protocol,
          groupLabelSnapshot: "ANJOS",
          presence: "PRESENT",
          markedBy: users.organizer.id,
          markedAt: new Date("2026-12-01T17:00:00Z"),
        },
      });
      assignmentAuditId = (
        await db.auditLog.create({
          data: {
            organizationId: org,
            actorId: users.organizer.id,
            entityId: sourceId,
            action: "DEPARTMENT_ASSIGNED",
            details: {
              version: 1,
              assignment: {
                kind: "DEPARTMENT",
                before: { id: null, name: null },
                after: { id: angelsId, name: "ANJOS" },
                beforeMode: "NONE",
                afterMode: "ALLOCATED",
              },
            },
          },
        })
      ).id;
    });
    afterAll(async () => db.$disconnect());
    it("renomeia departamento ocupado e publicado preservando identidade, ANJOS, cargos e fotografias históricas", async () => {
      const before = await Promise.all([
        db.registration.findUniqueOrThrow({ where: { id: sourceId } }),
        db.formVersion.findUniqueOrThrow({ where: { id: formId } }),
        db.eventAccessSettings.findUniqueOrThrow({ where: { eventId } }),
        db.eventAccessGrant.findMany({
          where: { eventId },
          orderBy: { id: "asc" },
        }),
        db.eventMeeting.findUniqueOrThrow({
          where: { id: meetingId },
          include: { attendees: true },
        }),
        db.auditLog.findUniqueOrThrow({ where: { id: assignmentAuditId } }),
      ]);
      const response = await request(app)
        .patch(endpoint(angelsId))
        .set(auth())
        .send({ name: " Anjos   e Acolhida ", expectedName: "ANJOS" })
        .expect(200);
      expect(response.body).toEqual({
        id: angelsId,
        eventId,
        name: "ANJOS E ACOLHIDA",
        capacity: 10,
      });
      const after = await Promise.all([
        db.registration.findUniqueOrThrow({ where: { id: sourceId } }),
        db.formVersion.findUniqueOrThrow({ where: { id: formId } }),
        db.eventAccessSettings.findUniqueOrThrow({ where: { eventId } }),
        db.eventAccessGrant.findMany({
          where: { eventId },
          orderBy: { id: "asc" },
        }),
        db.eventMeeting.findUniqueOrThrow({
          where: { id: meetingId },
          include: { attendees: true },
        }),
        db.auditLog.findUniqueOrThrow({ where: { id: assignmentAuditId } }),
      ]);
      expect(after).toEqual(before);
      const access = await resolveOrganizationAuthorization(
        db,
        users.department.id,
        org,
        { enabled: true },
      );
      expect(access.departmentIds).toContain(angelsId);
      expect(access.camperTeamIds).toContain(camperTeamId);
      const audits = await db.auditLog.findMany({
        where: { entityId: angelsId, action: "DEPARTMENT_RENAMED" },
      });
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        actorId: users.organizer.id,
        details: {
          version: 1,
          eventId,
          before: { name: "ANJOS" },
          after: { name: "ANJOS E ACOLHIDA" },
        },
      });
      await request(app)
        .patch(endpoint(angelsId))
        .set(auth())
        .send({ name: "anjos e acolhida", expectedName: "ANJOS E ACOLHIDA" })
        .expect(200);
      expect(
        await db.auditLog.count({
          where: { entityId: angelsId, action: "DEPARTMENT_RENAMED" },
        }),
      ).toBe(1);
    });
    it("mantém escopo e revalida o nível de organização, inclusive sem confiar no guard de rota", async () => {
      const team = await department("CONTROLE DE ACESSO");
      for (const who of [
        "secretary",
        "general",
        "department",
        "health",
        "other",
      ])
        await request(app)
          .patch(endpoint(team.id))
          .set(auth(who))
          .send({ name: "NOVO NOME", expectedName: team.name })
          .expect(403);
      await request(app)
        .patch(endpoint(team.id))
        .send({ name: "NOVO NOME", expectedName: team.name })
        .expect(401);
      await expect(
        service.renameDepartment(org, eventId, team.id, users.general.id, {
          name: "NOVO NOME",
          expectedName: team.name,
        }),
      ).rejects.toMatchObject({ status: 403 });
      await db.membership.update({
        where: {
          organizationId_accountId: {
            organizationId: org,
            accountId: users.organizer.id,
          },
        },
        data: { active: false },
      });
      try {
        await expect(
          service.renameDepartment(org, eventId, team.id, users.organizer.id, {
            name: "NOVO NOME",
            expectedName: team.name,
          }),
        ).rejects.toMatchObject({ status: 403 });
      } finally {
        await db.membership.update({
          where: {
            organizationId_accountId: {
              organizationId: org,
              accountId: users.organizer.id,
            },
          },
          data: { active: true },
        });
      }
      const otherType = await db.eventType.create({
        data: { organizationId: otherOrg, name: "FAC" },
      });
      const outsideEvent = await event("PUBLISHED", otherOrg, otherType.id);
      const outsideTeam = await db.team.create({
        data: { eventId: outsideEvent.id, name: "OUTRO", capacity: 3 },
      });
      await request(app)
        .patch(endpoint(outsideTeam.id))
        .set(auth())
        .send({ name: "NOVO", expectedName: outsideTeam.name })
        .expect(404);
      await request(app)
        .patch(endpoint(team.id, outsideEvent.id))
        .set(auth())
        .send({ name: "NOVO", expectedName: team.name })
        .expect(404);
      await request(app)
        .patch(endpoint(team.id, eventId, otherOrg))
        .set(auth("other"))
        .send({ name: "NOVO", expectedName: team.name })
        .expect(404);
      await request(legacyApp)
        .patch(endpoint(team.id))
        .set(auth("admin"))
        .send({ name: "ADMIN ALTEROU", expectedName: team.name })
        .expect(200);
      await request(app)
        .patch(endpoint(team.id))
        .set(auth("admin"))
        .send({ name: "ADMIN ALTEROU DE NOVO", expectedName: "ADMIN ALTEROU" })
        .expect(200);
    });
    it("rejeita dados inválidos, duplicados normalizados e versões desatualizadas sem alterar vagas", async () => {
      const team = await department("REFERÊNCIA");
      await department("Alvo legado");
      for (const body of [
        { name: "A", expectedName: team.name },
        { name: "NOVO", expectedName: "" },
        { name: "NOVO" },
        { name: "NOVO", expectedName: team.name, capacity: 999 },
        { name: "N".repeat(101), expectedName: team.name },
      ])
        await request(app)
          .patch(endpoint(team.id))
          .set(auth())
          .send(body)
          .expect(422);
      const duplicate = await request(app)
        .patch(endpoint(team.id))
        .set(auth())
        .send({ name: " alvo   legado ", expectedName: team.name })
        .expect(409);
      expect(duplicate.body.error.code).toBe("DEPARTMENT_NAME_CONFLICT");
      const stale = await request(app)
        .patch(endpoint(team.id))
        .set(auth())
        .send({ name: "NOVO", expectedName: "referência" })
        .expect(409);
      expect(stale.body.error.code).toBe("DEPARTMENT_NAME_STALE");
      expect(
        await db.team.findUniqueOrThrow({ where: { id: team.id } }),
      ).toEqual(team);
      expect(
        await db.auditLog.count({
          where: { entityId: team.id, action: "DEPARTMENT_RENAMED" },
        }),
      ).toBe(0);
      for (const state of ["COMPLETED", "CANCELLED"] as const) {
        const closed = await event(state);
        const closedTeam = await db.team.create({
          data: { eventId: closed.id, name: "FECHADO", capacity: 1 },
        });
        const response = await request(app)
          .patch(endpoint(closedTeam.id, closed.id))
          .set(auth())
          .send({ name: "NOVO", expectedName: closedTeam.name })
          .expect(409);
        expect(response.body.error.code).toBe("DEPARTMENT_RENAME_UNAVAILABLE");
      }
      const draft = await event("DRAFT"),
        draftTeam = await db.team.create({
          data: { eventId: draft.id, name: "RASCUNHO", capacity: 2 },
        });
      await request(app)
        .patch(endpoint(draftTeam.id, draft.id))
        .set(auth())
        .send({ name: "Rascunho corrigido", expectedName: draftTeam.name })
        .expect(200);
    });
    it("preserva o bloqueio de exclusão de referências publicadas após renomeações em rascunho e publicado", async () => {
      for (const state of ["DRAFT", "PUBLISHED"] as const) {
        const currentEvent = await event(state);
        const team = await db.team.create({
          data: {
            eventId: currentEvent.id,
            name: "NOME PUBLICADO",
            capacity: 5,
          },
        });
        const campaign = await db.campaign.create({
          data: {
            eventId: currentEvent.id,
            kind: "VOLUNTEER",
            opensAt: new Date("2026-01-01"),
            closesAt: new Date("2027-01-01"),
          },
        });
        const config = JSON.parse(
          JSON.stringify(volunteerTemplate("FAC", [team.name])),
        );
        const form = await db.formVersion.create({
          data: {
            campaignId: campaign.id,
            version: 1,
            publishedAt: new Date(),
            config,
          },
        });
        const path = endpoint(team.id, currentEvent.id);
        await request(app)
          .patch(path)
          .set(auth())
          .send({ name: "NOME ATUALIZADO", expectedName: team.name })
          .expect(200);
        const first = await request(app).delete(path).set(auth()).expect(409);
        expect(first.body.error.code).toBe("DEPARTMENT_PUBLISHED");
        await request(app)
          .patch(path)
          .set(auth())
          .send({
            name: "NOME ATUALIZADO NOVAMENTE",
            expectedName: "NOME ATUALIZADO",
          })
          .expect(200);
        const second = await request(app).delete(path).set(auth()).expect(409);
        expect(second.body.error.code).toBe("DEPARTMENT_PUBLISHED");
        expect(
          (await db.formVersion.findUniqueOrThrow({ where: { id: form.id } }))
            .config,
        ).toEqual(config);
        expect(
          await db.team.findUniqueOrThrow({ where: { id: team.id } }),
        ).toMatchObject({
          id: team.id,
          capacity: 5,
          name: "NOME ATUALIZADO NOVAMENTE",
        });
        expect(
          await db.auditLog.count({
            where: { entityId: team.id, action: "DEPARTMENT_RENAMED" },
          }),
        ).toBe(2);
        expect(
          await db.auditLog.count({
            where: { entityId: team.id, action: "DEPARTMENT_DELETED" },
          }),
        ).toBe(0);
      }
    });
    it("ignora históricos de renomeação de outra organização, outro ID, outro evento ou outra versão", async () => {
      const currentEvent = await event("DRAFT");
      const team = await db.team.create({
        data: { eventId: currentEvent.id, name: "SEM REFERÊNCIA", capacity: 5 },
      });
      const other = await db.team.create({
        data: { eventId: currentEvent.id, name: "OUTRO ID", capacity: 5 },
      });
      const campaign = await db.campaign.create({
        data: {
          eventId: currentEvent.id,
          kind: "VOLUNTEER",
          opensAt: new Date("2026-01-01"),
          closesAt: new Date("2027-01-01"),
        },
      });
      const config = JSON.parse(
        JSON.stringify(volunteerTemplate("FAC", ["REFERÊNCIA FANTASMA"])),
      );
      await db.formVersion.create({
        data: {
          campaignId: campaign.id,
          version: 1,
          publishedAt: new Date(),
          config,
        },
      });
      await db.auditLog.createMany({
        data: [
          {
            organizationId: otherOrg,
            entityId: team.id,
            actorId: users.organizer.id,
            action: "DEPARTMENT_RENAMED",
            details: {
              version: 1,
              eventId: currentEvent.id,
              before: { name: "REFERÊNCIA FANTASMA" },
              after: { name: team.name },
            },
          },
          {
            organizationId: org,
            entityId: other.id,
            actorId: users.organizer.id,
            action: "DEPARTMENT_RENAMED",
            details: {
              version: 1,
              eventId: currentEvent.id,
              before: { name: "REFERÊNCIA FANTASMA" },
              after: { name: other.name },
            },
          },
          {
            organizationId: org,
            entityId: team.id,
            actorId: users.organizer.id,
            action: "DEPARTMENT_RENAMED",
            details: {
              version: 1,
              eventId,
              before: { name: "REFERÊNCIA FANTASMA" },
              after: { name: team.name },
            },
          },
          {
            organizationId: org,
            entityId: team.id,
            actorId: users.organizer.id,
            action: "DEPARTMENT_RENAMED",
            details: {
              version: 2,
              eventId: currentEvent.id,
              before: { name: "REFERÊNCIA FANTASMA" },
              after: { name: team.name },
            },
          },
        ],
      });
      await request(app)
        .delete(endpoint(team.id, currentEvent.id))
        .set(auth())
        .expect(200, { deleted: true });
      expect(await db.team.findUnique({ where: { id: team.id } })).toBeNull();
      expect(
        await db.team.findUnique({ where: { id: other.id } }),
      ).not.toBeNull();
    });
    it("serializa nomes concorrentes, detecta edição simultânea e compartilha a proteção com criar departamento", async () => {
      const first = await department("CONCORRÊNCIA A"),
        second = await department("CONCORRÊNCIA B");
      const duplicate = await Promise.all(
        [first, second].map((team) =>
          request(app)
            .patch(endpoint(team.id))
            .set(auth())
            .send({ name: "DESTINO ÚNICO", expectedName: team.name }),
        ),
      );
      expect(duplicate.map((result) => result.status).sort()).toEqual([
        200, 409,
      ]);
      expect(
        await db.team.count({ where: { eventId, name: "DESTINO ÚNICO" } }),
      ).toBe(1);
      const staleTeam = await department("CONCORRÊNCIA C");
      const stale = await Promise.all(
        ["NOVO A", "NOVO B"].map((name) =>
          request(app)
            .patch(endpoint(staleTeam.id))
            .set(auth())
            .send({ name, expectedName: staleTeam.name }),
        ),
      );
      expect(stale.map((result) => result.status).sort()).toEqual([200, 409]);
      expect(
        stale.find((result) => result.status === 409)!.body.error.code,
      ).toBe("DEPARTMENT_NAME_STALE");
      expect(
        await db.auditLog.count({
          where: { entityId: staleTeam.id, action: "DEPARTMENT_RENAMED" },
        }),
      ).toBe(1);
      const existing = await department("CONCORRÊNCIA D");
      const withCreate = await Promise.all([
        request(app)
          .patch(endpoint(existing.id))
          .set(auth())
          .send({ name: "CRIAR OU RENOMEAR", expectedName: existing.name }),
        request(app)
          .post(`/api/v1/organizations/${org}/events/${eventId}/teams`)
          .set(auth())
          .send({ name: "criar ou renomear", capacity: 4 }),
      ]);
      expect(
        withCreate.filter(
          (result) => result.status >= 200 && result.status < 300,
        ),
      ).toHaveLength(1);
      expect(withCreate.filter((result) => result.status === 409)).toHaveLength(
        1,
      );
      expect(
        await db.team.count({ where: { eventId, name: "CRIAR OU RENOMEAR" } }),
      ).toBe(1);
      expect(
        (await db.team.findUniqueOrThrow({ where: { id: existing.id } }))
          .capacity,
      ).toBe(existing.capacity);
    });
  },
);
