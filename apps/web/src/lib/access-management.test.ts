import { describe, expect, it } from "vitest";
import {
  accessTree,
  type AccessManagementResponse,
  type AccessTreeNode,
} from "./access-management";

function response(): AccessManagementResponse {
  return {
    viewer: {
      accountId: "manager",
      managerKind: "ADMIN",
      organizationIds: ["org"],
      eventIds: ["event"],
    },
    organizations: [
      {
        id: "org",
        name: "Organização de teste",
        active: true,
        canManageOrganization: true,
      },
    ],
    events: [
      {
        id: "event",
        organizationId: "org",
        name: "Evento de teste",
        status: "PUBLISHED",
        angelsDepartmentId: "angels",
        accessSettingsRevision: 0,
        canManage: true,
        canConfigure: true,
      },
    ],
    members: [
      {
        id: "member",
        organizationId: "org",
        accountId: "joao-member",
        name: "João Organizador",
        email: "gestor@example.test",
        role: "ORGANIZER",
        active: true,
        functionName: null,
        canEdit: true,
      },
    ],
    grants: [
      {
        id: "grant",
        organizationId: "org",
        eventId: "event",
        accountId: "joao",
        sourceRegistrationId: "joao-reg",
        role: "TEAM_COORDINATOR",
        status: "ACTIVE",
        effective: true,
        ineligibilityReason: null,
        departmentId: null,
        camperTeamId: "blue",
        revision: 1,
        name: "João Coordenador",
        email: "coord@example.test",
        canEdit: true,
      },
      {
        id: "other-grant",
        organizationId: "org",
        eventId: "event",
        accountId: "bia",
        sourceRegistrationId: "bia-reg",
        role: "DEPARTMENT_COORDINATOR",
        status: "ACTIVE",
        effective: true,
        ineligibilityReason: null,
        departmentId: "angels",
        camperTeamId: null,
        revision: 1,
        name: "Bia de outro ramo",
        email: "bia@example.test",
        canEdit: true,
      },
    ],
    departments: [
      { id: "angels", eventId: "event", name: "ANJOS", capacity: 20 },
    ],
    camperTeams: [
      {
        id: "blue",
        eventId: "event",
        campaignId: "campers",
        name: "Equipe Azul",
        capacity: 20,
      },
    ],
    participants: [],
    administrators: [
      {
        id: "joao-admin",
        name: "João Administrador",
        email: "admin@example.test",
        platformAdmin: true,
        revision: 1,
      },
    ],
    pagination: { page: 1, pageSize: 50, total: 0 },
    capabilities: {
      canManagePlatform: true,
      canManageOrganization: true,
      canConfigureAngelsDepartment: true,
      grantableRoles: [
        "GENERAL_COORDINATOR",
        "DEPARTMENT_COORDINATOR",
        "TEAM_COORDINATOR",
      ],
    },
  };
}
function flatten(nodes: AccessTreeNode[]): AccessTreeNode[] {
  return nodes.flatMap((node) => [node, ...flatten(node.children ?? [])]);
}
describe("Pesquisa de pessoas na hierarquia de acessos", () => {
  it("filtra administradores, membros e concessões ignorando caixa e acentos, preservando os ancestrais", () => {
    const nodes = flatten(accessTree(response(), "JOAO"));
    expect(
      nodes.filter((node) => node.subject).map((node) => node.label),
    ).toEqual(["João Administrador", "João Organizador", "João Coordenador"]);
    expect(nodes.map((node) => node.label)).toEqual(
      expect.arrayContaining([
        "Administração",
        "Organização de teste",
        "Evento de teste",
        "Equipes · Campistas",
        "Equipe Azul",
      ]),
    );
    expect(nodes.some((node) => node.label === "Bia de outro ramo")).toBe(
      false,
    );
    expect(nodes.some((node) => node.label === "ANJOS")).toBe(false);
  });
  it("localiza e-mail de coordenação sem manter outras pessoas ou grupos vazios", () => {
    const nodes = flatten(accessTree(response(), "COORD@EXAMPLE.TEST"));
    expect(
      nodes.filter((node) => node.subject).map((node) => node.label),
    ).toEqual(["João Coordenador"]);
    expect(nodes.some((node) => node.label === "Organização de teste")).toBe(
      true,
    );
    expect(nodes.some((node) => node.label === "Administração")).toBe(false);
  });
  it("não usa nomes de organização, departamento, equipe ou cargo como correspondência de pessoa", () => {
    for (const query of [
      "ANJOS",
      "Equipe Azul",
      "Organização de teste",
      "Coordenação de equipe",
    ])
      expect(accessTree(response(), query)).toEqual([]);
  });
  it("mantém a página filtrada pelo servidor quando a correspondência veio de e-mail ou protocolo omitido do DTO", () => {
    const data = response();
    data.participants = [
      {
        id: "server-result",
        name: "Pessoa encontrada pelo servidor",
        protocol: "CAM-PROTOCOLO",
        accountId: null,
        eventId: "event",
        campaignId: "campers",
        kind: "CAMPER",
        status: "RECEIVED",
        departmentId: null,
        camperTeamId: "blue",
      },
    ];
    data.pagination.total = 1;
    const nodes = flatten(
      accessTree(data, "email-indisponivel-no-dto@example.test"),
    );
    expect(
      nodes.filter((node) => node.subject).map((node) => node.label),
    ).toEqual(["Pessoa encontrada pelo servidor"]);
    expect(nodes.map((node) => node.label)).toEqual(
      expect.arrayContaining([
        "Organização de teste",
        "Evento de teste",
        "Equipe Azul",
      ]),
    );
  });
});
