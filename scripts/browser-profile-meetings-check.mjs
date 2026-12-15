import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, expect } from "@playwright/test";

// Test-only Auth/API fixtures. No real account, registration, access grant,
// email, or analytics record is read or changed by this script.
const target = process.env.PREVIEW_URL ?? "http://127.0.0.1:5198";
const origin = new URL(target).origin;
if (!["localhost", "127.0.0.1"].includes(new URL(target).hostname))
  throw new Error("Use somente a prévia local.");

const authHost = "auth.encontro.invalid";
const accountId = "00000000-0000-4000-8000-000000000001";
const organizationId = "00000000-0000-4000-8000-000000000002";
const eventId = "00000000-0000-4000-8000-000000000003";
const campaignId = "00000000-0000-4000-8000-000000000004";
const organization = {
  id: organizationId,
  slug: "paroquia-do-teste",
  name: "Paróquia do teste de encontros",
  kind: "PARISH",
  city: "Loanda",
  state: "PR",
  active: true,
};
const event = {
  id: eventId,
  slug: "encontro-do-teste",
  organizationId,
  organization,
  name: "Encontro do teste",
  imageUrl: "/__fixture/event-art.svg",
  imageThumbnailUrl: "/__fixture/event-art.svg",
  description: "Informações públicas do encontro usado na verificação.",
  type: { name: "Acampamento" },
  location: "Comunidade de teste",
  city: "Loanda",
  startsAt: "2027-02-05T00:00:00.000Z",
  endsAt: "2027-02-09T00:00:00.000Z",
  status: "PUBLISHED",
  campaigns: [
    {
      id: campaignId,
      kind: "VOLUNTEER",
      opensAt: "2026-01-01T00:00:00Z",
      closesAt: "2027-02-01T00:00:00Z",
      paused: false,
      open: false,
      capacity: 20,
      allowWaitlist: false,
    },
  ],
  teams: [],
};
const profile = { name: "Pessoa do Teste", city: "Loanda" };
const user = {
  id: accountId,
  email: "pessoa@example.test",
  email_confirmed_at: "2026-01-01T12:00:00Z",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
};
const issuedAt = Math.floor(Date.now() / 1000);
const session = {
  access_token: [
    Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url"),
    Buffer.from(
      JSON.stringify({
        sub: accountId,
        aud: "authenticated",
        role: "authenticated",
        email: user.email,
        amr: [{ method: "password", timestamp: issuedAt }],
        exp: issuedAt + 3600,
        iat: issuedAt,
      }),
    ).toString("base64url"),
    "fixture",
  ].join("."),
  refresh_token: "fixture",
  expires_in: 3600,
  expires_at: issuedAt + 3600,
  token_type: "bearer",
  user,
};
const scenarios = [
  "participant",
  "general-coordinator",
  "team-coordinator",
  "cancelled-coordinator",
  "another-event",
  "another-organization",
  "organizer",
  "administrator",
];
const fullPermissions = [
  "organization.manage",
  "event.read",
  "event.manage",
  "registration.read",
  "registration.decide",
  "meeting.read",
  "meeting.manage",
];
const eventPermissions = ["event.read", "registration.read", "meeting.read"];
const metrics = {
  total: 2,
  byStatus: {
    RECEIVED: 0,
    REVIEW: 0,
    APPROVED: 1,
    CONFIRMED: 1,
    WAITLIST: 0,
    REJECTED: 0,
    CANCELLED: 0,
  },
  candidateGoing: 1,
};
const summary = {
  eventId,
  generatedAt: new Date().toISOString(),
  presenceAvailable: true,
  totals: metrics,
  campaigns: [{ ...metrics, id: campaignId, kind: "VOLUNTEER" }],
  departmentsAvailable: true,
  departments: [],
};
const browser = await chromium.launch({
  headless: true,
  ...(process.platform === "win32"
    ? {
        executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
      }
    : {}),
});
mkdirSync(".local/screenshots", { recursive: true });
try {
  for (const mobile of [false, true]) {
    for (const scenario of scenarios) {
      const manages = [
        "general-coordinator",
        "team-coordinator",
        "cancelled-coordinator",
        "organizer",
        "administrator",
      ].includes(scenario);
      const limited = ["team-coordinator", "cancelled-coordinator"].includes(
        scenario,
      );
      const scoped = scenario !== "organizer";
      const authorizedEvent =
        scenario === "another-event" ? "another-event" : eventId;
      const scopeOrganization =
        scenario === "another-organization"
          ? { ...organization, id: "another-org", slug: "outra-paroquia" }
          : organization;
      const authorization = {
        roleLabel: limited ? "Coordenação de equipe" : "Coordenação geral",
        scopedRole: limited ? "TEAM_COORDINATOR" : "GENERAL_COORDINATOR",
        permissions: scenario === "administrator" ? fullPermissions : [],
        eventPermissions: {
          [authorizedEvent]: limited
            ? eventPermissions
            : [...eventPermissions, "registration.decide"],
        },
        visibleEventIds: [authorizedEvent],
        departmentIds: [],
        camperTeamIds: limited ? ["blue"] : [],
        canManageAccess: false,
      };
      const scope = {
        organizationId: scopeOrganization.id,
        organization: scopeOrganization,
        membership: null,
        authorization,
      };
      const membership = {
        id: "membership",
        organizationId,
        accountId,
        organization,
        role: "ORGANIZER",
        active: true,
        healthEventIds: [],
      };
      const access = {
        account: {
          id: accountId,
          email: user.email,
          profile,
          platformAdmin: scenario === "administrator",
        },
        organizations: scenario === "organizer" ? [membership] : [],
        scopedAccessEnabled: scoped,
        scopeOrganizations: [
          "participant",
          "administrator",
          "organizer",
        ].includes(scenario)
          ? []
          : [scope],
      };
      const errors = [],
        reads = [];
      const context = await browser.newContext({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1366, height: 900 },
      });
      await context.addInitScript(
        (value) =>
          localStorage.setItem("sb-auth-auth-token", JSON.stringify(value)),
        session,
      );
      await context.route("**/*", async (route) => {
        const req = route.request(),
          url = new URL(req.url()),
          path = url.pathname;
        const json = (value) => route.fulfill({ json: value });
        if (url.hostname === authHost) {
          if (req.method() === "OPTIONS")
            return route.fulfill({
              status: 204,
              headers: {
                "access-control-allow-origin": "*",
                "access-control-allow-headers":
                  "authorization,apikey,content-type,x-client-info,x-supabase-api-version",
                "access-control-allow-methods": "GET,OPTIONS",
              },
            });
          assert.equal(req.method(), "GET", "Auth não pode ser alterado.");
          return route.fulfill({
            json: user,
            headers: { "access-control-allow-origin": "*" },
          });
        }
        if (path.startsWith("/api/")) {
          if (path === "/api/v1/public/site-visits")
            return route.fulfill({ status: 204, body: "" });
          assert.equal(
            req.method(),
            "GET",
            "O percurso não pode alterar dados.",
          );
          reads.push(path);
          if (path === "/api/v1/platform-info") return json({ name: "FAC" });
          if (path === "/api/v1/config")
            return json({
              supabaseUrl: `https://${authHost}`,
              supabaseAnonKey: "sb_publishable_test",
              scopedAccessEnabled: scoped,
              eventsEnabled: true,
              eventManagementEnabled: true,
              volunteerRegistrationsEnabled: true,
              volunteerRegistrationsReady: true,
              camperRegistrationsEnabled: true,
              camperRegistrationsReady: true,
              meetingsEnabled: true,
              meetingsReady: true,
            });
          if (path === "/api/v1/me/access") return json(access);
          if (path === "/api/v1/me/event-medals") return json([]);
          if (path === "/api/v1/me/platform-achievements")
            return json({ pioneer: true, volunteerEvents: 4, camperEvents: 0 });
          if (path === "/api/v1/me/profile")
            return json({ id: accountId, email: user.email, profile });
          if (path === "/api/v1/me/registrations")
            return json([
              {
                id: "registration",
                protocol: "INS-TESTE-001",
                status:
                  scenario === "cancelled-coordinator"
                    ? "CANCELLED"
                    : "CONFIRMED",
                snapshot: { name: profile.name },
                createdAt: "2026-12-01T12:00:00Z",
                team: null,
                campaign: { kind: "VOLUNTEER", event },
              },
            ]);
          if (
            path === `/api/v1/public/events/${event.slug}` ||
            path === `/api/v1/public/events/${event.id}`
          )
            return json(event);
          if (path.startsWith("/api/v1/organizations/resolve/"))
            return json({ id: organizationId, slug: organization.slug });
          if (
            path ===
            `/api/v1/organizations/${organizationId}/authorization-context`
          )
            return json({
              organizationId,
              organization,
              membership: null,
              authorization,
            });
          if (path === `/api/v1/organizations/${organizationId}/events`)
            return json([event]);
          if (
            path ===
            `/api/v1/organizations/${organizationId}/events/${eventId}/registration-summary`
          )
            return json(summary);
          errors.push(`${req.method()} ${path}`);
          return route.fulfill({ status: 404, json: {} });
        }
        if (
          url.origin === origin &&
          url.pathname === "/__fixture/event-art.svg"
        )
          return route.fulfill({
            contentType: "image/svg+xml",
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="360"><rect width="900" height="360" fill="#152d49"/><path d="M0 360L350 100L600 360L760 170L900 360" fill="#556b67"/><text x="450" y="100" text-anchor="middle" fill="#f5d79d" font-size="40" font-family="sans-serif">Encontro da comunidade</text></svg>',
          });
        if (url.origin === origin) return route.continue();
        return route.abort();
      });
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`${target}/meu-perfil`);
      await expect(
        page.getByRole("heading", { name: "Meus encontros" }),
      ).toBeVisible();
      const card = page.locator(".profile-event-card");
      await expect(card).toHaveCount(1);
      await expect(
        card.getByRole("img", { name: `Capa do evento ${event.name}` }),
      ).toBeVisible();
      await expect
        .poll(() =>
          card
            .locator("img")
            .evaluate((image) => image.complete && image.naturalWidth > 0),
        )
        .toBe(true);
      await expect(card).toHaveAttribute(
        "href",
        manages
          ? `/organizacao/${organization.slug}?evento=${event.slug}`
          : `/eventos/${event.slug}`,
      );
      if (scenario === "cancelled-coordinator")
        await expect(
          card.getByText("Cancelada", { exact: true }),
        ).toBeVisible();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "O perfil não pode ter rolagem horizontal.",
      );
      if (mobile && scenario === "participant") {
        for (const width of [320, 390, 430, 768]) {
          await page.setViewportSize({ width, height: 1000 });
          await expect(card).toBeVisible();
          assert(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            `O card de Meus encontros precisa caber em ${width}px.`,
          );
          if (width === 320)
            await page.screenshot({
              path: ".local/screenshots/profile-meetings-card-320.png",
              fullPage: true,
            });
        }
        await page.setViewportSize({ width: 390, height: 844 });
      }
      await card.focus();
      if (["participant", "team-coordinator"].includes(scenario))
        await page.screenshot({
          path: `.local/screenshots/profile-meetings-card-${scenario}-${mobile ? "mobile" : "desktop"}.png`,
          fullPage: true,
        });
      await page.keyboard.press("Enter");
      if (manages) {
        await expect(page).toHaveURL(
          `${target}/organizacao/${organization.slug}?evento=${event.slug}`,
        );
        await expect(
          page.getByRole("heading", { name: "Visão geral", exact: true }),
        ).toBeVisible();
        await expect(page.getByLabel("Evento", { exact: true })).toHaveValue(
          event.slug,
        );
        await expect
          .poll(
            () =>
              reads.includes(
                `/api/v1/organizations/${organizationId}/events/${eventId}/registration-summary`,
              ),
            { message: "A visão geral deve consultar o evento selecionado." },
          )
          .toBe(true);
        await expect(
          page.getByRole("link", {
            name: "Inscritos: 2. Ver inscrições",
            exact: true,
          }),
        ).toBeVisible();
        if (limited || scenario === "general-coordinator") {
          await expect(
            page.getByRole("link", { name: "Funções", exact: true }),
          ).toHaveCount(0);
          await expect(
            page.getByRole("link", { name: "Membros e convites", exact: true }),
          ).toHaveCount(0);
          await expect(
            page.getByRole("link", { name: "Cuidados de saúde", exact: true }),
          ).toHaveCount(0);
          await expect(
            page.getByRole("button", {
              name: "Editar informações",
              exact: true,
            }),
          ).toHaveCount(0);
        }
      } else {
        await expect(page).toHaveURL(`${target}/eventos/${event.slug}`);
        await expect(
          page.getByRole("heading", { name: event.name, exact: true }),
        ).toBeVisible();
        assert(
          !reads.some((path) => path.includes("/registration-summary")),
          "Participantes não consultam o resumo administrativo.",
        );
      }
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      await page.screenshot({
        path: `.local/screenshots/profile-meetings-${scenario}-${mobile ? "mobile" : "desktop"}.png`,
        fullPage: true,
      });
      assert.deepEqual(errors, []);
      await context.close();
      console.log(
        `Meus encontros ${scenario} ${mobile ? "celular" : "computador"}: destino e permissões conferidos.`,
      );
    }
  }
} finally {
  await browser.close();
}
