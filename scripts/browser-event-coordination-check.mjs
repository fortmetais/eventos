import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, expect } from "@playwright/test";

// Este percurso nunca envia cargos a uma API real. Toda autenticação, inscrição
// e concessão é fictícia; requisições externas não reconhecidas são bloqueadas.
const target = process.env.PREVIEW_URL ?? "http://127.0.0.1:5174";
const origin = new URL(target).origin;
assert(["localhost", "127.0.0.1"].includes(new URL(target).hostname));
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const orgId = id(1),
  eventId = id(3),
  volunteerCampaign = id(4),
  camperCampaign = id(7);
const angelsId = id(5),
  kitchenId = id(6),
  guardiansId = id(8);
const authHost = "auth.coordination.invalid";
const user = {
  id: id(2),
  email: "organizador@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
};
const now = Math.floor(Date.now() / 1000);
const session = {
  access_token: [
    Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url"),
    Buffer.from(
      JSON.stringify({
        sub: user.id,
        aud: "authenticated",
        exp: now + 3600,
        iat: now,
      }),
    ).toString("base64url"),
    "fixture",
  ].join("."),
  refresh_token: "fixture",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: now + 3600,
  user,
};
const organization = {
  id: orgId,
  name: "Paróquia do teste de coordenações",
  city: "Loanda",
  state: "PR",
  kind: "PARISH",
  active: true,
};
const membership = {
  id: id(9),
  organizationId: orgId,
  accountId: user.id,
  organization,
  role: "ORGANIZER",
  active: true,
  healthEventIds: [],
};
const permissions = [
  "event.read",
  "event.configure",
  "registration.read",
  "registration.decide",
  "registration.assign",
  "team.manage",
  "notice.manage",
  "organization.manage",
  "message.manage",
  "access.manage",
];
const teamNames = [
  "EQUIPE VERDE",
  "EQUIPE AZUL",
  "EQUIPE AMARELA",
  "EQUIPE VERMELHA",
];
const browser = await chromium.launch({
  headless: true,
  ...(process.platform === "win32"
    ? {
        executablePath:
          process.env.CHROME_PATH ??
          "C:/Program Files/Google/Chrome/Application/chrome.exe",
      }
    : {}),
});
mkdirSync(".local/screenshots", { recursive: true });

