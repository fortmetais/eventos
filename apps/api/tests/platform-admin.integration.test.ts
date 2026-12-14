import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { AppError, errorHandler } from "../src/core/errors.js";
import { platformAdminRoutes } from "../src/modules/platform-admin/platform-admin.routes.js";
import { EventMedalsService } from "../src/modules/event-medals/event-medals.service.js";
import type { PrivateStorage } from "../src/core/supabase.js";

const url = process.env.TEST_PLATFORM_ADMIN_DATABASE_URL;
if (
  url &&
  (!["127.0.0.1", "localhost"].includes(new URL(url).hostname) ||
    !["/fac_platform_admin_local", "/fac_platform_admin_tests"].includes(
      new URL(url).pathname,
    ))
)
  throw new Error("Use somente o banco local descartável da Administração.");
(url ? describe : describe.skip)("Administração em PostgreSQL isolado", () => {
  const db = new PrismaClient({
    datasourceUrl:
      url ?? "postgresql://test@127.0.0.1:1/fac_platform_admin_tests",
  });
  const prefix = "admin-tests-" + randomUUID();
  const adminId = randomUUID(),
    organizerId = randomUUID(),
    healthId = randomUUID(),
    participantId = randomUUID();
  const orgA = randomUUID(),
    orgB = randomUUID(),
    eventA = randomUUID(),
    eventB = randomUUID();
  const createdTemplates: string[] = [],
    createdMessages: string[] = [];
  let originalSettings: {
    name: string;
    supportEmail: string;
    supportPhone: string | null;
  };
  const auth: RequestHandler = async (req, _res, next) => {
    const id = req.get("Authorization")?.replace("Bearer ", "");
    if (!id) return next(new AppError(401, "Entre na sua conta."));
    const actor = await db.account.findUnique({ where: { id } });
    if (!actor)
      return next(new AppError(401, "Conta fictícia não encontrada."));
    req.account = actor;
    next();
  };
  const app = express();
  app.use(express.json());
  app.use(
    "/api/v1",
    platformAdminRoutes(db, auth, (_req, _res, next) => next(), {
      localMode: true,
    }),
  );
  app.use(errorHandler);
  const admin = (method: "get" | "post" | "patch", path: string) =>
    request(app)
      [method]("/api/v1" + path)
      .set("Authorization", "Bearer " + adminId);
  beforeAll(async () => {
    await db.account.createMany({
      data: [
        {
          id: adminId,
          email: prefix + "-admin@example.test",
          platformAdmin: true,
          profile: { name: "Admin Exemplo" },
        },
        {
          id: organizerId,
          email: prefix + "-organizer@example.test",
          profile: { name: "Organizador Exemplo" },
        },
        {
          id: healthId,
          email: prefix + "-health@example.test",
          profile: { name: "Saúde Exemplo" },
        },
        {
          id: participantId,
          email: prefix + "-participant@example.test",
          profile: {
            name: "Participante Exemplo",
            cpf: "NUNCA_PUBLICAR_CPF",
            health: "NUNCA_PUBLICAR_SAUDE",
          },
          blockedAt: new Date(),
        },
      ],
    });
    await db.organization.createMany({
      data: [
        {
          id: orgA,
          name: prefix + " A",
          city: "Loanda",
          state: "PR",
          contact: "contato@example.test",
        },
        {
          id: orgB,
          name: prefix + " B",
          city: "Outra cidade",
          state: "PR",
          contact: "contato@example.test",
        },
      ],
    });
    await db.membership.createMany({
      data: [
        { organizationId: orgA, accountId: organizerId, role: "ORGANIZER" },
        { organizationId: orgA, accountId: healthId, role: "HEALTH" },
      ],
    });
    const typeA = await db.eventType.create({
      data: { organizationId: orgA, name: "Encontro A" },
    });
    const typeB = await db.eventType.create({
      data: { organizationId: orgB, name: "Encontro B" },
    });
    await db.event.createMany({
      data: [
        {
          id: eventA,
          organizationId: orgA,
          typeId: typeA.id,
          name: "Encontro fictício A",
          description: "Somente dados fictícios",
          location: "Local de testes",
          city: "Loanda",
          startsAt: new Date("2027-02-05"),
          endsAt: new Date("2027-02-09"),
          status: "DRAFT",
        },
        {
          id: eventB,
          organizationId: orgB,
          typeId: typeB.id,
          name: "Encontro fictício B",
          description: "Somente dados fictícios",
          location: "Local de testes",
          city: "Outra cidade",
          startsAt: new Date("2027-03-05"),
          endsAt: new Date("2027-03-09"),
          status: "PUBLISHED",
        },
      ],
    });
    const stored = await db.platformSettings.findUniqueOrThrow({
      where: { id: "platform" },
    });
    originalSettings = {
      name: stored.name,
      supportEmail: stored.supportEmail,
      supportPhone: stored.supportPhone,
    };
  });
  afterAll(async () => {
    if (!url) return;
    if (originalSettings)
      await db.platformSettings.update({
        where: { id: "platform" },
        data: originalSettings,
      });
    await db.platformAudit.deleteMany({ where: { actorAccountId: adminId } });
    await db.auditLog.deleteMany({
      where: { organizationId: { in: [orgA, orgB] } },
    });
    await db.accessAudit.deleteMany({ where: { actorId: adminId } });
    await db.platformEventTypeTemplate.deleteMany({
      where: { id: { in: createdTemplates } },
    });
    await db.platformMessageTemplate.deleteMany({
      where: { id: { in: createdMessages } },
    });
    await db.eventMedalWorkflow.deleteMany({
      where: { eventId: { in: [eventA, eventB] } },
    });
    await db.event.deleteMany({ where: { id: { in: [eventA, eventB] } } });
    await db.eventType.deleteMany({
      where: { organizationId: { in: [orgA, orgB] } },
    });
    await db.membership.deleteMany({
      where: { organizationId: { in: [orgA, orgB] } },
    });
    await db.organizationFunction.deleteMany({
      where: { organizationId: { in: [orgA, orgB] } },
    });
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } });
    await db.account.deleteMany({
      where: { id: { in: [adminId, organizerId, healthId, participantId] } },
    });
    await db.$disconnect();
  });
  it("nega a Administração ao organizador e à Saúde", async () => {
    for (const id of [organizerId, healthId])
      await request(app)
        .get("/api/v1/admin/summary")
        .set("Authorization", "Bearer " + id)
        .expect(403);
  });
  it("agrega todas as organizações e mantém filtros independentes", async () => {
    const summary = await admin(
      "get",
      "/admin/summary?organizationId=" + orgA,
    ).expect(200);
    expect(summary.body.organizations.total).toBe(1);
    expect(summary.body.events.total).toBe(1);
    expect(summary.body.events.published).toBe(0);
    const events = await admin(
      "get",
      "/admin/events?organizationId=" + orgB,
    ).expect(200);
    expect(events.body.total).toBe(1);
    expect(events.body.items[0].id).toBe(eventB);
    expect(events.body.items[0].status).toBe("PUBLISHED");
    const directory = await admin(
      "get",
      "/admin/organization-directory?q=" + prefix,
    ).expect(200);
    expect(directory.body.total).toBe(2);
  });
  it("lista contas bloqueadas e não expõe o perfil bruto", async () => {
    const response = await admin(
      "get",
      "/admin/accounts?q=" + prefix + "&status=BLOCKED",
    ).expect(200);
    expect(response.body.items).toHaveLength(1);
    expect(response.body.items[0].id).toBe(participantId);
    expect(JSON.stringify(response.body)).not.toMatch(
      /NUNCA_PUBLICAR|"profile"/,
    );
    const detail = await admin("get", "/admin/accounts/" + organizerId).expect(
      200,
    );
    expect(
      detail.body.organizations.map((item: { id: string }) => item.id),
    ).toContain(orgA);
    expect(detail.body).toHaveProperty("audit");
  });
  it("salva configurações com revisão e histórico sem alterar a organização", async () => {
    const current = await admin("get", "/admin/settings").expect(200);
    const data = {
      name: "FAC Local",
      supportEmail: "SUPORTE@EXAMPLE.TEST",
      supportPhone: null,
      revision: current.body.revision,
    };
    const saved = await admin("patch", "/admin/settings")
      .send(data)
      .expect(200);
    expect(saved.body.revision).toBe(data.revision + 1);
    expect(saved.body.supportEmail).toBe("suporte@example.test");
    await admin("patch", "/admin/settings").send(data).expect(409);
    expect(
      (await db.organization.findUniqueOrThrow({ where: { id: orgA } })).name,
    ).toBe(prefix + " A");
    expect(
      await db.platformAudit.count({
        where: { actorAccountId: adminId, action: "PLATFORM_SETTINGS_UPDATED" },
      }),
    ).toBe(1);
  });
  it("copia um tipo opcional de forma idempotente e respeita a permissão de organizador", async () => {
    const template = await admin("post", "/admin/event-type-templates")
      .send({ name: prefix + " Tipo", description: "Padrão opcional" })
      .expect(201);
    createdTemplates.push(template.body.id);
    const path =
      "/api/v1/organizations/" +
      orgA +
      "/platform-event-types/" +
      template.body.id +
      "/copy";
    await request(app)
      .get("/api/v1/organizations/" + orgA + "/platform-templates")
      .set("Authorization", "Bearer " + healthId)
      .expect(403);
    const first = await request(app)
      .post(path)
      .set("Authorization", "Bearer " + organizerId)
      .send({})
      .expect(200);
    const again = await request(app)
      .post(path)
      .set("Authorization", "Bearer " + organizerId)
      .send({})
      .expect(200);
    expect(again.body.id).toBe(first.body.id);
    expect(again.body.reused).toBe(true);
    expect(
      await db.eventType.count({
        where: { organizationId: orgA, name: template.body.name },
      }),
    ).toBe(1);
    expect(
      await db.auditLog.count({
        where: { actorId: organizerId, action: "PLATFORM_EVENT_TYPE_COPIED" },
      }),
    ).toBe(1);
  });
  it("aceita mensagens sem evento ou validade e só oferece cópia explícita", async () => {
    const before = await db.eventAcceptMessage.count();
    const created = await admin("post", "/admin/message-templates")
      .send({
        name: prefix + " Mensagem",
        kind: "CAMPER",
        body: "Olá, {{primeiro_nome}}! Informe se poderá participar pelo link: {{link}}",
      })
      .expect(201);
    createdMessages.push(created.body.id);
    const available = await request(app)
      .get("/api/v1/organizations/" + orgA + "/platform-templates")
      .set("Authorization", "Bearer " + organizerId)
      .expect(200);
    expect(
      available.body.messageTemplates.some(
        (item: { id: string }) => item.id === created.body.id,
      ),
    ).toBe(true);
    expect(await db.eventAcceptMessage.count()).toBe(before);
    await admin("patch", "/admin/message-templates/" + created.body.id)
      .send({ revision: created.body.revision, active: false })
      .expect(200);
    const archived = await request(app)
      .get("/api/v1/organizations/" + orgA + "/platform-templates")
      .set("Authorization", "Bearer " + organizerId)
      .expect(200);
    expect(
      archived.body.messageTemplates.some(
        (item: { id: string }) => item.id === created.body.id,
      ),
    ).toBe(false);
  });
  it("reúne histórico antigo e novo sem valores sensíveis", async () => {
    await db.auditLog.create({
      data: {
        actorId: adminId,
        organizationId: orgA,
        entityId: eventA,
        action: "TEST_AUDIT_OLD",
        details: {
          name: "NOME_QUE_NAO_DEVE_SAIR",
          token: "TOKEN_QUE_NAO_DEVE_SAIR",
          health: "SAUDE_QUE_NAO_DEVE_SAIR",
        },
      },
    });
    await db.accessAudit.create({
      data: {
        actorId: adminId,
        targetAccountId: organizerId,
        organizationId: orgA,
        eventId: eventA,
        action: "TEST_ACCESS_OLD",
        before: { role: "ANTIGO", sameValue: "PRESERVADO" },
        after: {
          role: "NOVO",
          sameValue: "PRESERVADO",
          token: "TOKEN_QUE_NAO_DEVE_SAIR",
        },
      },
    });
    const history = await admin(
      "get",
      "/admin/audit?actorId=" + adminId,
    ).expect(200);
    expect(
      history.body.items.some(
        (item: { source: string }) => item.source === "ORGANIZATION",
      ),
    ).toBe(true);
    expect(
      history.body.items.some(
        (item: { source: string }) => item.source === "ACCESS",
      ),
    ).toBe(true);
    expect(
      history.body.items.some(
        (item: { source: string }) => item.source === "PLATFORM",
      ),
    ).toBe(true);
    expect(JSON.stringify(history.body)).not.toMatch(
      /TOKEN_QUE|SAUDE_QUE|NOME_QUE/,
    );
    const filtered = await admin(
      "get",
      "/admin/audit?organizationId=" + orgA + "&type=TEST_ACCESS_OLD",
    ).expect(200);
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0].changedFields).toEqual(["role"]);
  });
  it("mostra solicitações existentes e diagnóstico sem segredos", async () => {
    const workflow = await db.eventMedalWorkflow.create({
      data: {
        eventId: eventA,
        kind: "VOLUNTEER",
        status: "ADMIN_REVIEW",
        requestType: "SUBMIT",
        title: prefix + " Medalha",
        brief: "Orientações de exemplo",
        createdBy: adminId,
      },
    });
    const pending = await admin(
      "get",
      "/admin/requests?organizationId=" + orgA,
    ).expect(200);
    expect(pending.body.available).toBe(true);
    expect(pending.body.items).toHaveLength(1);
    const medals = new EventMedalsService(db, {} as PrivateStorage);
    const exact = await medals.adminList({
      organizationId: orgA,
      eventId: eventA,
      workflowId: workflow.id,
    });
    expect(exact.total).toBe(1);
    expect(exact.items[0].id).toBe(workflow.id);
    const wrongOrganization = await medals.adminList({
      organizationId: orgB,
      workflowId: workflow.id,
    });
    expect(wrongOrganization.total).toBe(0);
    const diagnostic = await admin("get", "/admin/diagnostics").expect(200);
    expect(
      diagnostic.body.checks.some(
        (item: { id: string }) => item.id === "storage",
      ),
    ).toBe(true);
    expect(JSON.stringify(diagnostic.body)).not.toMatch(
      /postgresql:|service_role|SUPABASE_SERVICE_ROLE_KEY|DATABASE_URL/,
    );
  });
});
