import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, expect } from "@playwright/test";

// React real, autenticação e API fictícias. Nunca envia concessões a um servidor.
const target = process.env.PREVIEW_URL ?? "http://127.0.0.1:5174";
if (!["localhost", "127.0.0.1"].includes(new URL(target).hostname))
  throw new Error("Execute somente contra a aplicação local.");
const orgId = "00000000-0000-4000-8000-000000000001";
const eventId = "00000000-0000-4000-8000-000000000003";
const campaignId = "00000000-0000-4000-8000-000000000004";
const camperCampaignId = "00000000-0000-4000-8000-000000000007";
const teamId = "00000000-0000-4000-8000-000000000005";
const authHost = "auth.coordination.invalid";
const user = {
  id: "00000000-0000-4000-8000-000000000002",
  email: "organizador@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
};
const now = Math.floor(Date.now() / 1000);
const jwt = [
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
].join(".");
const session = {
  access_token: jwt,
  refresh_token: "fixture",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: now + 3600,
  user,
};
const organization = {
  id: orgId,
  name: "Paróquia do teste de coordenação",
  city: "Loanda",
  state: "PR",
  kind: "PARISH",
  active: true,
};
const membership = {
  id: "member",
  organizationId: orgId,
  accountId: user.id,
  organization,
  role: "ORGANIZER",
  active: true,
  healthEventIds: [],
};
const authorization = {
  roleLabel: "Organizador",
  scopedRole: null,
  permissions: [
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
  ],
  eventPermissions: {},
  visibleEventIds: null,
  departmentIds: [],
  camperTeamIds: [],
  canManageAccess: true,
};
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
          id: teamId,
          eventId,
          name: "SECRETARIA",
          capacity: 20,
          occupied: 2,
          available: 18,
        },
      ],
      campaigns: [
        {
          id: campaignId,
          kind: "VOLUNTEER",
          opensAt: "2026-10-01T00:00:00Z",
          closesAt: "2027-02-01T23:59:00Z",
          paused: false,
          allowWaitlist: true,
          _count: { registrations: 3 },
        },
        {
          id: camperCampaignId,
          kind: "CAMPER",
          paused: false,
          allowWaitlist: true,
          _count: { registrations: 1 },
        },
      ],
    };
    const rows = ["Ágata Silva", "Bruno Souza", "Carla Oliveira"].map(
      (name, index) => ({
        id: `00000000-0000-4000-8000-${String(index + 11).padStart(12, "0")}`,
        protocol: `INS-TESTE-${index + 1}`,
        person: { name, phone: "44999999999" },
        status: "APPROVED",
        origin: index === 1 ? "IMPORT" : "PUBLIC_FORM",
        accountId: index === 1 ? null : `participant-${index}`,
        team: index === 2 ? null : event.teams[0],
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
          departmentId: index === 2 ? null : teamId,
        },
      }),
    );
    const camper = {
      ...structuredClone(rows[0]),
      id: "00000000-0000-4000-8000-000000000051",
      person: { name: "Campista de teste", phone: "44999999999" },
      team: null,
      campaign: { ...event.campaigns[1], event },
    };
    const changes = [];
    const errors = [];
    let conflictNext = false;
    const json = (route, value, status = 200, headers = {}) =>
      route.fulfill({
        status,
        headers,
        contentType: "application/json",
        body: JSON.stringify(value),
      });
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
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
          organizations: [membership],
          scopedAccessEnabled: true,
          scopeOrganizations: [
            { organizationId: orgId, organization, membership, authorization },
          ],
        });
      const base = `/api/v1/organizations/${orgId}`;
      if (url.pathname === `${base}/events`) return json(route, [event]);
      if (url.pathname === `${base}/campaigns/${campaignId}/teams`)
        return json(
          route,
          event.teams.map((team) => ({
            ...team,
            campaignId,
            kind: "VOLUNTEER",
          })),
        );
      if (url.pathname === `${base}/campaigns/${camperCampaignId}/teams`)
        return json(route, []);
      if (url.pathname === `${base}/registrations`)
        return json(route, {
          items:
            url.searchParams.get("campaignId") === camperCampaignId
              ? [camper]
              : rows,
          total:
            url.searchParams.get("campaignId") === camperCampaignId
              ? 1
              : rows.length,
          page: 1,
          pageSize: 20,
        });
      const match = url.pathname.match(
        new RegExp(`^${base}/registrations/([^/]+)/department-coordination$`),
      );
      if (match && request.method() === "PUT") {
        const row = rows.find((item) => item.id === match[1]);
        assert(row);
        const body = request.postDataJSON();
        changes.push({ row: row.id, ...body });
        assert.equal(body.departmentId, teamId);
        assert.equal(body.grantId, row.departmentCoordination.grantId);
        assert.equal(body.revision, row.departmentCoordination.revision);
        if (conflictNext) {
          conflictNext = false;
          return json(
            route,
            {
              error: {
                message:
                  "O vínculo foi alterado por outro organizador. Atualize e tente novamente.",
              },
            },
            409,
          );
        }
        Object.assign(row.departmentCoordination, {
          checked: body.enabled,
          status: body.enabled
            ? row.accountId
              ? "ACTIVE"
              : "PENDING_ACCOUNT"
            : "REVOKED",
          grantId: row.departmentCoordination.grantId ?? `grant-${row.id}`,
          revision: (row.departmentCoordination.revision ?? 0) + 1,
        });
        return json(route, row.departmentCoordination);
      }
      if (url.pathname.startsWith("/api/v1/")) {
        errors.push(`Chamada inesperada: ${request.method()} ${url.pathname}`);
        return json(route, {}, 404);
      }
      if (url.origin !== new URL(target).origin) return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    const url = `${target}/organizacao/${orgId}/inscricoes?evento=${eventId}&campaign=${campaignId}`;
    try {
      await page.goto(url);
      const primary = page.getByRole("checkbox", {
        name: "Coordenador do departamento de Ágata Silva",
        exact: true,
      });
      const pending = page.getByRole("checkbox", {
        name: "Coordenador do departamento de Bruno Souza",
        exact: true,
      });
      await expect(primary).toBeVisible();
      await expect(primary).not.toBeChecked();
      await expect(
        page.getByRole("checkbox", {
          name: "Coordenador do departamento de Carla Oliveira",
          exact: true,
        }),
      ).toBeDisabled();
      for (const name of ["Ágata Silva", "Bruno Souza", "Carla Oliveira"]) {
        await expect(
          page.getByRole("button", {
            name: `Abrir ficha de ${name}`,
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          page.getByRole("combobox", {
            name: `Decisão de ${name}`,
            exact: true,
          }),
        ).toBeVisible();
      }
      if (!mobile) await expect(page.getByRole("columnheader")).toHaveCount(6);
      await primary.click();
      await expect(primary).toBeChecked();
      assert.equal(rows[0].departmentCoordination.status, "ACTIVE");
      await pending.click();
      await expect(pending).toBeChecked();
      await expect(
        page.getByText("Cargo reservado — conta pendente", { exact: true }),
      ).toBeVisible();
      assert.equal(rows[1].departmentCoordination.status, "PENDING_ACCOUNT");
      await expect(pending).toHaveAccessibleDescription(
        "Cargo reservado — conta pendente",
      );
      if (!mobile) {
        for (const name of ["Ágata Silva", "Bruno Souza", "Carla Oliveira"]) {
          const department = await page
            .getByRole("combobox", {
              name: `Departamento de ${name}`,
              exact: true,
            })
            .evaluate((control) => control.getBoundingClientRect().top);
          const decision = await page
            .getByRole("combobox", {
              name: `Decisão de ${name}`,
              exact: true,
            })
            .evaluate((control) => control.getBoundingClientRect().top);
          assert(
            Math.abs(department - decision) <= 1,
            `Departamento e decisão devem alinhar no topo para ${name}: ${department} / ${decision}.`,
          );
          const actionTops = await page
            .getByRole("combobox", {
              name: `Departamento de ${name}`,
              exact: true,
            })
            .evaluate((control) =>
              Array.from(
                control
                  .closest("tr")
                  .querySelectorAll(
                    ".review-cell-detail button, .review-cell-invite button, .review-share-buttons button",
                  ),
                (button) => button.getBoundingClientRect().top,
              ),
            );
          assert(
            actionTops.every((top) => Math.abs(department - top) <= 1),
            `Ficha, convite e compartilhamento devem alinhar no topo para ${name}.`,
          );
        }
      }
      await page.screenshot({
        path: `.local/screenshots/department-coordinator-${mobile ? width : "desktop-list"}.png`,
        fullPage: true,
      });
      const checkboxBounds = await pending.boundingBox();
      assert.equal(checkboxBounds.width, 16);
      assert.equal(checkboxBounds.height, 16);
      if (mobile) {
        const labelBounds = await pending.locator("..").boundingBox();
        assert(labelBounds.height >= 44, "A área de toque deve ter 44 pixels.");
      } else {
        await page.getByRole("button", { name: "Cards", exact: true }).click();
        await expect(
          page.getByRole("list", { name: "Inscrições em cards", exact: true }),
        ).toBeVisible();
        await expect(primary).toBeChecked();
        await page.screenshot({
          path: ".local/screenshots/department-coordinator-desktop-cards.png",
          fullPage: true,
        });
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      assert.equal(
        overflow,
        false,
        `A página não deve exceder a largura ${width}.`,
      );
      await primary.click();
      await expect(primary).not.toBeChecked();
      assert.equal(rows[0].departmentCoordination.status, "REVOKED");
      conflictNext = true;
      await primary.click();
      await expect(primary).not.toBeChecked();
      await expect(page.getByRole("alert")).toContainText(
        "O vínculo foi alterado por outro organizador.",
      );
      assert.equal(changes.length, 4);
      // Uma conta vinculada posteriormente não ativa automaticamente uma reserva.
      rows[1].accountId = "new-linked-account";
      if (mobile)
        await page
          .getByRole("button", { name: /^Filtros e ordenação/ })
          .click();
      await page
        .getByRole("button", { name: "Atualizar inscrições", exact: true })
        .click();
      if (mobile) await page.keyboard.press("Escape");
      await expect(pending).toBeChecked();
      await expect(
        page.getByText("Cargo reservado — ativação pendente", { exact: true }),
      ).toBeVisible();
      assert.equal(changes.length, 4);
      await page.goto(
        `${target}/organizacao/${orgId}/inscricoes?evento=${eventId}&campaign=${camperCampaignId}`,
      );
      await expect(
        page.getByText("Campista de teste", { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("checkbox")).toHaveCount(0);
      assert.deepEqual(errors, []);
      console.log(
        `Coordenação de departamento validada: ${width}px${mobile ? " mobile" : " lista e cards"}.`,
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
