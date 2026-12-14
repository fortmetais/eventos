import { randomUUID } from "node:crypto";
import { PrismaClient, type CampaignKind } from "@prisma/client";
import sharp from "sharp";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { VerifiedIdentity } from "../src/core/auth.js";
import { EventAttendanceService } from "../src/modules/event-attendance/event-attendance.service.js";

const url = process.env.TEST_EVENT_ATTENDANCE_DATABASE_URL;

(url ? describe : describe.skip)(
  "Conferência de presença no PostgreSQL",
  () => {
    if (url) {
      const { hostname, pathname } = new URL(url);
      if (
        !["127.0.0.1", "localhost"].includes(hostname) ||
        pathname !== "/fac_event_attendance_tests"
      )
        throw new Error(
          "Use somente fac_event_attendance_tests local e descartável.",
        );
    }

    const db = new PrismaClient({
      datasourceUrl:
        url ?? "postgresql://test@127.0.0.1:1/fac_event_attendance_tests",
    });
    afterAll(() => db.$disconnect());

    function achievementsHttp(
      users: Record<string, VerifiedIdentity>,
      now = () => new Date("2027-02-10T02:59:59.000Z"),
      storage?: NonNullable<Parameters<typeof createApp>[0]>["storage"],
    ) {
      return request(
        createApp({
          db,
          rateLimits: false,
          eventAttendance: { live: false },
          platformAchievementsNow: now,
          resolveIdentity: async (token) => users[token] ?? null,
          storage,
        }),
      );
    }

    async function achievementAccount(createdAt: string) {
      return db.account.create({
        data: {
          id: randomUUID(),
          email: `achievement-${randomUUID()}@attendance.test`,
          createdAt: new Date(createdAt),
        },
      });
    }

    const achievementsPath = "/api/v1/me/platform-achievements";

    it("concede Pioneiro a quem criou a conta em 2026 no horário de São Paulo", async () => {
      const legacy = await achievementAccount("2027-01-01T02:59:59.999Z");
      const boundary = await achievementAccount("2027-01-01T03:00:00.000Z");
      const firstAccessLater = await achievementAccount(
        "2027-01-02T12:00:00.000Z",
      );
      const before2026 = await achievementAccount("2026-01-01T02:59:59.999Z");
      const firstDay2026 = await achievementAccount("2026-01-01T03:00:00.000Z");
      const http = achievementsHttp({
        legacy: { id: legacy.id, email: legacy.email },
        boundary: { id: boundary.id, email: boundary.email },
        before2026,
        firstDay2026,
        registeredEarlier: {
          id: firstAccessLater.id,
          email: firstAccessLater.email,
          createdAt: "2027-01-01T02:59:59.999Z",
        },
        registeredAtBoundary: {
          id: legacy.id,
          email: legacy.email,
          createdAt: "2027-01-01T03:00:00.000Z",
        },
      });
      await http.get(achievementsPath).expect(401);
      for (const [token, pioneer] of [
        ["legacy", true],
        ["boundary", false],
        ["registeredEarlier", true],
        ["registeredAtBoundary", false],
        ["before2026", false],
        ["firstDay2026", true],
      ] as const) {
        const { body } = await http
          .get(achievementsPath)
          .set("Authorization", `Bearer ${token}`)
          .expect(200);
        expect(body).toMatchObject({
          pioneer,
          volunteerEvents: 0,
          camperEvents: 0,
        });
        expect(
          body.items.some((item: { key: string }) => item.key === "pioneer"),
        ).toBe(pioneer);
      }
    });

    it("conta participações oficiais por evento e categoria sem depender da entrega da medalha", async () => {
      const participant = await achievementAccount("2027-01-02T12:00:00.000Z");
      const other = await achievementAccount("2027-01-02T12:00:00.000Z");
      const reviewer = await achievementAccount("2027-01-02T12:00:00.000Z");
      const organization = await db.organization.create({
        data: {
          name: "Conquistas teste",
          city: "Loanda",
          state: "PR",
          contact: "Fictício",
        },
      });
      const type = await db.eventType.create({
        data: { organizationId: organization.id, name: "Acampamento" },
      });
      const firstDay = new Date("2027-02-05");
      const secondDay = new Date("2027-02-06");
      const reviewedAt = new Date("2027-02-08T14:00:00.000Z");

      async function createEvent(
        name: string,
        endsAt: string,
        mode: "LIVE" | "TEST" = "LIVE",
      ) {
        const event = await db.event.create({
          data: {
            organizationId: organization.id,
            typeId: type.id,
            name,
            description: "Fictício",
            location: "Local de teste",
            city: organization.city,
            startsAt: firstDay,
            endsAt: new Date(endsAt),
            status: "PUBLISHED",
          },
        });
        const edition = await db.attendanceEdition.create({
          data: { eventId: event.id, mode },
        });
        return { event, edition };
      }

      type Mark = { date: Date; arrival?: boolean; participation?: boolean };
      async function addParticipation(
        eventFixture: Awaited<ReturnType<typeof createEvent>>,
        kind: CampaignKind,
        days: Mark[],
        options: {
          accountId?: string;
          review?: "APPROVED" | "DENIED" | null;
        } = {},
      ) {
        const { event, edition } = eventFixture;
        const campaign = await db.campaign.upsert({
          where: { eventId_kind: { eventId: event.id, kind } },
          update: {},
          create: {
            eventId: event.id,
            kind,
            opensAt: new Date("2027-01-01"),
            closesAt: new Date("2027-02-01"),
            paused: true,
          },
        });
        const form = await db.formVersion.upsert({
          where: {
            campaignId_version: { campaignId: campaign.id, version: 1 },
          },
          update: {},
          create: { campaignId: campaign.id, version: 1, config: {} },
        });
        const person = await db.person.create({
          data: {
            organizationId: organization.id,
            name: "Pessoa fictícia",
            birthDate: new Date("1990-01-01"),
            phone: "44999999999",
          },
        });
        const registration = await db.registration.create({
          data: {
            accountId: options.accountId ?? participant.id,
            protocol: `TESTE-${randomUUID()}`,
            personId: person.id,
            campaignId: campaign.id,
            formVersionId: form.id,
            origin: "IMPORT",
            importData: { original: {} },
            snapshot: {},
            status: "APPROVED",
          },
        });
        const review =
          options.review === undefined ? "APPROVED" : options.review;
        return db.attendanceRecord.create({
          data: {
            editionId: edition.id,
            registrationId: registration.id,
            review,
            reviewedBy: review ? reviewer.id : null,
            reviewedAt: review ? reviewedAt : null,
            reviewReason:
              review === "DENIED" ? "Presença não validada no teste." : null,
            days: {
              create: days.map((day) => ({ ...day, markedBy: reviewer.id })),
            },
          },
        });
      }

      const volunteer = [{ date: firstDay, participation: true }];
      const camper = [
        { date: firstDay, arrival: true },
        { date: secondDay, participation: true },
      ];
      const duplicate = await createEvent("Primeira edição", "2027-02-08");
      await addParticipation(duplicate, "VOLUNTEER", volunteer);
      await addParticipation(duplicate, "VOLUNTEER", volunteer);
      await addParticipation(duplicate, "CAMPER", camper);
      await addParticipation(
        await createEvent("Segunda edição", "2027-02-08"),
        "VOLUNTEER",
        volunteer,
      );

      await addParticipation(
        await createEvent("Simulação", "2027-02-08", "TEST"),
        "VOLUNTEER",
        volunteer,
      );
      await addParticipation(
        await createEvent("Inscrição aprovada", "2027-02-08"),
        "VOLUNTEER",
        [],
        { review: null },
      );
      await addParticipation(
        await createEvent("Revisão negada", "2027-02-08"),
        "VOLUNTEER",
        volunteer,
        { review: "DENIED" },
      );
      await addParticipation(
        await createEvent("Só a chegada", "2027-02-08"),
        "CAMPER",
        [camper[0]],
      );
      await addParticipation(
        await createEvent("Outra conta", "2027-02-08"),
        "VOLUNTEER",
        volunteer,
        { accountId: other.id },
      );
      await addParticipation(
        await createEvent("Ainda em andamento", "2027-02-09"),
        "CAMPER",
        camper,
      );

      let now = new Date("2027-02-10T02:59:59.999Z");
      const http = achievementsHttp({ participant, other }, () => now);
      await http
        .get(achievementsPath)
        .set("Authorization", "Bearer participant")
        .expect(200)
        .expect(({ body }) =>
          expect(body).toMatchObject({
            pioneer: false,
            volunteerEvents: 2,
            camperEvents: 1,
          }),
        );
      await http
        .get(achievementsPath)
        .set("Authorization", "Bearer other")
        .expect(200)
        .expect(({ body }) =>
          expect(body).toMatchObject({
            pioneer: false,
            volunteerEvents: 1,
            camperEvents: 0,
          }),
        );

      now = new Date("2027-02-10T03:00:00.000Z");
      await http
        .get(achievementsPath)
        .set("Authorization", "Bearer participant")
        .expect(200)
        .expect(({ body }) =>
          expect(body).toMatchObject({
            pioneer: false,
            volunteerEvents: 2,
            camperEvents: 2,
          }),
        );
    });

    it("permite administrar metas e artes sem expor configurações desativadas", async () => {
      const admin = await db.account.create({
        data: {
          id: randomUUID(),
          email: "admin-conquistas@attendance.test",
          platformAdmin: true,
        },
      });
      const participant = await achievementAccount("2027-02-06T15:00:00.000Z");
      const organizer = await achievementAccount("2027-02-06T16:00:00.000Z");
      const organization = await db.organization.create({
        data: {
          name: "Organização de teste de conquistas",
          city: "Loanda",
          state: "PR",
          contact: "Fictício",
        },
      });
      await db.membership.create({
        data: {
          organizationId: organization.id,
          accountId: organizer.id,
          role: "ORGANIZER",
          active: true,
        },
      });
      const images = new Map<string, Buffer>();
      const http = achievementsHttp(
        { admin, participant, organizer },
        undefined,
        {
          upload: async (key, buffer) => {
            images.set(key, buffer);
          },
          remove: async (key) => {
            images.delete(key);
          },
          signedUrl: async (key) => `https://images.test/${key}?signature=test`,
        },
      );
      const path = "/api/v1/admin/platform-achievements";
      const asAdmin = { Authorization: "Bearer admin" };
      const asParticipant = { Authorization: "Bearer participant" };
      const asOrganizer = { Authorization: "Bearer organizer" };
      await http.get(path).expect(401);
      await http.get(path).set(asParticipant).expect(403);
      await http.post(path).set(asParticipant).field("data", "{}").expect(403);
      await http.get(path).set(asOrganizer).expect(403);
      await http.post(path).set(asOrganizer).field("data", "{}").expect(403);
      const { body: defaults } = await http.get(path).set(asAdmin).expect(200);
      expect(defaults.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: "pioneer",
            description: "Para quem criou sua conta em 2026",
            startsOn: "2026-01-01",
            endsOn: "2026-12-31",
          }),
          expect.objectContaining({
            key: "volunteer",
            milestones: [1, 3, 5, 10, 25],
          }),
          expect.objectContaining({
            key: "camper",
            milestones: [1, 3, 5, 10, 25],
          }),
        ]),
      );
      const input = {
        title: "Primeira turma de fevereiro",
        description: "Conta criada em fevereiro de 2027",
        kind: "ACCOUNT_CREATED",
        startsOn: "2027-02-01",
        endsOn: "2027-02-28",
        active: true,
      };
      await http
        .post(path)
        .set(asAdmin)
        .field("data", JSON.stringify({ ...input, endsOn: "2027-01-01" }))
        .expect(422);
      const image = await sharp({
        create: { width: 64, height: 64, channels: 3, background: "#5446b9" },
      })
        .png()
        .toBuffer();
      const { body: created } = await http
        .post(path)
        .set(asAdmin)
        .field("data", JSON.stringify(input))
        .attach("image", image, {
          filename: "conquista.png",
          contentType: "image/png",
        })
        .expect(201);
      expect(created).toMatchObject({
        title: input.title,
        kind: input.kind,
        active: true,
        imageUrl: expect.stringContaining("https://images.test/"),
      });
      expect(images.size).toBe(1);
      const { body: profile } = await http
        .get(achievementsPath)
        .set(asParticipant)
        .expect(200);
      expect(profile.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: created.id, earned: true }),
        ]),
      );

      const deactivate = {
        ...input,
        active: false,
        revision: created.revision,
      };
      for (const authorization of [asParticipant, asOrganizer]) {
        await http
          .put(`${path}/${created.id}`)
          .set(authorization)
          .field("data", JSON.stringify(deactivate))
          .expect(403);
      }
      await expect(
        db.platformAchievement.findUnique({
          where: { id: created.id },
          select: { active: true, revision: true },
        }),
      ).resolves.toEqual({ active: true, revision: created.revision });
      await http
        .put(`${path}/${created.id}`)
        .set(asAdmin)
        .field("data", JSON.stringify(deactivate))
        .expect(200);
      await http
        .put(`${path}/${created.id}`)
        .set(asAdmin)
        .field("data", JSON.stringify(deactivate))
        .expect(409);
      const { body: updated } = await http
        .get(achievementsPath)
        .set(asParticipant)
        .expect(200);
      expect(
        updated.items.some((item: { id: string }) => item.id === created.id),
      ).toBe(false);
    });

    it("mantém o piloto separado, exige revisão e libera uma medalha por pessoa e categoria", async () => {
      const actor = await db.account.create({
        data: {
          id: randomUUID(),
          email: "admin@attendance.test",
          platformAdmin: true,
        },
      });
      const participant = await db.account.create({
        data: { id: randomUUID(), email: "campista@attendance.test" },
      });
      const org = await db.organization.create({
        data: {
          name: "FAC teste",
          city: "Loanda",
          state: "PR",
          contact: "Fictício",
        },
      });
      const type = await db.eventType.create({
        data: { organizationId: org.id, name: "FAC" },
      });
      const event = await db.event.create({
        data: {
          organizationId: org.id,
          typeId: type.id,
          name: "FAC piloto",
          description: "Fictício",
          location: "Local",
          city: "Loanda",
          startsAt: new Date("2027-02-05"),
          endsAt: new Date("2027-02-09"),
          status: "PUBLISHED",
        },
      });
      const target = { eventId: event.id, organizationId: org.id };
      const service = new EventAttendanceService(db, {
        eventId: event.id,
        now: () => new Date("2026-12-14T12:00:00Z"),
      });
      const live = new EventAttendanceService(db, {
        eventId: event.id,
        live: true,
        now: () => new Date("2026-12-14T12:00:00Z"),
      });

      async function addRegistration(
        kind: CampaignKind,
        accountId: string,
        duplicate = false,
      ) {
        const campaign = await db.campaign.create({
          data: {
            eventId: event.id,
            kind,
            opensAt: new Date("2026-01-01"),
            closesAt: new Date("2027-01-01"),
            capacity: 30,
            paused: true,
          },
        });
        const form = await db.formVersion.create({
          data: { campaignId: campaign.id, version: 1, config: {} },
        });
        const copies = duplicate ? 2 : 1;
        const registrations = [];
        for (let index = 0; index < copies; index++) {
          const person = await db.person.create({
            data: {
              organizationId: org.id,
              name: `Participante ${index}`,
              birthDate: new Date("1990-01-01"),
              phone: "44999999999",
            },
          });
          registrations.push(
            await db.registration.create({
              data: {
                accountId,
                protocol: `TESTE-${randomUUID()}`,
                personId: person.id,
                campaignId: campaign.id,
                formVersionId: form.id,
                origin: "IMPORT",
                importData: { original: { privateAnswer: "RESPOSTA_PRIVADA" } },
                snapshot: { privateAnswer: "RESPOSTA_PRIVADA" },
                status: "APPROVED",
              },
            }),
          );
        }
        return registrations;
      }

      const [servo, repeatedServo] = await addRegistration(
        "VOLUNTEER",
        actor.id,
        true,
      );
      const [campista] = await addRegistration("CAMPER", participant.id);
      const pilot = { mode: "TEST" };
      const arrival = {
        ...pilot,
        arrival: true,
        participation: false,
        absent: false,
      };
      const activity = {
        ...pilot,
        arrival: false,
        participation: true,
        absent: false,
      };
      const approve = { ...pilot, decision: "APPROVED" };

      const before = await service.list(target, { kind: "CAMPER" });
      expect(before).toMatchObject({
        mode: "TEST",
        revision: 0,
        canRelease: false,
      });
      expect(before.dates).toEqual([
        "2027-02-05",
        "2027-02-06",
        "2027-02-07",
        "2027-02-08",
        "2027-02-09",
      ]);
      expect(before.items.map(({ registrationId }) => registrationId)).toEqual([
        campista.id,
      ]);
      expect(JSON.stringify(before)).not.toContain("RESPOSTA_PRIVADA");
      await expect(
        service.list(
          { ...target, organizationId: randomUUID() },
          { kind: "CAMPER" },
        ),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        live.mark(target, actor.id, campista.id, before.dates[0], {
          ...arrival,
          mode: "LIVE",
          revision: 0,
        }),
      ).rejects.toMatchObject({ status: 422 });
      await expect(
        live.release(target, actor.id, {
          ...pilot,
          kind: "CAMPER",
          revision: 0,
        }),
      ).rejects.toMatchObject({ status: 409 });

      const [firstDay, secondDay] = before.dates;
      const first = await service.mark(
        target,
        actor.id,
        campista.id,
        firstDay,
        { ...arrival, revision: 0 },
      );
      await expect(
        service.review(target, actor.id, campista.id, {
          ...approve,
          revision: first.revision,
        }),
      ).rejects.toMatchObject({ status: 422 });

      const writes = await Promise.allSettled([
        service.mark(target, actor.id, campista.id, secondDay, {
          ...activity,
          revision: first.revision,
        }),
        service.mark(target, actor.id, servo.id, firstDay, {
          ...activity,
          revision: first.revision,
        }),
      ]);
      expect(
        writes.filter((write) => write.status === "fulfilled"),
      ).toHaveLength(1);
      expect(writes.find((write) => write.status === "rejected")).toMatchObject(
        { reason: { status: 409 } },
      );

      const current = await service.list(target, { kind: "CAMPER" });
      const withActivity = await service.mark(
        target,
        actor.id,
        campista.id,
        secondDay,
        { ...activity, revision: current.revision },
      );
      const reviewed = await service.review(target, actor.id, campista.id, {
        ...approve,
        revision: withActivity.revision,
      });
      const corrected = await service.mark(
        target,
        actor.id,
        campista.id,
        secondDay,
        {
          ...activity,
          evidence: "Confirmado na lista da atividade",
          revision: reviewed.revision,
        },
      );
      expect(await service.list(target, { kind: "CAMPER" })).toMatchObject({
        canRelease: false,
        items: [{ review: null }],
      });
      await expect(
        service.release(target, actor.id, {
          ...pilot,
          kind: "CAMPER",
          revision: corrected.revision,
        }),
      ).resolves.toMatchObject({ released: 0 });

      let { revision } = await service.review(target, actor.id, campista.id, {
        ...approve,
        revision: corrected.revision,
      });
      ({ revision } = await service.release(target, actor.id, {
        ...pilot,
        kind: "CAMPER",
        revision,
      }));
      for (const registration of [servo, repeatedServo]) {
        ({ revision } = await service.mark(
          target,
          actor.id,
          registration.id,
          firstDay,
          { ...activity, revision },
        ));
        ({ revision } = await service.review(
          target,
          actor.id,
          registration.id,
          { ...approve, revision },
        ));
      }
      const release = await service.release(target, actor.id, {
        ...pilot,
        kind: "VOLUNTEER",
        revision,
      });
      expect(release).toMatchObject({ released: 1, skippedDuplicates: 1 });
      await expect(
        service.release(target, actor.id, {
          ...pilot,
          kind: "VOLUNTEER",
          revision: release.revision,
        }),
      ).resolves.toMatchObject({ released: 0 });

      await expect(service.medals(actor.id, true)).resolves.toMatchObject([
        { eventId: event.id, kind: "VOLUNTEER", mode: "TEST" },
      ]);
      await expect(service.medals(participant.id, false)).resolves.toEqual([]);
      await expect(live.medals(actor.id, true)).resolves.toEqual([]);
      await expect(
        db.attendanceEdition.findMany({
          where: { eventId: event.id },
          select: { mode: true },
        }),
      ).resolves.toEqual([{ mode: "TEST" }]);
      await expect(
        db.registration.findUnique({
          where: { id: campista.id },
          select: { status: true },
        }),
      ).resolves.toEqual({ status: "APPROVED" });

      const workflow = await db.eventMedalWorkflow.create({
        data: {
          eventId: event.id,
          kind: "CAMPER",
          requestType: "SUBMIT",
          status: "ADMIN_REVIEW",
          title: "Medalha de participação",
          brief: "Arte oficial do evento",
          createdBy: actor.id,
        },
      });
      const design = await db.eventMedalDesign.create({
        data: {
          workflowId: workflow.id,
          round: 1,
          source: "ORGANIZATION",
          label: "Campista — edição de teste",
          storageKey: "medals/campista.webp",
          createdBy: actor.id,
        },
      });
      await db.eventMedalWorkflow.update({
        where: { id: workflow.id },
        data: {
          status: "APPROVED",
          publishedDesignId: design.id,
        },
      });
      const official = new EventAttendanceService(db, {
        live: true,
        now: () => new Date("2027-02-10T12:00:00Z"),
        storage: {
          upload: async () => {},
          remove: async () => {},
          signedUrl: async (key) => `https://storage.test/${key}`,
        },
      });
      const officialCampers = await official.list(target, { kind: "CAMPER" });
      expect(officialCampers).toMatchObject({
        mode: "LIVE",
        revision: 0,
        medalDesignId: design.id,
        medalAvailable: true,
        canRelease: false,
      });
      expect(await official.list(target, { kind: "VOLUNTEER" })).toMatchObject({
        medalAvailable: false,
        canRelease: false,
      });
      await expect(official.medals(participant.id, false)).resolves.toEqual([]);

      const mark = await official.mark(
        target,
        actor.id,
        campista.id,
        firstDay,
        { ...arrival, mode: "LIVE", participation: true, revision: 0 },
      );
      const checked = await official.review(target, actor.id, campista.id, {
        ...approve,
        mode: "LIVE",
        revision: mark.revision,
      });
      const releaseBody = {
        mode: "LIVE",
        kind: "CAMPER",
        revision: checked.revision,
      };
      await expect(
        official.release(target, actor.id, {
          ...releaseBody,
          medalDesignId: randomUUID(),
        }),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        official.release(target, actor.id, {
          ...releaseBody,
          medalDesignId: design.id,
        }),
      ).resolves.toMatchObject({ released: 1 });

      const updatedDesign = await db.eventMedalDesign.create({
        data: {
          workflowId: workflow.id,
          round: 2,
          source: "ADMIN",
          label: "Arte nova",
          storageKey: "medals/campista-nova.webp",
          createdBy: actor.id,
        },
      });
      await db.eventMedalWorkflow.update({
        where: { id: workflow.id },
        data: { publishedDesignId: updatedDesign.id, round: 2 },
      });
      await expect(
        official.medals(participant.id, false),
      ).resolves.toMatchObject([
        {
          eventId: event.id,
          kind: "CAMPER",
          mode: "LIVE",
          title: design.label,
          imageUrl: "https://storage.test/medals/campista.webp",
        },
      ]);
      await expect(official.medals(actor.id, true)).resolves.toEqual([]);
      await expect(
        service.medals(participant.id, false),
      ).resolves.toMatchObject([
        {
          eventId: event.id,
          kind: "CAMPER",
          mode: "LIVE",
          title: design.label,
        },
      ]);
    });
  },
);
