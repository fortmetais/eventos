import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { AppError } from "../src/core/errors.js";
import { volunteerTemplate } from "../src/modules/events/volunteer-template.js";
import { validatePaymentReceipt } from "../src/modules/registrations/payment-receipt-file.js";
import type { PaymentReceiptStorage } from "../src/modules/registrations/payment-receipt-storage.js";
import { PaymentReceiptsService } from "../src/modules/registrations/payment-receipts.service.js";

const pdf = Buffer.from(
  "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
);

describe("Validação de arquivos de comprovantes", () => {
  it.each(["jpeg", "png"] as const)(
    "reconhece %s pelo conteúdo e higieniza o nome",
    async (format) => {
      const bytes = await sharp({
        create: { width: 8, height: 8, channels: 3, background: "#abc" },
      })
        .toFormat(format)
        .toBuffer();
      const result = await validatePaymentReceipt({
        originalname: "../comprovante #evento.html",
        buffer: bytes,
      } as Express.Multer.File);
      expect(result.contentType).toBe(`image/${format}`);
      expect(result.name).toBe(
        `comprovante evento.${format === "jpeg" ? "jpg" : "png"}`,
      );
      expect(result.body).toBe(bytes);
    },
  );

  it("rejeita arquivo de outro tipo e PDF truncado", async () => {
    for (const bytes of [
      Buffer.from("<html>arquivo</html>"),
      Buffer.from("%PDF-1.4\ntruncado"),
    ]) {
      await expect(
        validatePaymentReceipt({
          originalname: "comprovante.pdf",
          buffer: bytes,
        } as Express.Multer.File),
      ).rejects.toMatchObject({
        status: 422,
        code: "PAYMENT_RECEIPT_INVALID_FILE",
      });
    }
  });
});

