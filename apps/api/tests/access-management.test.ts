import { describe, expect, it, vi } from "vitest";
import {
  grantIneligibilityReason,
  effectiveGrant,
  type GrantEligibilityRecord,
} from "../src/modules/access-management/access-grant-eligibility.js";
import {
  createGrantSchema,
  updateGrantSchema,
  platformAccessSchema,
} from "../src/modules/access-management/access-management.validation.js";
import { AccessManagementService } from "../src/modules/access-management/access-management.service.js";
import type { PrismaClient } from "@prisma/client";

const guid = "10000000-0000-4000-8000-000000000001";
function grant(
  changes: Partial<GrantEligibilityRecord> = {},
): GrantEligibilityRecord {
  return {
    organizationId: "org",
    eventId: "event",
    accountId: "account",
    role: "TEAM_COORDINATOR",
    status: "ACTIVE",
    sourceRegistrationId: "source",
    departmentId: null,
    camperTeamId: "blue",
    event: {
      organizationId: "org",
      accessSettings: { angelsDepartmentId: "angels" },
    },
    sourceRegistration: {
      accountId: "account",
      teamId: "angels",
      status: "RECEIVED",
      campaign: { eventId: "event", kind: "VOLUNTEER" },
    },
    camperTeam: {
      campaignId: "campers",
      campaign: { eventId: "event", kind: "CAMPER" },
    },
    ...changes,
  };
}
describe("elegibilidade dos vínculos de coordenação", () => {
  it.each(["RECEIVED", "REVIEW", "WAITLIST", "APPROVED", "CONFIRMED"])(
    "permite fonte ativa e indicada em %s sem reservar vaga",
    (status) => {
      const value = grant();
      value.sourceRegistration!.status = status;
      expect(effectiveGrant(value)).toBe(true);
    },
  );
  it.each(["PENDING_ACCOUNT", "SUSPENDED", "REVOKED"])(
    "%s não concede acesso",
    (status) => expect(effectiveGrant(grant({ status }))).toBe(false),
  );
  it.each(["REJECTED", "CANCELLED"])("nega inscrição %s", (status) => {
    const value = grant();
    value.sourceRegistration!.status = status;
    expect(effectiveGrant(value)).toBe(false);
  });
  it("não confunde ANJOS GUARDIÕES, equipe de outro evento ou outro público com ANJOS", () => {
    const otherDepartment = grant();
    otherDepartment.sourceRegistration!.teamId = "guardian-angels";
    expect(effectiveGrant(otherDepartment)).toBe(false);
    expect(
      effectiveGrant(
        grant({
          camperTeam: { campaign: { eventId: "other", kind: "CAMPER" } },
        }),
      ),
    ).toBe(false);
    expect(
      effectiveGrant(
        grant({
          camperTeam: { campaign: { eventId: "event", kind: "VOLUNTEER" } },
        }),
      ),
    ).toBe(false);
  });
  it("nega conta, organização ou campanha incompatíveis", () => {
    expect(effectiveGrant(grant({ accountId: "another" }))).toBe(false);
    expect(effectiveGrant(grant({ organizationId: "another" }))).toBe(false);
    expect(effectiveGrant(grant({ campaignId: "another" }))).toBe(false);
    const value = grant();
    value.sourceRegistration!.campaign.eventId = "other";
    expect(effectiveGrant(value)).toBe(false);
  });
  it("departamento exige seu próprio servo; não basta o cargo na conta", () => {
    const value = grant({
      role: "DEPARTMENT_COORDINATOR",
      camperTeamId: null,
      departmentId: "angels",
      department: { eventId: "event" },
    });
    expect(effectiveGrant(value)).toBe(true);
    expect(effectiveGrant({ ...value, departmentId: "kitchen" })).toBe(false);
    expect(effectiveGrant({ ...value, sourceRegistration: null })).toBe(false);
  });
  it("coordenação geral não depende de alocação como servo, mas respeita evento/identidade da fonte", () => {
    expect(
      effectiveGrant(
        grant({
          role: "GENERAL_COORDINATOR",
          camperTeamId: null,
          sourceRegistration: null,
          sourceRegistrationId: null,
        }),
      ),
    ).toBe(true);
    expect(
      effectiveGrant(
        grant({
          role: "GENERAL_COORDINATOR",
          camperTeamId: null,
          sourceRegistration: null,
        }),
      ),
    ).toBe(false);
  });
  it("reserva elegível não se torna ativa por coincidência de conta", () => {
    const value = grant({ accountId: null, status: "PENDING_ACCOUNT" });
    expect(grantIneligibilityReason(value, false)).toBeNull();
    expect(effectiveGrant(value)).toBe(false);
  });
});
describe("contratos de concessão", () => {
  it("rejeita elevação para papel organizacional ou campo administrativo", () => {
    expect(
      createGrantSchema.safeParse({ role: "ORGANIZER", accountId: guid })
        .success,
    ).toBe(false);
    expect(
      createGrantSchema.safeParse({
        role: "GENERAL_COORDINATOR",
        accountId: guid,
        platformAdmin: true,
      }).success,
    ).toBe(false);
    expect(
      updateGrantSchema.safeParse({ revision: 0, accountId: guid }).success,
    ).toBe(false);
  });
  it("exige confirmação e revisão no acesso global", () => {
    expect(
      platformAccessSchema.safeParse({ platformAdmin: true, revision: 0 })
        .success,
    ).toBe(false);
    expect(
      platformAccessSchema.safeParse({
        platformAdmin: true,
        revision: 0,
        confirmed: true,
      }).success,
    ).toBe(true);
  });
});
describe("proteção da administração global", () => {
  function harness({
    actorAdmin = true,
    otherAdmins = 0,
    revision = 0,
    verified = true,
  } = {}) {
    const target = {
      id: guid,
      email: "target@example.test",
      profile: {},
      platformAdmin: true,
      accessRevisionRecord: revision ? { revision } : null,
    };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ ready: true }]),
      account: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === "actor"
            ? { id: "actor", platformAdmin: actorAdmin }
            : target,
        ),
        count: vi.fn().mockResolvedValue(otherAdmins),
        update: vi.fn().mockResolvedValue({ id: guid, platformAdmin: false }),
      },
      accessAccountRevision: {
        upsert: vi
          .fn()
          .mockResolvedValue({ accountId: guid, revision: revision + 1 }),
      },
      accessAudit: { create: vi.fn().mockResolvedValue({}) },
    };
    const db = {
      ...tx,
      $transaction: vi.fn(async (fn: (value: typeof tx) => Promise<unknown>) =>
        fn(tx),
      ),
    };
    const verifyAccount = vi.fn().mockResolvedValue(verified);
    return {
      tx,
      verifyAccount,
      service: new AccessManagementService(db as unknown as PrismaClient, {
        enabled: true,
        verifyAccount,
      }),
    };
  }
  it("impede remover o último administrador mesmo com confirmação", async () => {
    const h = harness();
    await expect(
      h.service.platformAccess("actor", guid, {
        revision: 0,
        platformAdmin: false,
        confirmed: true,
      }),
    ).rejects.toMatchObject({ status: 409, code: "LAST_PLATFORM_ADMIN" });
    expect(h.tx.account.update).not.toHaveBeenCalled();
    expect(h.tx.accessAudit.create).not.toHaveBeenCalled();
  });
  it("revalida a autoridade e a revisão dentro da transação", async () => {
    const noAdmin = harness({ actorAdmin: false });
    await expect(
      noAdmin.service.platformAccess("actor", guid, {
        revision: 0,
        platformAdmin: false,
        confirmed: true,
      }),
    ).rejects.toMatchObject({ status: 403 });
    const stale = harness({ revision: 2 });
    await expect(
      stale.service.platformAccess("actor", guid, {
        revision: 1,
        platformAdmin: false,
        confirmed: true,
      }),
    ).rejects.toMatchObject({ status: 409, code: "ACCESS_REVISION_CONFLICT" });
    expect(stale.tx.account.update).not.toHaveBeenCalled();
  });
  it("registra antes/depois sem senhas, tokens ou respostas", async () => {
    const h = harness({ otherAdmins: 1 });
    expect(
      await h.service.platformAccess("actor", guid, {
        revision: 0,
        platformAdmin: false,
        confirmed: true,
      }),
    ).toEqual({ id: guid, platformAdmin: false, revision: 1 });
    expect(h.tx.accessAudit.create).toHaveBeenCalledWith({
      data: {
        actorId: "actor",
        targetAccountId: guid,
        action: "PLATFORM_ACCESS_UPDATED",
        before: { platformAdmin: true, revision: 0 },
        after: { platformAdmin: false, revision: 1 },
      },
    });
  });
  it("flag desligada não consulta tabelas novas ou concede acesso", async () => {
    const db = { eventAccessGrant: { findMany: vi.fn() } };
    const service = new AccessManagementService(db as unknown as PrismaClient, {
      enabled: false,
    });
    expect(await service.managementCapabilities("actor")).toMatchObject({
      available: false,
      canManage: false,
    });
    await expect(service.read("actor", {})).rejects.toMatchObject({
      code: "SCOPED_ACCESS_DISABLED",
    });
    expect(db.eventAccessGrant.findMany).not.toHaveBeenCalled();
  });
});
