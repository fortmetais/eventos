import { randomUUID } from "node:crypto";
import { PrismaClient, type CampaignKind } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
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
