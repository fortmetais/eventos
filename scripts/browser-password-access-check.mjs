import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, expect } from "@playwright/test";

// Test-only Auth/API responses. No real users, passwords or emails are changed.
const target = process.env.PREVIEW_URL ?? "http://127.0.0.1:5186";
if (!["localhost", "127.0.0.1"].includes(new URL(target).hostname))
  throw new Error("Use somente a prévia local.");
const authHost = "auth.encontro.invalid";
const userId = "00000000-0000-4000-8000-000000000001";
const organization = {
  id: "00000000-0000-4000-8000-000000000002",
  name: "Organização do teste de acesso",
  kind: "PARISH",
  city: "Loanda",
  state: "PR",
  active: true,
};
const invitationToken = "a".repeat(43);
const invitation = `/convite/${invitationToken}`;
const participantInviteId = "00000000-0000-4000-8000-000000000003";
const participantInvitePath = `/cadastro/inscricao/${participantInviteId}`;
const participantToken = "b".repeat(43);
const participantStorageKey = `fac:registration-account-invite:${participantInviteId}`;
const participantPublicApi = `/api/v1/public/registration-account-invitations/${participantInviteId}`;
const participantPrivateApi = `/api/v1/me/registration-account-invitations/${participantInviteId}`;
const temporaryPassword = "Temporaria9";
const personalPassword = "SenhaPessoalDeTeste123";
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
    for (const scenario of [
      "signup",
      "recovery",
      "temporary",
      "participant-new",
      "participant-existing",
    ]) {
      const context = await browser.newContext({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1366, height: 900 },
      });
      let required = scenario === "temporary",
        signupCalls = 0,
        passwordChanges = 0,
        acceptances = 0,
        signIns = 0,
        participantLinks = 0,
        recoveryCallback,
        recoveryToken;
      const errors = [];
      const user = () => ({
        id: userId,
        email: "pessoa@example.test",
        email_confirmed_at: new Date().toISOString(),
        aud: "authenticated",
        role: "authenticated",
        app_metadata: { must_change_password: required },
        user_metadata: {},
      });
      const session = (method = "password") => {
        const now = Math.floor(Date.now() / 1000);
        const access_token = [
          Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url"),
          Buffer.from(
            JSON.stringify({
              sub: userId,
              aud: "authenticated",
              role: "authenticated",
              email: user().email,
              amr: [{ method, timestamp: now }],
              iat: now,
              exp: now + 3600,
            }),
          ).toString("base64url"),
          "fixture",
        ].join(".");
        return {
          access_token,
          token_type: "bearer",
          expires_in: 3600,
          expires_at: now + 3600,
          refresh_token: "fixture",
          user: user(),
        };
      };
      await context.route("**/*", async (route) => {
        const req = route.request(),
          url = new URL(req.url()),
          path = url.pathname;
        const json = (value) =>
          route.fulfill({
            json: value,
            headers:
              url.hostname === authHost
                ? { "access-control-allow-origin": "*" }
                : {},
          });
        if (url.hostname === authHost) {
          if (req.method() === "OPTIONS")
            return route.fulfill({
              status: 204,
              headers: {
                "access-control-allow-origin": "*",
                "access-control-allow-headers":
                  "authorization,apikey,content-type,x-client-info,x-supabase-api-version",
                "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
              },
            });
          if (path.endsWith("/recover")) {
            assert.equal(scenario, "recovery");
            assert.equal(req.postDataJSON().email, user().email);
            recoveryCallback = new URL(url.searchParams.get("redirect_to"));
            assert.equal(recoveryCallback.origin, new URL(target).origin);
            assert.equal(recoveryCallback.pathname, "/nova-senha");
            assert.equal(recoveryCallback.searchParams.get("next"), invitation);
            return json({});
          }
          if (
            path.endsWith("/token") &&
            url.searchParams.get("grant_type") === "password"
          ) {
            const body = req.postDataJSON();
            assert.equal(body.email, user().email);
            assert.equal(
              body.password,
              required ? temporaryPassword : personalPassword,
            );
            signIns++;
            return json(session());
          }
          if (path.endsWith("/user") && req.method() === "GET")
            return json(user());
          if (path.endsWith("/user") && req.method() === "PUT") {
            assert.equal(scenario, "recovery");
            assert.equal(
              req.headers().authorization,
              `Bearer ${recoveryToken}`,
            );
            assert.equal(req.postDataJSON().password, personalPassword);
            passwordChanges++;
            return json(user());
          }
          if (path.endsWith("/logout")) return json({});
          errors.push(`Unexpected Auth ${req.method()} ${path}`);
          return route.fulfill({ status: 400, json: {} });
        }
        if (new URL(route.request().url()).pathname === "/api/v1/platform-info")
          return route.fulfill({ json: { name: "FAC" } });
        if (path === "/api/v1/config")
          return json({
            supabaseUrl: `https://${authHost}`,
            supabaseAnonKey: "sb_publishable_test",
            eventsEnabled: false,
            eventManagementEnabled: false,
          });
        if (path === "/api/v1/public/accounts" && req.method() === "POST") {
          assert.equal(scenario, "signup");
          assert.deepEqual(req.postDataJSON(), {
            email: user().email,
            password: personalPassword,
            invitationToken,
          });
          signupCalls++;
          return route.fulfill({
            status: 201,
            json: { email: user().email, organizationId: organization.id },
          });
        }
        if (
          path === "/api/v1/me/access" &&
          recoveryToken &&
          req.headers().authorization === `Bearer ${recoveryToken}`
        )
          return route.fulfill({
            status: 401,
            json: { error: { message: "Entre com e-mail e senha." } },
          });
        if (path === "/api/v1/me/access")
          return json({
            account: {
              id: userId,
              email: user().email,
              platformAdmin: false,
              profile: {},
            },
            organizations: signupCalls
              ? [
                  {
                    id: "member",
                    organizationId: organization.id,
                    accountId: userId,
                    role: "ORGANIZER",
                    active: true,
                    healthEventIds: [],
                    organization,
                  },
                ]
              : [],
            passwordChangeRequired: required,
          });
        if (path === "/api/v1/me/first-password" && req.method() === "POST") {
          assert(required);
          assert.deepEqual(req.postDataJSON(), { password: personalPassword });
          required = false;
          passwordChanges++;
          return json({ passwordChanged: true, signInAgain: true });
        }
        if (path === participantPublicApi + "/read") {
          assert.equal(req.method(), "POST");
          assert.deepEqual(req.postDataJSON(), { token: participantToken });
          return json({ email: user().email, name: "Participante do teste" });
        }
        if (path === participantPublicApi + "/signup") {
          assert.equal(scenario, "participant-new");
          assert.equal(req.method(), "POST");
          assert.deepEqual(req.postDataJSON(), {
            token: participantToken,
            password: personalPassword,
          });
          participantLinks++;
          return route.fulfill({
            status: 201,
            json: { email: user().email, linked: true },
          });
        }
        if (path === participantPrivateApi + "/accept") {
          assert.equal(scenario, "participant-existing");
          assert.equal(req.method(), "POST");
          assert.match(req.headers().authorization ?? "", /^Bearer /);
          assert.deepEqual(req.postDataJSON(), { token: participantToken });
          participantLinks++;
          return json({ linked: true });
        }
        if (path === "/api/v1/me/profile")
          return json({
            id: userId,
            email: user().email,
            profile: { name: "Participante do teste" },
          });
        if (path === "/api/v1/me/registrations") return json([]);
        if (path === "/api/v1/me/event-medals") return json([]);
        if (path === "/api/v1/me/platform-achievements")
          return json({ pioneer: true, volunteerEvents: 4, camperEvents: 0 });
        if (path.includes("/invitations/") && path.endsWith("/accept")) {
          acceptances++;
          return route.fulfill({ status: 400, json: {} });
        }
        if (path.startsWith("/api/")) {
          errors.push(`Unexpected API ${req.method()} ${path}`);
          return route.fulfill({ status: 404, json: {} });
        }
        if (url.origin === new URL(target).origin) return route.continue();
        return route.abort();
      });
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(error.message));
      if (scenario === "signup") {
        await page.goto(`${target}/entrar`);
        await expect(
          page.getByRole("button", { name: "Criar conta com senha" }),
        ).toHaveCount(0);
        await page.goto(`${target}${invitation}`);
        await page.getByRole("link", { name: "Entrar para aceitar" }).click();
        await page
          .getByRole("button", { name: "Criar conta com senha" })
          .click();
        await page.getByLabel(/Seu e-mail/).fill(user().email);
        await page.getByLabel(/^Criar senha/).fill(personalPassword);
        await page.getByLabel(/^Confirmar senha/).fill(personalPassword);
        await page.screenshot({
          path: `.local/screenshots/password-signup-${mobile ? "mobile" : "desktop"}.png`,
          fullPage: true,
        });
        await page
          .getByRole("button", { name: "Criar conta e aceitar convite" })
          .click();
        await expect(
          page.getByRole("heading", {
            name: "Sua paróquia está pronta para começar.",
          }),
        ).toBeVisible();
        assert.equal(
          new URL(page.url()).pathname,
          `/organizacao/${organization.id}`,
        );
        assert.equal(
          await page.evaluate(() =>
            localStorage.getItem("encontro.pendingInvitation"),
          ),
          null,
        );
        assert.equal(signupCalls, 1);
        assert.equal(signIns, 1);
        assert.equal(acceptances, 0);
      } else if (scenario === "recovery") {
        await page.goto(
          `${target}/entrar?next=${encodeURIComponent(invitation)}`,
        );
        await page.getByRole("button", { name: "Esqueci minha senha" }).click();
        await page.getByLabel(/Seu e-mail/).fill(user().email);
        await page.getByRole("button", { name: "Enviar instruções" }).click();
        await expect(
          page.getByText(/Se houver uma conta para este e-mail/),
        ).toBeVisible();
        assert(recoveryCallback);
        const recoverySession = session("otp");
        recoveryToken = recoverySession.access_token;
        recoveryCallback.hash = new URLSearchParams({
          access_token: recoveryToken,
          refresh_token: recoverySession.refresh_token,
          token_type: "bearer",
          expires_in: String(recoverySession.expires_in),
          type: "recovery",
        }).toString();
        await page.goto(recoveryCallback.href);
        await page
          .getByLabel("Nova senha", { exact: true })
          .fill(personalPassword);
        await page.getByLabel("Confirmar nova senha").fill(personalPassword);
        await page.getByRole("button", { name: "Salvar senha" }).click();
        await expect(
          page.getByRole("heading", { name: "Senha atualizada" }),
        ).toBeVisible();
        assert.equal(passwordChanges, 1);
        assert.equal(signIns, 0);
        await page
          .getByRole("link", { name: "Entrar com a nova senha" })
          .click();
        await page.getByLabel(/Seu e-mail/).fill(user().email);
        await page.getByLabel(/^Senha/).fill(personalPassword);
        await page.getByRole("button", { name: "Entrar", exact: true }).click();
        await expect(
          page.getByRole("button", { name: "Aceitar convite" }),
        ).toBeVisible();
        assert.equal(signupCalls, 0);
        assert.equal(signIns, 1);
        assert.equal(acceptances, 0);
      } else if (scenario === "temporary") {
        await page.goto(
          `${target}/entrar?modo=senha&next=${encodeURIComponent(invitation)}`,
        );
        await page.getByLabel(/Seu e-mail/).fill(user().email);
        await page.getByLabel(/^Senha/).fill(temporaryPassword);
        await page.getByRole("button", { name: "Entrar", exact: true }).click();
        await expect(
          page.getByText(/substitua a senha temporária/),
        ).toBeVisible();
        assert.equal(new URL(page.url()).pathname, "/nova-senha");
        assert.equal(acceptances, 0);
        await page.goto(`${target}/organizacao`);
        await expect(
          page.getByText(/substitua a senha temporária/),
        ).toBeVisible();
        await page.goto(target + invitation);
        await expect(
          page.getByText(/substitua a senha temporária/),
        ).toBeVisible();
        assert.equal(new URL(page.url()).searchParams.get("next"), invitation);
        await page
          .getByLabel("Nova senha", { exact: true })
          .fill(personalPassword);
        await page.getByLabel("Confirmar nova senha").fill(personalPassword);
        await page.screenshot({
          path: `.local/screenshots/password-required-${mobile ? "mobile" : "desktop"}.png`,
          fullPage: true,
        });
        await page.getByRole("button", { name: "Salvar senha" }).click();
        await expect(
          page.getByRole("heading", { name: "Senha atualizada" }),
        ).toBeVisible();
        assert.equal(passwordChanges, 1);
        assert.equal(acceptances, 0);
        assert.equal(signupCalls, 0);
        await page
          .getByRole("link", { name: "Entrar com a nova senha" })
          .click();
        await page.getByLabel(/Seu e-mail/).fill(user().email);
        await page.getByLabel(/^Senha/).fill(personalPassword);
        await page.getByRole("button", { name: "Entrar", exact: true }).click();
        await expect(
          page.getByRole("button", { name: "Aceitar convite" }),
        ).toBeVisible();
        assert.equal(acceptances, 0);
        assert.equal(signIns, 2);
      } else {
        await page.goto(
          `${target}${participantInvitePath}#token=${participantToken}`,
        );
        await expect(
          page.getByText("Participante do teste", { exact: true }),
        ).toBeVisible();
        assert.equal(new URL(page.url()).hash, "");
        assert.equal(
          await page.evaluate(
            (key) => sessionStorage.getItem(key),
            participantStorageKey,
          ),
          participantToken,
        );
        if (scenario === "participant-new") {
          await page.getByLabel(/^Criar senha/).fill(personalPassword);
          await page.getByLabel(/^Confirmar senha/).fill(personalPassword);
          await page
            .getByRole("button", { name: "Criar conta e vincular inscrição" })
            .click();
        } else {
          await page.getByRole("link", { name: "Já tenho conta" }).click();
          assert(!page.url().includes(participantToken));
          await page.getByLabel(/Seu e-mail/).fill(user().email);
          await page.getByLabel(/^Senha/).fill(personalPassword);
          await page
            .getByRole("button", { name: "Entrar", exact: true })
            .click();
          assert.equal(participantLinks, 0);
          await page
            .getByRole("button", { name: "Vincular à minha conta" })
            .click();
        }
        await expect(page).toHaveURL(`${target}/meu-perfil`);
        assert.equal(participantLinks, 1);
        assert.equal(signIns, 1);
        assert.equal(
          await page.evaluate(
            (key) => sessionStorage.getItem(key),
            participantStorageKey,
          ),
          null,
        );
      }
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      assert.deepEqual(errors, []);
      await context.close();
      console.info(
        `Senha ${scenario} ${mobile ? "celular" : "computador"}: fluxo e retorno preservados, sem contas ou e-mails reais.`,
      );
    }
  }
} finally {
  await browser.close();
}
