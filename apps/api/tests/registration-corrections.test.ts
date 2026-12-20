import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Prisma, PrismaClient, type RegistrationStatus } from "@prisma/client";
import request from "supertest";
import { defaultLayout } from "@fac/form-layout";
import { createApp } from "../src/app.js";
import { hashToken } from "../src/core/security.js";
import { volunteerTemplate } from "../src/modules/events/volunteer-template.js";
import { readRegistrationCorrections } from "../src/modules/registrations/registration-corrections-history.js";
import { RegistrationAccountInvitationsService } from "../src/modules/registrations/registration-account-invitations.service.js";

const url = process.env.TEST_REGISTRATION_CORRECTIONS_DATABASE_URL;
describe("Leitura compatível do histórico de correções", () => {
  it("retorna lista vazia antes da coluna de auditoria existir", async () => {
    const query = vi.fn().mockResolvedValue([{ ready: false }]);
    const result = await readRegistrationCorrections(
      { $queryRaw: query } as unknown as PrismaClient,
      randomUUID(),
      randomUUID(),
      volunteerTemplate("FAC"),
    );
    expect(result).toEqual([]);
    expect(query).toHaveBeenCalledTimes(1);
  });
});
(url ? describe : describe.skip)(
  "Correções auditadas de inscrições em PostgreSQL descartável",
  () => {
    if (url && new URL(url).pathname !== "/fac_registration_corrections_tests")
      throw new Error("Use somente fac_registration_corrections_tests.");
    const db = new PrismaClient({
      datasourceUrl:
        url ??
        "postgresql://test@127.0.0.1:1/fac_registration_corrections_tests",
    });
    const users = Object.fromEntries(
      [
        "organizer",
        "secretary",
        "other",
        "admin",
        "general",
        "department",
        "emailGeneral",
        "emailListGeneral",
        "emailListDepartment",
      ].map((key) => [
        key,
        { id: randomUUID(), email: `${key}-${randomUUID()}@corrections.test` },
      ]),
    );
    const send = vi.fn(async () => "ENVIADA" as const);
    const dependencies = {
      db,
      eventsEnabled: true,
      rateLimits: false,
      resolveIdentity: async (token: string) => users[token] ?? null,
      decisionEmail: { send },
      decisionNotificationsEnabled: false,
    };
    const app = createApp({ ...dependencies, scopedAccessEnabled: false });
    const scopedApp = createApp({ ...dependencies, scopedAccessEnabled: true });
    const auth = (who = "organizer") => ({ Authorization: `Bearer ${who}` });
    const json = (value: unknown) =>
      JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
    let org: string,
      otherOrg: string,
      eventId: string,
      campaignId: string,
      formVersionId: string;
    const departmentNames = ["Anjos", "Secretaria", "Recreação", "Manutenção"];
    const reason = "Conferência solicitada pela pessoa inscrita";
    const endpoint = (id: string, organizationId = org) =>
      `/api/v1/organizations/${organizationId}/registrations/${id}/corrections`;
    const historyEndpoint = (event = eventId, organizationId = org) =>
      `/api/v1/organizations/${organizationId}/events/${event}/registration-corrections`;
    const registration = (id: string) =>
      db.registration.findUniqueOrThrow({
        where: { id },
        include: { person: true },
      });
    const correct = async (
      id: string,
      overrides: Record<string, unknown>,
      options: {
        who?: string;
        updatedAt?: string;
        reason?: string;
        org?: string;
      } = {},
    ) => {
      const current = await registration(id);
      return request(app)
        .patch(endpoint(id, options.org))
        .set(auth(options.who))
        .send({
          updatedAt: options.updatedAt ?? current.updatedAt.toISOString(),
          overrides,
          reason: options.reason ?? reason,
        });
    };
    const audit = (id: string) =>
      db.auditLog.findMany({
        where: { entityId: id, action: "REGISTRATION_DATA_CORRECTED" },
        orderBy: { createdAt: "asc" },
      });

    async function candidate(
      origin: "PUBLIC_FORM" | "IMPORT" = "PUBLIC_FORM",
      options: {
        snapshot?: Record<string, unknown>;
        personId?: string;
        status?: RegistrationStatus;
      } = {},
    ) {
      const snapshot = {
        name: "Pessoa fictícia para correção",
        birthDate: "2000-01-01",
        phone: "44999999999",
        email: "original@corrections.test",
        cpf: "52998224725",
        address: "Rua fictícia, 123",
        shirt: "M",
        availability: "Todo o período",
        emergencyName: "Contato fictício",
        emergencyPhone: "44988888888",
        emergencyAlternativePhone: "4433333333",
        emergencyRelationship: "Mãe",
        guardianName: "Responsável fictício",
        guardianPhone: "44977777777",
        guardianEmail: "responsavel@corrections.test",
        guardianRelationship: "Mãe",
        termsAccepted: true,
        imageAuthorized: false,
        guardianAuthorization: false,
        photoAssetId: randomUUID(),
        emailProof: { verified: true, email: "original@corrections.test" },
        answers: {
          sexo: "Feminino",
          cidade: "Cidade fictícia - PR",
          experiencia_evento: true,
          acampamento_edicao: "Nunca participei",
          sacramentos: ["Batismo"],
          equipes_preferencia:
            origin === "IMPORT" ? departmentNames : ["Anjos"],
          aceite_formacao: true,
          aceite_regras: true,
          boolean_opcional: true,
          numero_opcional: 2,
          data_opcional: "2026-01-01",
          texto_oculto: "Resposta antiga preservada",
          aceite_orientacoes: false,
        },
        ...options.snapshot,
      };
      const person = options.personId
        ? await db.person.findUniqueOrThrow({ where: { id: options.personId } })
        : await db.person.create({
            data: {
              organizationId: org,
              name: String(snapshot.name),
              birthDate: new Date(String(snapshot.birthDate)),
              phone: String(snapshot.phone),
              email: "original@corrections.test",
              cpf: "52998224725",
            },
          });
      const draft =
        origin === "PUBLIC_FORM"
          ? await db.draft.create({
              data: {
                campaignId,
                formVersionId,
                tokenHash: randomUUID().replaceAll("-", "").repeat(2),
                expiresAt: new Date("2090-01-01"),
                payload: json(snapshot),
              },
            })
          : null;
      const importData = {
        source: {
          batchId: randomUUID(),
          rowId: randomUUID(),
          fileName: "fixture-sintetica.csv",
          submittedAt: "2026-01-01T12:00:00.000Z",
        },
        original: {
          headers: ["Nome", "Telefone"],
          cells: [snapshot.name, snapshot.phone],
        },
        baseline: snapshot,
        pending: ["Adicionar foto", "Termos gerais atuais não confirmados"],
        historical: { training: "Registro histórico fictício" },
      };
      const created = await db.registration.create({
        data: {
          protocol: `CORR-${randomUUID()}`,
          personId: person.id,
          campaignId,
          formVersionId,
          origin,
          draftId: draft?.id,
          accountId: origin === "PUBLIC_FORM" ? users.organizer.id : null,
          snapshot: json(snapshot),
          status: options.status ?? "RECEIVED",
          ...(origin === "IMPORT" ? { importData: json(importData) } : {}),
        },
      });
      if (origin === "PUBLIC_FORM") {
        await db.consent.create({
          data: {
            registrationId: created.id,
            version: "CORRECTIONS_TEST_TERMS",
            termsText: "Termos fictícios aceitos na inscrição original",
            accepted: true,
            imageAuthorized: false,
            guardianAuthorized: false,
          },
        });
        await db.healthSubmission.create({
          data: { registrationId: created.id, data: { hasAllergies: false } },
        });
      }
      return registration(created.id);
    }

    beforeAll(async () => {
      await db.account.createMany({
        data: Object.entries(users).map(([key, user]) => ({
          ...user,
          platformAdmin: key === "admin",
          profile: { name: "Perfil original fictício", emailVerified: true },
        })),
      });
      const organizations = await Promise.all(
        ["Correções isoladas", "Outra organização de correções"].map((name) =>
          db.organization.create({
            data: {
              name,
              city: "Cidade fictícia",
              state: "PR",
              contact: "Contato fictício",
            },
          }),
        ),
      );
      [org, otherOrg] = organizations.map((item) => item.id);
      for (const [who, organizationId, role] of [
        ["organizer", org, "ORGANIZER"],
        ["secretary", org, "SECRETARY"],
        ["other", otherOrg, "ORGANIZER"],
      ] as const)
        await db.membership.create({
          data: { organizationId, accountId: users[who].id, role },
        });
      const type = await db.eventType.create({
        data: { organizationId: org, name: "FAC correções" },
      });
      const event = await db.event.create({
        data: {
          organizationId: org,
          typeId: type.id,
          name: "Evento fictício de correções",
          description: "Evento isolado para validação de correções",
          location: "Local fictício",
          city: "Cidade fictícia",
          startsAt: new Date("2027-02-05"),
          endsAt: new Date("2027-02-09"),
          status: "PUBLISHED",
        },
      });
      eventId = event.id;
      const campaign = await db.campaign.create({
        data: {
          eventId: event.id,
          kind: "VOLUNTEER",
          opensAt: new Date("2020-01-01"),
          closesAt: new Date("2021-01-01"),
        },
      });
      campaignId = campaign.id;
      const config = volunteerTemplate("FAC", departmentNames);
      config.askCpf = true;
      config.askAddress = true;
      config.questions.push(
        {
          id: "boolean_opcional",
          label: "Pergunta opcional",
          type: "boolean",
          required: false,
          options: [],
        },
        {
          id: "numero_opcional",
          label: "Número opcional",
          type: "number",
          required: false,
          options: [],
        },
        {
          id: "data_opcional",
          label: "Data opcional",
          type: "date",
          required: false,
          options: [],
        },
        {
          id: "texto_oculto",
          label: "Pergunta oculta",
          type: "text",
          required: false,
          options: [],
        },
        {
          id: "aceite_orientacoes",
          label: "Aceite reservado",
          type: "boolean",
          required: false,
          options: [],
        },
      );
      config.layout = defaultLayout(config, "VOLUNTEER");
      config.layout.steps
        .flatMap((step) => step.fields)
        .find((field) => field.key === "question:texto_oculto")!.hidden = true;
      formVersionId = (
        await db.formVersion.create({
          data: {
            campaignId,
            version: 1,
            publishedAt: new Date(),
            config: json(config),
          },
        })
      ).id;
    });
    afterAll(async () => {
      await db.$disconnect();
    });

    it("lista só correções visíveis, pagina empates e usa datas de Brasília", async () => {
      const person = await candidate("IMPORT", {
        snapshot: { name: "Álex Exemplo Histórico" },
      });
      const makeAudit = (
        createdAt: string,
        changes: Prisma.InputJsonValue,
        organizationId = org,
      ) => ({
        id: randomUUID(),
        organizationId,
        actorId: users.organizer.id,
        action: "REGISTRATION_DATA_CORRECTED",
        entityId: person.id,
        createdAt: new Date(createdAt),
        details: {
          reason: "Motivo privado fora da resposta",
          before: { snapshot: { token: "chave privada" } },
          changes,
        },
      });
      const allowedChanges = {
        phone: { before: "44988880000", after: "44977770000" },
        "question:texto_oculto": { before: "segredo oculto", after: null },
      };
      const allowed = [
        ...Array.from({ length: 21 }, () =>
          makeAudit("2026-12-12T03:00:00.000Z", allowedChanges),
        ),
        makeAudit("2026-12-13T02:59:59.999Z", allowedChanges),
      ];
      const protectedEdit = makeAudit("2026-12-13T02:30:00.000Z", {
        "question:aceite_orientacoes": { before: false, after: true },
      });
      await db.auditLog.createMany({
        data: [
          ...allowed,
          protectedEdit,
          makeAudit("2026-12-12T02:59:59.999Z", allowedChanges),
          makeAudit("2026-12-13T03:00:00.000Z", allowedChanges),
          makeAudit("2026-12-12T03:00:00.000Z", allowedChanges, otherOrg),
          {
            ...makeAudit("2026-12-12T03:00:00.000Z", allowedChanges),
            action: "REGISTRATION_CONFIRMED",
          },
        ],
      });
      const filters = {
        campaignId,
        registrationId: person.id,
        from: "2026-12-12",
        to: "2026-12-12",
      };
      const first = await request(app)
        .get(historyEndpoint())
        .query({ ...filters, q: "aLEX Exemplo" })
        .set(auth())
        .expect(200);
      expect(first.body.items).toHaveLength(20);
      expect(first.body.items[0]).toEqual({
        id: allowed.at(-1)!.id,
        registrationId: person.id,
        participantName: "Álex Exemplo Histórico",
        protocol: person.protocol,
        createdAt: "2026-12-13T02:59:59.999Z",
        actorName: "Perfil original fictício",
        fields: ["Telefone/WhatsApp"],
        kind: "DATA_CORRECTION",
        source: "AUDIT",
        key: `AUDIT:${allowed.at(-1)!.id}`,
        actorKind: "USER",
        actorId: users.organizer.id,
        types: ["DATA"],
      });
      expect(first.text).not.toMatch(
        /44977770000|chave privada|Motivo privado|@corrections/,
      );
      expect(first.body.nextCursor).toEqual(expect.any(String));
      const second = await request(app)
        .get(historyEndpoint())
        .query({
          ...filters,
          q: person.protocol.toLowerCase(),
          cursor: first.body.nextCursor,
        })
        .set(auth("admin"))
        .expect(200);
      expect(second.body.items).toHaveLength(2);
      expect(second.body.nextCursor).toBeNull();
      const actual = [...first.body.items, ...second.body.items].map(
        ({ id }) => id,
      );
      expect(actual).toEqual([
        allowed.at(-1)!.id,
        ...allowed
          .slice(0, -1)
          .map(({ id }) => id)
          .sort()
          .reverse(),
      ]);
      const auditId = allowed[0].id;
      const detail = await request(app)
        .get(`${historyEndpoint()}/${auditId}`)
        .query({ campaignId })
        .set(auth())
        .expect(200);
      expect(detail.body).toEqual({
        id: auditId,
        kind: "DATA_CORRECTION",
        source: "AUDIT",
        key: `AUDIT:${auditId}`,
        actorKind: "USER",
        actorId: users.organizer.id,
        types: ["DATA"],
        changes: [
          {
            field: "phone",
            label: "Telefone/WhatsApp",
            before: "44988880000",
            after: "44977770000",
          },
        ],
      });
      await request(app)
        .get(`${historyEndpoint()}/${protectedEdit.id}`)
        .query({ campaignId })
        .set(auth())
        .expect(404);
      await request(app)
        .get(historyEndpoint())
        .query({ campaignId, cursor: "invalido" })
        .set(auth())
        .expect(422);
      await request(app)
        .get(historyEndpoint())
        .query({ campaignId, from: "2026-02-30" })
        .set(auth())
        .expect(422);
      await request(app)
        .get(historyEndpoint())
        .query({ campaignId, from: "2026-02-02", to: "2026-02-01" })
        .set(auth())
        .expect(422);
    });

    it("unifica comprovantes antigos e removidos com dados e fotos, sem vazamentos ou saltos no cursor", async () => {
      const person = await candidate("IMPORT", {
        snapshot: { name: "Ágata Histórico de anexos" },
      });
      const another = await candidate();
      const timestamp = new Date("2026-12-12T15:00:00.000Z");
      const receiptActor = await db.account.create({
        data: {
          id: randomUUID(),
          email: `autor-anexo-${randomUUID()}@corrections.test`,
          profile: { name: "   " },
        },
      });
      const expected: { id: string; kind: string; receiptName?: string }[] = [];
      const createAudit = async (
        action: string,
        entityId: string,
        details: Prisma.InputJsonValue,
        actorId = users.organizer.id,
        organizationId = org,
      ) =>
        db.auditLog.create({
          data: {
            organizationId,
            actorId,
            action,
            entityId,
            details,
            createdAt: timestamp,
          },
        });
      const createReceipt = async (
        name: string,
        state = "AVAILABLE",
        registrationId = person.id,
      ) => {
        const asset = await db.mediaAsset.create({
          data: {
            organizationId: org,
            bucket: "comprovantes-privados-teste",
            objectKey: `historico/${randomUUID()}.pdf`,
            purpose: "REGISTRATION_PAYMENT_RECEIPT",
            mimeType: "application/pdf",
            size: 10,
          },
        });
        return db.registrationPaymentReceipt.create({
          data: {
            registrationId,
            assetId: asset.id,
            requestId: randomUUID(),
            name,
            sha256: "0".repeat(64),
            createdById: users.organizer.id,
            state,
            ...(state === "REMOVED"
              ? { removedAt: timestamp, storageRemovedAt: timestamp }
              : {}),
          },
        });
      };
      for (let index = 0; index < 7; index++) {
        const data = await createAudit(
          "REGISTRATION_DATA_CORRECTED",
          person.id,
          {
            changes:
              index === 0
                ? { photo: { before: null, after: "Foto atualizada" } }
                : {
                    phone: {
                      before: "44999999999",
                      after: `4499999999${index}`,
                    },
                  },
          },
        );
        expected.push({ id: data.id, kind: "DATA_CORRECTION" });
      }
      for (let index = 0; index < 12; index++) {
        const receipt = await createReceipt(
          `parcela-${index + 1}.pdf`,
          index < 6 ? "REMOVED" : "AVAILABLE",
        );
        const added = await createAudit(
          "REGISTRATION_PAYMENT_RECEIPT_UPLOADED",
          receipt.id,
          { registrationId: person.id },
          index === 0 ? receiptActor.id : users.organizer.id,
        );
        expected.push({
          id: added.id,
          kind: "PAYMENT_RECEIPT_ADDED",
          receiptName: receipt.name,
        });
        if (index < 6) {
          const removed = await createAudit(
            "REGISTRATION_PAYMENT_RECEIPT_REMOVED",
            receipt.id,
            { registrationId: person.id },
            users.admin.id,
          );
          expected.push({
            id: removed.id,
            kind: "PAYMENT_RECEIPT_REMOVED",
            receiptName: receipt.name,
          });
        }
      }
      const pending = await createReceipt("nao-finalizado.pdf", "UPLOADING");
      const wrongDetails = await createReceipt("outro-vinculo.pdf");
      const otherReceipt = await createReceipt(
        "outro-inscrito.pdf",
        "AVAILABLE",
        another.id,
      );
      const forged = await Promise.all([
        createAudit("REGISTRATION_PAYMENT_RECEIPT_UPLOADED", pending.id, {
          registrationId: person.id,
        }),
        createAudit("REGISTRATION_PAYMENT_RECEIPT_UPLOADED", wrongDetails.id, {
          registrationId: another.id,
        }),
        createAudit(
          "REGISTRATION_PAYMENT_RECEIPT_UPLOADED",
          wrongDetails.id,
          { registrationId: person.id },
          users.organizer.id,
          otherOrg,
        ),
        createAudit("REGISTRATION_PAYMENT_RECEIPT_UPLOADED", otherReceipt.id, {
          registrationId: person.id,
        }),
        createAudit("REGISTRATION_PAYMENT_RECEIPT_UPLOADED", randomUUID(), {
          registrationId: person.id,
        }),
      ]);
      const filters = {
        campaignId,
        registrationId: person.id,
        q: "AGATA Historico",
        from: "2026-12-12",
        to: "2026-12-12",
      };
      const first = await request(app)
        .get(historyEndpoint())
        .query(filters)
        .set(auth())
        .expect(200);
      expect(first.body.items).toHaveLength(20);
      expect(first.body.nextCursor).toEqual(expect.any(String));
      const newer = await db.auditLog.create({
        data: {
          organizationId: org,
          actorId: users.organizer.id,
          entityId: person.id,
          action: "REGISTRATION_DATA_CORRECTED",
          createdAt: new Date("2026-12-12T16:00:00.000Z"),
          details: {
            changes: { name: { before: "Ágata", after: "Ágata Conferida" } },
          },
        },
      });
      const second = await request(app)
        .get(historyEndpoint())
        .query({
          ...filters,
          q: person.protocol.toLowerCase(),
          cursor: first.body.nextCursor,
        })
        .set(auth("admin"))
        .expect(200);
      const items = [...first.body.items, ...second.body.items];
      expect(items.map(({ id }) => id)).toEqual(
        expected
          .map(({ id }) => id)
          .sort()
          .reverse(),
      );
      expect(new Set(items.map(({ id }) => id)).size).toBe(25);
      expect(second.body.nextCursor).toBeNull();
      expect(
        items.find(
          (item) =>
            item.receiptName === "parcela-1.pdf" &&
            item.kind === "PAYMENT_RECEIPT_ADDED",
        ).actorName,
      ).toBe(receiptActor.email);
      expect(items.some(({ id }) => id === newer.id)).toBe(false);
      for (const entry of expected) {
        expect(items.find(({ id }) => id === entry.id)).toMatchObject(entry);
        if (entry.kind === "DATA_CORRECTION")
          expect(items.find(({ id }) => id === entry.id)).not.toHaveProperty(
            "receiptName",
          );
      }
      for (const entry of forged) {
        expect(items.some(({ id }) => id === entry.id)).toBe(false);
        await request(app)
          .get(`${historyEndpoint()}/${entry.id}`)
          .query({ campaignId })
          .set(auth())
          .expect(404);
      }
      for (const kind of ["PAYMENT_RECEIPT_ADDED", "PAYMENT_RECEIPT_REMOVED"]) {
        const entry = expected.find((item) => item.kind === kind)!;
        const detail = await request(app)
          .get(`${historyEndpoint()}/${entry.id}`)
          .query({ campaignId })
          .set(auth())
          .expect(200);
        expect(detail.body).toEqual({
          ...entry,
          source: "AUDIT",
          key: `AUDIT:${entry.id}`,
          actorKind: "USER",
          actorId:
            kind === "PAYMENT_RECEIPT_REMOVED"
              ? users.admin.id
              : entry.receiptName === "parcela-1.pdf"
                ? receiptActor.id
                : users.organizer.id,
          types: ["RECEIPT"],
          changes: [
            {
              field: "paymentReceipt",
              label: "Comprovante de pagamento",
              before:
                kind === "PAYMENT_RECEIPT_REMOVED" ? entry.receiptName : null,
              after:
                kind === "PAYMENT_RECEIPT_ADDED" ? entry.receiptName : null,
            },
          ],
        });
      }
      const detail = await request(app)
        .get(`/api/v1/organizations/${org}/registrations/${person.id}`)
        .set(auth())
        .expect(200);
      expect(detail.body.corrections).toHaveLength(26);
      expect(
        detail.body.corrections.some(
          (entry) =>
            entry.kind === "DATA_CORRECTION" &&
            entry.changes.some((change) => change.field === "photo"),
        ),
      ).toBe(true);
      const removedHistory = detail.body.corrections.filter(
        (entry) => entry.kind === "PAYMENT_RECEIPT_REMOVED",
      );
      expect(removedHistory).toHaveLength(6);
      expect(
        removedHistory.every((entry) => entry.actor.id === users.admin.id),
      ).toBe(true);
      expect(
        JSON.stringify(first.body) +
          JSON.stringify(second.body) +
          JSON.stringify(detail.body.corrections),
      ).not.toMatch(
        /comprovantes-privados-teste|historico\/|objectKey|sha256|nao-finalizado|outro-vinculo|outro-inscrito/,
      );
      expect(
        await readRegistrationCorrections(
          db,
          otherOrg,
          person.id,
          volunteerTemplate("FAC"),
        ),
      ).toEqual([]);
      await db.$executeRaw`ALTER TABLE inscricoes.comprovantes_pagamento RENAME COLUMN descricao TO descricao_ausente_historico_teste`;
      try {
        const withoutDescription = await request(app)
          .get(historyEndpoint())
          .query(filters)
          .set(auth())
          .expect(200);
        expect(
          withoutDescription.body.items.some(
            (item) => item.kind === "PAYMENT_RECEIPT_ADDED",
          ),
        ).toBe(true);
      } finally {
        await db.$executeRaw`ALTER TABLE inscricoes.comprovantes_pagamento RENAME COLUMN descricao_ausente_historico_teste TO descricao`;
      }
    });

    it("mantém correções e fotos consultáveis sem a tabela legada de comprovantes", async () => {
      const person = await candidate();
      const entry = await db.auditLog.create({
        data: {
          organizationId: org,
          actorId: users.organizer.id,
          entityId: person.id,
          action: "REGISTRATION_DATA_CORRECTED",
          details: {
            changes: { photo: { before: null, after: "Foto atualizada" } },
          },
        },
      });
      await db.$executeRaw`ALTER TABLE inscricoes.comprovantes_pagamento RENAME TO comprovantes_pagamento_ausentes_teste`;
      try {
        const response = await request(app)
          .get(historyEndpoint())
          .query({ campaignId, registrationId: person.id })
          .set(auth())
          .expect(200);
        expect(response.body.items).toEqual([
          expect.objectContaining({
            id: entry.id,
            kind: "DATA_CORRECTION",
            fields: ["Foto do participante"],
          }),
        ]);
        const corrections = await readRegistrationCorrections(
          db,
          org,
          person.id,
          volunteerTemplate("FAC"),
        );
        expect(corrections).toHaveLength(1);
        expect(corrections[0].kind).toBe("DATA_CORRECTION");
      } finally {
        await db.$executeRaw`ALTER TABLE inscricoes.comprovantes_pagamento_ausentes_teste RENAME TO comprovantes_pagamento`;
      }
    });

    it("respeita campanha, evento, organização e a revogação da coordenação geral", async () => {
      const initial = await candidate();
      await correct(initial.id, {
        name: "Pessoa com edição para consulta",
      }).then((response) => expect(response.status).toBe(200));
      const [entry] = await audit(initial.id);
      const event = await db.event.findUniqueOrThrow({
        where: { id: eventId },
      });
      const secondEvent = await db.event.create({
        data: {
          organizationId: org,
          typeId: event.typeId,
          name: "Outro evento do histórico",
          description: event.description,
          location: event.location,
          city: event.city,
          startsAt: event.startsAt,
          endsAt: event.endsAt,
          status: "PUBLISHED",
        },
      });
      const camper = await db.campaign.create({
        data: {
          eventId,
          kind: "CAMPER",
          opensAt: new Date("2026-01-01"),
          closesAt: new Date("2026-01-02"),
        },
      });
      const grant = await db.eventAccessGrant.create({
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
      await request(scopedApp)
        .get(historyEndpoint())
        .query({ campaignId })
        .set(auth("admin"))
        .expect(200);
      await request(scopedApp)
        .get(historyEndpoint())
        .query({ campaignId })
        .set(auth("general"))
        .expect(200);
      await request(scopedApp)
        .get(`${historyEndpoint()}/${entry.id}`)
        .query({ campaignId })
        .set(auth("general"))
        .expect(200);
      await request(scopedApp)
        .get(historyEndpoint())
        .query({ campaignId })
        .set(auth("secretary"))
        .expect(403);
      await request(app)
        .get(historyEndpoint())
        .query({ campaignId })
        .set(auth("secretary"))
        .expect(403);
      await request(scopedApp)
        .get(historyEndpoint())
        .query({ campaignId })
        .set(auth("other"))
        .expect(403);
      await request(scopedApp)
        .get(historyEndpoint(eventId, otherOrg))
        .query({ campaignId })
        .set(auth("other"))
        .expect(404);
      await request(scopedApp)
        .get(historyEndpoint(secondEvent.id))
        .query({ campaignId })
        .set(auth())
        .expect(404);
      await request(scopedApp)
        .get(historyEndpoint(secondEvent.id))
        .query({ campaignId })
        .set(auth("general"))
        .expect(404);

      const otherCampaign = await request(scopedApp)
        .get(historyEndpoint())
        .query({ campaignId: camper.id })
        .set(auth("general"))
        .expect(200);
      expect(otherCampaign.body).toEqual({ items: [], nextCursor: null });
      await request(scopedApp)
        .get(`${historyEndpoint()}/${entry.id}`)
        .query({ campaignId: camper.id })
        .set(auth("general"))
        .expect(404);
      await db.eventAccessGrant.update({
        where: { id: grant.id },
        data: { status: "REVOKED", revokedAt: new Date() },
      });
      await request(scopedApp)
        .get(historyEndpoint())
        .query({ campaignId })
        .set(auth("general"))
        .expect(403);
      await request(scopedApp)
        .get(`${historyEndpoint()}/${entry.id}`)
        .query({ campaignId })
        .set(auth("general"))
        .expect(403);
    });

    it("lista e filtra fichas editáveis de servos sem contato e retira a ficha após salvar o e-mail", async () => {
      const department = await db.team.create({
        data: { eventId, name: "Departamento de conferência de contatos" },
      });
      const otherDepartment = await db.team.create({
        data: { eventId, name: "Departamento fora da coordenação de contatos" },
      });
      const coordinator = await candidate("IMPORT");
      await db.registration.update({
        where: { id: coordinator.id },
        data: {
          teamId: department.id,
          accountId: users.emailListDepartment.id,
        },
      });
      const grant = {
        organizationId: org,
        eventId,
        status: "ACTIVE" as const,
        createdBy: users.organizer.id,
        updatedBy: users.organizer.id,
      };
      await db.eventAccessGrant.createMany({
        data: [
          {
            ...grant,
            role: "DEPARTMENT_COORDINATOR",
            accountId: users.emailListDepartment.id,
            subjectKey: `account:${users.emailListDepartment.id}`,
            scopeKey: `DEPARTMENT:${department.id}`,
            sourceRegistrationId: coordinator.id,
            departmentId: department.id,
          },
          {
            ...grant,
            role: "GENERAL_COORDINATOR",
            accountId: users.emailListGeneral.id,
            subjectKey: `account:${users.emailListGeneral.id}`,
            scopeKey: `GENERAL:${eventId}`,
          },
        ],
      });
      await db.membership.create({
        data: {
          organizationId: org,
          accountId: users.emailListDepartment.id,
          role: "SECRETARY",
        },
      });
      const emptyContact = await candidate("IMPORT", {
        snapshot: { name: "Ágata - Conferência de contatos", contactEmail: "" },
        status: "APPROVED",
      });
      const assigned = await db.registration.update({
        where: { id: emptyContact.id },
        data: { teamId: department.id },
      });
      const noEmail = await candidate("PUBLIC_FORM", {
        snapshot: { name: "Bruna - Conferência de contatos", email: null },
        status: "CANCELLED",
      });
      await db.person.update({
        where: { id: noEmail.personId },
        data: { email: null },
      });
      const inheritedEmail = await candidate("IMPORT", {
        snapshot: { name: "Carla - Conferência de contatos", email: null },
      });
      await db.registration.update({
        where: { id: inheritedEmail.id },
        data: { teamId: department.id },
      });
      const otherApproved = await candidate("IMPORT", {
        snapshot: { name: "Dora - Conferência de contatos", contactEmail: "" },
        status: "APPROVED",
      });
      const outOfScope = await candidate("IMPORT", {
        snapshot: {
          name: "Eduarda - Conferência de contatos",
          contactEmail: "",
        },
        status: "APPROVED",
      });
      await db.registration.update({
        where: { id: otherApproved.id },
        data: { teamId: department.id },
      });
      await db.registration.update({
        where: { id: outOfScope.id },
        data: { teamId: otherDepartment.id },
      });
      const rejected = await candidate("IMPORT", {
        snapshot: { name: "Ester - Conferência de contatos", contactEmail: "" },
        status: "REJECTED",
      });
      const listPath = (selected = campaignId, organizationId = org) =>
        `/api/v1/organizations/${organizationId}/campaigns/${selected}/registrations-without-email`;
      const list = (who: string, page = 1, filters = {}) =>
        request(scopedApp)
          .get(listPath())
          .set(auth(who))
          .query({
            q: "conferencia de contatos",
            pageSize: 1,
            page,
            ...filters,
          });
      const departments = (who: string) =>
        request(scopedApp).get(`${listPath()}/departments`).set(auth(who));

      await request(scopedApp).get(listPath()).expect(401);
      await list("secretary").expect(403);
      await departments("secretary").expect(403);
      await request(scopedApp)
        .get(listPath(campaignId, otherOrg))
        .set(auth("admin"))
        .expect(404);
      const editableGroups = await departments("emailListDepartment").expect(
        200,
      );
      expect(editableGroups.body).toEqual({
        departments: [{ id: department.id, name: department.name }],
        canFilterUnassigned: false,
      });

      const deptResult = await list("emailListDepartment").expect(200);
      expect(deptResult.body).toEqual({
        items: [
          {
            id: assigned.id,
            name: emptyContact.person.name,
            protocol: assigned.protocol,
            status: "APPROVED",
            teamName: department.name,
            updatedAt: assigned.updatedAt.toISOString(),
          },
        ],
        total: 2,
        page: 1,
        pageSize: 1,
      });
      for (const who of ["admin", "organizer", "emailListGeneral"]) {
        const result = await list(who, 2).expect(200);
        expect(result.body).toMatchObject({
          items: [{ id: noEmail.id, teamName: null }],
          total: 5,
          page: 2,
          pageSize: 1,
        });
      }
      const allGroups = await departments("emailListGeneral").expect(200);
      expect(allGroups.body).toMatchObject({
        departments: expect.arrayContaining([
          { id: otherDepartment.id, name: otherDepartment.name },
        ]),
        canFilterUnassigned: true,
      });
      const combined = await list("emailListGeneral", 2, {
        status: "APPROVED",
        teamId: department.id,
      }).expect(200);
      expect(combined.body).toMatchObject({
        items: [{ id: otherApproved.id }],
        total: 2,
        page: 2,
      });
      for (const [status, participant] of [
        ["REJECTED", rejected],
        ["CANCELLED", noEmail],
      ] as const) {
        const unassigned = await list("organizer", 1, {
          status,
          teamId: "unassigned",
        }).expect(200);
        expect(unassigned.body).toMatchObject({
          items: [{ id: participant.id }],
          total: 1,
        });
      }
      for (const teamId of [otherDepartment.id, "unassigned"]) {
        const unavailable = await list("emailListDepartment", 1, {
          teamId,
        }).expect(200);
        expect(unavailable.body).toMatchObject({ items: [], total: 0 });
      }
      await list("organizer", 1, { status: "RECEIVED" }).expect(422);
      await list("organizer", 1, { teamId: "invalid" }).expect(422);
      await request(scopedApp)
        .patch(
          `/api/v1/organizations/${org}/registrations/${noEmail.id}/contact-email`,
        )
        .set(auth("emailListDepartment"))
        .send({ email: "fora@corrections.test", updatedAt: noEmail.updatedAt })
        .expect(403);
      await request(scopedApp)
        .patch(
          `/api/v1/organizations/${org}/registrations/${assigned.id}/contact-email`,
        )
        .set(auth("emailListDepartment"))
        .send({ email: "novo@corrections.test", updatedAt: assigned.updatedAt })
        .expect(200);
      expect((await audit(assigned.id)).map(({ actorId }) => actorId)).toEqual([
        users.emailListDepartment.id,
      ]);
      const completed = await list("emailListDepartment", 1, {
        q: "agata",
      }).expect(200);
      expect(completed.body).toEqual({
        items: [],
        total: 0,
        page: 1,
        pageSize: 1,
      });
    });

    it("audita as correções da coordenação e usa o contato atual no cadastro público", async () => {
      const team = await db.team.create({
        data: {
          eventId,
          name: "Departamento do teste de e-mail",
          capacity: 10,
        },
      });
      const coordinator = await candidate("IMPORT");
      await db.registration.update({
        where: { id: coordinator.id },
        data: { teamId: team.id, accountId: users.department.id },
      });
      await db.eventAccessGrant.createMany({
        data: [
          {
            organizationId: org,
            eventId,
            accountId: users.department.id,
            sourceRegistrationId: coordinator.id,
            role: "DEPARTMENT_COORDINATOR",
            status: "ACTIVE",
            departmentId: team.id,
            subjectKey: `account:${users.department.id}`,
            scopeKey: `DEPARTMENT:${team.id}`,
            createdBy: users.organizer.id,
            updatedBy: users.organizer.id,
          },
          {
            organizationId: org,
            eventId,
            accountId: users.emailGeneral.id,
            role: "GENERAL_COORDINATOR",
            status: "ACTIVE",
            subjectKey: `account:${users.emailGeneral.id}`,
            scopeKey: `GENERAL:${eventId}`,
            createdBy: users.organizer.id,
            updatedBy: users.organizer.id,
          },
        ],
      });
      const previousEmail = `original-${randomUUID()}@corrections.test`;
      const newEmail = `contato-${randomUUID()}@corrections.test`;
      const laterEmail = `coordenacao-${randomUUID()}@corrections.test`;
      const initial = await candidate("IMPORT", {
        snapshot: {
          email: previousEmail,
          accountSignupEmailHash: hashToken(previousEmail),
        },
      });
      const assigned = await db.registration.update({
        where: { id: initial.id },
        data: { teamId: team.id },
      });
      const accountId = randomUUID();
      const createAccount = vi.fn(async () => accountId);
      const accounts = new RegistrationAccountInvitationsService(
        db,
        "segredo exclusivo do teste de correções",
        "https://fac.example.test",
        createAccount,
      );
      const sendSignup = vi.fn(async (_email: string, _link: string) => true);
      async function requestSignup(address: string) {
        sendSignup.mockClear();
        await accounts.requestPublicSignup(address, sendSignup);
        expect(sendSignup).toHaveBeenCalledExactlyOnceWith(
          address,
          expect.any(String),
        );
        const link = new URL(sendSignup.mock.calls[0][1]);
        return [
          link.pathname.split("/").at(-1)!,
          new URLSearchParams(link.hash.slice(1)).get("token")!,
        ] as const;
      }
      const originalLink = await requestSignup(previousEmail);
      const path = (id: string, organizationId = org) =>
        `/api/v1/organizations/${organizationId}/registrations/${id}/contact-email`;
      const write = (
        id: string,
        who: string,
        body: object,
        organizationId = org,
      ) =>
        request(scopedApp)
          .patch(path(id, organizationId))
          .set(auth(who))
          .send(body);
      const body = {
        email: newEmail,
        updatedAt: assigned.updatedAt.toISOString(),
      };
      await write(initial.id, "secretary", body).expect(403);
      await write(initial.id, "other", body, otherOrg).expect(404);
      const unassigned = await candidate("IMPORT");
      await write(unassigned.id, "department", body).expect(404);
      await write(initial.id, "department", {
        ...body,
        name: "Fora do escopo",
      }).expect(422);
      await request(scopedApp)
        .patch(endpoint(initial.id))
        .set(auth("department"))
        .send({
          updatedAt: body.updatedAt,
          overrides: { name: "Fora do escopo" },
          reason,
        })
        .expect(403);

      const edited = await write(initial.id, "department", body).expect(200);
      expect(edited.body).toEqual({
        id: initial.id,
        updatedAt: expect.any(String),
        contactEmail: newEmail,
      });
      await write(initial.id, "department", body).expect(409);
      await expect(accounts.read(...originalLink)).rejects.toMatchObject({
        status: 410,
      });
      const departmentLink = await requestSignup(newEmail);
      await expect(accounts.read(...departmentLink)).resolves.toMatchObject({
        email: newEmail,
      });

      const later = await request(scopedApp)
        .patch(endpoint(initial.id))
        .set(auth("emailGeneral"))
        .send({
          updatedAt: edited.body.updatedAt,
          overrides: { email: laterEmail },
          reason,
        })
        .expect(200);
      expect(later.body.snapshot).toMatchObject({
        contactEmail: laterEmail,
        email: previousEmail,
      });
      expect(later.body.accountId).toBeNull();
      const entries = await audit(initial.id);
      expect(entries).toHaveLength(2);
      expect(entries[0].actorId).toBe(users.department.id);
      expect(entries[1].actorId).toBe(users.emailGeneral.id);
      expect(entries[0].details).toMatchObject({
        changes: { email: { before: previousEmail, after: newEmail } },
      });
      expect(entries[1].details).toMatchObject({
        changes: { email: { before: newEmail, after: laterEmail } },
      });
      await expect(accounts.read(...departmentLink)).rejects.toMatchObject({
        status: 410,
      });
      sendSignup.mockClear();
      await accounts.requestPublicSignup(previousEmail, sendSignup);
      await accounts.requestPublicSignup(newEmail, sendSignup);
      expect(sendSignup).not.toHaveBeenCalled();

      const [invitationId, token] = await requestSignup(laterEmail);
      const password = "senha fictícia de teste!";
      await expect(
        accounts.signup(invitationId, "", password),
      ).rejects.toMatchObject({ status: 401 });
      expect(createAccount).not.toHaveBeenCalled();
      await expect(
        accounts.signup(invitationId, token, password),
      ).resolves.toEqual({
        email: laterEmail,
        linked: true,
      });
      expect(createAccount).toHaveBeenCalledExactlyOnceWith(
        laterEmail,
        password,
      );
      const linked = await registration(initial.id);
      expect(linked.accountId).toBe(accountId);

      const linkedContact = `vinculada-${randomUUID()}@corrections.test`;
      await write(initial.id, "department", {
        email: linkedContact,
        updatedAt: linked.updatedAt.toISOString(),
      }).expect(200);
      expect((await registration(initial.id)).accountId).toBe(accountId);
      expect(
        await db.account.findUnique({ where: { id: accountId } }),
      ).toMatchObject({ email: laterEmail });
      sendSignup.mockClear();
      await accounts.requestPublicSignup(linkedContact, sendSignup);
      expect(sendSignup).not.toHaveBeenCalled();
    });

    it.each(["PUBLIC_FORM", "IMPORT"] as const)(
      "corrige %s com valores reais na auditoria e mantém decisão e origem",
      async (origin) => {
        const initial = await candidate(origin);
        const original = initial.importData as Record<string, unknown> | null;
        const response = await correct(initial.id, {
          name: "  Nome conferido fictício  ",
          phone: "(44) 98888-7777",
          cpf: "111.444.777-35",
          "question:cidade": "Cidade conferida - PR",
        });
        expect(response.status).toBe(200);
        expect(response.body.corrections).toHaveLength(1);
        expect(response.body.corrections[0]).toMatchObject({
          actor: {
            id: users.organizer.id,
            name: "Perfil original fictício",
            email: users.organizer.email,
          },
          reason,
          changes: expect.arrayContaining([
            {
              field: "name",
              label: "Nome completo",
              before: "Pessoa fictícia para correção",
              after: "Nome conferido fictício",
            },
          ]),
        });
        expect(
          new Date(response.body.corrections[0].createdAt).getTime(),
        ).not.toBeNaN();
        const saved = await registration(initial.id);
        expect(saved.snapshot).toMatchObject({
          name: "Nome conferido fictício",
          phone: "44988887777",
          cpf: "11144477735",
          answers: { cidade: "Cidade conferida - PR" },
        });
        expect(saved.person).toMatchObject({
          name: "Nome conferido fictício",
          phone: "44988887777",
          cpf: "11144477735",
        });
        expect(saved).toMatchObject({
          origin,
          status: initial.status,
          teamId: initial.teamId,
          accountId: initial.accountId,
          draftId: initial.draftId,
        });
        expect(saved.updatedAt.getTime()).toBeGreaterThan(
          initial.updatedAt.getTime(),
        );
        if (origin === "IMPORT") {
          expect(saved.importData).toMatchObject({
            source: original!.source,
            original: original!.original,
            baseline: original!.baseline,
          });
          expect(
            (saved.snapshot as { answers: { equipes_preferencia: string[] } })
              .answers.equipes_preferencia,
          ).toEqual(departmentNames);
        }
        const logs = await audit(initial.id);
        expect(logs).toHaveLength(1);
        expect(logs[0]).toMatchObject({
          actorId: users.organizer.id,
          organizationId: org,
        });
        expect(logs[0].details).toMatchObject({
          reason,
          actorId: users.organizer.id,
          changes: {
            name: {
              before: "Pessoa fictícia para correção",
              after: "Nome conferido fictício",
            },
            phone: { before: "44999999999", after: "44988887777" },
            cpf: { before: "52998224725", after: "11144477735" },
          },
          before: { snapshot: initial.snapshot, personId: initial.personId },
          after: { snapshot: saved.snapshot, personId: saved.personId },
        });
        const history = await db.statusHistory.findMany({
          where: { registrationId: initial.id },
        });
        expect(history).toHaveLength(1);
        expect(history[0]).toMatchObject({
          actorId: users.organizer.id,
          fromStatus: initial.status,
          toStatus: initial.status,
        });
        expect(history[0].reason).toContain(reason);
        expect(history[0].reason).toMatch(/nome/i);
        expect(history[0].reason).not.toContain("44988887777");
        expect(send).not.toHaveBeenCalled();
        expect(
          await db.decisionNotice.count({
            where: { registrationId: initial.id },
          }),
        ).toBe(0);
      },
    );

    it("salva email apenas como contato e preserva conta, prova, rascunho, saúde e aceites", async () => {
      const initial = await candidate();
      const before = await Promise.all([
        db.account.findUniqueOrThrow({ where: { id: users.organizer.id } }),
        db.draft.findUniqueOrThrow({ where: { id: initial.draftId! } }),
        db.consent.findUniqueOrThrow({ where: { registrationId: initial.id } }),
        db.healthSubmission.findUniqueOrThrow({
          where: { registrationId: initial.id },
        }),
      ]);
      expect(
        (await correct(initial.id, { email: "  Contato@Corrections.test  " }))
          .status,
      ).toBe(200);
      const saved = await registration(initial.id);
      expect(saved.snapshot).toMatchObject({
        email: "original@corrections.test",
        contactEmail: "contato@corrections.test",
        emailProof: (initial.snapshot as Record<string, unknown>).emailProof,
      });
      expect(saved.person.email).toBe(initial.person.email);
      expect(saved.accountId).toBe(initial.accountId);
      expect(
        await Promise.all([
          db.account.findUniqueOrThrow({ where: { id: users.organizer.id } }),
          db.draft.findUniqueOrThrow({ where: { id: initial.draftId! } }),
          db.consent.findUniqueOrThrow({
            where: { registrationId: initial.id },
          }),
          db.healthSubmission.findUniqueOrThrow({
            where: { registrationId: initial.id },
          }),
        ]),
      ).toEqual(before);
      expect((await correct(initial.id, { email: null })).status).toBe(200);
      expect((await registration(initial.id)).snapshot).toMatchObject({
        contactEmail: "",
        email: "original@corrections.test",
      });
    });

    it("corrige os demais contatos e respostas visíveis sem alterar saúde ou aceites", async () => {
      const initial = await candidate();
      const overrides = {
        birthDate: "1999-02-03",
        address: "Endereço fictício conferido, 456",
        shirt: "G4",
        availability: "Noite e fim de semana",
        emergencyName: "Contato de emergência conferido",
        emergencyPhone: "(44) 98888-1111",
        emergencyAlternativePhone: "(44) 3333-2222",
        emergencyRelationship: "Pai",
        guardianName: "Responsável conferido",
        guardianPhone: "(44) 98888-2222",
        guardianEmail: "Responsavel-Conferido@corrections.test",
        guardianRelationship: "Pai",
        "question:numero_opcional": 0,
        "question:data_opcional": "2026-02-03",
        "question:sexo": "Masculino",
      };
      expect((await correct(initial.id, overrides)).status).toBe(200);
      const saved = await registration(initial.id);
      expect(saved.snapshot).toMatchObject({
        birthDate: overrides.birthDate,
        address: overrides.address,
        shirt: "G4",
        availability: overrides.availability,
        emergencyName: overrides.emergencyName,
        emergencyPhone: "44988881111",
        emergencyAlternativePhone: "4433332222",
        emergencyRelationship: "Pai",
        guardianName: overrides.guardianName,
        guardianPhone: "44988882222",
        guardianEmail: "responsavel-conferido@corrections.test",
        guardianRelationship: "Pai",
        termsAccepted: true,
        imageAuthorized: false,
        answers: {
          numero_opcional: 0,
          data_opcional: "2026-02-03",
          sexo: "Masculino",
          aceite_regras: true,
        },
      });
      expect(saved.person.birthDate.toISOString().slice(0, 10)).toBe(
        "1999-02-03",
      );
      expect(
        await db.healthSubmission.findUniqueOrThrow({
          where: { registrationId: initial.id },
        }),
      ).toMatchObject({ data: { hasAllergies: false } });
      expect(
        await db.consent.findUniqueOrThrow({
          where: { registrationId: initial.id },
        }),
      ).toMatchObject({
        accepted: true,
        imageAuthorized: false,
        guardianAuthorized: false,
      });
    });

    it("distingue false de ausência e permite limpar resposta opcional importada", async () => {
      const initial = await candidate("IMPORT");
      expect(
        (await correct(initial.id, { "question:boolean_opcional": false }))
          .status,
      ).toBe(200);
      expect((await registration(initial.id)).snapshot).toMatchObject({
        answers: { boolean_opcional: false },
      });
      expect(
        (
          await correct(initial.id, {
            "question:boolean_opcional": null,
            address: null,
            guardianEmail: null,
          })
        ).status,
      ).toBe(200);
      const saved = await registration(initial.id);
      const snapshot = saved.snapshot as Record<string, any>;
      expect(snapshot.answers.boolean_opcional ?? null).toBeNull();
      expect(snapshot.address ?? "").toBe("");
      expect(snapshot.guardianEmail ?? "").toBe("");
      const logs = await audit(initial.id);
      expect(logs[1].details).toMatchObject({
        changes: {
          "question:boolean_opcional": { before: false, after: null },
        },
      });
    });

    it("valida somente os campos alterados de fichas legadas incompletas", async () => {
      const initial = await candidate("PUBLIC_FORM", {
        snapshot: {
          shirt: "",
          availability: "",
          answers: { cidade: "", experiencia_evento: null },
        },
      });
      expect(
        (await correct(initial.id, { emergencyPhone: "(44) 98888-1111" }))
          .status,
      ).toBe(200);
      expect((await registration(initial.id)).snapshot).toMatchObject({
        shirt: "",
        availability: "",
        emergencyPhone: "44988881111",
        answers: { cidade: "", experiencia_evento: null },
      });
    });

    it.each([
      ["name", ""],
      ["birthDate", null],
      ["phone", "123"],
      ["cpf", "11111111111"],
      ["birthDate", "2026-02-31"],
      ["email", "inválido"],
      ["shirt", "G5"],
      ["emergencyPhone", "123"],
      ["guardianPhone", "abc"],
      ["guardianEmail", "inválido"],
      ["question:numero_opcional", "dois"],
      ["question:experiencia_evento", "false"],
      ["question:data_opcional", "2026-02-31"],
      ["question:sexo", "Opção inexistente"],
      ["question:equipes_preferencia", ["Equipe inexistente"]],
      ["question:desconhecida", "qualquer"],
      ["question:texto_oculto", "alteração"],
      ["question:aceite_formacao", true],
      ["question:aceite_regras", false],
      ["question:aceite_orientacoes", true],
      ["health:hasAllergies", true],
      ["termsAccepted", false],
      ["imageAuthorized", true],
      ["guardianAuthorization", true],
      ["photoAssetId", randomUUID()],
      ["status", "CONFIRMED"],
      ["teamId", randomUUID()],
      ["accountId", randomUUID()],
    ])(
      "rejeita correção inválida em %s sem efeito parcial",
      async (target, value) => {
        const initial = await candidate();
        const response = await correct(initial.id, {
          name: "Nome que deve reverter",
          [String(target)]: value,
        });
        expect(response.status).toBe(422);
        expect(response.body.error.code).toBe("CORRECTION_VALIDATION");
        expect(response.body.error.fields.fieldErrors).toHaveProperty(
          String(target),
        );
        expect(await registration(initial.id)).toEqual(initial);
        expect(await audit(initial.id)).toHaveLength(0);
        expect(
          await db.statusHistory.count({
            where: { registrationId: initial.id },
          }),
        ).toBe(0);
      },
    );

    it("também exige identidade e valores válidos em importadas incompletas", async () => {
      const initial = await candidate("IMPORT");
      for (const overrides of [
        { name: null },
        { birthDate: "" },
        { phone: null },
        { phone: "123" },
        { cpf: "11111111111" },
      ]) {
        expect((await correct(initial.id, overrides)).status).toBe(422);
        expect(await registration(initial.id)).toEqual(initial);
      }
      expect(await audit(initial.id)).toHaveLength(0);
    });

    it.each([
      "shirt",
      "availability",
      "emergencyName",
      "question:cidade",
      "question:experiencia_evento",
      "question:equipes_preferencia",
    ])(
      "impede apagar obrigatório nativo %s e aceita pendência importada",
      async (target) => {
        const native = await candidate();
        expect((await correct(native.id, { [target]: null })).status).toBe(422);
        expect(await registration(native.id)).toEqual(native);
        const imported = await candidate("IMPORT");
        expect((await correct(imported.id, { [target]: null })).status).toBe(
          200,
        );
        const saved = await registration(imported.id);
        const pendingLabel: Record<string, string> = {
          shirt: "tamanho da camiseta",
          availability: "Disponibilidade",
          emergencyName: "Nome do contato de emergência",
          "question:cidade": "Cidade onde mora",
          "question:experiencia_evento": "Já participou ou serviu",
          "question:equipes_preferencia": "Em quais departamentos",
        };
        expect(
          (saved.importData as { pending: string[] }).pending.join(" "),
        ).toContain(pendingLabel[target]);
        expect(saved.status).toBe(imported.status);
      },
    );

    it("respeita três preferências nativas e preserva quatro preferências importadas", async () => {
      const native = await candidate();
      expect(
        (
          await correct(native.id, {
            "question:equipes_preferencia": departmentNames,
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await correct(native.id, {
            "question:equipes_preferencia": departmentNames.slice(0, 3),
          })
        ).status,
      ).toBe(200);
      const imported = await candidate("IMPORT");
      const importedPreferences = [...departmentNames].reverse();
      expect(
        (
          await correct(imported.id, {
            "question:equipes_preferencia": importedPreferences,
          })
        ).status,
      ).toBe(200);
      expect(
        (await correct(imported.id, { phone: "44988881111" })).status,
      ).toBe(200);
      expect((await registration(imported.id)).snapshot).toMatchObject({
        answers: { equipes_preferencia: importedPreferences },
      });
    });

    it("recusa revisão desatualizada e reverte todas as alterações", async () => {
      const initial = await candidate();
      expect((await correct(initial.id, { phone: "44988881111" })).status).toBe(
        200,
      );
      const winner = await registration(initial.id);
      const response = await correct(
        initial.id,
        { name: "Alteração perdedora", cpf: "11144477735" },
        { updatedAt: initial.updatedAt.toISOString() },
      );
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("REGISTRATION_REVISION_CONFLICT");
      expect(await registration(initial.id)).toEqual(winner);
      expect(await audit(initial.id)).toHaveLength(1);
      expect(
        await db.statusHistory.count({ where: { registrationId: initial.id } }),
      ).toBe(1);
    });

    it("isola uma pessoa compartilhada e preserva a outra inscrição e o perfil", async () => {
      const initial = await candidate();
      const sibling = await candidate("PUBLIC_FORM", {
        personId: initial.personId,
      });
      const account = await db.account.findUniqueOrThrow({
        where: { id: users.organizer.id },
      });
      const drafts = await db.draft.findMany({
        where: { id: { in: [initial.draftId!, sibling.draftId!] } },
        orderBy: { id: "asc" },
      });
      expect(
        (
          await correct(initial.id, {
            name: "Identidade conferida",
            phone: "44988881111",
            cpf: "11144477735",
          })
        ).status,
      ).toBe(200);
      const saved = await registration(initial.id);
      expect(saved.personId).not.toBe(initial.personId);
      expect(saved.person).toMatchObject({
        name: "Identidade conferida",
        phone: "44988881111",
        cpf: "11144477735",
        email: initial.person.email,
      });
      expect(await registration(sibling.id)).toEqual(sibling);
      expect(
        await db.person.findUniqueOrThrow({ where: { id: initial.personId } }),
      ).toEqual(initial.person);
      expect(
        await db.account.findUniqueOrThrow({
          where: { id: users.organizer.id },
        }),
      ).toEqual(account);
      expect(
        await db.draft.findMany({
          where: { id: { in: [initial.draftId!, sibling.draftId!] } },
          orderBy: { id: "asc" },
        }),
      ).toEqual(drafts);
    });

    it.each([false, true])(
      "protege identificação com documento do responsável assinado=%s",
      async (signed) => {
        const initial = await candidate("PUBLIC_FORM", {
          snapshot: { birthDate: "2011-01-01" },
        });
        const document = await db.guardianAuthorization.create({
          data: {
            registrationId: initial.id,
            tokenHash: randomUUID(),
            expiresAt: new Date("2090-01-01"),
            termsText: "Documento fictício para preservar",
            snapshot: { name: "Identificação original fictícia" },
            ...(signed
              ? {
                  signedAt: new Date(),
                  signedData: { name: "Responsável fictício" },
                  signature: [
                    [
                      { x: 0, y: 0 },
                      { x: 100, y: 100 },
                    ],
                  ],
                  receiptHash: "f".repeat(64),
                }
              : {}),
          },
        });
        for (const overrides of [
          { name: "Identidade diferente" },
          { birthDate: "2010-01-01" },
          { cpf: "11144477735" },
        ]) {
          const response = await correct(initial.id, overrides);
          expect(response.status).toBe(409);
          expect(response.body.error.code).toBe(
            "GUARDIAN_DOCUMENT_REVIEW_REQUIRED",
          );
        }
        expect(await registration(initial.id)).toEqual(initial);
        expect(
          (
            await correct(initial.id, {
              phone: "44988881111",
              guardianName: "Contato conferido",
              guardianPhone: "44988882222",
              guardianEmail: "contato-responsavel@corrections.test",
            })
          ).status,
        ).toBe(200);
        expect(
          await db.guardianAuthorization.findUniqueOrThrow({
            where: { registrationId: initial.id },
          }),
        ).toEqual(document);
      },
    );

    it("bloqueia transformar nativo confirmado em menor e mantém importado confirmado com pendências", async () => {
      const native = await candidate("PUBLIC_FORM", { status: "CONFIRMED" });
      expect(
        (await correct(native.id, { birthDate: "2011-01-01" })).status,
      ).toBe(409);
      expect(await registration(native.id)).toEqual(native);
      const imported = await candidate("IMPORT", { status: "CONFIRMED" });
      expect(
        (await correct(imported.id, { birthDate: "2011-01-01" })).status,
      ).toBe(200);
      const saved = await registration(imported.id);
      expect(saved.status).toBe("CONFIRMED");
      expect(saved.person.birthDate.toISOString().slice(0, 10)).toBe(
        "2011-01-01",
      );
      const detail = await request(app)
        .get(`/api/v1/organizations/${org}/registrations/${imported.id}`)
        .set(auth())
        .expect(200);
      expect(detail.body.pendingInformation.join(" ")).toMatch(/responsável/i);
      expect(
        await db.guardianAuthorization.count({
          where: { registrationId: imported.id },
        }),
      ).toBe(0);
    });

    it("limita correções ao organizador da organização e exige motivo e versão", async () => {
      const initial = await candidate();
      expect(
        (
          await correct(
            initial.id,
            { phone: "44988881111" },
            { who: "secretary" },
          )
        ).status,
      ).toBe(403);
      expect(
        (await correct(initial.id, { phone: "44988881111" }, { who: "other" }))
          .status,
      ).toBe(403);
      expect(
        (
          await correct(
            initial.id,
            { phone: "44988881111" },
            { who: "other", org: otherOrg },
          )
        ).status,
      ).toBe(404);
      await request(app)
        .patch(endpoint(initial.id))
        .send({
          updatedAt: initial.updatedAt.toISOString(),
          overrides: { phone: "44988881111" },
          reason,
        })
        .expect(401);
      for (const body of [
        {
          updatedAt: initial.updatedAt.toISOString(),
          overrides: { phone: "44988881111" },
          reason: "ab",
        },
        { overrides: { phone: "44988881111" }, reason },
        { updatedAt: initial.updatedAt.toISOString(), overrides: {}, reason },
      ])
        await request(app)
          .patch(endpoint(initial.id))
          .set(auth())
          .send(body)
          .expect(422);
      expect(await registration(initial.id)).toEqual(initial);
      expect(await audit(initial.id)).toHaveLength(0);
    });

    it("apresenta histórico antes/depois, autor e data sem evidências completas nem registros de outra organização", async () => {
      const initial = await candidate();
      const response = await correct(initial.id, {
        "question:boolean_opcional": false,
        "question:numero_opcional": 0,
      });
      expect(response.status).toBe(200);
      const dto = response.body.corrections[0];
      expect(Object.keys(dto).sort()).toEqual([
        "actor",
        "actorId",
        "actorKind",
        "changes",
        "createdAt",
        "id",
        "key",
        "kind",
        "reason",
        "source",
        "types",
      ]);
      expect(dto.kind).toBe("DATA_CORRECTION");
      expect(dto).not.toHaveProperty("receiptName");
      expect(dto.changes).toEqual(
        expect.arrayContaining([
          {
            field: "question:boolean_opcional",
            label: "Pergunta opcional",
            before: true,
            after: false,
          },
          {
            field: "question:numero_opcional",
            label: "Número opcional",
            before: 2,
            after: 0,
          },
        ]),
      );
      await db.auditLog.createMany({
        data: [
          {
            organizationId: org,
            actorId: users.organizer.id,
            entityId: initial.id,
            action: "HEALTH_VIEWED",
            details: {
              reason: "Motivo privado fora das correções",
              changes: {
                name: { before: "Segredo de outra ação", after: "Outro dado" },
              },
            },
          },
          {
            organizationId: otherOrg,
            actorId: users.other.id,
            entityId: initial.id,
            action: "REGISTRATION_DATA_CORRECTED",
            details: {
              reason: "Motivo privado de outra organização",
              changes: {
                name: {
                  before: "Segredo da outra organização",
                  after: "Outro dado",
                },
              },
            },
          },
          {
            organizationId: org,
            actorId: users.organizer.id,
            entityId: initial.id,
            action: "REGISTRATION_DATA_CORRECTED",
            details: {
              reason: "Registro com campos protegidos",
              before: {
                snapshot: {
                  token: "credencial-privada",
                  health: { private: "dado-saude-privado" },
                },
              },
              changes: {
                photoAssetId: { before: "credencial-privada", after: null },
                "question:aceite_orientacoes": { before: false, after: true },
                "question:texto_oculto": {
                  before: "oculto-privado",
                  after: "Outro dado",
                },
                name: {
                  before: { nested: "objeto-privado" },
                  after: "Outro dado",
                },
              },
            },
          },
        ],
      });
      for (const who of ["organizer", "secretary"]) {
        const detail = await request(app)
          .get(`/api/v1/organizations/${org}/registrations/${initial.id}`)
          .set(auth(who))
          .expect(200);
        expect(detail.body.corrections).toEqual(response.body.corrections);
        expect(JSON.stringify(detail.body.corrections)).not.toMatch(
          /credencial-privada|dado-saude-privado|objeto-privado|oculto-privado|Segredo|Motivo privado/,
        );
        expect(JSON.stringify(detail.body.corrections)).not.toContain(
          "original@corrections.test",
        );
      }
      await request(app)
        .get(`/api/v1/organizations/${org}/registrations/${initial.id}`)
        .set(auth("other"))
        .expect(403);
      await request(app)
        .get(`/api/v1/organizations/${otherOrg}/registrations/${initial.id}`)
        .set(auth("other"))
        .expect(404);
    });
    it("mantém bloqueados snapshot e pessoa da inscrição em gravações diretas", async () => {
      for (const origin of ["PUBLIC_FORM", "IMPORT"] as const) {
        const initial = await candidate(origin);
        const other = await candidate(origin);
        await expect(
          db.registration.update({
            where: { id: initial.id },
            data: { snapshot: { name: "Sem auditoria" } },
          }),
        ).rejects.toThrow();
        await expect(
          db.registration.update({
            where: { id: initial.id },
            data: { personId: other.personId },
          }),
        ).rejects.toThrow();
        await expect(
          db.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT set_config('fac.registration_correction', 'on', true)`;
            await tx.registration.update({
              where: { id: initial.id },
              data: { snapshot: { name: "Flag sem auditoria" } },
            });
          }),
        ).rejects.toThrow();
        expect(await registration(initial.id)).toEqual(initial);
      }
      expect(send).not.toHaveBeenCalled();
    });
  },
);