function fold(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}
try {
  for (const width of [1536, 390, 320]) {
    const mobile = width < 800;
    const context = await browser.newContext({
      viewport: { width, height: mobile ? 900 : 1000 },
      isMobile: mobile,
      hasTouch: mobile,
    });
    await context.addInitScript(
      (value) =>
        localStorage.setItem("sb-auth-auth-token", JSON.stringify(value)),
      session,
    );
    const event = {
      id: eventId,
      organizationId: orgId,
      name: "3º Acampamento FAC",
      description: "Evento fictício",
      startsAt: "2028-02-05",
      endsAt: "2028-02-09",
      location: "Comunidade de teste",
      city: "Loanda",
      status: "PUBLISHED",
      type: { name: "FAC" },
      departmentsReady: true,
      teams: [
        {
          id: angelsId,
          eventId,
          name: "ANJOS",
          capacity: 20,
          occupied: 2,
          available: 18,
        },
        {
          id: kitchenId,
          eventId,
          name: "COZINHA",
          capacity: 20,
          occupied: 1,
          available: 19,
        },
        {
          id: guardiansId,
          eventId,
          name: "ANJOS GUARDIÕES",
          capacity: 20,
          occupied: 0,
          available: 20,
        },
      ],
      campaigns: [
        {
          id: volunteerCampaign,
          kind: "VOLUNTEER",
          opensAt: "2026-10-01T00:00:00Z",
          closesAt: "2027-02-01T23:59:00Z",
          paused: false,
          allowWaitlist: true,
          _count: { registrations: 3 },
        },
        {
          id: camperCampaign,
          kind: "CAMPER",
          paused: false,
          allowWaitlist: true,
          _count: { registrations: 1 },
        },
      ],
    };
    const camperTeams = teamNames.map((name, i) => ({
      id: id(60 + i),
      eventId,
      campaignId: camperCampaign,
      kind: "CAMPER",
      name,
      capacity: 12,
      occupied: 2,
      available: 10,
    }));
    const volunteerRows = [
      "Alice Martins",
      "Bruno Souza",
      "Ronaldo Cozinha",
    ].map((name, i) => ({
      id: id(11 + i),
      protocol: `INS-FICTICIO-${i + 1}`,
      person: { name, phone: "44999999999" },
      status: "APPROVED",
      origin: i === 1 ? "IMPORT" : "PUBLIC_FORM",
      accountId: i === 1 ? null : id(21 + i),
      team: event.teams[i === 2 ? 1 : 0],
      createdAt: "2026-10-10T12:00:00Z",
      snapshot: {
        name,
        phone: "44999999999",
        birthDate: "1990-01-01",
        answers: {},
      },
      history: [],
      campaign: { ...event.campaigns[0], event },
      decisionSummary: { ready: true, notice: null },
      departmentCoordination: {
        ready: true,
        canManage: true,
        checked: false,
        status: null,
        grantId: null,
        revision: null,
        departmentId: i === 2 ? kitchenId : angelsId,
      },
    }));
    const camper = {
      ...structuredClone(volunteerRows[0]),
      id: id(51),
      person: { name: "Campista de teste", phone: "44999999999" },
      team: camperTeams[0],
      campaign: { ...event.campaigns[1], event },
    };
    const generalCandidate = {
      kind: "ACCOUNT",
      id: id(40),
      name: "Mário Coordenador",
      protocol: null,
      accountLinked: true,
      accountId: id(40),
    };
    const angelCandidates = volunteerRows.slice(0, 2).map((row) => ({
      kind: "REGISTRATION",
      id: row.id,
      name: row.person.name,
      protocol: row.protocol,
      accountLinked: Boolean(row.accountId),
      accountId: row.accountId,
    }));
    const state = {
      generalViewer: false,
      angelsDepartmentId: null,
      settingsRevision: 0,
      grants: [],
      mutations: [],
      batchReads: 0,
      conflictNext: false,
    };
    const errors = [];
    const authorization = () => ({
      roleLabel: state.generalViewer ? "Coordenação geral" : "Organizador",
      scopedRole: state.generalViewer ? "GENERAL_COORDINATOR" : null,
      permissions: state.generalViewer ? [] : permissions,
      eventPermissions: state.generalViewer
        ? {
            [eventId]: permissions.filter(
              (p) =>
                ![
                  "organization.manage",
                  "event.configure",
                  "message.manage",
                ].includes(p),
            ),
          }
        : {},
      visibleEventIds: state.generalViewer ? [eventId] : null,
      departmentIds: [],
      camperTeamIds: [],
      canManageAccess: true,
    });
    const json = (route, value, status = 200, headers = {}) =>
      route.fulfill({
        status,
        headers,
        contentType: "application/json",
        body: JSON.stringify(value),
      });
    await context.route("**/*", async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.hostname === authHost) {
        const headers = {
          "access-control-allow-origin": "*",
          "access-control-allow-headers":
            "authorization,apikey,content-type,x-client-info,x-supabase-api-version",
          "access-control-allow-methods": "GET,POST,OPTIONS",
        };
        if (request.method() === "OPTIONS")
          return route.fulfill({ status: 204, headers });
        return json(
          route,
          url.pathname.endsWith("/user") ? user : session,
          200,
          headers,
        );
      }
      if (url.pathname === "/api/v1/config")
        return json(route, {
          supabaseUrl: `https://${authHost}`,
          supabaseAnonKey: "sb_publishable_test",
          eventsEnabled: true,
          eventManagementEnabled: true,
          scopedAccessEnabled: true,
        });
      if (url.pathname === "/api/v1/me/access")
        return json(route, {
          account: {
            id: user.id,
            email: user.email,
            profile: {},
            platformAdmin: false,
          },
          organizations: state.generalViewer ? [] : [membership],
          scopedAccessEnabled: true,
          scopeOrganizations: [
            {
              organizationId: orgId,
              organization,
              membership: state.generalViewer ? null : membership,
              authorization: authorization(),
            },
          ],
        });
      const base = `/api/v1/organizations/${orgId}`;
      if (url.pathname === `${base}/events`) return json(route, [event]);
      if (url.pathname === `${base}/campaigns/${volunteerCampaign}/teams`)
        return json(
          route,
          event.teams.map((team) => ({
            ...team,
            campaignId: volunteerCampaign,
            kind: "VOLUNTEER",
          })),
        );
      if (url.pathname === `${base}/campaigns/${camperCampaign}/teams`)
        return json(route, camperTeams);
      if (url.pathname === `${base}/registrations`)
        return json(route, {
          items:
            url.searchParams.get("campaignId") === camperCampaign
              ? [camper]
              : volunteerRows,
          total: url.searchParams.get("campaignId") === camperCampaign ? 1 : 3,
          page: 1,
          pageSize: 20,
        });
      if (url.pathname === `${base}/events/${eventId}/coordination-options`) {
        const role = url.searchParams.get("role"),
          team = url.searchParams.get("camperTeamId");
        if (role === "TEAM_COORDINATOR" && !team) state.batchReads++;
        const canManage = role === "TEAM_COORDINATOR" || !state.generalViewer;
        const candidates = canManage
          ? role === "GENERAL_COORDINATOR"
            ? [generalCandidate, ...angelCandidates]
            : state.angelsDepartmentId === angelsId
              ? angelCandidates
              : []
          : [];
        const filtered = candidates.filter((item) =>
          fold(`${item.name} ${item.protocol ?? ""}`).includes(
            fold(url.searchParams.get("q") ?? ""),
          ),
        );
        const page = Number(url.searchParams.get("page") ?? 1),
          pageSize = Number(url.searchParams.get("pageSize") ?? 20);
        return json(route, {
          ready: true,
          canManage,
          canConfigureAngelsDepartment: !state.generalViewer,
          angelsDepartmentId: state.angelsDepartmentId,
          accessSettingsRevision: state.settingsRevision,
          departments: event.teams.map(({ id, name }) => ({ id, name })),
          candidatesPage: {
            items: filtered.slice((page - 1) * pageSize, page * pageSize),
            total: filtered.length,
            page,
            pageSize,
          },
          grants: state.grants
            .filter(
              (grant) =>
                grant.role === role && (!team || grant.camperTeamId === team),
            )
            .map((grant) => ({ ...grant, canEdit: canManage })),
        });
      }
      if (
        url.pathname === `${base}/events/${eventId}/access-settings` &&
        request.method() === "PUT"
      ) {
        assert(!state.generalViewer);
        const body = request.postDataJSON();
        assert.equal(body.revision, state.settingsRevision);
        assert.equal(body.angelsDepartmentId, angelsId);
        state.angelsDepartmentId = body.angelsDepartmentId;
        state.settingsRevision++;
        state.mutations.push({ operation: "settings", ...body });
        return json(route, {
          angelsDepartmentId: state.angelsDepartmentId,
          revision: state.settingsRevision,
        });
      }
      const grantBase = `${base}/events/${eventId}/access-grants`;
      if (url.pathname === grantBase && request.method() === "POST") {
        const body = request.postDataJSON();
        assert(!state.generalViewer || body.role === "TEAM_COORDINATOR");
        const candidate = [generalCandidate, ...angelCandidates].find(
          (item) => item.id === (body.sourceRegistrationId ?? body.accountId),
        );
        assert(candidate);
        if (body.role === "TEAM_COORDINATOR") {
          assert(state.angelsDepartmentId === angelsId);
          assert(angelCandidates.some((item) => item.id === candidate.id));
          assert(camperTeams.some((item) => item.id === body.camperTeamId));
        }
        assert(
          !state.grants.some(
            (grant) =>
              grant.role === body.role &&
              grant.camperTeamId === (body.camperTeamId ?? null) &&
              (grant.sourceRegistrationId === candidate.id ||
                grant.accountId === candidate.accountId),
          ),
        );
        const grant = {
          id: id(100 + state.grants.length),
          organizationId: orgId,
          eventId,
          accountId: body.status === "ACTIVE" ? candidate.accountId : null,
          sourceRegistrationId: body.sourceRegistrationId ?? null,
          role: body.role,
          status: body.status,
          effective: body.status === "ACTIVE",
          ineligibilityReason:
            body.status === "PENDING_ACCOUNT"
              ? "Aguardando conta vinculada e ativação explícita."
              : null,
          departmentId: null,
          camperTeamId: body.camperTeamId ?? null,
          revision: 0,
          name: candidate.name,
          email: null,
          canEdit: true,
        };
        state.grants.push(grant);
        state.mutations.push({ operation: "create", ...body });
        return json(route, grant, 201);
      }
      if (url.pathname.startsWith(grantBase + "/")) {
        const grantId = url.pathname.slice(grantBase.length + 1).split("/")[0];
        const grant = state.grants.find((item) => item.id === grantId);
        assert(grant);
        assert(!state.generalViewer || grant.role === "TEAM_COORDINATOR");
        const body = request.postDataJSON();
        assert.equal(body.revision, grant.revision);
        if (state.conflictNext) {
          state.conflictNext = false;
          return json(
            route,
            {
              error: {
                code: "ACCESS_REVISION_CONFLICT",
                message:
                  "A coordenação foi alterada por outra pessoa. Atualize e tente novamente.",
              },
            },
            409,
          );
        }
        if (request.method() === "DELETE") {
          grant.status = "REVOKED";
          grant.effective = false;
          grant.ineligibilityReason = "Este vínculo não está ativo.";
        } else if (
          url.pathname.endsWith("/activate") &&
          request.method() === "POST"
        ) {
          const source = angelCandidates.find(
            (item) => item.id === grant.sourceRegistrationId,
          );
          assert(source?.accountLinked || grant.accountId);
          grant.accountId = source?.accountId ?? grant.accountId;
          grant.status = "ACTIVE";
          grant.effective = true;
          grant.ineligibilityReason = null;
        } else
          throw new Error(
            `Mutação inesperada ${request.method()} ${url.pathname}`,
          );
        grant.revision++;
        state.mutations.push({
          operation: request.method() === "DELETE" ? "revoke" : "activate",
          grantId,
          ...body,
        });
        return json(route, grant);
      }
      if (url.pathname.startsWith("/api/v1/")) {
        errors.push(`Chamada inesperada: ${request.method()} ${url.pathname}`);
        return json(route, {}, 404);
      }
      if (url.origin !== origin) return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    const workspace = (campaign, tab = "inscricoes") =>
      `${target}/organizacao/${orgId}/inscricoes?evento=${eventId}&campaign=${campaign}&aba=${tab}`;
    const dialog = () => page.getByRole("dialog");
    const assertFit = async () => {
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        ),
        false,
        `Sem overflow a ${width}px`,
      );
      for (const modal of await page.getByRole("dialog").all()) {
        const bounds = await modal.boundingBox();
        assert(bounds.width <= width, `Modal cabe em ${width}px`);
      }
    };
    const capture = async (name) => {
      await assertFit();
      const modalOpen = (await dialog().count()) > 0;
      if (modalOpen) {
        assert(
          await dialog().evaluate((element) =>
            element.contains(document.activeElement),
          ),
          "O foco deve permanecer no modal aberto.",
        );
        await dialog().evaluate((element) => {
          element.scrollTop = 0;
          const body = element.querySelector(".review-modal-body");
          if (body) body.scrollTop = 0;
        });
      } else
        await page.evaluate(() =>
          window.scrollTo({ top: 0, left: 0, behavior: "instant" }),
        );
      await page.screenshot({
        path: `.local/screenshots/event-coordination-${name}-${width}.png`,
        fullPage: !modalOpen,
      });
    };
    try {
      await page.goto(workspace(volunteerCampaign));
      const generalButton = page.getByRole("button", {
        name: "Coordenação geral",
        exact: true,
      });
      await expect(generalButton).toBeVisible();
      for (const row of volunteerRows) {
        await expect(
          page.getByRole("combobox", {
            name: `Departamento de ${row.person.name}`,
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          page.getByRole("combobox", {
            name: `Decisão de ${row.person.name}`,
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", {
            name: `Abrir ficha de ${row.person.name}`,
            exact: true,
          }),
        ).toBeVisible();
      }
      if (!mobile) await expect(page.getByRole("columnheader")).toHaveCount(6);
      await capture("inscricoes");
      if (!mobile) {
        await page.getByRole("button", { name: "Cards", exact: true }).click();
        await expect(
          page.getByRole("list", { name: "Inscrições em cards", exact: true }),
        ).toBeVisible();
        await capture("cards");
      }
      await generalButton.click();
      await expect(dialog()).toHaveAccessibleName(
        "Coordenação geral do evento",
      );
      await dialog()
        .getByLabel("Pesquisar pessoa", { exact: true })
        .fill("Mario");
      await expect(
        dialog().getByRole("button", {
          name: "Adicionar Alice Martins à coordenação",
          exact: true,
        }),
      ).toHaveCount(0);
      await dialog()
        .getByRole("button", {
          name: "Adicionar Mário Coordenador à coordenação",
          exact: true,
        })
        .click();
      await expect(
        dialog().getByRole("button", {
          name: "Remover coordenação de Mário Coordenador",
          exact: true,
        }),
      ).toBeVisible();
      await dialog().getByLabel("Pesquisar pessoa", { exact: true }).fill("");
      await dialog()
        .getByRole("button", {
          name: "Adicionar Bruno Souza à coordenação",
          exact: true,
        })
        .click();
      await expect(
        dialog().getByRole("button", {
          name: "Remover coordenação de Bruno Souza",
          exact: true,
        }),
      ).toBeVisible();
      assert(
        state.grants.some(
          (grant) =>
            grant.name === "Bruno Souza" &&
            grant.role === "GENERAL_COORDINATOR" &&
            grant.status === "PENDING_ACCOUNT",
        ),
      );
      await capture("geral");
      await page.keyboard.press("Escape");
      await expect(dialog()).toHaveCount(0);
      await expect(generalButton).toBeFocused();
      await page.goto(workspace(camperCampaign, "departamentos"));
      const manageGreen = page.getByRole("button", {
        name: `Gerenciar coordenadores da equipe ${teamNames[0]}`,
        exact: true,
      });
      await expect(manageGreen).toBeVisible();
      for (const name of teamNames)
        await expect(
          page.getByRole("button", {
            name: `Gerenciar coordenadores da equipe ${name}`,
            exact: true,
          }),
        ).toBeVisible();
      assert(
        state.batchReads <= 2,
        `Carga em lote deve atender ${teamNames.length} equipes (StrictMode pode repetir): ${state.batchReads}`,
      );
      await capture("equipes");
      await manageGreen.click();
      await expect(dialog()).toHaveAccessibleName(
        `Coordenadores — ${teamNames[0]}`,
      );
      await expect(
        dialog().getByText(
          "Defina explicitamente qual departamento representa ANJOS",
          { exact: false },
        ),
      ).toBeVisible();
      await dialog()
        .getByRole("combobox", {
          name: "Departamento que representa ANJOS",
          exact: true,
        })
        .selectOption(angelsId);
      await dialog()
        .getByRole("button", {
          name: /^Salvar (ANJOS|departamento de origem)$/,
        })
        .click();
      await expect(
        dialog().getByRole("button", {
          name: "Adicionar Alice Martins à coordenação",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        dialog().getByText("Ronaldo Cozinha", { exact: true }),
      ).toHaveCount(0);
      await expect(
        dialog().getByText("Ana de outro evento", { exact: true }),
      ).toHaveCount(0);
      await dialog()
        .getByRole("button", {
          name: "Adicionar Alice Martins à coordenação",
          exact: true,
        })
        .click();
      await expect(
        dialog().getByRole("button", {
          name: "Remover coordenação de Alice Martins",
          exact: true,
        }),
      ).toBeVisible();
      await dialog()
        .getByLabel("Pesquisar servo de ANJOS", { exact: true })
        .fill("Bruno");
      await expect(
        dialog().getByRole("button", {
          name: "Remover coordenação de Alice Martins",
          exact: true,
        }),
      ).toBeVisible();
      await dialog()
        .getByRole("button", {
          name: "Adicionar Bruno Souza à coordenação",
          exact: true,
        })
        .click();
      await expect(
        dialog().getByRole("button", {
          name: "Remover coordenação de Bruno Souza",
          exact: true,
        }),
      ).toBeVisible();
      await dialog()
        .getByLabel("Pesquisar servo de ANJOS", { exact: true })
        .fill("");
      await capture("coordenadores");
      state.conflictNext = true;
      await dialog()
        .getByRole("button", {
          name: "Remover coordenação de Alice Martins",
          exact: true,
        })
        .click();
      await expect(dialog().getByRole("alert")).toContainText(
        "A coordenação foi alterada por outra pessoa.",
      );
      assert(
        state.grants.some(
          (grant) =>
            grant.name === "Alice Martins" &&
            grant.camperTeamId === camperTeams[0].id &&
            grant.status === "ACTIVE",
        ),
      );
      await dialog()
        .getByRole("button", {
          name: "Remover coordenação de Alice Martins",
          exact: true,
        })
        .click();
      await expect(
        dialog().getByRole("button", {
          name: "Remover coordenação de Alice Martins",
          exact: true,
        }),
      ).toHaveCount(0);
      await dialog()
        .getByRole("button", { name: "Ver vínculos revogados", exact: true })
        .click();
      await dialog()
        .getByRole("button", {
          name: "Ativar acesso de Alice Martins",
          exact: true,
        })
        .click();
      await expect(
        dialog().getByRole("button", {
          name: "Remover coordenação de Alice Martins",
          exact: true,
        }),
      ).toBeVisible();
      angelCandidates[1].accountId = id(42);
      angelCandidates[1].accountLinked = true;
      await dialog()
        .getByRole("button", { name: "Atualizar coordenações", exact: true })
        .click();
      assert(
        state.grants.find(
          (grant) =>
            grant.name === "Bruno Souza" &&
            grant.camperTeamId === camperTeams[0].id,
        ).status === "PENDING_ACCOUNT",
      );
      await dialog()
        .getByRole("button", {
          name: "Ativar acesso de Bruno Souza",
          exact: true,
        })
        .click();
      await expect(
        dialog().getByRole("button", {
          name: "Ativar acesso de Bruno Souza",
          exact: true,
        }),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(manageGreen).toBeFocused();
      const manageBlue = page.getByRole("button", {
        name: `Gerenciar coordenadores da equipe ${teamNames[1]}`,
        exact: true,
      });
      await manageBlue.click();
      await dialog()
        .getByRole("button", {
          name: "Adicionar Alice Martins à coordenação",
          exact: true,
        })
        .click();
      await expect(
        dialog().getByRole("button", {
          name: "Remover coordenação de Alice Martins",
          exact: true,
        }),
      ).toBeVisible();
      assert.equal(
        state.grants.filter(
          (grant) =>
            grant.name === "Alice Martins" &&
            grant.role === "TEAM_COORDINATOR" &&
            grant.status === "ACTIVE",
        ).length,
        2,
      );
      await page.keyboard.press("Escape");
      await capture("equipes-preenchidas");
      state.generalViewer = true;
      await page.goto(workspace(volunteerCampaign));
      await page
        .getByRole("button", { name: "Coordenação geral", exact: true })
        .click();
      await expect(
        dialog().getByText("Você pode consultar os vínculos.", {
          exact: false,
        }),
      ).toBeVisible();
      await expect(
        dialog().getByRole("button", {
          name: /^(Adicionar|Remover coordenação|Ativar acesso)/,
        }),
      ).toHaveCount(0);
      await capture("geral-consulta");
      await page.keyboard.press("Escape");
      await page.goto(workspace(camperCampaign, "departamentos"));
      await page
        .getByRole("button", {
          name: `Gerenciar coordenadores da equipe ${teamNames[0]}`,
          exact: true,
        })
        .click();
      await expect(
        dialog().getByRole("combobox", {
          name: "Departamento que representa ANJOS",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        dialog().getByLabel("Pesquisar servo de ANJOS", { exact: true }),
      ).toBeVisible();
      await assertFit();
      assert.deepEqual(errors, []);
      console.log(
        `Coordenações de evento/equipes validadas: ${width}px; ${state.mutations.length} mutações fictícias.`,
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
