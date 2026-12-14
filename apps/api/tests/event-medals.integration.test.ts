import { randomUUID } from "node:crypto";
import { PrismaClient, type CampaignKind } from "@prisma/client";
import sharp from "sharp";
import request, { type Test } from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";

const url = process.env.TEST_EVENT_MEDALS_DATABASE_URL;

(url ? describe : describe.skip)("Medalhas em PostgreSQL descartável", () => {
  if (
    url &&
    (!["127.0.0.1", "localhost"].includes(new URL(url).hostname) ||
      new URL(url).pathname !== "/fac_event_medals_tests")
  ) {
    throw new Error("Use somente fac_event_medals_tests local e descartável.");
  }
  const db = new PrismaClient({
    datasourceUrl:
      url ?? "postgresql://test@127.0.0.1:1/fac_event_medals_tests",
  });
  const users = Object.fromEntries(
    [
      "organizer",
      "other",
      "secretary",
      "coordinator",
      "participant",
      "admin",
    ].map((name) => [
      name,
      { id: randomUUID(), email: `${name}-${randomUUID()}@medals.test` },
    ]),
  );
  const files = new Map<string, Buffer>();
  const upload = vi.fn(async (key: string, bytes: Buffer) => {
    files.set(key, bytes);
  });
  const remove = vi.fn(async (key: string) => {
    files.delete(key);
  });
  const storage = {
    upload,
    remove,
    signedUrl: vi.fn(async (key: string) => {
      if (!files.has(key))
        throw new Error("Modelo ausente no Storage de teste.");
      return `https://storage.test/${key}?token=private`;
    }),
  };
  const http = request(
    createApp({
      db,
      storage,
      scopedAccessEnabled: true,
      eventsEnabled: true,
      eventAttendance: { live: false },
      rateLimits: false,
      resolveIdentity: async (token) => users[token] ?? null,
    }),
  );
  const authorization = (user: string) => ({ Authorization: `Bearer ${user}` });
  const adminPath = "/api/v1/admin/medals";
  const orgPath = (org: string) => `/api/v1/organizations/${org}/medals`;
  let organizationId: string;
  let otherOrganizationId: string;
  let eventId: string;
  let otherEventId: string;
  let image: Buffer;

  async function addEvent(organizationId: string, kinds: CampaignKind[]) {
    const type = await db.eventType.create({
      data: { organizationId, name: "FAC fictício" },
    });
    const event = await db.event.create({
      data: {
        organizationId,
        typeId: type.id,
        name: "Acampamento fictício de medalhas",
        description: "Evento para teste do fluxo de artes",
        location: "Local de teste",
        city: "Loanda",
        startsAt: new Date("2030-02-05"),
        endsAt: new Date("2030-02-09"),
        status: "PUBLISHED",
      },
    });
    await db.campaign.createMany({
      data: kinds.map((kind) => ({
        eventId: event.id,
        kind,
        opensAt: new Date("2029-01-01"),
        closesAt: new Date("2030-02-01"),
        capacity: 30,
      })),
    });
    return event.id;
  }

  beforeAll(async () => {
    image = await sharp({
      create: { width: 256, height: 256, channels: 4, background: "#efab11" },
    })
      .png()
      .toBuffer();
    await db.account.createMany({
      data: Object.entries(users).map(([name, user]) => ({
        ...user,
        platformAdmin: name === "admin",
      })),
    });
    const organization = (name: string) =>
      db.organization.create({
        data: {
          name,
          city: "Loanda",
          state: "PR",
          contact: "Contato fictício",
        },
      });
    organizationId = (await organization("Organização de medalhas")).id;
    otherOrganizationId = (await organization("Outra organização de medalhas"))
      .id;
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
    eventId = await addEvent(organizationId, ["VOLUNTEER", "CAMPER"]);
    otherEventId = await addEvent(otherOrganizationId, ["VOLUNTEER"]);
    await db.eventAccessGrant.create({
      data: {
        organizationId,
        eventId,
        accountId: users.coordinator.id,
        role: "GENERAL_COORDINATOR",
        status: "ACTIVE",
        subjectKey: `account:${users.coordinator.id}`,
        scopeKey: `GENERAL:${eventId}`,
        createdBy: users.organizer.id,
        updatedBy: users.organizer.id,
      },
    });
  });
  afterAll(() => db.$disconnect());

  function attach(test: Test, field: "image" | "images", bytes: Buffer) {
    return test.attach(field, bytes, {
      filename: "modelo.png",
      contentType: "image/png",
    });
  }

  function sendArtwork(
    input: object = {},
    bytes: Buffer | null = image,
    actor = "admin",
  ) {
    const test = http
      .post(orgPath(organizationId))
      .set(authorization(actor))
      .field(
        "data",
        JSON.stringify({
          eventId,
          kind: "VOLUNTEER",
          requestType: "SUBMIT",
          title: "Medalha do 3º FAC",
          brief: "Escudo com as cores do acampamento e o nome do evento",
          ...input,
        }),
      );
    return bytes ? attach(test, "image", bytes) : test;
  }

  function platformDecision(id: string, data: object, options: Buffer[] = []) {
    const test = http
      .post(`${adminPath}/${id}/decision`)
      .set(authorization("admin"))
      .field("data", JSON.stringify(data));
    for (const option of options) attach(test, "images", option);
    return test;
  }

  function organizationDecision(
    id: string,
    data: object,
    org = organizationId,
    actor = "admin",
  ) {
    return http
      .post(`${orgPath(org)}/${id}/decision`)
      .set(authorization(actor))
      .send(data);
  }

  it("limita o piloto à administração e isola a organização e suas campanhas", async () => {
    await http.get(orgPath(organizationId)).expect(401);
    for (const role of [
      "participant",
      "secretary",
      "coordinator",
      "other",
      "organizer",
    ]) {
      await http
        .get(orgPath(organizationId))
        .set(authorization(role))
        .expect(403);
    }
    await http.get(adminPath).set(authorization("organizer")).expect(403);
    await sendArtwork({}, image, "organizer").expect(403);
    await organizationDecision(
      randomUUID(),
      {},
      organizationId,
      "organizer",
    ).expect(403);
    const result = await http
      .get(orgPath(organizationId))
      .set(authorization("admin"))
      .expect(200);
    expect(result.body.events).toEqual([
      expect.objectContaining({
        id: eventId,
        kinds: expect.arrayContaining(["VOLUNTEER", "CAMPER"]),
      }),
    ]);
    const uploadCount = upload.mock.calls.length;
    await sendArtwork({ eventId: otherEventId }).expect(404);
    await http
      .post(orgPath(otherOrganizationId))
      .set(authorization("admin"))
      .field(
        "data",
        JSON.stringify({
          eventId: otherEventId,
          kind: "CAMPER",
          requestType: "CREATE",
          title: "Medalha sem campanha",
          brief: "Pedido de teste para uma campanha que não existe",
        }),
      )
      .expect(422);
    await sendArtwork(
      {},
      Buffer.from("arquivo de texto com extensão PNG"),
    ).expect(422);
    expect(upload).toHaveBeenCalledTimes(uploadCount);
  });

  it("revisa a arte enviada e preserva a medalha aprovada durante uma substituição", async () => {
    const initial = (await sendArtwork().expect(201)).body;
    expect(initial).toMatchObject({
      status: "ADMIN_REVIEW",
      publishedDesign: null,
    });
    expect(initial.designs).toHaveLength(1);
    const [lastUpload] = upload.mock.calls.slice(-1);
    expect((await sharp(lastUpload[1]).metadata()).format).toBe("webp");

    const queue = await http
      .get(adminPath)
      .set(authorization("admin"))
      .expect(200);
    expect(queue.body.items).toContainEqual(
      expect.objectContaining({ id: initial.id }),
    );

    const returned = (
      await platformDecision(initial.id, {
        action: "REQUEST_CHANGES",
        note: "Aumentar o texto da edição",
        revision: initial.revision,
      }).expect(200)
    ).body;
    expect(returned.status).toBe("ORG_CHANGES");

    const uploadsBefore = files.size;
    await sendArtwork({ revision: initial.revision }).expect(409);
    expect(files.size).toBe(uploadsBefore);
    const submitted = (
      await sendArtwork({ revision: returned.revision }).expect(201)
    ).body;
    expect(submitted.id).toBe(initial.id);
    expect(submitted.round).toBeGreaterThan(initial.round);
    expect(submitted.designs).toHaveLength(1);

    const publication = (
      await platformDecision(initial.id, {
        action: "APPROVE",
        designId: submitted.designs[0].id,
        revision: submitted.revision,
      }).expect(200)
    ).body;
    expect(publication).toMatchObject({
      status: "APPROVED",
      publishedDesign: { id: submitted.designs[0].id },
    });
    const replacement = (
      await sendArtwork({ revision: publication.revision }).expect(201)
    ).body;
    expect(replacement).toMatchObject({
      status: "ADMIN_REVIEW",
      publishedDesign: { id: publication.publishedDesign.id },
    });
    expect(replacement.designs[0].id).not.toBe(publication.publishedDesign.id);
    expect(
      await db.eventMedalDesign.count({ where: { workflowId: initial.id } }),
    ).toBe(3);
  });

  it("aprova uma entre várias propostas e mantém a distribuição separada", async () => {
    const initial = (
      await sendArtwork(
        {
          kind: "CAMPER",
          requestType: "CREATE",
          title: "Medalha de Campista",
          brief:
            "Solicito uma medalha azul com a data da edição e a cruz do evento",
        },
        null,
      ).expect(201)
    ).body;
    expect(initial).toMatchObject({
      status: "ADMIN_REVIEW",
      designs: [],
      publishedDesign: null,
    });

    const proposal = (
      await platformDecision(
        initial.id,
        {
          action: "PROPOSE",
          revision: initial.revision,
          labels: ["Escudo azul", "Medalha dourada"],
        },
        [image, image],
      ).expect(200)
    ).body;
    expect(proposal).toMatchObject({
      status: "ORG_REVIEW",
      publishedDesign: null,
    });
    expect(proposal.designs).toHaveLength(2);

    const approval = {
      action: "APPROVE",
      designId: proposal.designs[1].id,
      revision: proposal.revision,
    };
    await organizationDecision(
      initial.id,
      approval,
      otherOrganizationId,
    ).expect(404);
    await organizationDecision(
      initial.id,
      approval,
      organizationId,
      "organizer",
    ).expect(403);

    const feedback = (
      await organizationDecision(initial.id, {
        action: "REQUEST_CHANGES",
        note: "Incluir o ano da edição abaixo da cruz",
        revision: proposal.revision,
      }).expect(200)
    ).body;
    expect(feedback.status).toBe("ADMIN_CHANGES");
    await organizationDecision(initial.id, approval).expect(409);

    const revised = (
      await platformDecision(
        initial.id,
        {
          action: "PROPOSE",
          revision: feedback.revision,
          labels: ["Escudo com ano", "Medalha com ano"],
        },
        [image, image],
      ).expect(200)
    ).body;
    expect(revised.round).toBeGreaterThan(proposal.round);
    const selected = {
      ...approval,
      designId: revised.designs[1].id,
      revision: revised.revision,
    };
    const results = await Promise.all([
      organizationDecision(initial.id, selected),
      organizationDecision(initial.id, selected),
    ]);
    expect(results.map((value) => value.status).sort()).toEqual([200, 409]);
    expect(results.find((value) => value.status === 200)?.body).toMatchObject({
      status: "APPROVED",
      publishedDesign: { id: selected.designId },
    });
    const trail = await db.auditLog.findMany({
      where: { entityId: initial.id },
      select: { actorId: true, details: true },
    });
    expect(trail).toHaveLength(5);
    expect(trail.every(({ actorId }) => actorId === users.admin.id)).toBe(true);
    expect(trail).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          details: expect.objectContaining({
            platformPilot: true,
            workflowSide: "ORGANIZATION",
          }),
        }),
        expect.objectContaining({
          details: expect.objectContaining({
            platformPilot: true,
            workflowSide: "ADMIN",
          }),
        }),
      ]),
    );
    expect(
      await db.eventMedalDesign.count({ where: { workflowId: initial.id } }),
    ).toBe(4);
    expect(
      await db.attendanceRecord.count({ where: { releasedAt: { not: null } } }),
    ).toBe(0);
    await http
      .get("/api/v1/me/event-medals")
      .set(authorization("participant"))
      .expect(200, []);
  });
});
