import { randomUUID } from "node:crypto";
import { PrismaClient, type Prisma } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { volunteerTemplate } from "../src/modules/events/volunteer-template.js";
import { parseRegistrationHistoryCursor } from "../src/modules/registrations/registration-correction-feed.js";
import {
  displayRegistrationHistoryChanges,
  registrationHistoryActor,
  registrationHistoryMetadata,
  type RegistrationHistoryRecord,
} from "../src/modules/registrations/registration-corrections-history.js";
import { automaticConfirmationActorId } from "../src/modules/registrations/registration-history-source.js";

const config = volunteerTemplate("FAC");
function row(
  overrides: Partial<RegistrationHistoryRecord> = {},
): RegistrationHistoryRecord {
  return {
    id: randomUUID(),
    createdAt: new Date("2026-12-12T15:00:00.000Z"),
    source: "AUDIT",
    kind: "DATA_CORRECTION",
    actorId: randomUUID(),
    actorKind: "USER",
    actorName: "Gestor",
    actorEmail: "gestor@example.test",
    reason: null,
    changes: {},
    receiptName: null,
    payload: {},
    ...overrides,
  };
}
describe("Contratos seguros do histórico operacional", () => {
  it("aceita cursor legado como AUDIT e usa versão e fonte explícitas no novo cursor", () => {
    const id = randomUUID(),
      createdAt = "2026-12-12T15:00:00.000Z";
    const encode = (input: unknown) =>
      Buffer.from(JSON.stringify(input)).toString("base64url");
    expect(
      parseRegistrationHistoryCursor(encode({ id, createdAt })),
    ).toMatchObject({ id, source: "AUDIT" });
    expect(
      parseRegistrationHistoryCursor(
        encode({ v: 2, id, createdAt, source: "STATUS" }),
      ),
    ).toMatchObject({ id, source: "STATUS" });
    for (const input of [
      { v: 3, id, createdAt, source: "STATUS" },
      { v: 2, id, createdAt, source: "OUTRO" },
      { id, createdAt, source: "STATUS" },
    ])
      expect(() => parseRegistrationHistoryCursor(encode(input))).toThrow(
        "Página do histórico inválida.",
      );
  });
  it("distingue ausência conhecida e alocações antigas sem snapshots", () => {
    const legacy = row({
      kind: "ASSIGNMENT_CHANGED",
      payload: { action: "CAMPER_TEAM_REMOVED" },
    });
    expect(displayRegistrationHistoryChanges(config, legacy)).toEqual([
      {
        field: "camperTeam",
        label: "Equipe",
        before: null,
        after: null,
        beforeKnown: false,
        afterKnown: false,
      },
    ]);
    const named = row({
      kind: "ASSIGNMENT_CHANGED",
      payload: {
        assignment: {
          kind: "DEPARTMENT",
          before: { id: randomUUID(), name: "Nome histórico" },
          after: { id: null, name: null },
        },
      },
    });
    expect(displayRegistrationHistoryChanges(config, named)).toEqual([
      {
        field: "department",
        label: "Departamento",
        before: "Nome histórico",
        after: null,
      },
    ]);
  });
  it("apresenta uma decisão com liberação como um evento com dois tipos", () => {
    const record = row({
      kind: "DECISION_CHANGED",
      source: "STATUS",
      payload: {
        fromStatus: "APROVADA",
        toStatus: "RECUSADA",
        assignment: {
          kind: "DEPARTMENT",
          before: { id: randomUUID(), name: "ANJOS" },
          after: { id: null, name: null },
        },
      },
    });
    const changes = displayRegistrationHistoryChanges(config, record);
    expect(changes).toEqual([
      {
        field: "status",
        label: "Decisão",
        before: "Aceita",
        after: "Recusada",
      },
      {
        field: "department",
        label: "Departamento",
        before: "ANJOS",
        after: null,
      },
    ]);
    expect(registrationHistoryMetadata(record, changes).types).toEqual([
      "DECISION",
      "ASSIGNMENT",
    ]);
  });
  it("não inventa resposta anterior e preserva respostas negativas booleanas", () => {
    expect(
      displayRegistrationHistoryChanges(
        config,
        row({
          kind: "PRESENCE_RESPONDED",
          payload: { response: "VOU", previousKnown: false },
        }),
      )[0],
    ).toMatchObject({
      before: null,
      beforeKnown: false,
      after: "Vou participar",
    });
    expect(
      displayRegistrationHistoryChanges(
        config,
        row({
          kind: "SPIRITUALITY_RESPONDED",
          payload: { response: false, previous: true, previousKnown: true },
        }),
      )[0],
    ).toEqual({
      field: "spirituality",
      label: "Espiritualidade",
      before: true,
      after: false,
    });
    const link = row({
      actorKind: "PARTICIPANT_LINK",
      actorId: null,
      actorName: "Nome que não deve ser atribuído",
      actorEmail: "privado@example.test",
    });
    expect(registrationHistoryActor(link)).toEqual({
      id: null,
      name: "Resposta pelo link pessoal",
      email: null,
    });
  });
});

