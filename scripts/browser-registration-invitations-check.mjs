import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, expect } from "@playwright/test";
import { defaultLayout } from "@fac/form-layout";
import sharp from "sharp";

// Interface real, dados fictícios e rede interceptada. Nunca usa a base de produção.
const target = process.env.PREVIEW_URL ?? "http://127.0.0.1:5174";
assert(["127.0.0.1", "localhost"].includes(new URL(target).hostname));
const origin = new URL(target).origin;
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const orgId = id(1),
  eventId = id(2),
  campaignId = id(3),
  teamId = id(4),
  invitationId = id(5),
  draftId = id(6),
  photoId = id(11);
const photoPng = await sharp({
  create: { width: 120, height: 120, channels: 3, background: "#6553c7" },
})
  .png()
  .toBuffer();
const base = `/api/v1/organizations/${orgId}/campaigns/${campaignId}/registration-invitations`;
const organization = {
  id: orgId,
  name: "Comunidade fictícia",
  kind: "PARISH",
  active: true,
  city: "Loanda",
  state: "PR",
};
const authHost = "auth.avulsas.invalid";
const user = {
  id: id(7),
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
const membership = {
  id: id(8),
  accountId: user.id,
  organizationId: orgId,
  organization,
  role: "ORGANIZER",
  active: true,
  healthEventIds: [],
};
const permissions = [
  "organization.manage",
  "event.read",
  "registration.read",
  "registration.decide",
  "registration.assign",
  "team.manage",
];
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "chrome",
});
mkdirSync(".local/screenshots", { recursive: true });
try {
  for (const width of [1536, 390, 320])
    for (const kind of ["VOLUNTEER", "CAMPER"]) {
      const showPhoto = width === 1536;
      const label = kind === "CAMPER" ? "Equipe" : "Departamento";
      const team = {
        id: teamId,
        name: kind === "CAMPER" ? "Equipe Verde" : "SECRETARIA",
        capacity: 10,
        occupied: 2,
        available: 8,
        eventId,
        campaignId,
      };
      const config = {
        askCpf: false,
        askAddress: false,
        askShirt: false,
        questions: [],
        terms: "Termos fictícios da inscrição",
      };
      config.layout = defaultLayout(config, kind);
      for (const step of config.layout.steps)
        for (const field of step.fields)
          field.hidden = ![
            "base:name",
            "base:phone",
            "base:birthDate",
            "base:termsAccepted",
            "base:guardian",
            ...(showPhoto ? ["base:photoAssetId"] : []),
          ].includes(field.key);
      const form = {
        id: id(9),
        version: 1,
        publishedAt: "2026-12-01T12:00:00Z",
        config,
      };
      const event = {
        id: eventId,
        organizationId: orgId,
        name: "FAC fictício",
        status: "PUBLISHED",
        startsAt: "2027-02-05",
        endsAt: "2027-02-09",
        city: "Loanda",
        location: "Local fictício",
        description: "Teste",
        organization,
        type: { name: "FAC" },
        campaigns: [],
        teams: kind === "VOLUNTEER" ? [team] : [],
      };
      const campaign = {
        id: campaignId,
        eventId,
        kind,
        paused: true,
        open: false,
        opensAt: "2026-01-01",
        closesAt: "2026-01-02",
        capacity: 100,
        allowWaitlist: false,
        form,
        event,
      };
      event.campaigns = [{ ...campaign, event: undefined }];
      const state = {
        item: null,
        token: "A".repeat(43),
        submitted: false,
        payload: {},
        writes: 0,
        openCalls: 0,
      };
      const expiresAt = new Date(Date.now() + 15 * 86400000).toISOString();
      const draft = () => ({
        id: draftId,
        campaignId,
        form,
        submitted: state.submitted,
        payload: state.payload,
        health: {},
        expiresAt,
        ...(state.submitted
          ? {
              registration: {
                id: id(10),
                protocol: "INS-FICTICIA-AVULSA",
                status: "APPROVED",
                team,
              },
            }
          : {}),
      });
      const contexts = [];
      const setup = async (authenticated) => {
        const context = await browser.newContext({
          viewport: { width, height: 1000 },
          locale: "pt-BR",
        });
        contexts.push(context);
        if (authenticated)
          await context.addInitScript(
            ({ session }) => {
              localStorage.setItem(
                "sb-auth-auth-token",
                JSON.stringify(session),
              );
            },
            { session },
          );
        await context.grantPermissions(["clipboard-read", "clipboard-write"], {
          origin,
        });
        await context.route("**/*", async (route) => {
          const request = route.request(),
            url = new URL(request.url()),
            method = request.method();
          const body = () => request.postDataJSON();
          const json = (data, status = 200, headers = {}) =>
            route.fulfill({
              status,
              headers,
              contentType: "application/json",
              body: JSON.stringify(data),
            });
          const error = (message, status = 409) =>
            json({ error: { message } }, status);
          if (url.hostname === authHost) {
            const headers = {
              "access-control-allow-origin": "*",
              "access-control-allow-headers":
                "authorization,apikey,content-type,x-client-info,x-supabase-api-version",
              "access-control-allow-methods": "GET,POST,OPTIONS",
            };
            return method === "OPTIONS"
              ? route.fulfill({ status: 204, headers })
              : json(
                  url.pathname.endsWith("/user") ? user : session,
                  200,
                  headers,
                );
          }
          if (new URL(route.request().url()).pathname === "/api/v1/platform-info")
            return route.fulfill({ json: { name: "FAC" } });
          if (url.pathname === "/api/v1/config")
            return json({
              supabaseUrl: authenticated ? `https://${authHost}` : null,
              supabaseAnonKey: authenticated ? "sb_publishable_fixture" : null,
              eventsEnabled: true,
              eventManagementEnabled: true,
              scopedAccessEnabled: true,
              registrationInvitationsReady: true,
              volunteerRegistrationsEnabled: true,
              volunteerRegistrationsReady: true,
              camperRegistrationsEnabled: true,
              camperRegistrationsReady: true,
            });
          if (url.pathname === "/api/v1/me/access")
            return json({
              account: { ...user, profile: {}, platformAdmin: false },
              organizations: [membership],
              scopedAccessEnabled: true,
              scopeOrganizations: [
                {
                  organizationId: orgId,
                  organization,
                  membership,
                  authorization: {
                    roleLabel: "Organizador",
                    scopedRole: null,
                    permissions,
                    eventPermissions: {},
                    visibleEventIds: null,
                    departmentIds: [],
                    camperTeamIds: [],
                    canManageAccess: true,
                  },
                },
              ],
            });
          if (url.pathname === `/api/v1/organizations/${orgId}/events`)
            return json([event]);
          if (
            url.pathname ===
            `/api/v1/organizations/${orgId}/campaigns/${campaignId}/teams`
          )
            return json([team]);
          if (url.pathname === base && method === "GET")
            return json({
              items: state.item ? [state.item] : [],
              total: state.item ? 1 : 0,
              page: 1,
              pageSize: 20,
            });
          if (url.pathname === base && method === "POST") {
            state.item = {
              id: invitationId,
              name: body().name,
              phone: body().phone ?? null,
              teamId,
              team,
              status: "PENDING",
              expiresAt,
              revision: 0,
              registration: null,
            };
            state.payload = { name: state.item.name };
            return json(state.item, 201);
          }
          if (url.pathname === `${base}/${invitationId}/share`)
            return json({
              link: `${origin}/completar-inscricao/${invitationId}#token=${state.token}`,
              message: `Olá! Complete sua inscrição: ${origin}/completar-inscricao/${invitationId}#token=${state.token}`,
              whatsappLink: null,
              expiresAt,
            });
          if (url.pathname === `${base}/${invitationId}/renew`) {
            state.token = "B".repeat(43);
            state.item.revision++;
            return json(state.item);
          }
          if (url.pathname === `${base}/${invitationId}/revoke`) {
            state.item.status = "REVOKED";
            state.item.revision++;
            return json(state.item);
          }
          if (
            url.pathname ===
            `/api/v1/public/registration-invitations/${invitationId}/open`
          ) {
            state.openCalls++;
            if (body().token !== state.token || state.item.status === "REVOKED")
              return error(
                "O link expirou ou foi revogado. Procure a paróquia.",
                401,
              );
            return json({
              credential: { id: draftId, token: state.token, expiresAt },
              campaign,
              draft: draft(),
              invitation: state.item,
            });
          }
          if (url.pathname === `/api/v1/public/drafts/${draftId}`) {
            assert.equal(request.headers()["x-draft-token"], state.token);
            if (method === "PUT") {
              state.payload = body().payload;
              return json({ saved: true });
            }
            return json(draft());
          }
          if (url.pathname === `/api/v1/public/drafts/${draftId}/photo`) {
            assert.equal(showPhoto, true);
            assert.equal(method, "POST");
            assert.equal(request.headers()["x-draft-token"], state.token);
            return json({ id: photoId, url: `${target}/fixture-photo.png` }, 201);
          }
          if (
            url.pathname === `/api/v1/public/drafts/${draftId}/photos/${photoId}`
          ) {
            assert.equal(request.headers()["x-draft-token"], state.token);
            return json({ url: `${target}/fixture-photo.png` });
          }
          if (url.pathname === "/fixture-photo.png") {
            return route.fulfill({ contentType: "image/png", body: photoPng });
          }
          if (url.pathname === `/api/v1/public/drafts/${draftId}/submit`) {
            assert.equal(
              state.payload.photoAssetId,
              showPhoto ? photoId : undefined,
            );
            state.submitted = true;
            state.writes++;
            state.item.status = "COMPLETED";
            state.item.registration = {
              id: id(10),
              protocol: "INS-FICTICIA-AVULSA",
              status: "APPROVED",
              team,
            };
            return json(state.item.registration);
          }
          if (url.pathname.startsWith("/api/"))
            throw new Error(`Consulta não simulada: ${method} ${url.pathname}`);
          if (url.origin !== origin) return route.abort();
          return route.continue();
        });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        return { context, page, errors };
      };
      const screenshot = async (page, name) => {
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          `Overflow ${width}/${kind}/${name}`,
        );
        await page.screenshot({
          path: `.local/screenshots/registration-invitations-${kind.toLowerCase()}-${width}-${name}.png`,
          fullPage: true,
        });
      };
      const admin = await setup(true);
      await admin.page.goto(
        `${origin}/organizacao/${orgId}/inscricoes-avulsas?evento=${eventId}&campaign=${campaignId}`,
      );
      await expect(
        admin.page.getByRole("heading", {
          name: "Inscrição avulsa",
          exact: true,
        }),
      ).toBeVisible();
      await admin.page
        .getByLabel("Nome completo", { exact: false })
        .fill("Mariana de Teste");
      await admin.page
        .getByRole("combobox", { name: label, exact: false })
        .selectOption(teamId);
      await admin.page
        .getByRole("button", { name: "Gerar link", exact: true })
        .click();
      await expect(
        admin.page.getByRole("heading", { name: "Mariana de Teste" }),
      ).toBeVisible();
      await admin.page
        .getByRole("button", { name: "Copiar link", exact: true })
        .click();
      await expect(
        admin.page.getByText("Link copiado.", { exact: true }),
      ).toBeVisible();
      const personalLink = await admin.page.evaluate(() =>
        navigator.clipboard.readText(),
      );
      assert(personalLink.includes(`#token=${state.token}`));
      await screenshot(admin.page, "admin");
      const participant = await setup(false);
      await participant.page.goto(personalLink);
      await expect(
        participant.page.getByRole("button", { name: /Continuar inscrição/ }),
      ).toBeVisible();
      await expect.poll(() => participant.page.url()).not.toContain("#token=");
      await participant.page
        .getByRole("button", { name: /Continuar inscrição/ })
        .click();
      await expect(
        participant.page.getByLabel("Nome completo", { exact: false }),
      ).toHaveValue("Mariana de Teste");
      await participant.page
        .getByLabel("Telefone / WhatsApp", { exact: false })
        .fill("44999998888");
      await participant.page
        .getByLabel("Data de nascimento", { exact: false })
        .fill("1990-01-02");
      await screenshot(participant.page, "preenchimento");
      await participant.page
        .getByRole("button", { name: "Continuar", exact: true })
        .click();
      if (showPhoto) {
        const photoArea = participant.page.getByRole("group", {
          name: "Área para colar foto",
        });
        await photoArea.click();
        await expect(photoArea).toBeFocused();
        try {
          await participant.page.evaluate(async (bytes) => {
            const png = new Blob([new Uint8Array(bytes)], { type: "image/png" });
            await navigator.clipboard.write([
              new ClipboardItem({ "image/png": png }),
            ]);
          }, Array.from(photoPng));
          await photoArea.press("ControlOrMeta+v");
          await participant.page
            .getByRole("button", { name: "Usar esta foto" })
            .click();
        } finally {
          await participant.page.evaluate(
            (link) => navigator.clipboard.writeText(link),
            personalLink,
          );
        }
        await expect(
          participant.page.getByRole("button", { name: "Trocar foto" }),
        ).toBeVisible();
        await participant.page
          .getByRole("button", { name: "Continuar", exact: true })
          .click();
      } else {
        await expect(
          participant.page.getByRole("group", { name: "Área para colar foto" }),
        ).toHaveCount(0);
      }
      await participant.page
        .getByRole("checkbox", { name: /Li e aceito/ })
        .check();
      await expect(
        participant.page.getByText(
          /Sua intenção de presença ficará como “Vou participar”/,
        ),
      ).toBeVisible();
      await participant.page
        .getByRole("button", { name: "Concluir inscrição", exact: true })
        .click();
      await expect(
        participant.page.getByRole("heading", {
          name: "Recebemos sua inscrição!",
        }),
      ).toBeVisible();
      await expect(
        participant.page.getByText("INS-FICTICIA-AVULSA", { exact: true }),
      ).toBeVisible();
      await expect(
        participant.page.getByText(team.name, { exact: true }),
      ).toBeVisible();
      assert.equal(state.writes, 1);
      await screenshot(participant.page, "concluida");
      assert.deepEqual(admin.errors, []);
      assert.deepEqual(participant.errors, []);
      for (const context of contexts) await context.close();
      console.info(
        `Inscrição avulsa ${kind} ${width}px: criação, cópia, preenchimento sem conta e conclusão aprovados.`,
      );
    }
} finally {
  await browser.close();
}
