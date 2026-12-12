import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  registrationPhotoSummaries,
  canEditRegistrationPhoto,
} from "../src/modules/media/registration-photo.js";
import type { OrganizationAuthorization } from "../src/core/access-policy.js";

describe("Fotos no resultado autorizado das inscrições", () => {
  it.each([
    ["admin", { platformAdmin: true }, true],
    ["organizador", { organizer: true }, true],
    ["geral do evento", { generalEventIds: ["event"] }, true],
    ["geral de outro evento", { generalEventIds: ["other"] }, false],
    [
      "coordenador do departamento",
      { departmentScopes: [{ id: "team", eventId: "event" }] },
      true,
    ],
    [
      "coordenador de outro departamento",
      { departmentScopes: [{ id: "other", eventId: "event" }] },
      false,
    ],
    [
      "mesmo departamento em outro evento",
      { departmentScopes: [{ id: "team", eventId: "other" }] },
      false,
    ],
    ["sem coordenação geral ou de departamento", {}, false],
  ])(
    "aplica a mesma permissão de edição para %s",
    (_label, scopes, allowed) => {
      const auth = {
        platformAdmin: false,
        organizer: false,
        generalEventIds: [],
        departmentScopes: [],
        ...scopes,
      } as OrganizationAuthorization;
      expect(canEditRegistrationPhoto(auth, "event", "team")).toBe(allowed);
    },
  );
  it("prioriza a ficha e busca perfis em um único lote sem expor os dados das contas", async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: "account",
        profile: { photoAssetId: "profile-photo", privateData: "NAO_EXIBIR" },
      },
    ]);
    const db = { account: { findMany } } as unknown as PrismaClient;
    const items = [
      {
        id: "native",
        accountId: "native-account",
        snapshot: { photoAssetId: "form-photo" },
      },
      { id: "imported", accountId: "account", snapshot: {} },
      { id: "same-account", accountId: "account", snapshot: {} },
      { id: "without-photo", accountId: null, snapshot: {} },
    ];
    const before = structuredClone(items);
    const result = await registrationPhotoSummaries(db, items);
    expect(findMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: { in: ["account"] } },
      select: { id: true, profile: true },
    });
    expect(Object.fromEntries(result)).toEqual({
      native: { available: true, version: "form-photo" },
      imported: { available: true, version: "profile-photo" },
      "same-account": { available: true, version: "profile-photo" },
      "without-photo": { available: false, version: "none" },
    });
    expect(JSON.stringify([...result])).not.toContain("NAO_EXIBIR");
    expect(items).toEqual(before);
  });
  it("não consulta contas quando a página está vazia ou não exige foto de perfil", async () => {
    const findMany = vi.fn();
    const db = { account: { findMany } } as unknown as PrismaClient;
    expect((await registrationPhotoSummaries(db, [])).size).toBe(0);
    await registrationPhotoSummaries(db, [
      { id: "form", accountId: "account", snapshot: { photoAssetId: "photo" } },
    ]);
    expect(findMany).not.toHaveBeenCalled();
  });
});