const url = process.env.TEST_REGISTRATION_CORRECTIONS_DATABASE_URL;
(url ? describe : describe.skip)(
  "Histórico operacional em PostgreSQL descartável",
  () => {
    if (
      url &&
      (new URL(url).pathname !== "/fac_registration_corrections_tests" ||
        !["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname))
    )
      throw new Error("Use somente fac_registration_corrections_tests.");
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
        "other",
        "health",
        "oldActor",
        "hiddenActor",
      ].map((role) => [
        role,
        { id: randomUUID(), email: `${role}-${randomUUID()}@history.test` },
      ]),
    );
    const app = createApp({
      db,
      eventsEnabled: true,
      scopedAccessEnabled: true,
      rateLimits: false,
      resolveIdentity: async (token) => users[token] ?? null,
    });
    let org: string,
      otherOrg: string,
      eventId: string,
      campaignId: string,
      formId: string;
    const auth = (who = "organizer") => ({ Authorization: `Bearer ${who}` });
    const endpoint = (orgId = org, event = eventId) =>
      `/api/v1/organizations/${orgId}/events/${event}/registration-corrections`;
    const stamp = new Date("2026-12-12T15:00:00.000Z");
    beforeAll(async () => {
      await db.account.createMany({
        data: [
          ...Object.entries(users).map(([role, user]) => ({
            ...user,
            platformAdmin: role === "admin",
            profile: { name: role },
          })),
          {
            id: automaticConfirmationActorId,
            email: "confirmacao.automatica@fac.invalid",
            profile: { name: "Sistema FAC" },
          },
        ],
        skipDuplicates: true,
      });
      const organizations = await Promise.all(
        ["Histórico operacional", "Outra organização"].map((name) =>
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
      const type = await db.eventType.create({
        data: { organizationId: org, name: "FAC" },
      });
      const event = await db.event.create({
        data: {
          organizationId: org,
          typeId: type.id,
          name: "Evento histórico",
          description: "Dados fictícios",
          location: "Local fictício",
          city: "Loanda",
          startsAt: new Date("2027-02-05"),
          endsAt: new Date("2027-02-09"),
          status: "PUBLISHED",
          spiritualityStartsAt: new Date("2027-01-20T17:00:00Z"),
        },
      });
      eventId = event.id;
      const campaign = await db.campaign.create({
        data: {
          eventId,
          kind: "VOLUNTEER",
          opensAt: new Date("2020-01-01"),
          closesAt: new Date("2027-01-01"),
        },
      });
      campaignId = campaign.id;
      const form = await db.formVersion.create({
        data: {
          campaignId,
          version: 1,
          config: JSON.parse(JSON.stringify(config)),
        },
      });
      formId = form.id;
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
            organizationId: org,
            accountId: users.health.id,
            role: "HEALTH",
            healthEventIds: [eventId],
          },
          {
            organizationId: otherOrg,
            accountId: users.other.id,
            role: "ORGANIZER",
          },
        ],
      });
      await db.eventAccessGrant.create({
        data: {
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
      });
    });
    afterAll(async () => db.$disconnect());
    async function candidate(origin = "PUBLIC_FORM") {
      const person = await db.person.create({
        data: {
          organizationId: org,
          name: `Ágata ${randomUUID()}`,
          phone: "44999999999",
          birthDate: new Date("2000-01-01"),
        },
      });
      const draft = await db.draft.create({
        data: {
          campaignId,
          formVersionId: formId,
          tokenHash: randomUUID().replaceAll("-", "").repeat(2),
          expiresAt: new Date("2027-01-01"),
          payload: { name: person.name },
        },
      });
      return db.registration.create({
        data: {
          personId: person.id,
          draftId: draft.id,
          campaignId,
          formVersionId: formId,
          protocol: `HIST-${randomUUID()}`,
          origin,
          snapshot: { name: person.name },
          status: "APPROVED",
        },
      });
    }
    function audit(
      registrationId: string,
      action: string,
      details: Prisma.InputJsonValue = {},
      actorId = users.organizer.id,
      id = randomUUID(),
      createdAt = stamp,
    ) {
      return db.auditLog.create({
        data: {
          id,
          organizationId: org,
          actorId,
          entityId: registrationId,
          action,
          details,
          createdAt,
        },
      });
    }
    async function status(
      registrationId: string,
      id = randomUUID(),
      actorId = users.organizer.id,
      fromStatus: "RECEIVED" | "APPROVED" = "RECEIVED",
      toStatus: "APPROVED" | "CONFIRMED" | "REJECTED" = "APPROVED",
    ) {
      return db.statusHistory.create({
        data: {
          id,
          registrationId,
          actorId,
          fromStatus,
          toStatus,
          reason: "Motivo histórico",
          createdAt: stamp,
        },
      });
    }
    async function notice(
      registrationId: string,
      confirmedAt: Date | null = null,
    ) {
      const history = await status(
        registrationId,
        randomUUID(),
        users.organizer.id,
        "APPROVED",
        "APPROVED",
      );
      return db.decisionNotice.create({
        data: {
          registrationId,
          historyId: history.id,
          createdById: users.organizer.id,
          kind: "ACEITE",
          tokenHash: randomUUID().replaceAll("-", "").repeat(2),
          expiresAt: new Date("2025-01-01"),
          revokedAt: new Date("2026-01-01"),
          confirmedAt,
        },
      });
    }
    it("distingue UUIDs iguais entre fontes, mantém efeitos em uma decisão e não perde atores ausentes", async () => {
      const reg = await candidate(),
        collision = randomUUID();
      const assignment = {
        kind: "DEPARTMENT",
        before: { id: randomUUID(), name: "SECRETARIA histórica" },
        after: { id: randomUUID(), name: "COZINHA histórica" },
        beforeMode: "INDICATED",
        afterMode: "ALLOCATED",
      };
      await audit(
        reg.id,
        "DEPARTMENT_ASSIGNED",
        { version: 1, assignment },
        users.organizer.id,
        collision,
      );
      await status(
        reg.id,
        collision,
        automaticConfirmationActorId,
        "APPROVED",
        "CONFIRMED",
      );
      await audit(
        reg.id,
        "REGISTRATION_CONFIRMED",
        {
          version: 1,
          historyId: collision,
          origin: "AUTOMATIC",
          cause: "PRESENCE_RESPONSE",
        },
        automaticConfirmationActorId,
      );
      const link = await notice(reg.id);
      await db.$executeRaw`INSERT INTO inscricoes.respostas_presenca_historico(resposta_id,aviso_id,resposta,respondido_em) VALUES (${collision}::uuid,${link.id}::uuid,'VOU',(${stamp}::timestamptz AT TIME ZONE 'UTC'))`;
      const meetingAt = new Date("2025-11-14T17:00:00Z");
      await db.$executeRaw`INSERT INTO inscricoes.respostas_espiritualidade_historico(resposta_id,inscricao_id,espiritualidade_em,participara,respondido_em) VALUES (${collision}::uuid,${reg.id}::uuid,(${meetingAt}::timestamptz AT TIME ZONE 'UTC'),false,(${stamp}::timestamptz AT TIME ZONE 'UTC'))`;
      await audit(reg.id, "REGISTRATION_DATA_CORRECTED", {
        changes: {
          name: { before: "Nome anterior", after: "Nome conferido" },
          photo: { before: null, after: "Foto atualizada" },
        },
      });
      const legacy = await audit(reg.id, "DEPARTMENT_REMOVED");
      await status(reg.id, randomUUID(), randomUUID(), "APPROVED", "REJECTED");
      await audit(
        reg.id,
        "REGISTRATION_DATA_CORRECTED",
        { changes: { guardianAuthorization: { before: false, after: true } } },
        users.hiddenActor.id,
      );
      const response = await request(app)
        .get(endpoint())
        .query({ campaignId, registrationId: reg.id })
        .set(auth("general"))
        .expect(200);
      expect(response.body.items).toHaveLength(7);
      expect(new Set(response.body.items.map((item) => item.key)).size).toBe(7);
      expect(
        response.body.items.filter((item) => item.id === collision),
      ).toHaveLength(4);
      expect(
        response.body.items.find(
          (item) => item.source === "STATUS" && item.id === collision,
        ),
      ).toMatchObject({
        actorKind: "SYSTEM",
        actorName: "Sistema FAC",
        origin: "AUTOMATIC",
        cause: "PRESENCE_RESPONSE",
      });
      for (const source of ["AUDIT", "STATUS", "PRESENCE", "SPIRITUALITY"]) {
        const detail = await request(app)
          .get(`${endpoint()}/${collision}`)
          .query({ campaignId, source })
          .set(auth())
          .expect(200);
        expect(detail.body.source).toBe(source);
        expect(detail.body.key).toBe(`${source}:${collision}`);
        if (source === "SPIRITUALITY")
          expect(detail.body.spiritualityAt).toBe(meetingAt.toISOString());
        if (source === "PRESENCE")
          expect(detail.body).toMatchObject({
            actorKind: "PARTICIPANT_LINK",
            actorId: null,
            changes: [
              {
                field: "presence",
                beforeKnown: false,
                after: "Vou participar",
              },
            ],
          });
      }
      const legacyDetail = await request(app)
        .get(`${endpoint()}/${legacy.id}`)
        .query({ campaignId })
        .set(auth())
        .expect(200);
      expect(legacyDetail.body.changes).toEqual([
        {
          field: "department",
          label: "Departamento",
          before: null,
          after: null,
          beforeKnown: false,
          afterKnown: false,
        },
      ]);
      const actors = await request(app)
        .get(`${endpoint()}/actors`)
        .query({ campaignId, registrationId: reg.id })
        .set(auth())
        .expect(200);
      expect(actors.body.items.map((item) => item.actorKind).sort()).toEqual(
        ["PARTICIPANT_LINK", "SYSTEM", "UNKNOWN", "USER"].sort(),
      );
      expect(
        actors.body.items.some((item) => item.actorId === users.hiddenActor.id),
      ).toBe(false);
      for (const who of ["secretary", "health", "other"]) {
        await request(app)
          .get(`${endpoint()}/actors`)
          .query({ campaignId })
          .set(auth(who))
          .expect(403);
      }
      const detail = await request(app)
        .get(`/api/v1/organizations/${org}/registrations/${reg.id}`)
        .set(auth("secretary"))
        .expect(200);
      expect(
        detail.body.corrections.every(
          (item) => item.kind === "DATA_CORRECTION",
        ),
      ).toBe(true);
      expect(response.text).not.toMatch(
        /tokenHash|aviso_id|guardianAuthorization|Foto cadastrada/,
      );
    });
    it("aplica filtros de tipo e responsável ao conjunto completo e pagina por fonte e UUID", async () => {
      const reg = await candidate(),
        expected: { id: string; source: string }[] = [];
      for (let index = 0; index < 45; index++) {
        if (index % 3 === 0) {
          const item = await status(reg.id);
          expected.push({ id: item.id, source: "STATUS" });
        } else {
          const item = await audit(
            reg.id,
            index % 3 === 1
              ? "DEPARTMENT_INDICATED"
              : "REGISTRATION_DATA_CORRECTED",
            index % 3 === 1
              ? {}
              : {
                  changes: {
                    photo: { before: null, after: "Foto atualizada" },
                  },
                },
            index === 44 ? users.oldActor.id : users.organizer.id,
          );
          expected.push({ id: item.id, source: "AUDIT" });
        }
      }
      const filters = {
        campaignId,
        registrationId: reg.id,
        from: "2026-12-12",
        to: "2026-12-12",
      };
      const first = await request(app)
        .get(endpoint())
        .query(filters)
        .set(auth())
        .expect(200);
      expect(first.body.items).toHaveLength(20);
      expect(
        JSON.parse(Buffer.from(first.body.nextCursor, "base64url").toString()),
      ).toMatchObject({ v: 2, source: expect.any(String) });
      await audit(
        reg.id,
        "DEPARTMENT_INDICATED",
        {},
        users.organizer.id,
        randomUUID(),
        new Date("2026-12-12T16:00:00Z"),
      );
      const actual = [...first.body.items];
      let cursor = first.body.nextCursor;
      while (cursor) {
        const page = await request(app)
          .get(endpoint())
          .query({ ...filters, cursor })
          .set(auth())
          .expect(200);
        actual.push(...page.body.items);
        cursor = page.body.nextCursor;
      }
      const sorted = expected.sort(
        (a, b) => b.source.localeCompare(a.source) || b.id.localeCompare(a.id),
      );
      expect(actual.map((item) => item.key)).toEqual(
        sorted.map((item) => `${item.source}:${item.id}`),
      );
      for (const [type, count] of [
        ["PHOTO", 15],
        ["DATA", 0],
        ["DECISION", 15],
      ] as const) {
        const page = await request(app)
          .get(endpoint())
          .query({ ...filters, type })
          .set(auth())
          .expect(200);
        expect(page.body.items).toHaveLength(count);
      }
      const actor = await request(app)
        .get(endpoint())
        .query({ ...filters, actorKind: "USER", actorId: users.oldActor.id })
        .set(auth())
        .expect(200);
      expect(actor.body.items).toHaveLength(1);
      const actors = await request(app)
        .get(`${endpoint()}/actors`)
        .query({ campaignId, registrationId: reg.id })
        .set(auth())
        .expect(200);
      expect(
        actors.body.items.some((item) => item.actorId === users.oldActor.id),
      ).toBe(true);
      await request(app)
        .get(endpoint())
        .query({
          ...filters,
          actorKind: "PARTICIPANT_LINK",
          actorId: users.organizer.id,
        })
        .set(auth())
        .expect(422);
      const rejected = await status(
        reg.id,
        randomUUID(),
        users.organizer.id,
        "APPROVED",
        "REJECTED",
      );
      await audit(reg.id, "REGISTRATION_REJECTED", {
        historyId: rejected.id,
        origin: "MANUAL",
        cause: "ADMIN_DECISION",
        assignment: {
          kind: "DEPARTMENT",
          before: { id: randomUUID(), name: "ANJOS" },
          after: { id: null, name: null },
        },
      });
      const assignments = await request(app)
        .get(endpoint())
        .query({ ...filters, type: "ASSIGNMENT" })
        .set(auth())
        .expect(200);
      expect(
        assignments.body.items.find((item) => item.id === rejected.id),
      ).toMatchObject({ source: "STATUS", types: ["DECISION", "ASSIGNMENT"] });
    });
    it("deduplica respostas antigas usando suas datas e preserva avisos revogados e encontros anteriores", async () => {
      const reg = await candidate(),
        date = new Date("2024-11-01T16:00:00Z"),
        meetingAt = new Date("2024-11-14T17:00:00Z");
      const link = await notice(reg.id, date);
      await db.registration.update({
        where: { id: reg.id },
        data: {
          spiritualityResponse: true,
          spiritualityRespondedAt: date,
          spiritualityAt: meetingAt,
        },
      });
      const get = () =>
        request(app)
          .get(endpoint())
          .query({ campaignId, registrationId: reg.id })
          .set(auth());
      const initial = await get().expect(200);
      expect(initial.body.items.map((item) => item.source).sort()).toEqual([
        "LEGACY_PRESENCE",
        "LEGACY_SPIRITUALITY",
      ]);
      expect(
        initial.body.items.every(
          (item) =>
            new Date(item.createdAt).getTime() === date.getTime() &&
            item.actorKind === "UNKNOWN",
        ),
      ).toBe(true);
      const presenceId = randomUUID(),
        spiritualityId = randomUUID();
      await db.$executeRaw`INSERT INTO inscricoes.respostas_presenca_historico(resposta_id,aviso_id,resposta,respondido_em) VALUES (${presenceId}::uuid,${link.id}::uuid,'VOU',(${date}::timestamptz AT TIME ZONE 'UTC'))`;
      await db.$executeRaw`INSERT INTO inscricoes.respostas_espiritualidade_historico(resposta_id,inscricao_id,espiritualidade_em,participara,respondido_em) VALUES (${spiritualityId}::uuid,${reg.id}::uuid,(${meetingAt}::timestamptz AT TIME ZONE 'UTC'),true,(${date}::timestamptz AT TIME ZONE 'UTC'))`;
      const deduplicated = await get().expect(200);
      expect(deduplicated.body.items.map((item) => item.source).sort()).toEqual(
        ["PRESENCE", "SPIRITUALITY"],
      );
      const secondAt = new Date("2024-11-02T16:00:00Z"),
        negativeId = randomUUID();
      await db.$executeRaw`INSERT INTO inscricoes.respostas_presenca_historico(resposta_id,aviso_id,resposta,respondido_em) VALUES (${negativeId}::uuid,${link.id}::uuid,'NAO_IREI',(${secondAt}::timestamptz AT TIME ZONE 'UTC'))`;
      const changed = await request(app)
        .get(`${endpoint()}/${negativeId}`)
        .query({ campaignId, source: "PRESENCE" })
        .set(auth())
        .expect(200);
      expect(changed.body.changes).toEqual([
        {
          field: "presence",
          label: "Convite / presença",
          before: "Vou participar",
          after: "Não irei",
        },
      ]);
      const implicit = await candidate("ADMIN_INVITE");
      await notice(implicit.id);
      const untouched = await request(app)
        .get(endpoint())
        .query({ campaignId, registrationId: implicit.id, type: "PRESENCE" })
        .set(auth())
        .expect(200);
      expect(untouched.body.items).toEqual([]);
      await db.$executeRaw`ALTER TABLE inscricoes.respostas_presenca_historico RENAME TO respostas_presenca_ausentes_teste`;
      await db.$executeRaw`ALTER TABLE inscricoes.respostas_espiritualidade_historico RENAME TO respostas_espiritualidade_ausentes_teste`;
      try {
        const legacy = await get().expect(200);
        expect(legacy.body.items.map((item) => item.source).sort()).toEqual([
          "LEGACY_PRESENCE",
          "LEGACY_SPIRITUALITY",
        ]);
      } finally {
        await db.$executeRaw`ALTER TABLE inscricoes.respostas_presenca_ausentes_teste RENAME TO respostas_presenca_historico`;
        await db.$executeRaw`ALTER TABLE inscricoes.respostas_espiritualidade_ausentes_teste RENAME TO respostas_espiritualidade_historico`;
      }
    });
  },
);
