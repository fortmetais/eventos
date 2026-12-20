import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

const url = process.env.TEST_MEETINGS_DATABASE_URL;
(url ? describe : describe.skip)(
  "Reuniões: integridade no banco descartável",
  () => {
    if (
      url &&
      (!["localhost", "127.0.0.1"].includes(new URL(url).hostname) ||
        new URL(url).pathname !== "/fac_meetings_tests")
    )
      throw new Error("Use somente fac_meetings_tests local e descartável.");
    const db = new PrismaClient({
      datasourceUrl: url ?? "postgresql://test@127.0.0.1:1/fac_meetings_tests",
    });
    let organizationId: string;
    let otherOrganizationId: string;
    let eventId: string;
    let otherEventId: string;
    let departmentId: string;
    let otherDepartmentId: string;
    let camperTeamId: string;
    let accountId: string;
    let personId: string;
    let registrationId: string;
    let otherRegistrationId: string;
    let otherPersonId: string;

    beforeAll(async () => {
      accountId = (
        await db.account.create({
          data: {
            id: randomUUID(),
            email: `meetings-${randomUUID()}@example.test`,
          },
        })
      ).id;
      const organization = (name: string) =>
        db.organization.create({
          data: {
            name,
            city: "Loanda",
            state: "PR",
            contact: "Dados fictícios",
          },
        });
      organizationId = (await organization("Organização das reuniões")).id;
      otherOrganizationId = (
        await organization("Outra organização das reuniões")
      ).id;
      const type = await db.eventType.create({
        data: { organizationId, name: `FAC ${randomUUID()}` },
      });
      const event = (name: string) =>
        db.event.create({
          data: {
            organizationId,
            typeId: type.id,
            name,
            description: "Dados fictícios",
            location: "Local fictício",
            city: "Loanda",
            startsAt: new Date("2027-02-05"),
            endsAt: new Date("2027-02-09"),
          },
        });
      eventId = (await event("Evento das reuniões")).id;
      otherEventId = (await event("Outro evento das reuniões")).id;
      departmentId = (
        await db.team.create({
          data: { eventId, name: "SECRETARIA", capacity: 10 },
        })
      ).id;
      otherDepartmentId = (
        await db.team.create({
          data: { eventId: otherEventId, name: "SECRETARIA", capacity: 10 },
        })
      ).id;
      const createRegistration = async (targetEventId: string) => {
        const campaign = await db.campaign.create({
          data: {
            eventId: targetEventId,
            kind: "VOLUNTEER",
            opensAt: new Date("2026-01-01"),
            closesAt: new Date("2027-01-01"),
            capacity: 20,
          },
        });
        const form = await db.formVersion.create({
          data: { campaignId: campaign.id, version: 1, config: {} },
        });
        const person = await db.person.create({
          data: {
            organizationId,
            name: "Pessoa importada",
            birthDate: new Date("1990-01-01"),
            phone: "44999999999",
          },
        });
        return db.registration.create({
          data: {
            protocol: `MEETING-${randomUUID()}`,
            origin: "IMPORT",
            importData: { original: { nome: person.name }, pending: [] },
            personId: person.id,
            campaignId: campaign.id,
            formVersionId: form.id,
            snapshot: {},
            teamId:
              targetEventId === eventId ? departmentId : otherDepartmentId,
            status: "APPROVED",
          },
        });
      };
      const registration = await createRegistration(eventId);
      personId = registration.personId;
      registrationId = registration.id;
      otherRegistrationId = (await createRegistration(otherEventId)).id;
      otherPersonId = (
        await db.person.create({
          data: {
            organizationId: otherOrganizationId,
            name: "Pessoa de outra organização",
            birthDate: new Date("1990-01-01"),
            phone: "44999999999",
          },
        })
      ).id;
      const camperCampaign = await db.campaign.create({
        data: {
          eventId,
          kind: "CAMPER",
          opensAt: new Date("2026-01-01"),
          closesAt: new Date("2027-01-01"),
          capacity: 20,
        },
      });
      camperTeamId = (
        await db.camperTeam.create({
          data: { campaignId: camperCampaign.id, name: "Azul", capacity: 10 },
        })
      ).id;
    });
    afterAll(async () => db.$disconnect());
    const meetingData = () => ({
      organizationId,
      eventId,
      groupKind: "DEPARTMENT",
      departmentId,
      title: "Preparação da equipe",
      startsAt: new Date("2026-12-12T17:00:00.000Z"),
      createdBy: accountId,
      updatedBy: accountId,
    });
    const attendeeData = (meetingId: string) => ({
      meetingId,
      identityKey: `person:${personId}`,
      personId,
      registrationId,
      nameSnapshot: "Pessoa importada",
      protocolSnapshot: "Protocolo histórico",
      groupLabelSnapshot: "SECRETARIA",
    });

    it("mantém tabelas e funções privadas, com RLS e sem execução pública privilegiada", async () => {
      const tables = await db.$queryRaw<{ name: string; rls: boolean }[]>`
      SELECT c.relname AS name,c.relrowsecurity AS rls FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='eventos' AND c.relname IN ('reunioes','participantes_reuniao','departamentos_reuniao')`;
      expect(tables).toHaveLength(3);
      expect(tables.every((row) => row.rls)).toBe(true);
      const grants = await db.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) p
      LEFT JOIN pg_roles r ON r.oid=p.grantee
      WHERE n.nspname='eventos' AND c.relname IN ('reunioes','participantes_reuniao','departamentos_reuniao')
        AND (p.grantee=0 OR r.rolname IN ('anon','authenticated'))`;
      expect(Number(grants[0].count)).toBe(0);
      const functions = await db.$queryRaw<
        { privileged: boolean; publicExecute: boolean }[]
      >`
      SELECT p.prosecdef AS privileged,EXISTS(
        SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
        LEFT JOIN pg_roles r ON r.oid=a.grantee
        WHERE a.privilege_type='EXECUTE' AND (a.grantee=0 OR r.rolname IN ('anon','authenticated'))
      ) AS "publicExecute" FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='eventos' AND p.proname IN ('validar_escopo_reuniao','validar_participante_reuniao','validar_departamento_reuniao','validar_departamento_participante_reuniao')`;
      expect(functions).toHaveLength(4);
      expect(
        functions.every((row) => !row.privileged && !row.publicExecute),
      ).toBe(true);
    });

    it("aceita preparação antes do evento e mantém o instante e o fuso de Brasília", async () => {
      const meeting = await db.eventMeeting.create({ data: meetingData() });
      expect(meeting.startsAt.toISOString()).toBe("2026-12-12T17:00:00.000Z");
      expect(meeting.timeZone).toBe("America/Sao_Paulo");
      expect(meeting.status).toBe("OPEN");
      await expect(
        db.eventMeeting.create({ data: { ...meetingData(), timeZone: "UTC" } }),
      ).rejects.toThrow();
    });

    it("bloqueia misturas entre organizações, eventos e tipos de grupo", async () => {
      await expect(
        db.eventMeeting.create({
          data: { ...meetingData(), organizationId: otherOrganizationId },
        }),
      ).rejects.toThrow();
      await expect(
        db.eventMeeting.create({
          data: { ...meetingData(), departmentId: otherDepartmentId },
        }),
      ).rejects.toThrow();
      await expect(
        db.eventMeeting.create({ data: { ...meetingData(), camperTeamId } }),
      ).rejects.toThrow();
      await expect(
        db.eventMeeting.create({
          data: { ...meetingData(), groupKind: "COORDINATORS" },
        }),
      ).rejects.toThrow();
      const camper = await db.eventMeeting.create({
        data: {
          ...meetingData(),
          groupKind: "CAMPER_TEAM",
          departmentId: null,
          camperTeamId,
        },
      });
      expect(camper.camperTeamId).toBe(camperTeamId);
    });

    it("impede mover uma reunião existente para outro grupo", async () => {
      const meeting = await db.eventMeeting.create({ data: meetingData() });
      await expect(
        db.eventMeeting.update({
          where: { id: meeting.id },
          data: { groupKind: "COORDINATORS", departmentId: null },
        }),
      ).rejects.toThrow();
      expect(
        (await db.eventMeeting.findUniqueOrThrow({ where: { id: meeting.id } }))
          .departmentId,
      ).toBe(departmentId);
    });

    it("mantém os departamentos adicionais no evento e impede duplicar ou remover um vínculo por exclusão do departamento", async () => {
      const meeting = await db.eventMeeting.create({ data: meetingData() });
      const additional = await db.team.create({
        data: { eventId, name: "COZINHA", capacity: 10 },
      });
      const attach = (meetingId: string, departmentId: string) =>
        db.meetingDepartment.create({ data: { meetingId, departmentId } });
      await expect(attach(meeting.id, departmentId)).rejects.toThrow(
        'code: "23514"',
      );
      await expect(attach(meeting.id, otherDepartmentId)).rejects.toThrow(
        'code: "23514"',
      );

      const coordinatorMeeting = await db.eventMeeting.create({
        data: {
          ...meetingData(),
          groupKind: "COORDINATORS",
          departmentId: null,
        },
      });
      await expect(
        attach(coordinatorMeeting.id, additional.id),
      ).rejects.toThrow('code: "23514"');

      await attach(meeting.id, additional.id);
      await expect(attach(meeting.id, additional.id)).rejects.toMatchObject({
        code: "P2002",
      });
      await expect(
        db.$executeRaw`DELETE FROM eventos.equipes WHERE equipe_id = ${additional.id}::uuid`,
      ).rejects.toMatchObject({
        code: "P2010",
        meta: {
          code: expect.stringMatching(/^(23001|23503)$/),
          message: expect.stringContaining("departamentos_reuniao_departamento_fk"),
        },
      });
      expect(
        await db.meetingDepartment.findMany({
          where: { meetingId: meeting.id },
        }),
      ).toEqual([{ meetingId: meeting.id, departmentId: additional.id }]);
    });

    it("aceita importado sem conta e bloqueia identidade duplicada ou de outro escopo", async () => {
      const meeting = await db.eventMeeting.create({ data: meetingData() });
      const participant = await db.meetingAttendee.create({
        data: attendeeData(meeting.id),
      });
      expect(participant.accountId).toBeNull();
      expect(participant.departmentId).toBe(departmentId);
      await expect(
        db.meetingAttendee.create({ data: attendeeData(meeting.id) }),
      ).rejects.toThrow();
      await expect(
        db.meetingAttendee.create({
          data: {
            ...attendeeData(meeting.id),
            registrationId: otherRegistrationId,
          },
        }),
      ).rejects.toThrow();
      await expect(
        db.meetingAttendee.create({
          data: {
            ...attendeeData(meeting.id),
            identityKey: `person:${otherPersonId}`,
            personId: otherPersonId,
            registrationId: null,
          },
        }),
      ).rejects.toThrow();
      await expect(
        db.meetingAttendee.create({
          data: {
            ...attendeeData(meeting.id),
            identityKey: `account:${accountId}`,
          },
        }),
      ).rejects.toThrow();
    });

    it("restringe o departamento da chamada conjunta aos departamentos selecionados e preserva o vínculo histórico", async () => {
      const meeting = await db.eventMeeting.create({ data: meetingData() });
      const additional = await db.team.create({
        data: { eventId, name: "RECEPÇÃO", capacity: 10 },
      });
      const excluded = await db.team.create({
        data: { eventId, name: "ORIENTAÇÃO", capacity: 10 },
      });
      await db.meetingDepartment.create({
        data: { meetingId: meeting.id, departmentId: additional.id },
      });

      for (const invalidId of [
        null,
        otherDepartmentId,
        excluded.id,
        additional.id,
      ]) {
        await expect(
          db.meetingAttendee.create({
            data: { ...attendeeData(meeting.id), departmentId: invalidId },
          }),
        ).rejects.toThrow('code: "23514"');
      }
      const attendee = await db.meetingAttendee.create({
        data: { ...attendeeData(meeting.id), departmentId },
      });
      expect(attendee.departmentId).toBe(departmentId);
      await expect(
        db.meetingAttendee.update({
          where: { id: attendee.id },
          data: { departmentId: additional.id },
        }),
      ).rejects.toThrow('code: "23514"');
    });

    it("preserva a fotografia e permite chamada após mudanças na inscrição original", async () => {
      const meeting = await db.eventMeeting.create({ data: meetingData() });
      const participant = await db.meetingAttendee.create({
        data: attendeeData(meeting.id),
      });
      await db.registration.update({
        where: { id: registrationId },
        data: { accountId, teamId: null, status: "CANCELLED" },
      });
      await db.person.update({
        where: { id: personId },
        data: { name: "Nome corrigido depois" },
      });
      const marked = await db.meetingAttendee.update({
        where: { id: participant.id },
        data: {
          presence: "PRESENT",
          markedBy: accountId,
          markedAt: new Date(),
          notes: "Registro histórico",
          revision: { increment: 1 },
        },
      });
      expect(marked.nameSnapshot).toBe("Pessoa importada");
      expect(marked.accountId).toBeNull();
      expect(marked.presence).toBe("PRESENT");
      await expect(
        db.meetingAttendee.update({
          where: { id: participant.id },
          data: { excludedAt: new Date() },
        }),
      ).rejects.toThrow();
      await expect(
        db.registration.delete({ where: { id: registrationId } }),
      ).rejects.toThrow();
      await expect(
        db.eventMeeting.delete({ where: { id: meeting.id } }),
      ).rejects.toThrow();
      await db.registration.update({
        where: { id: registrationId },
        data: { accountId: null, teamId: departmentId, status: "APPROVED" },
      });
      await db.person.update({
        where: { id: personId },
        data: { name: "Pessoa importada" },
      });
    });

    it("exige evidência da marcação e protege observações e identidade histórica", async () => {
      const meeting = await db.eventMeeting.create({ data: meetingData() });
      const participant = await db.meetingAttendee.create({
        data: attendeeData(meeting.id),
      });
      await expect(
        db.meetingAttendee.update({
          where: { id: participant.id },
          data: { presence: "ABSENT" },
        }),
      ).rejects.toThrow();
      await expect(
        db.meetingAttendee.update({
          where: { id: participant.id },
          data: { notes: "a".repeat(5001) },
        }),
      ).rejects.toThrow();
      await expect(
        db.meetingAttendee.update({
          where: { id: participant.id },
          data: { accountId },
        }),
      ).rejects.toThrow();
      await db.meetingAttendee.update({
        where: { id: participant.id },
        data: { notes: "Não apagar esta observação" },
      });
      await expect(
        db.meetingAttendee.update({
          where: { id: participant.id },
          data: { excludedAt: new Date() },
        }),
      ).rejects.toThrow();
      expect(
        (
          await db.meetingAttendee.findUniqueOrThrow({
            where: { id: participant.id },
          })
        ).notes,
      ).toBe("Não apagar esta observação");
    });

    it("permite retirar sem apagar a linha quando só há espaços em branco na observação", async () => {
      const meeting = await db.eventMeeting.create({ data: meetingData() });
      const participant = await db.meetingAttendee.create({
        data: { ...attendeeData(meeting.id), notes: "\n\t\u00a0\uFEFF" },
      });
      const excluded = await db.meetingAttendee.update({
        where: { id: participant.id },
        data: { excludedAt: new Date(), revision: { increment: 1 } },
      });
      expect(excluded.excludedAt).not.toBeNull();
      expect(excluded.notes).toBe("\n\t\u00a0\uFEFF");
      expect(
        await db.meetingAttendee.count({ where: { id: participant.id } }),
      ).toBe(1);
    });
  },
);