const dbUrl = process.env.TEST_REGISTRATION_CORRECTIONS_DATABASE_URL;
(dbUrl ? describe : describe.skip)(
  "Comprovantes privados em PostgreSQL descartável",
  () => {
    if (
      dbUrl &&
      new URL(dbUrl).pathname !== "/fac_registration_corrections_tests"
    )
      throw new Error("Use somente fac_registration_corrections_tests.");
    const db = new PrismaClient({
      datasourceUrl:
        dbUrl ??
        "postgresql://test@127.0.0.1:1/fac_registration_corrections_tests",
    });
    const users = Object.fromEntries(
      [
        "organizer",
        "secretary",
        "general",
        "admin",
        "outsider",
        "department",
        "team",
        "health",
        "participant",
        "secretaryDepartment",
      ].map((role) => [
        role,
        {
          id: randomUUID(),
          email: `${role}-${randomUUID()}@receipts.test`,
        },
      ]),
    );
    const objects = new Map<string, Buffer>();
    let canStore = true;
    let failAfterPut = false;
    let failRemove = false;
    let afterGet: (() => Promise<void>) | null = null;
    let afterPut: (() => Promise<void>) | null = null;
    const storage: PaymentReceiptStorage = {
      bucket: "comprovantes-teste",
      async ready() {
        return canStore;
      },
      async put(key, body) {
        if (objects.has(key)) return "exists";
        objects.set(key, body);
        if (failAfterPut)
          throw new AppError(503, "Falha fictícia do armazenamento.");
        if (afterPut) await afterPut();
        return "created";
      },
      async get(key) {
        if (afterGet) await afterGet();
        return objects.get(key) ?? null;
      },
      async remove(key) {
        if (failRemove) throw new AppError(503, "Falha fictícia na remoção.");
        objects.delete(key);
      },
    };
    const app = createApp({
      db,
      eventsEnabled: true,
      scopedAccessEnabled: true,
      rateLimits: false,
      resolveIdentity: async (token) => users[token] ?? null,
      receiptStorage: storage,
    });
    const auth = (user = "organizer") => ({ Authorization: `Bearer ${user}` });
    const legacyApp = createApp({
      db,
      eventsEnabled: true,
      scopedAccessEnabled: false,
      rateLimits: false,
      resolveIdentity: async (token) => users[token] ?? null,
      receiptStorage: storage,
    });
    let organizationId: string,
      otherOrganizationId: string,
      registrationId: string,
      otherRegistrationId: string;
    let departmentId: string,
      otherDepartmentId: string,
      camperRegistrationId: string,
      otherCamperRegistrationId: string,
      outsideRegistrationId: string,
      teamSourceId: string,
      departmentGrantId: string;
    const path = (reg = registrationId, org = organizationId) =>
      `/api/v1/organizations/${org}/registrations/${reg}/payment-receipts`;
    const upload = (
      requestId: string,
      body = pdf,
      who = "organizer",
      base = path(),
    ) =>
      request(app)
        .post(base)
        .set(auth(who))
        .field("requestId", requestId)
        .attach("file", body, {
          filename: "comprovante.pdf",
          contentType: "application/pdf",
        });

    async function fixture(origin: "IMPORT" | "ADMIN_INVITE" = "IMPORT") {
      const org = await db.organization.create({
        data: {
          name: `Organização fictícia ${randomUUID()}`,
          city: "Loanda",
          state: "PR",
          contact: "Contato fictício",
        },
      });
      const type = await db.eventType.create({
        data: { name: "FAC", organizationId: org.id },
      });
      const event = await db.event.create({
        data: {
          organizationId: org.id,
          typeId: type.id,
          name: "Evento de teste dos comprovantes",
          description: "Evento inteiramente fictício",
          location: "Loanda",
          city: "Loanda",
          startsAt: new Date("2027-02-05"),
          endsAt: new Date("2027-02-09"),
          status: "PUBLISHED",
        },
      });
      const campaign = await db.campaign.create({
        data: {
          eventId: event.id,
          kind: "VOLUNTEER",
          opensAt: new Date("2026-01-01"),
          closesAt: new Date("2026-02-01"),
        },
      });
      const form = await db.formVersion.create({
        data: {
          campaignId: campaign.id,
          version: 1,
          config: JSON.parse(JSON.stringify(volunteerTemplate("FAC"))),
        },
      });
      const person = await db.person.create({
        data: {
          organizationId: org.id,
          name: "Pessoa de teste",
          birthDate: new Date("2000-01-01"),
          phone: "44999999999",
        },
      });
      const snapshot = { name: person.name };
      const draft =
        origin === "ADMIN_INVITE"
          ? await db.draft.create({
              data: {
                campaignId: campaign.id,
                formVersionId: form.id,
                tokenHash: randomUUID().replaceAll("-", "").repeat(2),
                expiresAt: new Date("2027-01-01"),
                payload: snapshot,
              },
            })
          : null;
      const registration = await db.registration.create({
        data: {
          protocol: `RECIBO-${randomUUID()}`,
          personId: person.id,
          campaignId: campaign.id,
          formVersionId: form.id,
          snapshot,
          origin,
          ...(draft
            ? { draftId: draft.id }
            : {
                importData: {
                  source: {
                    batchId: randomUUID(),
                    rowId: randomUUID(),
                    fileName: "teste-comprovantes.csv",
                  },
                  original: { headers: ["Nome"], cells: [person.name] },
                  baseline: snapshot,
                  pending: [],
                },
              }),
        },
      });
      return { org, event, registration, campaign, form };
    }

    beforeAll(async () => {
      await db.account.createMany({
        data: Object.entries(users).map(([role, user]) => ({
          ...user,
          platformAdmin: role === "admin",
          profile: { name: "Responsável do teste", emailVerified: true },
        })),
      });
      const main = await fixture();
      const other = await fixture("ADMIN_INVITE");
      organizationId = main.org.id;
      otherOrganizationId = other.org.id;
      registrationId = main.registration.id;
      otherRegistrationId = other.registration.id;
      await db.membership.createMany({
        data: [
          { organizationId, accountId: users.organizer.id, role: "ORGANIZER" },
          { organizationId, accountId: users.secretary.id, role: "SECRETARY" },
          {
            organizationId,
            accountId: users.secretaryDepartment.id,
            role: "SECRETARY",
          },
          {
            organizationId,
            accountId: users.health.id,
            role: "HEALTH",
            healthEventIds: [main.event.id],
          },
          {
            organizationId: otherOrganizationId,
            accountId: users.outsider.id,
            role: "ORGANIZER",
          },
        ],
      });
      await db.eventAccessGrant.create({
        data: {
          organizationId,
          eventId: main.event.id,
          accountId: users.general.id,
          role: "GENERAL_COORDINATOR",
          status: "ACTIVE",
          subjectKey: `account:${users.general.id}`,
          scopeKey: `GENERAL:${main.event.id}`,
          createdBy: users.organizer.id,
          updatedBy: users.organizer.id,
        },
      });
      const department = await db.team.create({
        data: {
          eventId: main.event.id,
          name: "SECRETARIA",
          capacity: 50,
        },
      });
      const angels = await db.team.create({
        data: {
          eventId: main.event.id,
          name: "ANJOS",
          capacity: 50,
        },
      });
      const otherDepartment = await db.team.create({
        data: {
          eventId: main.event.id,
          name: "COZINHA",
          capacity: 50,
        },
      });
      departmentId = department.id;
      otherDepartmentId = otherDepartment.id;
      await db.eventAccessSettings.create({
        data: {
          eventId: main.event.id,
          angelsDepartmentId: angels.id,
        },
      });
      await db.registration.update({
        where: { id: registrationId },
        data: {
          teamId: departmentId,
        },
      });
      const makeRegistration = async (
        accountId: string | null,
        teamId: string | null,
        campaignId = main.campaign.id,
        formVersionId = main.form.id,
        camperTeamId: string | null = null,
      ) => {
        const person = await db.person.create({
          data: {
            organizationId,
            name: "Pessoa de teste de escopo",
            phone: "44999999999",
            birthDate: new Date("2000-01-01"),
          },
        });
        const draft = await db.draft.create({
          data: {
            campaignId,
            formVersionId,
            tokenHash: randomUUID().replaceAll("-", "").repeat(2),
            expiresAt: new Date("2027-01-01"),
            payload: { name: person.name },
          },
        });
        return db.registration.create({
          data: {
            protocol: `RECIBO-${randomUUID()}`,
            draftId: draft.id,
            personId: person.id,
            campaignId,
            formVersionId,
            accountId,
            teamId,
            camperTeamId,
            snapshot: { name: person.name },
            status: "APPROVED",
          },
        });
      };
      const departmentSource = await makeRegistration(
        users.department.id,
        departmentId,
      );
      const secretarySource = await makeRegistration(
        users.secretaryDepartment.id,
        departmentId,
      );
      const teamSource = await makeRegistration(users.team.id, angels.id);
      teamSourceId = teamSource.id;
      outsideRegistrationId = (
        await makeRegistration(users.department.id, otherDepartmentId)
      ).id;
      await db.registration.update({
        where: { id: registrationId },
        data: { accountId: users.participant.id },
      });
      const camperCampaign = await db.campaign.create({
        data: {
          eventId: main.event.id,
          kind: "CAMPER",
          opensAt: new Date("2026-01-01"),
          closesAt: new Date("2026-02-01"),
        },
      });
      const camperForm = await db.formVersion.create({
        data: {
          campaignId: camperCampaign.id,
          version: 1,
          config: JSON.parse(JSON.stringify(volunteerTemplate("FAC"))),
        },
      });
      const camperTeams = await Promise.all(
        ["Equipe A", "Equipe B"].map((name) =>
          db.camperTeam.create({
            data: { campaignId: camperCampaign.id, name, capacity: 50 },
          }),
        ),
      );
      camperRegistrationId = (
        await makeRegistration(
          null,
          null,
          camperCampaign.id,
          camperForm.id,
          camperTeams[0].id,
        )
      ).id;
      otherCamperRegistrationId = (
        await makeRegistration(
          null,
          null,
          camperCampaign.id,
          camperForm.id,
          camperTeams[1].id,
        )
      ).id;
      for (const [who, source] of [
        ["department", departmentSource],
        ["secretaryDepartment", secretarySource],
      ] as const) {
        const grant = await db.eventAccessGrant.create({
          data: {
            organizationId,
            eventId: main.event.id,
            accountId: users[who].id,
            sourceRegistrationId: source.id,
            role: "DEPARTMENT_COORDINATOR",
            status: "ACTIVE",
            departmentId,
            subjectKey: `account:${users[who].id}`,
            scopeKey: `DEPARTMENT:${departmentId}`,
            createdBy: users.organizer.id,
            updatedBy: users.organizer.id,
          },
        });
        if (who === "department") departmentGrantId = grant.id;
      }
      await db.eventAccessGrant.create({
        data: {
          organizationId,
          eventId: main.event.id,
          accountId: users.team.id,
          sourceRegistrationId: teamSource.id,
          role: "TEAM_COORDINATOR",
          status: "ACTIVE",
          camperTeamId: camperTeams[0].id,
          subjectKey: `account:${users.team.id}`,
          scopeKey: `TEAM:${camperTeams[0].id}`,
          createdBy: users.organizer.id,
          updatedBy: users.organizer.id,
        },
      });
    });

    afterAll(async () => db.$disconnect());

    it("salva uma única vez, limita metadados, baixa como anexo e isola os públicos", async () => {
      const requestId = randomUUID();
      const results = await Promise.all([upload(requestId), upload(requestId)]);
      expect(results.map((response) => response.status).sort()).toEqual([
        200, 201,
      ]);
      expect(results[0].body).toEqual(results[1].body);
      const item = results[0].body;
      expect(item).toEqual({
        id: expect.any(String),
        name: "comprovante.pdf",
        description: null,
        contentType: "application/pdf",
        size: pdf.length,
        createdAt: expect.any(String),
        authorName: "Responsável do teste",
      });
      const [saved] = await db.registrationPaymentReceipt.findMany({
        where: { registrationId, requestId },
        include: { asset: true },
      });
      expect(saved.asset.purpose).toBe("REGISTRATION_PAYMENT_RECEIPT");
      expect(objects.get(saved.asset.objectKey)).toEqual(pdf);
      expect(
        await db.auditLog.count({
          where: {
            entityId: item.id,
            action: "REGISTRATION_PAYMENT_RECEIPT_UPLOADED",
          },
        }),
      ).toBe(1);
      const list = await request(app)
        .get(path())
        .set(auth("admin"))
        .expect(200);
      expect(list.body).toEqual({ items: [item] });
      const download = await request(app)
        .get(`${path()}/${item.id}/download`)
        .set(auth())
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("end", () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(download.headers["content-disposition"]).toBe(
        'attachment; filename="comprovante.pdf"',
      );
      expect(download.headers["cache-control"]).toBe("no-store");
      expect(download.headers["content-security-policy"]).toBe("sandbox");
      expect(download.body).toEqual(pdf);
      for (const who of ["secretary", "health", "participant", "outsider"]) {
        const denied = who === "health" ? 404 : 403;
        await request(app).get(path()).set(auth(who)).expect(denied);
        await request(app)
          .get(`${path()}/${item.id}/download`)
          .set(auth(who))
          .expect(denied);
        await request(app)
          .delete(`${path()}/${item.id}`)
          .set(auth(who))
          .expect(denied);
        await upload(randomUUID(), pdf, who).expect(denied);
      }
      await request(app).get(path()).expect(401);
      await request(app)
        .get(`${path(otherRegistrationId)}/${item.id}/download`)
        .set(auth())
        .expect(404);
      await request(app)
        .get(
          `${path(otherRegistrationId, otherOrganizationId)}/${item.id}/download`,
        )
        .set(auth("outsider"))
        .expect(404);
      await request(app)
        .delete(`${path(otherRegistrationId, otherOrganizationId)}/${item.id}`)
        .set(auth("outsider"))
        .expect(404);
      const standalone = await upload(
        randomUUID(),
        pdf,
        "outsider",
        path(otherRegistrationId, otherOrganizationId),
      ).expect(201);
      expect(standalone.body.id).not.toBe(item.id);
      await upload(
        requestId,
        Buffer.from("%PDF-1.4\nOutro comprovante\n%%EOF\n"),
      ).expect(409);
    });

    it("permite vários anexos com descrição opcional e prévia privada sem iniciar download", async () => {
      const requestId = randomUUID();
      const described = await upload(requestId)
        .field("description", "  Parcela 1  ")
        .expect(201);
      expect(described.body.description).toBe("Parcela 1");
      const retry = await upload(requestId)
        .field("description", "Parcela 1")
        .expect(200);
      expect(retry.body.id).toBe(described.body.id);
      await upload(requestId).field("description", "Parcela 2").expect(409);
      await upload(randomUUID()).field("description", " ").expect(201);
      await upload(randomUUID())
        .field("description", "a".repeat(501))
        .expect(422);
      const list = await request(app).get(path()).set(auth()).expect(200);
      expect(list.body.items.length).toBeGreaterThan(1);
      const preview = await request(app)
        .get(`${path()}/${described.body.id}/preview`)
        .set(auth())
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("end", () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(preview.headers["content-disposition"]).toBe(
        'inline; filename="comprovante.pdf"',
      );
      expect(preview.headers["content-security-policy"]).toBe("sandbox");
      expect(preview.headers["cache-control"]).toBe("no-store");
      expect(preview.headers["x-content-type-options"]).toBe("nosniff");
      expect(preview.body).toEqual(pdf);
      await request(app)
        .get(`${path()}/${described.body.id}/preview`)
        .expect(401);
      await expect(
        db.registrationPaymentReceipt.update({
          where: { id: described.body.id },
          data: { description: "a".repeat(501) },
        }),
      ).rejects.toThrow();
      expect(
        (
          await db.registrationPaymentReceipt.findUniqueOrThrow({
            where: { id: described.body.id },
          })
        ).description,
      ).toBe("Parcela 1");
    });

    it("restringe coordenadores ao departamento/equipe atual e mantém remoção administrativa", async () => {
      for (const who of ["general", "department", "secretaryDepartment"]) {
        const item = await upload(randomUUID(), pdf, who)
          .field("description", `Anexo ${who}`)
          .expect(201);
        await request(app).get(path()).set(auth(who)).expect(200);
        for (const mode of ["preview", "download"])
          await request(app)
            .get(`${path()}/${item.body.id}/${mode}`)
            .set(auth(who))
            .expect(200);
        await request(app)
          .delete(`${path()}/${item.body.id}`)
          .set(auth(who))
          .expect(403);
      }
      const camperItem = await upload(
        randomUUID(),
        pdf,
        "team",
        path(camperRegistrationId),
      ).expect(201);
      await request(app)
        .get(`${path(camperRegistrationId)}/${camperItem.body.id}/preview`)
        .set(auth("team"))
        .expect(200);
      await request(app)
        .delete(`${path(camperRegistrationId)}/${camperItem.body.id}`)
        .set(auth("team"))
        .expect(403);
      for (const [who, reg] of [
        ["team", otherCamperRegistrationId],
        ["team", registrationId],
        ["team", teamSourceId],
        ["department", camperRegistrationId],
        ["department", outsideRegistrationId],
        ["secretaryDepartment", outsideRegistrationId],
      ]) {
        await request(app).get(path(reg)).set(auth(who)).expect(404);
        await upload(randomUUID(), pdf, who, path(reg)).expect(404);
        await request(app)
          .get(`${path(reg)}/${camperItem.body.id}/preview`)
          .set(auth(who))
          .expect(404);
      }
      await request(app)
        .get(path(otherRegistrationId, otherOrganizationId))
        .set(auth("general"))
        .expect(403);
    });

    it("revalida alocação e concessão depois de obter o arquivo no armazenamento", async () => {
      const item = await upload(randomUUID()).expect(201);
      afterGet = async () => {
        await db.registration.update({
          where: { id: registrationId },
          data: { teamId: otherDepartmentId },
        });
      };
      try {
        await request(app)
          .get(`${path()}/${item.body.id}/preview`)
          .set(auth("department"))
          .expect(404);
      } finally {
        afterGet = null;
        await db.registration.update({
          where: { id: registrationId },
          data: { teamId: departmentId },
        });
      }
      afterGet = async () => {
        await db.eventAccessGrant.update({
          where: { id: departmentGrantId },
          data: { status: "REVOKED", revokedAt: new Date() },
        });
      };
      try {
        await request(app)
          .get(`${path()}/${item.body.id}/download`)
          .set(auth("department"))
          .expect(403);
      } finally {
        afterGet = null;
        await db.eventAccessGrant.update({
          where: { id: departmentGrantId },
          data: { status: "ACTIVE", revokedAt: null },
        });
      }
    });

    it("não finaliza um anexo se o participante sair do departamento durante o armazenamento", async () => {
      const requestId = randomUUID();
      afterPut = async () => {
        await db.registration.update({
          where: { id: registrationId },
          data: { teamId: otherDepartmentId },
        });
      };
      try {
        await upload(requestId, pdf, "department").expect(404);
        const reserved = await db.registrationPaymentReceipt.findFirstOrThrow({
          where: { registrationId, requestId },
        });
        expect(reserved.state).toBe("UPLOADING");
        expect(
          await db.auditLog.count({ where: { entityId: reserved.id } }),
        ).toBe(0);
      } finally {
        afterPut = null;
        await db.registration.update({
          where: { id: registrationId },
          data: { teamId: departmentId },
        });
      }
      await upload(requestId, pdf, "department").expect(201);
    });

    it("orienta atualizar o SQL 31 antes de consultar ou enviar quando a coluna estiver ausente", async () => {
      await db.$executeRaw`ALTER TABLE inscricoes.comprovantes_pagamento RENAME COLUMN descricao TO descricao_indisponivel_teste`;
      try {
        const list = await request(app).get(path()).set(auth()).expect(503);
        expect(list.body.error).toMatchObject({
          code: "PAYMENT_RECEIPT_SETUP_REQUIRED",
          message: expect.stringContaining("31"),
        });
        await upload(randomUUID()).expect(503);
        await request(app)
          .get(`${path()}/${randomUUID()}/preview`)
          .set(auth())
          .expect(503);
      } finally {
        await db.$executeRaw`ALTER TABLE inscricoes.comprovantes_pagamento RENAME COLUMN descricao_indisponivel_teste TO descricao`;
      }
    });

    it("recupera o armazenamento após falha, e a remoção é imediata e auditada uma só vez", async () => {
      const requestId = randomUUID();
      failAfterPut = true;
      try {
        await upload(requestId).expect(503);
      } finally {
        failAfterPut = false;
      }
      const pending = await db.registrationPaymentReceipt.findFirstOrThrow({
        where: { registrationId, requestId },
        include: { asset: true },
      });
      expect(pending.state).toBe("UPLOADING");
      expect(await db.auditLog.count({ where: { entityId: pending.id } })).toBe(
        0,
      );
      const { body: recovered } = await upload(requestId).expect(201);
      expect(recovered.id).toBe(pending.id);
      expect(
        await db.auditLog.count({
          where: {
            entityId: pending.id,
            action: "REGISTRATION_PAYMENT_RECEIPT_UPLOADED",
          },
        }),
      ).toBe(1);
      failRemove = true;
      try {
        const removed = await request(app)
          .delete(`${path()}/${pending.id}`)
          .set(auth("admin"))
          .expect(200);
        expect(removed.body).toEqual({ removed: true, cleanupPending: true });
        expect(objects.has(pending.asset.objectKey)).toBe(true);
        await request(app)
          .get(`${path()}/${pending.id}/download`)
          .set(auth())
          .expect(404);
        const list = await request(app).get(path()).set(auth()).expect(200);
        expect(
          list.body.items.map((item: { id: string }) => item.id),
        ).not.toContain(pending.id);
        await upload(requestId).expect(409);
      } finally {
        failRemove = false;
      }
      const result = await new PaymentReceiptsService(db, storage).cleanup();
      expect(result).toEqual({ attempted: 1, removed: 1, pending: 0 });
      expect(objects.has(pending.asset.objectKey)).toBe(false);
      const replay = await request(app)
        .delete(`${path()}/${pending.id}`)
        .set(auth())
        .expect(200);
      expect(replay.body).toEqual({ removed: true, cleanupPending: false });
      const audit = await db.auditLog.findMany({
        where: {
          entityId: pending.id,
          action: "REGISTRATION_PAYMENT_RECEIPT_REMOVED",
        },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0].actorId).toBe(users.admin.id);
      expect(audit[0].details).toEqual({ registrationId });
      const ficha = await request(app)
        .get(
          `/api/v1/organizations/${organizationId}/registrations/${registrationId}`,
        )
        .set(auth())
        .expect(200);
      expect(
        ficha.body.corrections.find((entry) => entry.id === audit[0].id),
      ).toMatchObject({
        kind: "PAYMENT_RECEIPT_REMOVED",
        receiptName: "comprovante.pdf",
        actor: { id: users.admin.id },
      });
      const uploadedAudit = await db.auditLog.findFirstOrThrow({
        where: {
          entityId: pending.id,
          action: "REGISTRATION_PAYMENT_RECEIPT_UPLOADED",
        },
      });
      expect(
        ficha.body.corrections.find((entry) => entry.id === uploadedAudit.id),
      ).toMatchObject({
        kind: "PAYMENT_RECEIPT_ADDED",
        receiptName: "comprovante.pdf",
        actor: { id: users.organizer.id },
      });
      const registered = await db.registration.findUniqueOrThrow({
        where: { id: registrationId },
        include: { campaign: true },
      });
      const removedEntry = await request(app)
        .get(
          `/api/v1/organizations/${organizationId}/events/${registered.campaign.eventId}/registration-corrections/${audit[0].id}`,
        )
        .query({ campaignId: registered.campaignId })
        .set(auth())
        .expect(200);
      expect(removedEntry.body).toMatchObject({
        kind: "PAYMENT_RECEIPT_REMOVED",
        receiptName: "comprovante.pdf",
      });
    });

    it("preserva dados/fotos para Secretaria sem expor histórico de comprovantes pela ficha", async () => {
      await upload(randomUUID()).expect(201);
      const dataEdit = await db.auditLog.create({
        data: {
          organizationId,
          actorId: users.organizer.id,
          entityId: registrationId,
          action: "REGISTRATION_DATA_CORRECTED",
          details: {
            changes: { photo: { before: null, after: "Foto atualizada" } },
          },
        },
      });
      const ficha = `/api/v1/organizations/${organizationId}/registrations/${registrationId}`;
      for (const [application, who] of [
        [app, "secretary"],
        [app, "secretaryDepartment"],
        [legacyApp, "secretary"],
      ] as const) {
        const response = await request(application)
          .get(ficha)
          .set(auth(who))
          .expect(200);
        expect(response.body.corrections).toContainEqual(
          expect.objectContaining({ id: dataEdit.id, kind: "DATA_CORRECTION" }),
        );
        expect(
          response.body.corrections.every(
            (entry) => entry.kind === "DATA_CORRECTION",
          ),
        ).toBe(true);
        expect(JSON.stringify(response.body.corrections)).not.toContain(
          "comprovante.pdf",
        );
      }
      for (const who of ["organizer", "admin", "general"]) {
        const response = await request(app)
          .get(ficha)
          .set(auth(who))
          .expect(200);
        expect(
          response.body.corrections.some(
            (entry) => entry.kind === "PAYMENT_RECEIPT_ADDED",
          ),
        ).toBe(true);
      }
    });

    it("trata armazenamento indisponível e rejeita tamanho, tipo e múltiplos arquivos", async () => {
      const id = randomUUID();
      canStore = false;
      try {
        await upload(id).expect(503);
      } finally {
        canStore = true;
      }
      await upload(id).expect(201);
      await upload(
        randomUUID(),
        Buffer.from("<html>outro arquivo</html>"),
      ).expect(422);
      const oversized = await upload(
        randomUUID(),
        Buffer.alloc(10 * 1024 * 1024 + 1),
      ).expect(413);
      expect(oversized.body.error.message).toBe(
        "Escolha um comprovante com até 10 MB.",
      );
      await request(app)
        .post(path())
        .set(auth())
        .field("requestId", randomUUID())
        .attach("file", pdf, "um.pdf")
        .attach("file", pdf, "dois.pdf")
        .expect(422);
      await request(app)
        .post(path())
        .set(auth())
        .attach("file", pdf, "sem-id.pdf")
        .expect(422);
    });
  },
);
