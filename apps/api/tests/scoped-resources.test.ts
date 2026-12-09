import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
  registrationWhere,
  type OrganizationAuthorization,
} from "../src/core/access-policy.js";
import { RegistrationsRepository } from "../src/modules/registrations/registrations.repository.js";
import { RegistrationsService } from "../src/modules/registrations/registrations.service.js";
import {
  campaignInRegistrationScope,
  scopedRegistrationView,
} from "../src/modules/registrations/scoped-registration-access.js";
import { MediaRepository } from "../src/modules/media/media.repository.js";
import { MediaService } from "../src/modules/media/media.service.js";

function branch(): OrganizationAuthorization {
  const eventId = randomUUID(),
    departmentId = randomUUID();
  return {
    actorId: randomUUID(),
    organizationId: randomUUID(),
    options: { enabled: true },
    membership: null,
    platformAdmin: false,
    organizer: false,
    generalEventIds: [],
    departmentIds: [departmentId],
    departmentScopes: [{ id: departmentId, eventId }],
    camperTeamIds: [],
    camperTeamScopes: [],
    healthEventIds: [],
    grantEventIds: [eventId],
    visibleEventIds: [eventId],
    fullRegistrationEventIds: [],
  };
}

describe("Recursos com autorização por ramo", () => {
  it("usa o mesmo escopo antes da ordenação/paginação SQL, na contagem e na leitura das fichas", async () => {
    const auth = branch(),
      registrationId = randomUUID();
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: registrationId }])
        .mockResolvedValueOnce([{ total: 1n }]),
      registration: {
        findMany: vi.fn().mockResolvedValue([{ id: registrationId }]),
      },
    };
    const db = {
      $transaction: vi.fn(async (work) => work(tx)),
    } as unknown as PrismaClient;
    await new RegistrationsRepository(db).reviewList(
      auth.organizationId,
      { sort: "NAME_ASC" },
      false,
      20,
      20,
      auth,
    );
    const first = tx.$queryRaw.mock.calls[0][0];
    const count = tx.$queryRaw.mock.calls[1][0];
    expect(first.sql.indexOf("r.equipe_id")).toBeLessThan(
      first.sql.indexOf("ORDER BY"),
    );
    expect(first.values).toContain(auth.departmentIds[0]);
    expect(count.values).toContain(auth.departmentIds[0]);
    expect(tx.registration.findMany.mock.calls[0][0].where.AND).toEqual(
      registrationWhere(auth),
    );
  });

  it("consulta detalhes por organização e ramo, inclusive a própria inscrição", async () => {
    const auth = branch(),
      findFirst = vi.fn().mockResolvedValue(null);
    const db = { registration: { findFirst } } as unknown as PrismaClient;
    await new RegistrationsRepository(db).find(
      auth.organizationId,
      randomUUID(),
      auth,
    );
    expect(findFirst.mock.calls[0][0].where.AND).toEqual(
      registrationWhere(auth),
    );
    expect(JSON.stringify(findFirst.mock.calls[0][0].where)).toContain(
      auth.actorId,
    );
  });

  it("não mistura campanhas de vínculos em eventos diferentes e conserva a própria ficha de servo do anjo", () => {
    const auth = branch(),
      otherEvent = randomUUID();
    auth.camperTeamScopes = [{ id: randomUUID(), eventId: otherEvent }];
    expect(
      campaignInRegistrationScope(auth, auth.grantEventIds[0], "CAMPER"),
    ).toBe(false);
    expect(campaignInRegistrationScope(auth, otherEvent, "CAMPER")).toBe(true);
    auth.departmentIds = [];
    auth.departmentScopes = [];
    expect(
      campaignInRegistrationScope(auth, auth.grantEventIds[0], "VOLUNTEER"),
    ).toBe(true);
  });

  it("não envia originais importados, aceites ou evidências de auditoria ao coordenador de ramo", () => {
    const auth = branch();
    const ficha = {
      campaign: { eventId: auth.grantEventIds[0] },
      snapshot: { name: "Pessoa" },
      importData: { original: { sensitive: "private" } },
      consent: { accepted: true },
      history: [{ actorId: "private" }],
      corrections: { previous: "private" },
      pendingInformation: ["Adicionar foto"],
    };
    expect(scopedRegistrationView(auth, ficha)).toEqual({
      ...ficha,
      importData: null,
      consent: null,
      history: [],
      corrections: null,
    });
    expect(
      scopedRegistrationView(
        {
          ...auth,
          generalEventIds: auth.grantEventIds,
          fullRegistrationEventIds: auth.grantEventIds,
        },
        ficha,
      ),
    ).toBe(ficha);
    expect(scopedRegistrationView(undefined, ficha)).toBe(ficha);
  });

  it("nega a foto fora do ramo antes de buscar o arquivo ou emitir URL assinada", async () => {
    const auth = branch();
    const findFirst = vi.fn().mockResolvedValue(null),
      asset = vi.fn(),
      signedUrl = vi.fn();
    const db = {
      registration: { findFirst },
      mediaAsset: { findFirst: asset },
    } as unknown as PrismaClient;
    const service = new MediaService(new MediaRepository(db), {
      upload: vi.fn(),
      remove: vi.fn(),
      signedUrl,
    });
    await expect(
      service.registrationPhoto(
        randomUUID(),
        { organizationId: auth.organizationId },
        auth,
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(findFirst.mock.calls[0][0].where.AND).toEqual(
      registrationWhere(auth),
    );
    expect(asset).not.toHaveBeenCalled();
    expect(signedUrl).not.toHaveBeenCalled();
  });

  it("não carrega respostas de saúde antes da autorização específica", async () => {
    const auth = branch(),
      healthRead = vi.fn(),
      audit = vi.fn();
    const registrationRead = vi
      .fn()
      .mockResolvedValue({ campaign: { eventId: auth.grantEventIds[0] } });
    const db = {
      registration: { findFirst: registrationRead },
      healthSubmission: { findUnique: healthRead },
      auditLog: { create: audit },
    } as unknown as PrismaClient;
    await expect(
      new RegistrationsService(new RegistrationsRepository(db)).health(
        auth.organizationId,
        randomUUID(),
        undefined,
        auth.actorId,
        auth,
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(registrationRead.mock.calls[0][0].select).toEqual({
      campaign: { select: { eventId: true } },
    });
    expect(healthRead).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});
