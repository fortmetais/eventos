import { describe, expect, it, vi } from "vitest";
import type { AccessDatabase } from "../src/core/access-policy.js";
import { assertNoAccessResourceReferences } from "../src/modules/access-management/access-resource-integrity.js";

function harness({
  grants = true,
  settings = true,
  grantCount = 0,
  settingsCount = 0,
} = {}) {
  const db = {
    $queryRaw: vi.fn().mockResolvedValue([{ grants, settings }]),
    eventAccessGrant: { count: vi.fn().mockResolvedValue(grantCount) },
    eventAccessSettings: { count: vi.fn().mockResolvedValue(settingsCount) },
  };
  return { db: db as unknown as AccessDatabase, mocks: db };
}

describe("exclusão de recursos vinculados à gestão de acessos", () => {
  it("preserva instalações graduais sem as novas tabelas", async () => {
    const { db, mocks } = harness({ grants: false, settings: false });
    await assertNoAccessResourceReferences(
      db,
      "DEPARTMENT",
      "legacy-department",
    );
    await assertNoAccessResourceReferences(db, "CAMPER_TEAM", "legacy-team");
    expect(mocks.eventAccessGrant.count).not.toHaveBeenCalled();
    expect(mocks.eventAccessSettings.count).not.toHaveBeenCalled();
  });

  it("um departamento configurado como ANJOS recebe conflito específico, mesmo vazio", async () => {
    const { db, mocks } = harness({ settingsCount: 1 });
    await expect(
      assertNoAccessResourceReferences(db, "DEPARTMENT", "angels"),
    ).rejects.toMatchObject({ status: 409, code: "DEPARTMENT_ACCESS_IN_USE" });
    expect(mocks.eventAccessSettings.count).toHaveBeenCalledWith({
      where: { angelsDepartmentId: "angels" },
    });
  });

  it.each(["DEPARTMENT", "CAMPER_TEAM"] as const)(
    "%s preserva concessões de qualquer situação, inclusive revogadas",
    async (kind) => {
      const { db, mocks } = harness({ grantCount: 1 });
      await expect(
        assertNoAccessResourceReferences(db, kind, "historical-resource"),
      ).rejects.toMatchObject({
        status: 409,
        code:
          kind === "DEPARTMENT"
            ? "DEPARTMENT_ACCESS_IN_USE"
            : "CAMPER_TEAM_ACCESS_IN_USE",
      });
      expect(mocks.eventAccessGrant.count).toHaveBeenCalledWith({
        where:
          kind === "DEPARTMENT"
            ? { departmentId: "historical-resource" }
            : { camperTeamId: "historical-resource" },
      });
      if (kind === "CAMPER_TEAM")
        expect(mocks.eventAccessSettings.count).not.toHaveBeenCalled();
    },
  );

  it("suporta a criação gradual de somente uma das novas tabelas", async () => {
    const { db, mocks } = harness({ grants: false, settingsCount: 1 });
    await expect(
      assertNoAccessResourceReferences(db, "DEPARTMENT", "angels"),
    ).rejects.toMatchObject({ status: 409 });
    expect(mocks.eventAccessGrant.count).not.toHaveBeenCalled();
  });

  it.each(["DEPARTMENT", "CAMPER_TEAM"] as const)(
    "%s sem referências continua podendo ser excluído",
    async (kind) => {
      const { db } = harness();
      await expect(
        assertNoAccessResourceReferences(db, kind, "unused-resource"),
      ).resolves.toBeUndefined();
    },
  );
});
