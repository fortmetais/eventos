import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, expect } from "@playwright/test";

// Interface real, contas e respostas inteiramente fictícias. Sem serviços reais.
const target = process.env.PREVIEW_URL ?? "http://127.0.0.1:5174";
if (!["localhost", "127.0.0.1"].includes(new URL(target).hostname))
  throw new Error("Execute somente contra a aplicação local.");
const authHost = "auth.access-fixture.invalid";
const organization = {
  id: "org-test",
  name: "Paróquia de demonstração",
  city: "Loanda",
  state: "PR",
  kind: "PARISH",
  active: true,
};
const event = {
  id: "event-test",
  organizationId: organization.id,
  name: "3º Acampamento FAC · demonstração",
  status: "PUBLISHED",
  angelsDepartmentId: "angels",
  accessSettingsRevision: 4,
};
const roles = [
  "GENERAL_COORDINATOR",
  "DEPARTMENT_COORDINATOR",
  "TEAM_COORDINATOR",
];
const permissionActions = [
  "event.read",
  "registration.read",
  "registration.decide",
  "registration.correct",
  "registration.assign",
  "team.manage",
  "notice.manage",
  "guardian.manage",
  "access.manage",
];
const participants = [
  {
    id: "bruno-reg",
    name: "Bruno Costa",
    protocol: "SER-DEMO-001",
    accountId: "bruno",
    eventId: event.id,
    campaignId: "volunteers",
    kind: "VOLUNTEER",
    status: "APPROVED",
    departmentId: "angels",
    camperTeamId: null,
  },
  {
    id: "pedro-reg",
    name: "Pedro sem conta",
    protocol: "SER-DEMO-002",
    accountId: null,
    eventId: event.id,
    campaignId: "volunteers",
    kind: "VOLUNTEER",
    status: "RECEIVED",
    departmentId: "angels",
    camperTeamId: null,
  },
  {
    id: "camila-reg",
    name: "Camila Campista",
    protocol: "CAM-DEMO-001",
    accountId: null,
    eventId: event.id,
    campaignId: "campers",
    kind: "CAMPER",
    status: "CONFIRMED",
    departmentId: null,
    camperTeamId: "blue",
  },
];
const initialGrants = [
  {
    id: "grant-bruno",
    organizationId: organization.id,
    eventId: event.id,
    accountId: "bruno",
    sourceRegistrationId: "bruno-reg",
    role: "TEAM_COORDINATOR",
    status: "ACTIVE",
    effective: true,
    ineligibilityReason: null,
    departmentId: null,
    camperTeamId: "blue",
    revision: 3,
    name: "Bruno Costa",
    email: "bruno@example.test",
    canEdit: true,
  },
  {
    id: "grant-pedro",
    organizationId: organization.id,
    eventId: event.id,
    accountId: null,
    sourceRegistrationId: "pedro-reg",
    role: "DEPARTMENT_COORDINATOR",
    status: "PENDING_ACCOUNT",
    effective: false,
    ineligibilityReason:
      "Conta ainda não vinculada. Nenhum acesso foi concedido.",
    departmentId: "angels",
    camperTeamId: null,
    revision: 1,
    name: "Pedro sem conta",
    email: null,
    canEdit: true,
  },
];
const directory = resolve(".local/screenshots");
mkdirSync(directory, { recursive: true });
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
try {
  for (const manager of ["ORGANIZER", "GENERAL_COORDINATOR", "ADMIN"]) {
    for (const viewport of [
      { width: 1440, height: 1000 },
      { width: 390, height: 844 },
    ]) {
      const mobile = viewport.width === 390;
      const context = await browser.newContext({
        viewport,
        isMobile: mobile,
        hasTouch: mobile,
      });
      const user = {
        id: "manager-test",
        email: "gestor@example.test",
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
      await context.addInitScript(
        (value) =>
          localStorage.setItem("sb-auth-auth-token", JSON.stringify(value)),
        session,
      );
      const grants = structuredClone(initialGrants);
      let settingsRevision = event.accessSettingsRevision;
      const writes = [],
        treeQueries = [],
        errors = [],
        unexpected = [];
      const data = () => ({
        viewer: {
          accountId: user.id,
          managerKind: manager,
          organizationIds: [organization.id],
          eventIds: [event.id],
        },
        organizations: [
          {
            ...organization,
            canManageOrganization: manager !== "GENERAL_COORDINATOR",
          },
        ],
        events: [
          {
            ...event,
            accessSettingsRevision: settingsRevision,
            canManage: true,
            canConfigure: manager !== "GENERAL_COORDINATOR",
          },
        ],
        members:
          manager === "GENERAL_COORDINATOR"
            ? []
            : [
                {
                  id: "legacy-manager",
                  organizationId: organization.id,
                  accountId: user.id,
                  name: "Organizador de demonstração",
                  email: user.email,
                  role: "ORGANIZER",
                  active: true,
                  functionName: null,
                  canEdit: true,
                },
              ],
        administrators:
          manager === "ADMIN"
            ? [
                {
                  id: user.id,
                  name: "Administrador de demonstração",
                  email: user.email,
                  platformAdmin: true,
                  revision: 1,
                },
              ]
            : [],
        departments: [
          { id: "angels", eventId: event.id, name: "ANJOS", capacity: 30 },
          {
            id: "guardians",
            eventId: event.id,
            name: "ANJOS GUARDIÕES",
            capacity: 10,
          },
        ],
        camperTeams: [
          {
            id: "blue",
            eventId: event.id,
            campaignId: "campers",
            name: "Equipe Azul",
            capacity: 12,
          },
        ],
        participants,
        grants,
        pagination: { page: 1, pageSize: 50, total: participants.length },
        capabilities: {
          canManagePlatform: manager === "ADMIN",
          canManageOrganization: manager !== "GENERAL_COORDINATOR",
          canConfigureAngelsDepartment: manager !== "GENERAL_COORDINATOR",
          grantableRoles:
            manager === "GENERAL_COORDINATOR" ? roles.slice(1) : roles,
        },
      });
      const subject = (kind, id) => {
        const participant = participants.find((person) =>
          kind === "ACCOUNT" ? person.accountId === id : person.id === id,
        );
        const own = grants.filter(
          (grant) =>
            grant.sourceRegistrationId === participant?.id ||
            grant.accountId === id,
        );
        return {
          subject: {
            id,
            kind,
            accountId:
              participant?.accountId ?? (kind === "ACCOUNT" ? id : null),
            name: participant?.name ?? "Administrador de demonstração",
            email: participant?.accountId ? "bruno@example.test" : null,
          },
          bindings: [
            ...(participant
              ? [
                  {
                    id: participant.id,
                    kind: "PARTICIPATION",
                    role: participant.kind,
                    label:
                      participant.kind === "VOLUNTEER"
                        ? "Servo · ANJOS"
                        : "Campista · Equipe Azul",
                    scope: event.name,
                    status: "ACTIVE",
                  },
                ]
              : []),
            ...own.map((grant) => ({
              id: grant.id,
              grantId: grant.id,
              kind: "COORDINATION",
              role: grant.role,
              label:
                grant.role === "TEAM_COORDINATOR"
                  ? "Coordenação · Equipe Azul"
                  : "Coordenação · ANJOS",
              scope: event.name,
              status: grant.status,
              revision: grant.revision,
            })),
          ],
          permissions: [
            {
              label: "Consultar campistas da Equipe Azul",
              allowed: Boolean(participant?.accountId),
              scope: "Equipe Azul",
              source: "Vínculo explícito de coordenação",
            },
            {
              label: "Consultar saúde",
              allowed: false,
              scope: "Evento",
              source: "O cargo não concede acesso à saúde",
            },
          ],
          history: [
            {
              id: "audit-fixture",
              action: "Cargo atribuído",
              actor: "Organizador de demonstração",
              origin: "USER",
              createdAt: "2026-12-08T15:00:00Z",
              before: null,
              after: { status: own[0]?.status ?? "ACTIVE" },
            },
          ],
        };
      };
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
          if (url.pathname.endsWith("/user"))
            return json(route, user, 200, headers);
          return route.abort();
        }
        if (url.hostname !== new URL(target).hostname) return route.abort();
        if (new URL(route.request().url()).pathname === "/api/v1/platform-info")
          return route.fulfill({ json: { name: "FAC" } });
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
              platformAdmin: manager === "ADMIN",
              profile: {},
            },
            organizations:
              manager === "ORGANIZER"
                ? [
                    {
                      id: "member",
                      organizationId: organization.id,
                      accountId: user.id,
                      organization,
                      role: "ORGANIZER",
                      active: true,
                      healthEventIds: [],
                    },
                  ]
                : [],
            scopedAccessEnabled: true,
            scopeOrganizations: [
              {
                organizationId: organization.id,
                organization,
                membership: null,
                authorization: {
                  roleLabel:
                    manager === "GENERAL_COORDINATOR"
                      ? "Coordenação geral"
                      : "Organizador",
                  scopedRole:
                    manager === "GENERAL_COORDINATOR" ? manager : null,
                  permissions:
                    manager === "GENERAL_COORDINATOR" ? [] : permissionActions,
                  eventPermissions: { [event.id]: permissionActions },
                  visibleEventIds: [event.id],
                  departmentIds: [],
                  camperTeamIds: [],
                  canManageAccess: true,
                },
              },
            ],
            accessManagement: {
              available: true,
              canManage: true,
              managerKind: manager,
              organizationIds: [organization.id],
              eventIds: [event.id],
            },
          });
        if (url.pathname === "/api/v1/access-management") {
          const result = data();
          treeQueries.push(url.searchParams);
          const needle = url.searchParams
            .get("q")
            ?.toLocaleLowerCase("pt-BR")
            .trim();
          if (url.searchParams.get("includeRegistrations") !== "true") {
            result.participants = [];
          } else if (needle) {
            result.participants = result.participants.filter((person) =>
              `${person.name} ${person.protocol} ${person.accountId === "bruno" ? "bruno@example.test" : ""}`
                .toLocaleLowerCase("pt-BR")
                .includes(needle),
            );
          }
          result.pagination.total = result.participants.length;
          return json(route, result);
        }
        if (url.pathname.startsWith("/api/v1/access-management/subjects/")) {
          const parts = url.pathname.split("/");
          return json(route, subject(parts.at(-2), parts.at(-1)));
        }
        if (
          url.pathname ===
            `/api/v1/organizations/${organization.id}/events/${event.id}/access-settings` &&
          request.method() === "PUT"
        ) {
          const body = request.postDataJSON();
          writes.push({ method: request.method(), path: url.pathname, body });
          assert.equal(body.revision, settingsRevision);
          settingsRevision += 1;
          return json(
            route,
            {
              error: {
                code: "CONFLICT",
                message:
                  "A configuração foi alterada por outro gestor. Recarregue e revise.",
              },
            },
            409,
          );
        }
        if (
          url.pathname.startsWith(
            `/api/v1/organizations/${organization.id}/events/${event.id}/access-grants`,
          )
        ) {
          const body = request.postDataJSON();
          writes.push({ method: request.method(), path: url.pathname, body });
          if (
            request.method() === "POST" &&
            url.pathname.endsWith("access-grants")
          ) {
            const person = participants.find(
              (item) => item.id === body.sourceRegistrationId,
            );
            const created = {
              ...initialGrants[1],
              ...body,
              id: "grant-new",
              name: person.name,
              sourceRegistrationId: person.id,
              departmentId: body.departmentId ?? null,
              camperTeamId: body.camperTeamId ?? null,
              revision: 1,
            };
            grants.push(created);
            return json(route, created, 201);
          }
          const grant = grants.find(
            (item) =>
              item.id ===
              url.pathname.split("/").find((part) => part.startsWith("grant-")),
          );
          assert(grant, "Concessão fictícia não encontrada");
          assert.equal(
            body.revision,
            grant.revision,
            "Toda alteração deve enviar a revisão atual",
          );
          if (request.method() === "DELETE") {
            grant.status = "REVOKED";
            grant.effective = false;
            grant.revision += 1;
            return json(route, grant);
          }
          if (url.pathname.endsWith("/activate")) {
            assert(grant.accountId, "Nunca ativar sem conta");
            grant.status = "ACTIVE";
            grant.effective = true;
            grant.revision += 1;
            return json(route, grant);
          }
        }
        if (url.pathname.startsWith("/api/")) {
          unexpected.push(`${request.method()} ${url.pathname}`);
          return json(
            route,
            { error: { message: "API não prevista no percurso fictício" } },
            404,
          );
        }
        return route.continue();
      });
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(error.message));
      const entry =
        manager === "ADMIN"
          ? `/admin/acessos?organizacao=${organization.id}&evento=${event.id}`
          : `/organizacao/${organization.id}/acessos?evento=${event.id}`;
      await page.goto(`${target}${entry}`, { waitUntil: "networkidle" });
      await expect(
        page.getByRole("heading", { name: "Gestão de acessos", exact: true }),
      ).toBeVisible();
      await expect(
        page
          .getByRole("banner")
          .getByRole("link", { name: "FAC", exact: true }),
      ).toBeVisible();
      if (!mobile)
        await expect(
          page.getByRole("link", { name: "Minha paróquia", exact: true }),
        ).toHaveAttribute("href", `/organizacao/${organization.id}`);
      const showAll = page.getByRole("button", {
        name: "Carregar todos os inscritos",
        exact: true,
      });
      const hideOthers = page.getByRole("button", {
        name: "Ocultar demais inscritos",
        exact: true,
      });
      const expandBranch = async (name) => {
        const toggle = page.getByRole("button", {
          name: new RegExp(`^(?:Expandir|Recolher) ${name}$`),
        });
        await expect(toggle).toBeVisible();
        if ((await toggle.getAttribute("aria-expanded")) === "false")
          await toggle.click();
      };
      await expandBranch("ANJOS");
      await expandBranch("Equipe Azul");
      const bruno = page.getByRole("button", {
        name: /Ver permissões de Bruno Costa/,
      });
      const camila = page.getByRole("button", {
        name: /Ver permissões de Camila Campista/,
      });
      await expect(bruno).toHaveCount(1);
      await expect(camila).toHaveCount(0);
      assert(treeQueries.length > 0);
      assert(
        treeQueries.every(
          (query) => query.get("includeRegistrations") === "false",
        ),
      );
      await showAll.click();
      await expect(hideOthers).toBeVisible();
      await expandBranch("ANJOS");
      await expandBranch("Equipe Azul");
      await expect(bruno).toHaveCount(2);
      await expect(camila).toBeVisible();
      assert.equal(treeQueries.at(-1).get("includeRegistrations"), "true");
      assert.equal(writes.length, 0);
      const skip = page.getByRole("link", {
        name: "Ir para o conteúdo",
        exact: true,
      });
      await expect(skip).toHaveCSS("clip-path", "inset(50%)");
      await skip.focus();
      await expect(skip).toHaveCSS("clip-path", "none");
      await skip.blur();
      if (mobile)
        await page.screenshot({
          path: resolve(
            directory,
            `access-${manager.toLowerCase()}-mobile-tree.png`,
          ),
          fullPage: true,
        });
      await bruno.last().click();
      await expect(
        page.getByRole("heading", { name: "Bruno Costa", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Servo · ANJOS", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Coordenação · Equipe Azul", { exact: true }),
      ).toBeVisible();
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
        "Sem overflow horizontal",
      );
      const label = `${manager.toLowerCase()}-${mobile ? "mobile" : "desktop"}`;
      await page.screenshot({
        path: resolve(directory, `access-${label}.png`),
        fullPage: !mobile,
      });
      if (mobile) {
        assert.equal(
          await page
            .getByRole("dialog", { name: "Permissões da pessoa", exact: true })
            .evaluate((element) =>
              Math.round(element.getBoundingClientRect().top),
            ),
          0,
          "Modal ocupa a tela no celular",
        );
        await expect(
          page.getByRole("dialog", {
            name: "Permissões da pessoa",
            exact: true,
          }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(bruno.last()).toBeFocused();
      } else {
        await page
          .getByRole("button", { name: "Recolher ANJOS", exact: true })
          .click();
        await expect(bruno).toHaveCount(1);
        await page
          .getByRole("button", { name: "Expandir ANJOS", exact: true })
          .click();
      }
      await page
        .getByRole("button", {
          name: /Ver permissões de Pedro sem conta.*Coordenação de departamento/,
        })
        .click();
      await expect(
        page.getByRole("button", { name: "Ativar acesso", exact: true }),
      ).toBeDisabled();
      await expect(
        page.getByText("Sem conta vinculada · nenhum acesso efetivo", {
          exact: true,
        }),
      ).toBeVisible();
      if (mobile) await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: "Novo vínculo", exact: true })
        .click();
      const editor = page.getByRole("dialog", {
        name: "Novo vínculo de coordenação",
        exact: true,
      });
      if (manager === "GENERAL_COORDINATOR")
        await expect(
          editor.getByRole("option", {
            name: "Coordenação geral",
            exact: true,
          }),
        ).toHaveCount(0);
      await editor.getByLabel(/^Cargo/).selectOption("TEAM_COORDINATOR");
      await editor.getByLabel(/^Inscrição de servo/).selectOption("pedro-reg");
      await editor.getByLabel(/^Equipe de campistas/).selectOption("blue");
      await editor
        .getByRole("button", { name: "Reservar cargo", exact: true })
        .click();
      await expect(
        page.getByText(/Cargo reservado\. Nenhum acesso foi liberado/),
      ).toBeVisible();
      const reserve = writes.find((write) =>
        write.path.endsWith("access-grants"),
      );
      assert.equal(reserve.body.status, "PENDING_ACCOUNT");
      assert.equal(reserve.body.sourceRegistrationId, "pedro-reg");
      assert.equal(reserve.body.accountId, undefined);
      await page
        .getByRole("button", {
          name: /Ver permissões de Bruno Costa.*Coordenação de equipe/,
        })
        .click();
      await expect(
        page.getByRole("heading", { name: "Bruno Costa", exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Revogar", exact: true }).click();
      const confirm = page.getByRole("dialog", {
        name: "Revogar acesso",
        exact: true,
      });
      await confirm
        .getByRole("button", { name: "Confirmar", exact: true })
        .click();
      await expect(
        page.getByText("Acesso revogado. O histórico foi preservado.", {
          exact: true,
        }),
      ).toBeVisible();
      assert.equal(
        writes.find((write) => write.method === "DELETE").body.revision,
        3,
      );
      if (manager !== "GENERAL_COORDINATOR") {
        if (mobile) await page.keyboard.press("Escape");
        await page
          .getByText("Departamento de origem dos coordenadores de equipe", {
            exact: true,
          })
          .click();
        await page
          .getByLabel("Departamento ANJOS", { exact: true })
          .selectOption("guardians");
        await page
          .getByRole("button", { name: "Salvar departamento", exact: true })
          .click();
        await expect(
          page.getByText(
            "A configuração foi alterada por outro gestor. Recarregue e revise.",
            { exact: true },
          ),
        ).toBeVisible();
        await expect(
          page.getByLabel("Departamento ANJOS", { exact: true }),
        ).toHaveValue("angels");
        assert.equal(
          writes.find((write) => write.method === "PUT").body.revision,
          4,
        );
      }
      assert.equal(
        writes.length,
        manager === "GENERAL_COORDINATOR" ? 2 : 3,
        "Somente alterações explícitas de vínculo e configuração; sem conta, ativação ou mensagens",
      );
      if (mobile && (await page.getByRole("dialog").count()))
        await page.keyboard.press("Escape");
      await page
        .getByLabel("Pesquisar pessoa", { exact: true })
        .fill("BRUNO@EXAMPLE.TEST");
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("q") === "BRUNO@EXAMPLE.TEST",
      );
      await expect(
        page.getByRole("button", { name: /Ver permissões de Bruno Costa/ }),
      ).toHaveCount(2);
      await expect(
        page.getByRole("button", { name: /Ver permissões de Pedro sem conta/ }),
      ).toHaveCount(0);
      const search = page.getByLabel("Pesquisar pessoa", { exact: true });
      const fullQueryCount = () =>
        treeQueries.filter(
          (query) => query.get("includeRegistrations") === "true",
        ).length;
      await expect
        .poll(() =>
          treeQueries.some(
            (query) =>
              query.get("includeRegistrations") === "true" &&
              query.get("q") === "BRUNO@EXAMPLE.TEST",
          ),
        )
        .toBe(true);
      const fullBeforeHide = fullQueryCount();
      await hideOthers.click();
      await expect(bruno).toHaveCount(1);
      await expect(search).toHaveValue("BRUNO@EXAMPLE.TEST");
      assert.equal(fullQueryCount(), fullBeforeHide);
      await showAll.click();
      await expect(bruno).toHaveCount(2);
      await expect(search).toHaveValue("BRUNO@EXAMPLE.TEST");
      const latestFull = treeQueries.findLast(
        (query) => query.get("includeRegistrations") === "true",
      );
      assert.equal(latestFull.get("q"), "BRUNO@EXAMPLE.TEST");
      await page.getByLabel("Pesquisar pessoa", { exact: true }).fill("ANJOS");
      await expect(
        page.getByText("Nenhum vínculo encontrado", { exact: true }),
      ).toBeVisible();
      assert.deepEqual(unexpected, []);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  console.info(
    "Gestão de acessos validada no computador e no celular: árvore de coordenação inicial, inclusão e ocultação dos inscritos com a pesquisa preservada, vínculos da mesma conta, reserva, revogação e foco. Serviços inteiramente fictícios.",
  );
} finally {
  await browser.close();
}
