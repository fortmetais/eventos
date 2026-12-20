import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import express from "express";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { authentication } from "../src/core/auth.js";
import { errorHandler } from "../src/core/errors.js";
import { readMeetingAttendancePage } from "../src/modules/meetings/meetings.attendance.js";
import { meetingsRoutes } from "../src/modules/meetings/meetings.routes.js";
import { MediaService } from "../src/modules/media/media.service.js";
import { MediaRepository } from "../src/modules/media/media.repository.js";
import { MediaController } from "../src/modules/media/media.controller.js";
import { mediaRoutes } from "../src/modules/media/media.routes.js";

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
  const storage = {
    upload: vi.fn(async (_key: string, _buffer: Buffer) => {}),
    signedUrl: vi.fn(
      async (key: string) => `https://photos.example.test/${key}?token=private`,
    ),
    remove: vi.fn(async (_key: string) => {}),
  };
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
      storage,
    ),
  );
  app.use(
    "/api/v1",
    mediaRoutes(
      new MediaController(new MediaService(new MediaRepository(db), storage)),
      db,
      auth,
      (_req, _res, next) => next(),
      { enabled: true },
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
    storage.upload.mockReset().mockResolvedValue(undefined);
    storage.signedUrl
      .mockReset()
      .mockImplementation(
        async (key) => `https://photos.example.test/${key}?token=private`,
      );
    storage.remove.mockReset().mockResolvedValue(undefined);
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

  async function image() {
    return sharp({
      create: { width: 40, height: 40, channels: 3, background: "#7451c9" },
    })
      .png()
      .toBuffer();
  }
  const photoPath = (meetingId: string, attendeeId: string) =>
    `${base()}/${meetingId}/attendees/${attendeeId}/photo`;
  const registrationPhotoPath = (
    registrationId = imported,
    organizationId = org,
  ) =>
    `/api/v1/organizations/${organizationId}/registrations/${registrationId}/photo`;

  it("guarda várias fotos privadas na galeria e respeita o escopo de consulta e edição", async () => {
    const { meeting } = await create("DEPARTMENT", "organizer", {
      departmentId: undefined,
      departmentIds: [kitchen, angels],
    });
    const path = `${base()}/${meeting.id}/photos`;
    const file = await sharp({
      create: { width: 80, height: 40, channels: 3, background: "#5b438f" },
    })
      .png()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const add = (bytes: Buffer, user = "organizer") =>
      request(app).post(path).set(as(user)).attach("photo", bytes, "foto.png");

    await request(app).get(path).set(as("department")).expect(200, {
      items: [],
      canManage: false,
    });
    await add(file, "department").expect(403);
    await add(Buffer.from("não é uma foto")).expect(422);
    expect(storage.upload).not.toHaveBeenCalled();

    const first = await add(file).expect(201);
    const second = await add(await image()).expect(201);
    expect(second.body.id).not.toBe(first.body.id);
    const retry = await add(file).expect(201);
    expect(retry.body).toEqual(first.body);
    expect(storage.remove).toHaveBeenCalledWith(
      storage.upload.mock.calls[2][0],
    );
    const [key, stored] = storage.upload.mock.calls[0];
    expect(key).toContain(`/events/${event}/meetings/${meeting.id}/`);
    expect(await sharp(stored).metadata()).toMatchObject({
      format: "webp",
      width: 40,
      height: 80,
    });
    expect((await sharp(stored).metadata()).exif).toBeUndefined();

    const gallery = await request(app)
      .get(path)
      .set(as("department"))
      .expect(200);
    expect(gallery.body.items).toHaveLength(2);
    expect(gallery.body.items).toEqual(
      expect.arrayContaining([first.body, second.body]),
    );
    expect(storage.signedUrl).not.toHaveBeenCalled();
    const photoPath = `${path}/${first.body.id}`;
    await request(app)
      .get(photoPath)
      .set(as("department"))
      .expect("Cache-Control", "private, no-store")
      .expect(200, { url: `https://photos.example.test/${key}?token=private` });
    const otherMeeting = await create();
    await request(app)
      .get(`${base()}/${otherMeeting.meeting.id}/photos/${first.body.id}`)
      .set(as())
      .expect(404);
    await request(app)
      .get(`${base(event, otherOrg)}/${meeting.id}/photos/${first.body.id}`)
      .set(as("other"))
      .expect(404);
    await request(app).delete(photoPath).set(as("department")).expect(403);
    await request(app).delete(photoPath).set(as()).expect(204);
    expect(storage.remove).toHaveBeenCalledWith(key);
    await request(app).get(photoPath).set(as()).expect(404);
    const audit = await db.auditLog.findMany({
      where: {
        entityId: meeting.id,
        action: { startsWith: "MEETING_PHOTO_" },
      },
    });
    expect(audit.map(({ action }) => action).sort()).toEqual([
      "MEETING_PHOTO_ADDED",
      "MEETING_PHOTO_ADDED",
      "MEETING_PHOTO_REMOVED",
    ]);
  });

  it("aceita fotos em reunião aberta com data passada e bloqueia envios após a conclusão", async () => {
    const { meeting } = await create("DEPARTMENT", "department", {
      startsAt: "2020-02-01T14:00:00-03:00",
    });
    expect(meeting.status).toBe("OPEN");
    expect(Date.parse(meeting.startsAt)).toBeLessThan(Date.now());
    const path = `${base()}/${meeting.id}/photos`;
    const add = (bytes: Buffer) =>
      request(app)
        .post(path)
        .set(as("department"))
        .attach("photo", bytes, "foto.png");
    const first = await add(await image()).expect(201);
    storage.upload.mockImplementationOnce(async () => {
      await request(app)
        .post(`${base()}/${meeting.id}/lifecycle`)
        .set(as("department"))
        .send({ action: "complete", revision: meeting.revision })
        .expect(200);
    });
    const differentPhoto = await sharp({
      create: { width: 80, height: 40, channels: 3, background: "#28501d" },
    })
      .jpeg()
      .toBuffer();
    await add(differentPhoto).expect(409);
    expect(storage.remove).toHaveBeenCalledWith(
      storage.upload.mock.calls[1][0],
    );
    await add(differentPhoto).expect(409);
    expect(storage.upload).toHaveBeenCalledTimes(2);
    await request(app)
      .get(path)
      .set(as("department"))
      .expect(200, {
        canManage: false,
        items: [first.body],
      });
    await request(app)
      .get(`${path}/${first.body.id}`)
      .set(as("department"))
      .expect(200);
    await request(app).delete(`${path}/${first.body.id}`).set(as()).expect(409);
  });

  it.each(["admin", "organizer", "general", "department"])(
    "permite editar a foto pelas inscrições com o perfil %s e reflete na chamada",
    async (user) => {
      const meeting = await create();
      const before = await db.registration.findUniqueOrThrow({
        where: { id: imported },
      });
      const uploaded = await request(app)
        .post(`${registrationPhotoPath()}?version=none`)
        .set(as(user))
        .attach("photo", await image(), {
          filename: "foto.png",
          contentType: "image/png",
        })
        .expect(201);
      const saved = await db.registration.findUniqueOrThrow({
        where: { id: imported },
      });
      expect(saved.snapshot).toEqual({
        ...(before.snapshot as object),
        photoAssetId: uploaded.body.id,
      });
      expect(saved).toMatchObject({
        status: before.status,
        teamId: before.teamId,
        accountId: before.accountId,
      });
      const detail = await request(app)
        .get(`${base()}/${meeting.meeting.id}`)
        .set(as("department"))
        .expect(200);
      expect(detail.body.attendees).toContainEqual(
        expect.objectContaining({
          name: "Pessoa importada",
          presence: "NOT_MARKED",
          photo: { available: true, editable: true, version: uploaded.body.id },
        }),
      );
      const audit = await db.auditLog.findFirstOrThrow({
        where: { entityId: imported, action: "REGISTRATION_DATA_CORRECTED" },
      });
      expect(audit).toMatchObject({
        actorId: users[user].id,
        details: { source: "REGISTRATION_LIST" },
      });
      expect(audit.details).not.toHaveProperty("meetingId");
      await request(app)
        .post(`${registrationPhotoPath()}?version=${uploaded.body.id}`)
        .set(as(user))
        .attach("photo", await image(), {
          filename: "nova.png",
          contentType: "image/png",
        })
        .expect(201);
    },
  );

  it.each(["angel", "camper", "secretary", "health", "other"])(
    "bloqueia edição da foto nas inscrições para %s fora da coordenação autorizada",
    async (user) => {
      const response = await request(app)
        .post(`${registrationPhotoPath()}?version=none`)
        .set(as(user))
        .attach("photo", await image(), {
          filename: "foto.png",
          contentType: "image/png",
        });
      expect([403, 404]).toContain(response.status);
      expect(storage.upload).not.toHaveBeenCalled();
      expect(
        await db.auditLog.count({
          where: { entityId: imported, action: "REGISTRATION_DATA_CORRECTED" },
        }),
      ).toBe(0);
    },
  );

  it("bloqueia outro departamento e revalida a alocação alterada durante o envio nas inscrições", async () => {
    await request(app)
      .post(`${registrationPhotoPath(angelRegistration)}?version=none`)
      .set(as("department"))
      .attach("photo", await image(), {
        filename: "foto.png",
        contentType: "image/png",
      })
      .expect(404);
    expect(storage.upload).not.toHaveBeenCalled();
    storage.upload.mockImplementationOnce(async () => {
      await db.registration.update({
        where: { id: imported },
        data: { teamId: angels },
      });
    });
    await request(app)
      .post(`${registrationPhotoPath()}?version=none`)
      .set(as("department"))
      .attach("photo", await image(), {
        filename: "foto.png",
        contentType: "image/png",
      })
      .expect(404);
    expect(storage.remove).toHaveBeenCalledTimes(1);
    expect(
      (await db.registration.findUniqueOrThrow({ where: { id: imported } }))
        .snapshot,
    ).not.toHaveProperty("photoAssetId");
  });

  it("compartilha o controle de concorrência entre a edição nas inscrições e nas reuniões", async () => {
    const data = await create();
    const attendee = data.attendees.find(
      (row: { name: string }) => row.name === "Pessoa importada",
    );
    let release: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    let uploads = 0;
    storage.upload.mockImplementation(async () => {
      uploads += 1;
      if (uploads === 2) release();
      await barrier;
    });
    const file = await image();
    const results = await Promise.all(
      [registrationPhotoPath(), photoPath(data.meeting.id, attendee.id)].map(
        (endpoint) =>
          request(app)
            .post(`${endpoint}?version=none`)
            .set(as("department"))
            .attach("photo", file, {
              filename: "foto.png",
              contentType: "image/png",
            }),
      ),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(storage.remove).toHaveBeenCalledTimes(1);
    expect(
      await db.auditLog.count({
        where: { entityId: imported, action: "REGISTRATION_DATA_CORRECTED" },
      }),
    ).toBe(1);
  });

  it("adiciona e substitui a foto da ficha importada pela coordenação, preservando presença e auditoria", async () => {
    const data = await create();
    const person = data.attendees.find(
      (row: { name: string }) => row.name === "Pessoa importada",
    );
    const endpoint = photoPath(data.meeting.id, person.id);
    expect(person.photo).toEqual({
      available: false,
      editable: true,
      version: "none",
    });
    await request(app)
      .patch(`${base()}/${data.meeting.id}/attendees/${person.id}`)
      .set(as("department"))
      .send({
        revision: person.revision,
        presence: "PRESENT",
        notes: "Observação preservada.",
      })
      .expect(200);
    const before = await db.registration.findUniqueOrThrow({
      where: { id: imported },
    });
    const upload = await request(app)
      .post(`${endpoint}?version=none`)
      .set(as("department"))
      .attach("photo", await image(), {
        filename: "foto.png",
        contentType: "image/png",
      })
      .expect(201);
    const saved = await db.registration.findUniqueOrThrow({
      where: { id: imported },
    });
    expect(saved.snapshot).toEqual({
      ...(before.snapshot as object),
      photoAssetId: upload.body.id,
    });
    expect(saved).toMatchObject({
      status: before.status,
      teamId: before.teamId,
      accountId: before.accountId,
      personId: before.personId,
    });
    expect(saved.updatedAt.getTime()).toBeGreaterThan(
      before.updatedAt.getTime(),
    );
    const photo = await request(app)
      .get(endpoint)
      .set(as("department"))
      .expect(200);
    expect(photo.body.url).toContain(upload.body.id);
    const media = new MediaService(new MediaRepository(db), storage);
    expect(
      (await media.registrationPhoto(imported, { organizationId: org })).url,
    ).toContain(upload.body.id);
    const replacement = await request(app)
      .post(`${endpoint}?version=${upload.body.id}`)
      .set(as("general"))
      .attach("photo", await image(), {
        filename: "nova.png",
        contentType: "image/png",
      })
      .expect(201);
    const list = await request(app)
      .get(`${base()}/${data.meeting.id}/attendees`)
      .set(as("department"))
      .expect(200);
    expect(list.body.items).toContainEqual(
      expect.objectContaining({
        id: person.id,
        presence: "PRESENT",
        notes: "Observação preservada.",
        photo: {
          available: true,
          editable: true,
          version: replacement.body.id,
        },
      }),
    );
    expect(JSON.stringify(list.body)).not.toMatch(
      /token=private|photoAssetId|objectKey/,
    );
    const print = await request(app)
      .get(`${base()}/${data.meeting.id}`)
      .set(as("department"))
      .expect(200);
    expect(print.body.attendees).toContainEqual(
      expect.objectContaining({
        id: person.id,
        photo: expect.objectContaining({ version: replacement.body.id }),
      }),
    );
    expect(
      await db.auditLog.count({
        where: { entityId: imported, action: "REGISTRATION_DATA_CORRECTED" },
      }),
    ).toBe(2);
    expect(
      await db.statusHistory.count({
        where: {
          registrationId: imported,
          fromStatus: "APPROVED",
          toStatus: "APPROVED",
        },
      }),
    ).toBe(2);
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it("não permite trocar foto de outro departamento, evento, organização ou por coordenação de equipe", async () => {
    const data = await create("DEPARTMENT", "organizer", {
      departmentId: undefined,
      departmentIds: [kitchen, angels],
    });
    const angel = data.attendees.find(
      (row: { name: string }) => row.name === "Anjo",
    );
    const endpoint = photoPath(data.meeting.id, angel.id);
    for (const user of ["department", "other", "health", "camper", "secretary"])
      expect([403, 404]).toContain(
        (
          await request(app)
            .post(`${endpoint}?version=none`)
            .set(as(user))
            .attach("photo", await image(), {
              filename: "foto.png",
              contentType: "image/png",
            })
        ).status,
      );
    const scoped = await request(app)
      .get(`${base()}/${data.meeting.id}/attendees`)
      .set(as("department"))
      .expect(200);
    expect(
      scoped.body.items.some((row: { id: string }) => row.id === angel.id),
    ).toBe(false);
    const team = await create("CAMPER_TEAM");
    const camper = team.attendees[0];
    expect(
      (
        await request(app)
          .post(`${photoPath(team.meeting.id, camper.id)}?version=none`)
          .set(as("angel"))
          .attach("photo", await image(), {
            filename: "foto.png",
            contentType: "image/png",
          })
      ).status,
    ).toBe(403);
    await request(app)
      .get(
        `${root(secondEvent)}/meetings/${data.meeting.id}/attendees/${angel.id}/photo`,
      )
      .set(as())
      .expect(404);
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it("revalida a permissão após o upload e remove o arquivo se a coordenação foi revogada", async () => {
    const data = await create();
    const person = data.attendees.find(
      (row: { name: string }) => row.name === "Pessoa importada",
    );
    storage.upload.mockImplementationOnce(async () => {
      await db.eventAccessGrant.updateMany({
        where: { accountId: users.department.id, eventId: event },
        data: { status: "REVOKED", revokedAt: new Date() },
      });
    });
    const result = await request(app)
      .post(`${photoPath(data.meeting.id, person.id)}?version=none`)
      .set(as("department"))
      .attach("photo", await image(), {
        filename: "foto.png",
        contentType: "image/png",
      });
    expect([403, 404]).toContain(result.status);
    expect(storage.remove).toHaveBeenCalledTimes(1);
    expect(
      (await db.registration.findUniqueOrThrow({ where: { id: imported } }))
        .snapshot,
    ).not.toHaveProperty("photoAssetId");
    expect(
      await db.auditLog.count({
        where: { entityId: imported, action: "REGISTRATION_DATA_CORRECTED" },
      }),
    ).toBe(0);
  });

  it("impede substituição concorrente e rejeita arquivos inválidos sem alterar a ficha", async () => {
    const data = await create();
    const person = data.attendees.find(
      (row: { name: string }) => row.name === "Pessoa importada",
    );
    const endpoint = `${photoPath(data.meeting.id, person.id)}?version=none`;
    await request(app)
      .post(endpoint)
      .set(as("general"))
      .attach("photo", Buffer.from("não é imagem"), {
        filename: "foto.png",
        contentType: "image/png",
      })
      .expect(422);
    expect(storage.upload).not.toHaveBeenCalled();
    const buffer = await image();
    let releaseUploads: () => void;
    const uploadsReady = new Promise<void>((resolve) => {
      releaseUploads = resolve;
    });
    let uploads = 0;
    storage.upload.mockImplementation(async () => {
      uploads += 1;
      if (uploads === 2) releaseUploads();
      await uploadsReady;
    });
    const results = await Promise.all(
      ["department", "general"].map((user) =>
        request(app).post(endpoint).set(as(user)).attach("photo", buffer, {
          filename: "foto.png",
          contentType: "image/png",
        }),
      ),
    );
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    const saved = await db.registration.findUniqueOrThrow({
      where: { id: imported },
    });
    expect(saved.snapshot).toHaveProperty(
      "photoAssetId",
      results.find((result) => result.status === 201)!.body.id,
    );
    expect(
      await db.auditLog.count({
        where: { entityId: imported, action: "REGISTRATION_DATA_CORRECTED" },
      }),
    ).toBe(1);
    expect(storage.remove).toHaveBeenCalledTimes(1);
  });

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

  it("pagina a chamada em lotes de 50 com escopo, filtros e totais do conjunto completo", async () => {
    const created = (
      await request(app)
        .post(base())
        .query({ attendance: "summary" })
        .set(as("general"))
        .send({
          groupKind: "DEPARTMENT",
          departmentIds: [kitchen, angels],
          title: "Chamada paginada",
          startsAt: "2026-12-12T14:00:00-03:00",
        })
        .expect(201)
    ).body;
    expect(created.attendees).toEqual([]);
    const people = Array.from({ length: 105 }, (_, index) => ({
      id: randomUUID(),
      name:
        index === 2 || index === 3
          ? "Ágata Busca"
          : `Pessoa fictícia ${String(index).padStart(3, "0")}`,
      organizationId: org,
      birthDate: new Date("2000-01-01"),
      phone: "44999999999",
    }));
    await db.person.createMany({ data: people });
    await db.registration.createMany({
      data: people.map(({ id }, index) => ({
        protocol: `MEETING-PAGE-${randomUUID()}`,
        personId: id,
        campaignId: volunteer,
        formVersionId: form,
        snapshot: {},
        origin: "IMPORT",
        importData: {},
        status: index === 0 ? "REVIEW" : "APPROVED",
        teamId: index < 60 ? kitchen : angels,
      })),
    });
    await db.meetingAttendee.createMany({
      data: people.map(({ id, name }, index) => ({
        meetingId: created.meeting.id,
        departmentId: index < 60 ? kitchen : angels,
        identityKey: `person:${id}`,
        personId: id,
        nameSnapshot: name,
        groupLabelSnapshot: index < 60 ? "COZINHA" : "ANJOS",
        excludedAt: index === 0 ? new Date() : null,
      })),
    });
    const detail = `${base()}/${created.meeting.id}`;
    const page = (
      filters: Record<string, string | number> = {},
      who = "general",
    ) => request(app).get(`${detail}/attendees`).query(filters).set(as(who));
    const [first, second, third, fourth] = await Promise.all([
      page().expect(200),
      page({ page: 2 }).expect(200),
      page({ page: 3 }).expect(200),
      page({ page: 4 }).expect(200),
    ]);
    expect(first.body).toMatchObject({ page: 1, pageSize: 50, total: 107 });
    expect(first.body.items).toHaveLength(50);
    expect(second.body.items).toHaveLength(50);
    expect(third.body.items).toHaveLength(7);
    expect(fourth.body).toMatchObject({ items: [], total: 107 });
    expect(
      await readMeetingAttendancePage(
        db,
        {
          id: created.meeting.id,
          groupKind: "DEPARTMENT",
          departmentIds: [kitchen, angels],
        },
        [],
        { page: 1, pageSize: 50 },
      ),
    ).toEqual({ rows: [], total: 0 });
    const attendees = [
      ...first.body.items,
      ...second.body.items,
      ...third.body.items,
    ];
    expect(new Set(attendees.map(({ id }) => id)).size).toBe(107);
    expect(attendees.map(({ departmentId }) => departmentId)).toEqual([
      ...Array.from({ length: 61 }, () => kitchen),
      ...Array.from({ length: 46 }, () => angels),
    ]);
    expect(attendees).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "Pessoa importada",
          outsideGroup: false,
        }),
      ]),
    );
    expect(JSON.stringify(attendees)).not.toContain(
      "NAO_EXPOR_SAUDE_TOKEN_LINK",
    );
    const scoped = await request(app)
      .get(detail)
      .query({ attendance: "summary" })
      .set(as("department"))
      .expect(200);
    expect(scoped.body).toMatchObject({
      attendees: [],
      history: [],
      meeting: { counts: { total: 61 }, departmentIds: [kitchen] },
      excludedAttendees: [{ name: "Pessoa fictícia 000" }],
      attendanceDepartmentCounts: {
        [kitchen]: { total: 61, present: 0, absent: 0, notMarked: 61 },
      },
    });
    expect(scoped.body.attendanceDepartmentCounts[angels]).toBeUndefined();
    expect(
      (await page({ departmentId: angels }, "department").expect(200)).body,
    ).toMatchObject({ items: [], total: 0 });
    expect((await page({ departmentId: angels }).expect(200)).body.total).toBe(
      46,
    );
    await page({}, "other").expect(403);
    await request(app)
      .get(`${base(secondEvent)}/${created.meeting.id}/attendees`)
      .set(as())
      .expect(404);

    const match = (await page({ q: "agata busca", pageSize: 1 }).expect(200))
      .body;
    const match2 = (
      await page({ q: "agata busca", pageSize: 1, page: 2 }).expect(200)
    ).body;
    expect(match.total).toBe(2);
    expect(match.items[0].id).not.toBe(match2.items[0].id);
    expect(match.items[0].id < match2.items[0].id).toBe(true);
    const attendeeId = match.items[0].id;
    for (const revision of [0, 1]) {
      const updated = (
        await request(app)
          .patch(`${detail}/attendees/${attendeeId}`)
          .query({ attendance: "summary" })
          .set(as("department"))
          .send({ presence: "PRESENT", revision })
          .expect(200)
      ).body;
      expect(updated.attendees).toMatchObject([
        { id: attendeeId, presence: "PRESENT", revision: 1 },
      ]);
      expect(updated.meeting.counts).toEqual({
        total: 61,
        present: 1,
        absent: 0,
        notMarked: 60,
      });
    }
    expect(
      (await page({ presence: "PRESENT" }).expect(200)).body,
    ).toMatchObject({ total: 1, items: [{ id: attendeeId }] });
    const print = (
      await request(app).get(detail).set(as("department")).expect(200)
    ).body;
    expect(print.attendees).toHaveLength(62);
    expect(
      print.attendees.every(
        ({ departmentId }: { departmentId: string }) =>
          departmentId === kitchen,
      ),
    ).toBe(true);
    const teamMeeting = await create("CAMPER_TEAM", "angel");
    const teamPage = (
      await request(app)
        .get(`${base()}/${teamMeeting.meeting.id}/attendees`)
        .set(as("angel"))
        .expect(200)
    ).body;
    expect(teamPage).toMatchObject({
      total: 1,
      items: [{ name: "Campista Azul", outsideGroup: false }],
    });
  });

  it("cria uma única reunião com a chamada dos departamentos selecionados e filtra por qualquer um deles", async () => {
    const group = {
      groupKind: "DEPARTMENT",
      departmentIds: [kitchen, angels, kitchen],
    };
    const meetingInput = {
      ...group,
      title: "Reunião de servos",
      startsAt: "2026-12-12T14:00:00-03:00",
    };
    const preview = await request(app)
      .get(`${root()}/meeting-options/candidates`)
      .query({ ...group, departmentIds: group.departmentIds.join(",") })
      .set(as("general"))
      .expect(200);
    expect(preview.body.total).toBe(3);

    await request(app)
      .post(base())
      .set(as("department"))
      .send(meetingInput)
      .expect(404);
    const foreign = await db.team.create({
      data: { eventId: secondEvent, name: "EXTERNO", capacity: 30 },
    });
    await request(app)
      .post(base())
      .set(as("general"))
      .send({ ...meetingInput, departmentIds: [kitchen, foreign.id] })
      .expect(404);

    const created = await request(app)
      .post(base())
      .set(as("general"))
      .send(meetingInput)
      .expect(201);
    const { meeting, attendees } = created.body;
    expect(meeting).toMatchObject({
      departmentId: kitchen,
      departmentIds: [kitchen, angels],
      groupLabel: "COZINHA, ANJOS",
      counts: { total: 3 },
    });
    expect(meeting.departments).toEqual([
      { id: kitchen, name: "COZINHA" },
      { id: angels, name: "ANJOS" },
    ]);
    expect(attendees).toMatchObject([
      { name: "Anjo", departmentId: angels },
      { name: "Coordenador Cozinha", departmentId: kitchen },
      { name: "Pessoa importada", departmentId: kitchen },
    ]);
    for (const departmentId of [kitchen, angels]) {
      const list = await request(app)
        .get(base())
        .query({ groupKey: `DEPARTMENT:${departmentId}` })
        .set(as("general"))
        .expect(200);
      expect(list.body.total).toBe(1);
      expect(list.body.items).toMatchObject([
        {
          id: meeting.id,
          departmentIds: [kitchen, angels],
          groupLabel: "COZINHA, ANJOS",
        },
      ]);
    }

    await request(app)
      .get(`${base()}/${meeting.id}`)
      .set(as("angel"))
      .expect(404);
    await grant(
      "DEPARTMENT_COORDINATOR",
      users.angel.id,
      angelRegistration,
      angels,
    );
    const scopes = [
      {
        user: "department",
        own: kitchen,
        other: angels,
        label: "COZINHA",
        names: ["Coordenador Cozinha", "Pessoa importada"],
      },
      {
        user: "angel",
        own: angels,
        other: kitchen,
        label: "ANJOS",
        names: ["Anjo"],
      },
    ];
    for (const { user, own, other, label, names } of scopes) {
      const visibleMeeting = {
        id: meeting.id,
        departmentId: own,
        departmentIds: [own],
        departments: [{ id: own, name: label }],
        groupLabel: label,
        counts: {
          total: names.length,
          present: 0,
          absent: 0,
          notMarked: names.length,
        },
      };
      const list = await request(app).get(base()).set(as(user)).expect(200);
      expect(list.body.total).toBe(1);
      expect(list.body.items).toMatchObject([visibleMeeting]);
      const filtered = await request(app)
        .get(base())
        .query({ groupKey: `DEPARTMENT:${other}` })
        .set(as(user))
        .expect(200);
      expect(filtered.body).toMatchObject({ items: [], total: 0 });
      const detail = await request(app)
        .get(`${base()}/${meeting.id}`)
        .set(as(user))
        .expect(200);
      expect(detail.body.meeting).toMatchObject(visibleMeeting);
      expect(detail.body.attendees).toMatchObject(
        names.map((name) => ({ name, departmentId: own })),
      );
      expect(detail.body.capabilities).toMatchObject({
        edit: true,
        manageMeeting: false,
        editMetadata: false,
        reopen: false,
      });
      expect(detail.body.history).toEqual([]);
      expect(JSON.stringify(detail.body)).not.toContain(other);
      await request(app)
        .get(`${root()}/meeting-options/candidates`)
        .query({ ...group, departmentIds: group.departmentIds.join(",") })
        .set(as(user))
        .expect(404);
    }

    await registration("Novo Anjo", "VOLUNTEER", angels);
    const rosterPreview = await request(app)
      .post(`${base()}/${meeting.id}/roster-preview`)
      .set(as("general"))
      .send({ revision: meeting.revision })
      .expect(200);
    expect(rosterPreview.body.additions).toMatchObject([
      { name: "Novo Anjo", groupLabel: "ANJOS" },
    ]);
  });
  it("permite marcar somente a própria chamada e reserva as ações da reunião conjunta a quem cobre todos os departamentos", async () => {
    const joint = await create("DEPARTMENT", "general", {
      departmentId: undefined,
      departmentIds: [kitchen, angels],
    });
    const path = `${base()}/${joint.meeting.id}`;
    const own = joint.attendees.find(
      (row: { name: string }) => row.name === "Pessoa importada",
    );
    const other = joint.attendees.find(
      (row: { name: string }) => row.name === "Anjo",
    );
    await request(app)
      .patch(`${path}/attendees/${other.id}`)
      .set(as("department"))
      .send({ revision: other.revision, presence: "PRESENT" })
      .expect(404);
    await request(app)
      .patch(`${path}/attendees/${other.id}`)
      .set(as("general"))
      .send({
        revision: other.revision,
        presence: "ABSENT",
        notes: "Observação do outro departamento",
      })
      .expect(200);
    const marked = await request(app)
      .patch(`${path}/attendees/${own.id}`)
      .set(as("department"))
      .send({
        revision: own.revision,
        presence: "PRESENT",
        notes: "Observação da cozinha",
      })
      .expect(200);
    expect(marked.body.meeting.counts).toEqual({
      total: 2,
      present: 1,
      absent: 0,
      notMarked: 1,
    });
    expect(marked.body.attendees).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: own.id,
          departmentId: kitchen,
          presence: "PRESENT",
          notes: "Observação da cozinha",
        }),
      ]),
    );
    expect(marked.body.history).toEqual([]);
    const scopedBody = JSON.stringify(marked.body);
    expect(scopedBody).not.toContain(other.id);
    expect(scopedBody).not.toContain("Observação do outro departamento");

    const full = await request(app).get(path).set(as("general")).expect(200);
    expect(full.body.meeting.counts).toEqual({
      total: 3,
      present: 1,
      absent: 1,
      notMarked: 1,
    });
    expect(full.body.capabilities).toMatchObject({
      edit: true,
      manageMeeting: true,
      editMetadata: true,
    });
    expect(full.body.history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: "MEETING_ATTENDANCE_UPDATED" }),
      ]),
    );
    const revision = full.body.meeting.revision;
    await request(app)
      .patch(path)
      .set(as("department"))
      .send({ revision, title: "Não mudar" })
      .expect(403);
    for (const [suffix, body] of [
      ["lifecycle", { revision, action: "complete" }],
      ["roster-preview", { revision }],
      ["roster", { revision, addKeys: [], removeIds: [own.id] }],
    ] as const) {
      await request(app)
        .post(`${path}/${suffix}`)
        .set(as("department"))
        .send(body)
        .expect(403);
    }
    await request(app)
      .post(`${path}/lifecycle`)
      .set(as("general"))
      .send({ revision, action: "complete" })
      .expect(200);
    const completed = await request(app)
      .get(path)
      .set(as("department"))
      .expect(200);
    expect(completed.body.capabilities).toMatchObject({
      edit: false,
      manageMeeting: false,
      reopen: false,
    });
  });
  it("preserva o departamento da chamada concluída quando a inscrição muda depois", async () => {
    const joint = await create("DEPARTMENT", "general", {
      departmentId: undefined,
      departmentIds: [kitchen, angels],
    });
    const path = `${base()}/${joint.meeting.id}`;
    const attendee = joint.attendees.find(
      (row: { name: string }) => row.name === "Pessoa importada",
    );
    await request(app)
      .post(`${path}/lifecycle`)
      .set(as("general"))
      .send({ revision: joint.meeting.revision, action: "complete" })
      .expect(200);
    await grant(
      "DEPARTMENT_COORDINATOR",
      users.angel.id,
      angelRegistration,
      angels,
    );
    await db.registration.update({
      where: { id: imported },
      data: { teamId: angels },
    });

    const kitchenList = await request(app)
      .get(path)
      .set(as("department"))
      .expect(200);
    expect(kitchenList.body.attendees).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: attendee.id, departmentId: kitchen }),
      ]),
    );
    const angelsList = await request(app)
      .get(path)
      .set(as("angel"))
      .expect(200);
    expect(angelsList.body.attendees).toMatchObject([
      { name: "Anjo", departmentId: angels },
    ]);
    await request(app)
      .patch(`${path}/attendees/${attendee.id}`)
      .set(as("angel"))
      .send({ revision: attendee.revision, presence: "PRESENT" })
      .expect(409);
    await request(app)
      .patch(`${path}/attendees/${attendee.id}`)
      .set(as("department"))
      .send({ revision: attendee.revision, presence: "PRESENT" })
      .expect(409);
  });

  it("sincroniza o departamento atual em reunião aberta, mantendo a mesma presença e observação sem vazar outra seção", async () => {
    const joint = await create("DEPARTMENT", "general", {
      departmentId: undefined,
      departmentIds: [kitchen, angels],
    });
    const target = `${base()}/${joint.meeting.id}`;
    const attendee = joint.attendees.find(
      (row: { name: string }) => row.name === "Pessoa importada",
    );
    await request(app)
      .patch(`${target}/attendees/${attendee.id}`)
      .set(as("department"))
      .send({
        revision: attendee.revision,
        presence: "PRESENT",
        notes: "Chegou às 14h",
      })
      .expect(200);
    await grant(
      "DEPARTMENT_COORDINATOR",
      users.angel.id,
      angelRegistration,
      angels,
    );
    await db.registration.update({
      where: { id: imported },
      data: { teamId: angels },
    });
    const updated = (
      await request(app)
        .post(`${target}/sync`)
        .set(as("department"))
        .expect(200)
    ).body;
    expect(
      updated.attendees.some((row: { id: string }) => row.id === attendee.id),
    ).toBe(false);
    expect(JSON.stringify(updated)).not.toContain("Chegou às 14h");
    const own = (
      await request(app).post(`${target}/sync`).set(as("angel")).expect(200)
    ).body;
    expect(own.attendees).toContainEqual(
      expect.objectContaining({
        id: attendee.id,
        departmentId: angels,
        presence: "PRESENT",
        notes: "Chegou às 14h",
        outsideGroup: false,
      }),
    );
    const moved = own.attendees.find(
      (row: { id: string }) => row.id === attendee.id,
    );
    await request(app)
      .patch(`${target}/attendees/${attendee.id}`)
      .set(as("department"))
      .send({ revision: moved.revision, presence: "ABSENT" })
      .expect(404);
    await request(app)
      .patch(`${target}/attendees/${attendee.id}`)
      .set(as("angel"))
      .send({ revision: moved.revision, presence: "ABSENT" })
      .expect(200);
    expect(
      await db.auditLog.count({
        where: {
          entityId: joint.meeting.id,
          action: "MEETING_ROSTER_SYNCHRONIZED",
        },
      }),
    ).toBe(1);
  });

  it("inclui novos membros e arquiva saídas entre equipes, preservando evidências sem copiar a presença para outra reunião", async () => {
    const original = await create("CAMPER_TEAM");
    const other = await create("CAMPER_TEAM", "organizer", {
      camperTeamId: green,
    });
    const target = `${base()}/${original.meeting.id}`;
    const row = original.attendees.find(
      (a: { name: string }) => a.name === "Campista Azul",
    );
    await request(app)
      .patch(`${target}/attendees/${row.id}`)
      .set(as())
      .send({
        revision: row.revision,
        presence: "PRESENT",
        notes: "Registro da reunião azul",
      })
      .expect(200);
    await db.registration.update({
      where: { id: camperRegistration },
      data: { camperTeamId: green },
    });
    const departed = (
      await request(app)
        .post(`${target}/sync?attendance=summary`)
        .set(as())
        .expect(200)
    ).body;
    expect(departed.meeting.counts.total).toBe(0);
    expect(departed.excludedAttendees).toEqual([
      { id: row.id, name: "Campista Azul" },
    ]);
    expect(
      await db.meetingAttendee.findUnique({ where: { id: row.id } }),
    ).toMatchObject({
      presence: "PRESENT",
      notes: "Registro da reunião azul",
      excludedAt: expect.any(Date),
    });
    const arrived = (
      await request(app)
        .post(`${base()}/${other.meeting.id}/sync`)
        .set(as())
        .expect(200)
    ).body;
    expect(arrived.attendees).toContainEqual(
      expect.objectContaining({
        name: "Campista Azul",
        presence: "NOT_MARKED",
        notes: "",
        excludedAt: null,
      }),
    );
    await db.registration.update({
      where: { id: camperRegistration },
      data: { camperTeamId: blue },
    });
    const restored = (
      await request(app).post(`${target}/sync`).set(as()).expect(200)
    ).body;
    expect(
      restored.attendees.filter(
        (a: { excludedAt: string | null }) => !a.excludedAt,
      ),
    ).toMatchObject([
      { id: row.id, presence: "PRESENT", notes: "Registro da reunião azul" },
    ]);
  });

  it("congela a designação mais recente na conclusão e volta a sincronizar somente quando reaberta", async () => {
    const joint = await create("DEPARTMENT", "general", {
      departmentId: undefined,
      departmentIds: [kitchen, angels],
    });
    const target = `${base()}/${joint.meeting.id}`;
    const row = joint.attendees.find(
      (a: { name: string }) => a.name === "Pessoa importada",
    );
    const notes = "Observação registrada antes da troca.";
    const marked = (
      await request(app)
        .patch(`${target}/attendees/${row.id}`)
        .set(as("general"))
        .send({ revision: row.revision, presence: "PRESENT", notes })
        .expect(200)
    ).body;
    await db.registration.update({
      where: { id: imported },
      data: { teamId: angels },
    });
    const closed = (
      await request(app)
        .post(`${target}/lifecycle`)
        .set(as("general"))
        .send({ revision: marked.meeting.revision, action: "complete" })
        .expect(200)
    ).body;
    const archivedAttendance = {
      id: row.id,
      departmentId: angels,
      presence: "PRESENT",
      notes,
    };
    expect(closed.attendees).toContainEqual(
      expect.objectContaining(archivedAttendance),
    );
    const readRosterSnapshot = () =>
      db.meetingAttendee.findMany({
        where: { meetingId: joint.meeting.id },
        orderBy: { id: "asc" },
      });
    const closedRoster = await readRosterSnapshot();
    await db.registration.update({
      where: { id: imported },
      data: { teamId: kitchen },
    });
    const frozen = (
      await request(app).post(`${target}/sync`).set(as("general")).expect(200)
    ).body;
    expect(frozen.meeting.revision).toBe(closed.meeting.revision);
    expect(frozen.meeting.counts).toEqual(closed.meeting.counts);
    expect(frozen.attendees).toContainEqual(
      expect.objectContaining(archivedAttendance),
    );
    expect(await readRosterSnapshot()).toEqual(closedRoster);
    await expect(
      db.meetingAttendee.update({
        where: { id: row.id },
        data: { departmentId: kitchen },
      }),
    ).rejects.toThrow("23514");
    const reopened = (
      await request(app)
        .post(`${target}/lifecycle`)
        .set(as("general"))
        .send({ revision: closed.meeting.revision, action: "reopen" })
        .expect(200)
    ).body;
    expect(reopened.attendees).toContainEqual(
      expect.objectContaining({
        ...archivedAttendance,
        departmentId: kitchen,
      }),
    );
  });

  it("sincronizações concorrentes são idempotentes e não permitem consultar outra organização", async () => {
    const joint = await create("DEPARTMENT", "general", {
      departmentId: undefined,
      departmentIds: [kitchen, angels],
    });
    const target = `${base()}/${joint.meeting.id}`;
    await db.registration.update({
      where: { id: imported },
      data: { teamId: angels },
    });
    await Promise.all(
      [1, 2].map(() =>
        request(app).post(`${target}/sync`).set(as("general")).expect(200),
      ),
    );
    expect(
      await db.auditLog.count({
        where: {
          entityId: joint.meeting.id,
          action: "MEETING_ROSTER_SYNCHRONIZED",
        },
      }),
    ).toBe(1);
    for (const user of ["other", "camper", "secretary", "health"]) {
      const response = await request(app).post(`${target}/sync`).set(as(user));
      expect([403, 404]).toContain(response.status);
    }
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
  it("permite editar informações somente ao criador ou a um gestor superior dentro do escopo", async () => {
    const data = await create("DEPARTMENT", "department");
    const path = `${base()}/${data.meeting.id}`;
    const peer = await registration(
      "Coordenação da mesma cozinha",
      "VOLUNTEER",
      kitchen,
      users.secretary.id,
    );
    await grant("DEPARTMENT_COORDINATOR", users.secretary.id, peer, kitchen);

    expect(data.capabilities.editMetadata).toBe(true);
    for (const user of ["department", "general", "organizer", "admin"]) {
      const reply = await request(app).get(path).set(as(user)).expect(200);
      expect(reply.body.capabilities.editMetadata).toBe(true);
    }
    const sameLevel = await request(app)
      .get(path)
      .set(as("secretary"))
      .expect(200);
    expect(sameLevel.body.capabilities).toMatchObject({
      edit: true,
      editMetadata: false,
    });
    const denied = await request(app)
      .patch(path)
      .set(as("secretary"))
      .send({ revision: 0, title: "Edição de um gestor do mesmo nível" })
      .expect(403);
    expect(denied.body.error.code).toBe("MEETING_EDIT_DENIED");
    await request(app)
      .patch(path)
      .set(as("angel"))
      .send({ revision: 0, title: "Edição de outro grupo" })
      .expect(404);
    await request(app)
      .patch(path)
      .set(as("other"))
      .send({ revision: 0, title: "Edição de outra organização" })
      .expect(403);

    const owner = await request(app)
      .patch(path)
      .set(as("department"))
      .send({ revision: 0, title: "Título ajustado pelo criador" })
      .expect(200);
    expect(owner.body.capabilities.editMetadata).toBe(true);
    const supervisor = await request(app)
      .patch(path)
      .set(as("general"))
      .send({
        revision: owner.body.meeting.revision,
        notes: "Ajuste da coordenação geral",
      })
      .expect(200);
    expect(supervisor.body.meeting.title).toBe("Título ajustado pelo criador");
    expect(supervisor.body.history[0].action).toBe("MEETING_UPDATED");
    const attendee = data.attendees[0];
    const attendance = await request(app)
      .patch(`${path}/attendees/${attendee.id}`)
      .set(as("secretary"))
      .send({ revision: attendee.revision, presence: "PRESENT" })
      .expect(200);
    expect(attendance.body.capabilities).toMatchObject({
      edit: true,
      editMetadata: false,
    });
  });
  it("não permite edição por outro organizador ou por quem tem coordenação abaixo do criador", async () => {
    const data = await create("DEPARTMENT", "organizer");
    const path = `${base()}/${data.meeting.id}`;
    await db.membership.update({
      where: {
        organizationId_accountId: {
          organizationId: org,
          accountId: users.secretary.id,
        },
      },
      data: { role: "ORGANIZER" },
    });
    for (const user of ["secretary", "general", "department"]) {
      const reply = await request(app).get(path).set(as(user)).expect(200);
      expect(reply.body.capabilities.editMetadata).toBe(false);
      await request(app)
        .patch(path)
        .set(as(user))
        .send({ revision: 0, notes: "Tentativa de edição" })
        .expect(403);
    }
    await request(app)
      .patch(path)
      .set(as("admin"))
      .send({ revision: 0, notes: "Revisado pela administração" })
      .expect(200);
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
    expect(completed.capabilities.editMetadata).toBe(false);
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
    expect(reopened.capabilities).toMatchObject({
      edit: true,
      editMetadata: false,
    });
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
  it("retira acesso do criador revogado e conserva a supervisão do grupo", async () => {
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
    const peer = await registration(
      "Outra coordenação da cozinha",
      "VOLUNTEER",
      kitchen,
      users.secretary.id,
    );
    await grant("DEPARTMENT_COORDINATOR", users.secretary.id, peer, kitchen);
    await request(app)
      .patch(`${base()}/${data.meeting.id}`)
      .set(as("secretary"))
      .send({ revision: 0, notes: "Mesmo nível do grupo" })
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
