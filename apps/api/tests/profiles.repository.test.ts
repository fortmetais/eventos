import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { ProfilesRepository } from "../src/modules/profiles/profiles.repository.js";

const mocks = vi.hoisted(() => ({ slugs: vi.fn() }));
vi.mock("../src/core/organization-addresses.js", () => ({
  organizationSlugs: mocks.slugs,
}));

const participantId = "participant";
const event = {
  id: "event",
  slug: "acampamento-fac",
  name: "Acampamento FAC",
  startsAt: new Date("2027-02-05T00:00:00Z"),
  endsAt: new Date("2027-02-09T00:00:00Z"),
  organization: { id: "organization", name: "Paróquia de teste" },
};
function registration(kind: "CAMPER" | "VOLUNTEER" = "VOLUNTEER") {
  return {
    id: "registration",
    protocol: "INS-TESTE",
    status: "CONFIRMED",
    createdAt: new Date("2026-12-14T00:00:00Z"),
    snapshot: { name: "Participante de teste", termsAccepted: true },
    team: { name: "Cozinha" },
    camperTeam: { name: "Equipe Azul" },
    campaign: { kind, event },
  };
}
function repository(rows = [registration()]) {
  const findMany = vi.fn().mockResolvedValue(rows);
  const db = { registration: { findMany } } as unknown as PrismaClient;
  return { db, findMany, repo: new ProfilesRepository(db) };
}
beforeEach(() => {
  mocks.slugs
    .mockReset()
    .mockResolvedValue(new Map([["organization", "paroquia-fac"]]));
});

describe("encontros vinculados ao perfil", () => {
  it("mantém a consulta restrita à conta e acrescenta somente os endereços do evento e da organização", async () => {
    const { repo, db, findMany } = repository();
    const [item] = await repo.registrations(participantId);
    const query = findMany.mock.calls[0][0];
    expect(query.where).toEqual({ accountId: participantId });
    expect(query).not.toHaveProperty("include");
    expect(query.select).not.toHaveProperty("health");
    expect(query.select).not.toHaveProperty("person");
    expect(query.select.campaign.select.event.select.organization).toEqual({
      select: { id: true, name: true },
    });
    expect(mocks.slugs).toHaveBeenCalledExactlyOnceWith(db, ["organization"]);
    expect(item.campaign.event).toEqual({
      ...event,
      organization: { ...event.organization, slug: "paroquia-fac" },
    });
    expect(item.snapshot).toEqual(registration().snapshot);
    expect(item.team).toEqual({ name: "Cozinha" });
    expect(item).not.toHaveProperty("camperTeam");
  });

  it("preserva o ID da organização quando ainda não há endereço personalizado", async () => {
    mocks.slugs.mockResolvedValue(new Map());
    const { repo } = repository();
    const [item] = await repo.registrations(participantId);
    expect(item.campaign.event.organization).toEqual({
      id: "organization",
      name: "Paróquia de teste",
      slug: null,
    });
  });

  it("mantém a equipe de campistas sem expor outra relação de equipe", async () => {
    const { repo } = repository([registration("CAMPER")]);
    const [item] = await repo.registrations(participantId);
    expect(item.team).toEqual({ name: "Equipe Azul" });
    expect(item).not.toHaveProperty("camperTeam");
  });

  it("não cria encontros a partir de permissões quando a conta não tem inscrições vinculadas", async () => {
    const { repo, findMany } = repository([]);
    expect(await repo.registrations(participantId)).toEqual([]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { accountId: participantId } }),
    );
  });
});
