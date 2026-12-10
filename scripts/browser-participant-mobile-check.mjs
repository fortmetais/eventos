import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, expect, webkit } from "@playwright/test";
import { volunteerTemplate } from "../apps/api/dist/modules/events/volunteer-template.js";
import { createDemoState, handleDemoApi } from "./fixtures-ui-ux-preview.mjs";

const target = process.env.PREVIEW_URL ?? "http://127.0.0.1:5174";
if (!["localhost", "127.0.0.1"].includes(new URL(target).hostname))
  throw new Error("Use somente a aplicação local.");
const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert(["chromium", "webkit"].includes(engine));
const browser = await (engine === "webkit" ? webkit : chromium).launch({
  headless: true,
  ...(process.platform === "win32" && engine === "chromium"
    ? {
        executablePath:
          process.env.CHROME_PATH ??
          "C:/Program Files/Google/Chrome/Application/chrome.exe",
      }
    : {}),
});
const noticeId = "00000000-0000-4000-8000-000000000941";
const draftId = "00000000-0000-4000-8000-000000000942";
const formId = "00000000-0000-4000-8000-000000000943";
const noticeToken = "f".repeat(43);
const draftToken = "credencial-ficticia-apenas-para-a-interface";
const testPassword = "Senha-ficticia-1234";
const authHost = "auth.ui-demo.invalid";
const responseDate = "2026-11-12T12:00:00.000Z";

