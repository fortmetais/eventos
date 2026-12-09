import { describe, expect, it, vi } from "vitest";
import { RegistrationsService } from "../src/modules/registrations/registrations.service.js";
import type { RegistrationsRepository } from "../src/modules/registrations/registrations.repository.js";
import type { AccessManagementService } from "../src/modules/access-management/access-management.service.js";
import type { DepartmentCoordinationSummary } from "../src/modules/access-management/access-management.types.js";

const summary: DepartmentCoordinationSummary = {
  ready: true,
  canManage: true,
  checked: true,
  status: "PENDING_ACCOUNT",
  grantId: "grant",
  revision: 2,
  departmentId: "department",
};
function fixture() {
  const records = ["first", "second"].map((id) => ({
    id,
    origin: "PUBLIC_FORM",
    accountId: null,
    teamId: "department",
    status: "RECEIVED",
    snapshot: {},
    person: { birthDate: new Date("1990-01-01") },
    campaign: {
      kind: "VOLUNTEER",
      eventId: "event",
      event: {
        id: "event",
        organizationId: "org",
        startsAt: new Date("2027-02-05"),
      },
    },
    form: { config: {} },
    team: { id: "department", name: "SECRETARIA" },
  }));
  const list = vi.fn().mockResolvedValue([records, records.length]);
  const find = vi.fn().mockResolvedValue(records[0]);
  const db = { $queryRaw: vi.fn().mockResolvedValue([{ ready: false }]) };
  const repo = { db, list, find } as unknown as RegistrationsRepository;
  const summaries = vi.fn().mockResolvedValue(new Map([["first", summary]]));
  const access = {
    departmentCoordinationSummaries: summaries,
  } as unknown as AccessManagementService;
  return { records, list, find, db, summaries, access, repo };
}

describe("Coordenação anexada às inscrições", () => {
  it("carrega o resumo da página em lote sem alterar os registros de origem", async () => {
    const f = fixture();
    const service = new RegistrationsService(
      f.repo,
      false,
      undefined,
      undefined,
      f.access,
    );
    const page = await service.list("org", {}, 1, 20);
    expect(f.summaries).toHaveBeenCalledTimes(1);
    expect(f.summaries).toHaveBeenCalledWith("org", f.records, undefined);
    expect(page.items[0].departmentCoordination).toEqual(summary);
    expect(page.items[1]).not.toHaveProperty("departmentCoordination");
    expect(f.records[0]).not.toHaveProperty("departmentCoordination");
    expect(page).toMatchObject({ total: 2, page: 1, pageSize: 20 });
  });
  it("preserva o contrato legado quando a gestão não está pronta ou não foi injetada", async () => {
    const f = fixture();
    f.summaries.mockResolvedValue(
      new Map([["first", { ...summary, ready: false }]]),
    );
    const service = new RegistrationsService(
      f.repo,
      false,
      undefined,
      undefined,
      f.access,
    );
    expect((await service.list("org", {}, 1, 20)).items[0]).not.toHaveProperty(
      "departmentCoordination",
    );
    const legacy = new RegistrationsService(f.repo);
    expect((await legacy.list("org", {}, 1, 20)).items[0]).not.toHaveProperty(
      "departmentCoordination",
    );
    expect(f.db.$queryRaw).not.toHaveBeenCalled();
  });
  it("atualiza o mesmo resumo no detalhe da inscrição", async () => {
    const f = fixture();
    const service = new RegistrationsService(
      f.repo,
      false,
      undefined,
      undefined,
      f.access,
    );
    const detail = await service.detail("org", "first");
    expect(detail.departmentCoordination).toEqual(summary);
    expect(f.summaries).toHaveBeenCalledWith("org", [f.records[0]], undefined);
  });
});
