import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { authentication } from "../src/core/auth.js";
import { errorHandler } from "../src/core/errors.js";
import { meetingsRoutes } from "../src/modules/meetings/meetings.routes.js";

const url = process.env.TEST_MEETINGS_DATABASE_URL;
(url ? describe : describe.skip)("Reuniões: API e banco descartável", () => {
  if (
    url &&
    (!["localhost", "127.0.0.1"].includes(new URL(url).hostname) ||
      new URL(url).pathname !== "/fac_meetings_tests")
  )
    throw new Error("Use somente fac_meetings_tests local e descartável.");
  const db = new PrismaClient({
    datasourceUrl: url ?? "postgresql://test@127.0.0.1:1/fac_meetings_tests",
  });
  const users = Object.fromEntries(
    [
      "organizer",
      "general",
      "department",
      "angel",
      "camper",
      "secretary",
      "health",
      "other",
      "admin",
    ].map((key) => [
      key,
      { id: randomUUID(), email: `${key}-${randomUUID()}@meetings.test` },
    ]),
  );
  const app = express();
  app.use(express.json());
  const auth = authentication(db, async (token) => users[token] ?? null);
  app.use(
    "/api/v1",
    meetingsRoutes(
      db,
      auth,
      (_req, _res, next) => next(),
      { enabled: true },
      true,
    ),
  );
  app.use(errorHandler);
  let org: string,
    otherOrg: string,
    event: string,
    secondEvent: string,
    kitchen: string,
    angels: string,
    blue: string,
    green: string,
    volunteer: string,
    camper: string,
    form: string,
    camperForm: string;
  let departmentRegistration: string,
    angelRegistration: string,
    imported: string,
    camperRegistration: string,
    pending: string;
  const as = (user = "organizer") => ({ Authorization: `Bearer ${user}` });
  const root = (eventId = event, organizationId = org) =>
    `/api/v1/organizations/${organizationId}/events/${eventId}`;
  const base = (eventId = event, organizationId = org) =>
    `${root(eventId, organizationId)}/meetings`;
  async function registration(
    name: string,
    kind: "VOLUNTEER" | "CAMPER",
    team: string | null,
    accountId: string | null = null,
    status: "APPROVED" | "CONFIRMED" | "RECEIVED" = "APPROVED",
  ) {
    const person = await db.person.create({
      data: {
        organizationId: org,
        name,
        birthDate: new Date("1990-01-01"),
        phone: "44999999999",
      },
    });
    return (
      await db.registration.create({
        data: {
          protocol: `MEETING-${randomUUID()}`,
          personId: person.id,
          campaignId: kind === "VOLUNTEER" ? volunteer : camper,
          formVersionId: kind === "VOLUNTEER" ? form : camperForm,
          accountId,
          teamId: kind === "VOLUNTEER" ? team : null,
          camperTeamId: kind === "CAMPER" ? team : null,
          origin: "IMPORT",
          importData: { pending: ["Adicionar foto"], original: { name } },
          snapshot: { healthSecret: "NAO_EXPOR_SAUDE_TOKEN_LINK" },
          status,
        },
      })
    ).id;
  }
  async function grant(
    role: string,
    accountId: string | null,
    sourceRegistrationId: string | null,
    departmentId: string | null = null,
    camperTeamId: string | null = null,
  ) {
    return db.eventAccessGrant.create({
      data: {
        organizationId: org,
        eventId: event,
        accountId,
        sourceRegistrationId,
        role,
        status: accountId ? "ACTIVE" : "PENDING_ACCOUNT",
        departmentId,
        camperTeamId,
        subjectKey: accountId
          ? `account:${accountId}`
          : `registration:${sourceRegistrationId}`,
        scopeKey:
          role === "GENERAL_COORDINATOR"
            ? `GENERAL:${event}`
            : departmentId
              ? `DEPARTMENT:${departmentId}`
              : `TEAM:${camperTeamId}`,
        createdBy: users.organizer.id,
        updatedBy: users.organizer.id,
      },
    });
  }
  beforeEach(async () => {
    for (const [key, user] of Object.entries(users)) {
      user.id = randomUUID();
      user.email = `${key}-${randomUUID()}@meetings.test`;
      await db.account.create({
        data: {
          ...user,
          platformAdmin: key === "admin",
          profile: { name: key },
        },
      });
    }
    org = (
      await db.organization.create({
        data: {
          name: `Reuniões ${randomUUID()}`,
          city: "Loanda",
          state: "PR",
          contact: "Dados fictícios",
        },
      })
    ).id;
    otherOrg = (
      await db.organization.create({
        data: {
          name: `Outra ${randomUUID()}`,
          city: "Loanda",
          state: "PR",
          contact: "Dados fictícios",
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
          organizationId: org,
          accountId: users.secretary.id,
          role: "SECRETARY",
        },
        { organizationId: org, accountId: users.health.id, role: "HEALTH" },
        {
          organizationId: otherOrg,
          accountId: users.other.id,
          role: "ORGANIZER",
        },
      ],
    });
    const type = await db.eventType.create({
      data: { organizationId: org, name: "FAC" },
    });
    const eventData = {
      organizationId: org,
      typeId: type.id,
      name: "Evento",
      description: "Fictício",
      location: "Local",
      city: "Loanda",
      startsAt: new Date("2027-02-05"),
      endsAt: new Date("2027-02-09"),
      status: "PUBLISHED" as const,
    };
    event = (await db.event.create({ data: eventData })).id;
    secondEvent = (
      await db.event.create({ data: { ...eventData, name: "Outro evento" } })
    ).id;
    for (const kind of ["VOLUNTEER", "CAMPER"] as const) {
      const campaign = await db.campaign.create({
        data: {
          eventId: event,
          kind,
          opensAt: new Date("2026-01-01"),
          closesAt: new Date("2027-01-01"),
          capacity: 100,
          paused: true,
        },
      });
      const version = await db.formVersion.create({
        data: { campaignId: campaign.id, version: 1, config: {} },
      });
      if (kind === "VOLUNTEER") {
        volunteer = campaign.id;
        form = version.id;
      } else {
        camper = campaign.id;
        camperForm = version.id;
      }
    }
    kitchen = (
      await db.team.create({
        data: { eventId: event, name: "COZINHA", capacity: 30 },
      })
    ).id;
    angels = (
      await db.team.create({
        data: { eventId: event, name: "ANJOS", capacity: 30 },
      })
    ).id;
    blue = (
      await db.camperTeam.create({
        data: { campaignId: camper, name: "AZUL", capacity: 30 },
      })
    ).id;
    green = (
      await db.camperTeam.create({
        data: { campaignId: camper, name: "VERDE", capacity: 30 },
      })
    ).id;
    await db.eventAccessSettings.create({
      data: {
        eventId: event,
        angelsDepartmentId: angels,
        updatedBy: users.organizer.id,
      },
    });
    departmentRegistration = await registration(
      "Coordenador Cozinha",
      "VOLUNTEER",
      kitchen,
      users.department.id,
    );
    angelRegistration = await registration(
      "Anjo",
      "VOLUNTEER",
      angels,
      users.angel.id,
    );
    imported = await registration("Pessoa importada", "VOLUNTEER", kitchen);
    pending = await registration(
      "Coordenador reservado",
      "VOLUNTEER",
      kitchen,
      null,
      "RECEIVED",
    );
    camperRegistration = await registration(
      "Campista Azul",
      "CAMPER",
      blue,
      users.camper.id,
    );
    await registration("Campista Verde", "CAMPER", green);
    await grant("GENERAL_COORDINATOR", users.general.id, null);
    await grant(
      "DEPARTMENT_COORDINATOR",
      users.department.id,
      departmentRegistration,
      kitchen,
    );
    await grant("DEPARTMENT_COORDINATOR", null, pending, kitchen);
    await grant(
      "TEAM_COORDINATOR",
      users.angel.id,
      angelRegistration,
      null,
      blue,
    );
  });
  afterAll(async () => db.$disconnect());
  const create = async (
    group: "DEPARTMENT" | "CAMPER_TEAM" | "COORDINATORS" = "DEPARTMENT",
    user = "organizer",
    extra = {},
  ) =>
    (
      await request(app)
        .post(base())
        .set(as(user))
        .send({
          groupKind: group,
          ...(group === "DEPARTMENT"
            ? { departmentId: kitchen }
            : group === "CAMPER_TEAM"
              ? { camperTeamId: blue }
              : {}),
          title: "Preparação das equipes",
          startsAt: "2026-12-12T14:00:00-03:00",
          ...extra,
        })
        .expect(201)
    ).body;

  it("permite criação pelo coordenador e inclui aceitos/confirmados importados sem conta, sem dados privados", async () => {
    const data = await create("DEPARTMENT", "department");
    expect(data.meeting.counts).toEqual({
      total: 2,
      present: 0,
      absent: 0,
      notMarked: 2,
    });
    expect(data.attendees.map((a: { name: string }) => a.name)).toContain(
      "Pessoa importada",
    );
    expect(data.attendees.map((a: { name: string }) => a.name)).not.toContain(
      "Coordenador reservado",
    );
    expect(JSON.stringify(data)).not.toContain("NAO_EXPOR_SAUDE_TOKEN_LINK");
    expect(data.meeting.startsAt).toBe("2026-12-12T17:00:00.000Z");
    expect(data.history[0].action).toBe("MEETING_CREATED");
  });
  it("restringe grupos, organização, evento e acesso de participantes, Secretaria e Saúde", async () => {
    const kitchenMeeting = await create();
    const teamMeeting = await create("CAMPER_TEAM");
    const coordMeeting = await create("COORDINATORS");
    await request(app)
      .get(`${base()}/${kitchenMeeting.meeting.id}`)
      .set(as("department"))
      .expect(200);
    await request(app)
      .get(`${base()}/${teamMeeting.meeting.id}`)
      .set(as("department"))
      .expect(404);
    await request(app)
      .get(`${base()}/${coordMeeting.meeting.id}`)
      .set(as("angel"))
      .expect(404);
    for (const user of ["camper", "secretary", "health", "other"])
      await request(app)
        .get(`${base()}/${kitchenMeeting.meeting.id}`)
        .set(as(user))
        .expect(403);
    await request(app)
      .get(`${base(secondEvent)}/${kitchenMeeting.meeting.id}`)
      .set(as())
      .expect(404);
    await request(app)
      .get(`${base(event, otherOrg)}/${kitchenMeeting.meeting.id}`)
      .set(as("other"))
      .expect(404);
    const options = (
      await request(app)
        .get(`${root()}/meeting-options`)
        .set(as("angel"))
        .expect(200)
    ).body.groups;
    expect(options.map((g: { key: string }) => g.key)).toEqual([
      `CAMPER_TEAM:${blue}`,
    ]);
    await request(app)
      .post(base())
      .set(as("department"))
      .send({
        groupKind: "CAMPER_TEAM",
        camperTeamId: blue,
        title: "Não permitido",
        startsAt: "2026-12-12T14:00:00-03:00",
      })
      .expect(404);
  });
  it("inclui coordenadores reservados, deduplica a pessoa com vários cargos e permite escolher um subconjunto", async () => {
    await grant(
      "DEPARTMENT_COORDINATOR",
      users.angel.id,
      angelRegistration,
      angels,
    );
    const options = (
      await request(app)
        .get(`${root()}/meeting-options/candidates?groupKind=COORDINATORS`)
        .set(as("general"))
        .expect(200)
    ).body;
    expect(options.total).toBe(3);
    expect(
      options.items.find((a: { name: string }) => a.name === "Anjo").groupLabel,
    ).toContain("ANJOS");
    expect(options.items.map((a: { name: string }) => a.name)).toContain(
      "Coordenador reservado",
    );
    const data = await create("COORDINATORS", "general", {
      participantKeys: [options.items[0].identityKey],
    });
    expect(data.attendees).toHaveLength(1);
    expect(data.meeting.counts.total).toBe(1);
  });
  it("marca presença e observação com revisão e auditoria sem alterar inscrição, vagas ou convites", async () => {
    const data = await create();
    const attendee = data.attendees[0];
    const before = await db.registration.findUniqueOrThrow({
      where: { id: departmentRegistration },
    });
    const reply = await request(app)
      .patch(`${base()}/${data.meeting.id}/attendees/${attendee.id}`)
      .set(as("department"))
      .send({
        revision: attendee.revision,
        presence: "PRESENT",
        notes: "Chegou no início",
      })
      .expect(200);
    expect(reply.body.meeting.counts.present).toBe(1);
    expect(
      reply.body.attendees.find((a: { id: string }) => a.id === attendee.id)
        .markedAt,
    ).toBeTruthy();
    expect(reply.body.history[0].action).toBe("MEETING_ATTENDANCE_UPDATED");
    expect(
      await db.registration.findUniqueOrThrow({
        where: { id: departmentRegistration },
      }),
    ).toEqual(before);
    await request(app)
      .patch(`${base()}/${data.meeting.id}/attendees/${attendee.id}`)
      .set(as())
      .send({ revision: attendee.revision, presence: "ABSENT" })
      .expect(409);
    const other = await create();
    await request(app)
      .patch(`${base()}/${data.meeting.id}/attendees/${other.attendees[0].id}`)
      .set(as())
      .send({ revision: 0, presence: "PRESENT" })
      .expect(404);
  });
  it("serializa marcações concorrentes e grava uma única alteração para a mesma revisão", async () => {
    const data = await create();
    const row = data.attendees[0];
    const replies = await Promise.all(
      ["PRESENT", "ABSENT"].map((presence) =>
        request(app)
          .patch(`${base()}/${data.meeting.id}/attendees/${row.id}`)
          .set(as())
          .send({ revision: 0, presence }),
      ),
    );
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await db.auditLog.count({
        where: {
          entityId: data.meeting.id,
          action: "MEETING_ATTENDANCE_UPDATED",
        },
      }),
    ).toBe(1);
  });
  it("conclui sem transformar não marcados em ausentes, bloqueia edição e permite reabertura auditada", async () => {
    const data = await create();
    const completed = (
      await request(app)
        .post(`${base()}/${data.meeting.id}/lifecycle`)
        .set(as("department"))
        .send({ revision: 0, action: "complete" })
        .expect(200)
    ).body;
    expect(completed.meeting.counts.notMarked).toBe(2);
    expect(completed.capabilities.edit).toBe(false);
    await request(app)
      .patch(`${base()}/${data.meeting.id}`)
      .set(as())
      .send({ revision: 1, notes: "Bloqueado" })
      .expect(409);
    await request(app)
      .patch(`${base()}/${data.meeting.id}/attendees/${data.attendees[0].id}`)
      .set(as())
      .send({ revision: 0, presence: "PRESENT" })
      .expect(409);
    const reopened = (
      await request(app)
        .post(`${base()}/${data.meeting.id}/lifecycle`)
        .set(as("general"))
        .send({ revision: completed.meeting.revision, action: "reopen" })
        .expect(200)
    ).body;
    expect(reopened.meeting.status).toBe("OPEN");
    expect(reopened.history[0].action).toBe("MEETING_REOPENED");
    const cancelled = (
      await request(app)
        .post(`${base()}/${data.meeting.id}/lifecycle`)
        .set(as())
        .send({ revision: reopened.meeting.revision, action: "cancel" })
        .expect(200)
    ).body;
    expect(cancelled.attendees).toHaveLength(2);
    await request(app)
      .post(`${base()}/${data.meeting.id}/lifecycle`)
      .set(as())
      .send({ revision: cancelled.meeting.revision, action: "reopen" })
      .expect(409);
  });
  it("mantém lista original, atualiza explicitamente e preserva evidências de quem saiu", async () => {
    let data = await create();
    const importedPerson = (
      await db.registration.findUniqueOrThrow({ where: { id: imported } })
    ).personId;
    const row = data.attendees.find(
      (a: { identityKey: string }) =>
        a.identityKey === `person:${importedPerson}`,
    );
    data = (
      await request(app)
        .patch(`${base()}/${data.meeting.id}/attendees/${row.id}`)
        .set(as())
        .send({ revision: 0, presence: "ABSENT", notes: "Avisou" })
        .expect(200)
    ).body;
    await db.registration.update({
      where: { id: imported },
      data: { teamId: angels },
    });
    await registration("Nova pessoa", "VOLUNTEER", kitchen);
    const unchanged = (
      await request(app)
        .get(`${base()}/${data.meeting.id}`)
        .set(as())
        .expect(200)
    ).body;
    expect(unchanged.attendees).toHaveLength(2);
    expect(
      unchanged.attendees.find((a: { id: string }) => a.id === row.id)
        .outsideGroup,
    ).toBe(true);
    const preview = (
      await request(app)
        .post(`${base()}/${data.meeting.id}/roster-preview`)
        .set(as())
        .send({ revision: data.meeting.revision })
        .expect(200)
    ).body;
    expect(preview.additions).toHaveLength(1);
    expect(preview.departures).toHaveLength(1);
    await request(app)
      .post(`${base()}/${data.meeting.id}/roster`)
      .set(as())
      .send({
        revision: data.meeting.revision,
        addKeys: [],
        removeIds: [row.id],
      })
      .expect(409);
    const updated = (
      await request(app)
        .post(`${base()}/${data.meeting.id}/roster`)
        .set(as())
        .send({
          revision: data.meeting.revision,
          addKeys: [preview.additions[0].identityKey],
          removeIds: [],
        })
        .expect(200)
    ).body;
    expect(updated.attendees).toHaveLength(3);
    expect(
      updated.attendees.find((a: { id: string }) => a.id === row.id).notes,
    ).toBe("Avisou");
  });
  it("exclui apenas linhas intocadas e recupera a mesma linha histórica sem duplicação", async () => {
    let data = await create();
    await db.registration.update({
      where: { id: imported },
      data: { teamId: angels },
    });
    const preview = (
      await request(app)
        .post(`${base()}/${data.meeting.id}/roster-preview`)
        .set(as())
        .send({ revision: 0 })
        .expect(200)
    ).body;
    const departed = preview.departures[0];
    data = (
      await request(app)
        .post(`${base()}/${data.meeting.id}/roster`)
        .set(as())
        .send({ revision: 0, addKeys: [], removeIds: [departed.id] })
        .expect(200)
    ).body;
    expect(data.meeting.counts.total).toBe(1);
    expect(
      data.attendees.find((a: { id: string }) => a.id === departed.id)
        .excludedAt,
    ).toBeTruthy();
    await db.registration.update({
      where: { id: imported },
      data: { teamId: kitchen },
    });
    data = (
      await request(app)
        .post(`${base()}/${data.meeting.id}/roster`)
        .set(as())
        .send({
          revision: data.meeting.revision,
          addKeys: [departed.identityKey],
          removeIds: [],
        })
        .expect(200)
    ).body;
    expect(data.meeting.counts.total).toBe(2);
    expect(data.attendees).toHaveLength(2);
    expect(
      data.attendees.find((a: { id: string }) => a.id === departed.id)
        .excludedAt,
    ).toBeNull();
  });
  it("retira acesso do criador revogado e permite colaboração por coordenador atual", async () => {
    const data = await create("DEPARTMENT", "department");
    await db.eventAccessGrant.updateMany({
      where: { accountId: users.department.id },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    await request(app)
      .get(`${base()}/${data.meeting.id}`)
      .set(as("department"))
      .expect(403);
    await request(app)
      .patch(`${base()}/${data.meeting.id}`)
      .set(as("department"))
      .send({ revision: 0, notes: "Revogado" })
      .expect(403);
    await request(app)
      .patch(`${base()}/${data.meeting.id}`)
      .set(as("general"))
      .send({ revision: 0, notes: "Colaboração" })
      .expect(200);
  });
  it("filtra antes de paginar e inclui o dia inteiro de Brasília na pesquisa por período", async () => {
    await create("DEPARTMENT", "organizer", {
      title: "Espiritualidade",
      startsAt: "2026-12-12T23:55:00-03:00",
    });
    await create("DEPARTMENT", "organizer", {
      title: "Formação",
      startsAt: "2026-12-13T00:01:00-03:00",
    });
    await create("CAMPER_TEAM", "organizer", { title: "Formação equipe" });
    const day = (
      await request(app)
        .get(`${base()}?from=2026-12-12&to=2026-12-12`)
        .set(as("department"))
        .expect(200)
    ).body;
    expect(day.total).toBe(1);
    expect(day.items[0].title).toBe("Espiritualidade");
    const search = (
      await request(app)
        .get(`${base()}?q=formacao&pageSize=1&page=2`)
        .set(as())
        .expect(200)
    ).body;
    expect(search.total).toBe(2);
    expect(search.items).toHaveLength(1);
    const limited = (
      await request(app)
        .get(`${base()}?pageSize=1`)
        .set(as("angel"))
        .expect(200)
    ).body;
    expect(limited.total).toBe(1);
    expect(limited.items[0].groupKind).toBe("CAMPER_TEAM");
  });
  it("desfaz toda a operação quando a auditoria falha", async () => {
    const data = await create();
    const before = await db.eventMeeting.findUniqueOrThrow({
      where: { id: data.meeting.id },
    });
    const failingDb = db.$extends({
      query: {
        auditLog: {
          async create() {
            throw new Error("Auditoria indisponível no teste");
          },
        },
      },
    }) as unknown as PrismaClient;
    const failingApp = express();
    failingApp.use(express.json());
    failingApp.use(
      "/api/v1",
      meetingsRoutes(
        failingDb,
        authentication(failingDb, async (token) => users[token] ?? null),
        (_req, _res, next) => next(),
        { enabled: true },
        true,
      ),
    );
    failingApp.use(errorHandler);
    await request(failingApp)
      .patch(`${base()}/${data.meeting.id}/attendees/${data.attendees[0].id}`)
      .set(as())
      .send({ revision: 0, presence: "PRESENT" })
      .expect(500);
    expect(
      (
        await db.meetingAttendee.findUniqueOrThrow({
          where: { id: data.attendees[0].id },
        })
      ).presence,
    ).toBe("NOT_MARKED");
    expect(
      await db.eventMeeting.findUniqueOrThrow({ where: { id: before.id } }),
    ).toEqual(before);
  });
});