mkdirSync(".local/screenshots", { recursive: true });
try {
  for (const viewport of [
    { width: 1366, height: 900 },
    { width: 390, height: 844 },
    { width: 320, height: 740 },
    { width: 430, height: 932 },
  ]) {
    const mobile = viewport.width < 600;
    const context = await browser.newContext({
      viewport,
      isMobile: mobile,
      hasTouch: mobile,
    });
    const demo = createDemoState();
    demo.profile.name = "Maria Exemplo";
    const event = demo.events[0];
    const campaign = event.campaigns[0];
    const form = {
      id: formId,
      version: 1,
      config: volunteerTemplate(
        "FAC",
        event.teams.map(({ name }) => name),
      ),
    };
    const draft = {
      id: draftId,
      campaignId: campaign.id,
      form,
      payload: {},
      health: {},
      submitted: false,
    };
    const response = {
      kind: "ACEITE",
      participation: "VOLUNTEER",
      candidateName: "Maria",
      confirmedAt: null,
      declinedAt: null,
      canRespond: true,
      expiresAt: "2027-01-01T00:00:00.000Z",
      spirituality: {
        startsAt: "2026-11-14T17:00:00.000Z",
        answer: null,
        respondedAt: null,
        canRespond: true,
      },
      event: { ...event, organization: demo.organization.name },
    };
    const now = Math.floor(Date.now() / 1000);
    const session = {
      access_token: [
        Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url"),
        Buffer.from(
          JSON.stringify({
            sub: demo.user.id,
            aud: "authenticated",
            role: "authenticated",
            exp: now + 3600,
            iat: now,
          }),
        ).toString("base64url"),
        "fixture",
      ].join("."),
      refresh_token: "fixture-refresh",
      token_type: "bearer",
      expires_in: 3600,
      expires_at: now + 3600,
      user: demo.user,
    };
    const issues = [];
    const json = (route, value, status = 200, headers = {}) =>
      route.fulfill({ json: value, status, headers });
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();
      if (url.hostname === authHost) {
        const headers = {
          "access-control-allow-origin": "*",
          "access-control-allow-headers":
            "authorization,apikey,content-type,x-client-info,x-supabase-api-version",
          "access-control-allow-methods": "GET,POST,OPTIONS",
        };
        if (method === "OPTIONS")
          return route.fulfill({ status: 204, headers });
        if (url.pathname.endsWith("/recover"))
          return json(route, {}, 200, headers);
        if (url.pathname.endsWith("/token")) {
          assert.equal(request.postDataJSON().email, demo.user.email);
          assert.equal(request.postDataJSON().password, testPassword);
          return json(route, session, 200, headers);
        }
        if (url.pathname.endsWith("/user"))
          return json(route, demo.user, 200, headers);
      }
      const path = url.pathname.replace(/^\/api\/v1/, "");
      if (path === `/public/campaigns/${campaign.id}`)
        return json(route, { ...campaign, event, form, open: true });
      if (path === `/public/campaigns/${campaign.id}/drafts`) {
        assert.equal(request.headers().authorization, undefined);
        return json(route, { id: draftId, token: draftToken }, 201);
      }
      if (path === `/public/drafts/${draftId}`) {
        assert.equal(request.headers()["x-draft-token"], draftToken);
        if (method === "PUT") Object.assign(draft, request.postDataJSON());
        return json(route, draft);
      }
      const responsePath = `/public/decision-responses/${noticeId}`;
      if (
        [
          responsePath,
          `${responsePath}/view`,
          `${responsePath}/spirituality`,
        ].includes(path)
      ) {
        const body = request.postDataJSON();
        assert.equal(body.token, noticeToken);
        if (path.endsWith("/spirituality")) {
          response.spirituality.answer = body.response;
          response.spirituality.respondedAt = responseDate;
        } else if (!path.endsWith("/view")) {
          response.confirmedAt = body.resposta === "VOU" ? responseDate : null;
          response.declinedAt =
            body.resposta === "NAO_IREI" ? responseDate : null;
        }
        return json(route, response);
      }
      if (path === "/me/registrations") {
        assert.equal(
          request.headers().authorization,
          `Bearer ${session.access_token}`,
        );
        return json(route, [
          {
            id: draftId,
            protocol: "INS-FICTICIA-01",
            status: "APPROVED",
            team: { name: "SECRETARIA E ACOLHIMENTO DE PARTICIPANTES" },
            campaign: { kind: campaign.kind, event },
          },
        ]);
      }
      if (path === "/me/access") {
        const access = handleDemoApi(demo, method, url);
        return json(route, { ...access, organizations: [] });
      }
      if (["/config", "/me/profile", "/public/parishes"].includes(path))
        return json(
          route,
          handleDemoApi(demo, method, url, request.postDataJSON() ?? {}),
        );
      if (url.hostname === "fonts.googleapis.com")
        return route.fulfill({ contentType: "text/css", body: "" });
      if (
        url.origin === new URL(target).origin &&
        !url.pathname.startsWith("/api/")
      )
        return route.continue();
      issues.push(`Requisição fora da simulação: ${method} ${url.pathname}`);
      return route.abort();
    });

    const page = await context.newPage();
    page.on("pageerror", (error) => issues.push(error.message));
    const inspect = async (name, control) => {
      await expect(control).toBeVisible();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${name} em ${viewport.width} px`,
      );
      if (mobile)
        assert(
          (await control.boundingBox()).height >= 44,
          `${name} deve ter alvo de pelo menos 44 px`,
        );
      await page.screenshot({
        path: `.local/screenshots/participant-${name}-${viewport.width}-${engine}.png`,
      });
    };

    try {
      await page.goto(`${target}/inscricao/${campaign.id}`);
      const start = page.getByRole("button", { name: "Começar inscrição" });
      await inspect("inscricao-inicio", start);
      await start.click();
      const next = page.getByRole("button", { name: "Continuar", exact: true });
      const stepList = page.getByRole("list", { name: "Etapas da inscrição" });
      await expect(stepList.locator('[aria-current="step"]')).toContainText(
        "Identificação",
      );
      await inspect("inscricao-identificacao", next);
      await next.click();
      await expect(
        page
          .getByRole("alert")
          .filter({ hasText: "Confira os campos indicados" }),
      ).toBeFocused();

      await page.goto(`${target}/resposta/${noticeId}#token=${noticeToken}`);
      const presence = page.getByRole("group", {
        name: "Participação no evento",
      });
      const going = presence.getByRole("button", { name: "Vou participar" });
      await inspect("resposta", going);
      assert.equal(new URL(page.url()).hash, "");
      await going.click();
      await expect(going).toHaveAttribute("aria-pressed", "true");
      const notGoing = presence.getByRole("button", { name: "Não irei" });
      await notGoing.click();
      await expect(notGoing).toHaveAttribute("aria-pressed", "true");
      const spirituality = page.getByRole("group", {
        name: "Participação na espiritualidade",
      });
      const yes = spirituality.getByRole("button", {
        name: "Sim",
        exact: true,
      });
      await yes.click();
      await expect(yes).toHaveAttribute("aria-pressed", "true");

      await page.goto(`${target}/entrar?next=%2Fmeu-perfil`);
      const email = page.getByLabel("Seu e-mail");
      const recovery = page.getByRole("button", {
        name: "Esqueci minha senha",
      });
      await inspect("login", recovery);
      await email.fill(demo.user.email);
      await recovery.click();
      const send = page.getByRole("button", { name: "Enviar instruções" });
      await inspect("recuperacao", send);
      await send.click();
      await expect(
        page.getByText(/Se houver uma conta para este e-mail/),
      ).toBeVisible();
      await page.getByRole("button", { name: "Voltar ao login" }).click();
      await page.getByLabel("Senha", { exact: false }).fill(testPassword);
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      const edit = page.getByRole("button", { name: "Editar meu perfil" });
      await inspect("meu-perfil", edit);
      await expect(page.getByText("INS-FICTICIA-01")).toBeVisible();
      await edit.click();
      await page.getByLabel("Nome completo").fill("Maria Exemplo Teste");
      const save = page.getByRole("button", { name: "Salvar perfil" });
      await inspect("perfil-edicao", save);
      await save.click();
      await expect(edit).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Meu perfil", exact: true }),
      ).toHaveCount(0);
      assert.equal(demo.profile.name, "Maria Exemplo Teste");

      await page
        .getByRole("link", { name: "Definir ou alterar senha" })
        .click();
      await inspect(
        "nova-senha",
        page.getByLabel("Nova senha", { exact: true }),
      );
      assert.deepEqual(issues, []);
      console.info(
        `Inscrição, respostas, login, recuperação e perfil aprovados em ${viewport.width} px (${engine}).`,
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
