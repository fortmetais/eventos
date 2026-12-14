import { chromium, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const target = process.env.ADMIN_LOCAL_URL ?? "http://127.0.0.1:5197";
if (!["localhost", "127.0.0.1"].includes(new URL(target).hostname))
  throw new Error("Esta rotina usa somente a Administração local fictícia.");
const directory = resolve(".local/screenshots/platform-admin");
mkdirSync(directory, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.platform === "win32" ? { executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe" } : {}) });
const results = [], errors = [];
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await context.route("**/*", (route) => {
  const url = new URL(route.request().url());
  return url.origin === new URL(target).origin || ["data:", "blob:"].includes(url.protocol) ? route.continue() : route.abort();
});
const page = await context.newPage();
page.on("pageerror", (error) => errors.push(error.message));
const check = async (name, task) => { await task(); results.push(name); console.log(`OK ${name}`); };
const open = async (path) => { await page.goto(target + path, { waitUntil: "networkidle" }); };
const assertNoOverflow = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
try {
  await check("admin entra no painel real com dados fictícios", async () => {
    await open("/__local/login/admin");
    await expect(page.getByRole("heading", { name: "Visão geral", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /Contas da plataforma/ })).toContainText("68");
    await page.screenshot({ path: resolve(directory, "overview-desktop.png"), fullPage: true });
  });
  for (const [path, heading] of [["organizacoes", "Organizações e paróquias"], ["usuarios", "Usuários"], ["eventos", "Eventos"], ["auditoria", "Auditoria"], ["solicitacoes", "Solicitações"], ["conquistas", "Conquistas e medalhas"], ["configuracoes", "Configurações gerais"], ["diagnostico", "Diagnóstico"], ["acessos", "Gestão de acessos"]]) {
    await check(`navegação ${path}`, async () => {
      await open(`/admin/${path}`);
      await expect(page.getByRole("heading", { name: heading, exact: true }).first()).toBeVisible();
      await assertNoOverflow();
      expect(await page.locator(".notice.error").count()).toBe(0);
    });
  }
  await check("usuários carregam mais de 50 e pesquisa preserva URL", async () => {
    await open("/admin/usuarios");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.getByRole("button", { name: /Pessoa fictícia 57/ })).toBeVisible();
    await page.getByPlaceholder("Nome ou e-mail").fill("organizador@comunidade.test");
    await expect(page.getByRole("button", { name: /Organizador de teste/ })).toBeVisible();
    await expect(page).toHaveURL(/q=organizador/);
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByPlaceholder("Nome ou e-mail")).toHaveValue("organizador@comunidade.test");
  });
  await check("bloqueio e desbloqueio auditados pelo fluxo da tela", async () => {
    await page.getByRole("button", { name: /Organizador de teste/ }).click();
    const modal = page.getByRole("dialog");
    await modal.getByRole("button", { name: "Segurança", exact: true }).click();
    await modal.getByRole("button", { name: "Bloquear conta", exact: true }).click();
    await modal.getByRole("textbox", { name: /Motivo/ }).fill("Bloqueio fictício da revisão local");
    await modal.getByRole("button", { name: "Confirmar ação" }).click();
    await expect(modal.getByRole("button", { name: "Desbloquear conta", exact: true })).toBeEnabled();
    await modal.getByRole("button", { name: "Histórico", exact: true }).click();
    await expect(modal.getByText(/ACCOUNT_BLOCKED|Conta bloqueada/i).first()).toBeVisible();
    await modal.getByRole("button", { name: "Segurança", exact: true }).click();
    await modal.getByRole("button", { name: "Desbloquear conta", exact: true }).click();
    await modal.getByRole("textbox", { name: /Motivo/ }).fill("Desbloqueio fictício após conferência");
    await modal.getByRole("button", { name: "Confirmar ação" }).click();
    await expect(modal.getByRole("button", { name: "Bloquear conta", exact: true })).toBeEnabled();
    await page.keyboard.press("Escape");
  });
  await check("configurações salvam e modelos exigem ação explícita", async () => {
    await open("/admin/configuracoes");
    await page.getByRole("textbox", { name: /E-mail de atendimento/ }).fill("apoio@plataforma.test");
    await page.getByRole("button", { name: "Salvar configurações" }).click();
    await expect(page.getByText("Configurações salvas.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Fale com a plataforma" })).toHaveAttribute("href", "mailto:apoio@plataforma.test");
    await page.getByRole("button", { name: "Tipos de eventos", exact: true }).click();
    await expect(page.getByText("Retiro da comunidade", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Modelos de mensagens", exact: true }).click();
    await expect(page.getByText("Convite acolhedor", { exact: true })).toBeVisible();
  });
  await check("solicitação abre revisão original com contexto", async () => {
    await open("/admin/solicitacoes");
    await page.getByRole("link", { name: /Revisar solicitação/ }).first().click();
    await expect(page).toHaveURL(/workflowId=/);
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
  });
  for (const width of [320, 390, 430, 768]) {
    await check(`menu e telas sem rolagem horizontal em ${width}px`, async () => {
      await page.setViewportSize({ width, height: 900 });
      await open("/admin");
      await expect(page.getByRole("heading", { name: "Visão geral", exact: true })).toBeVisible();
      const menu = page.getByRole("button", { name: "Abrir menu administrativo", exact: true });
      if (await menu.isVisible()) {
        await menu.click();
        await page.getByRole("navigation", { name: "Administração da plataforma" }).getByRole("link", { name: "Usuários", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Usuários", exact: true })).toBeVisible();
        await expect(page.getByRole("button", { name: "Abrir menu administrativo", exact: true })).toHaveAttribute("aria-expanded", "false");
      }
      for (const path of ["usuarios", "configuracoes", "eventos", "auditoria"]) {
        await open(`/admin/${path}`);
        await assertNoOverflow();
        const search = page.locator(".platform-admin-search").first();
        if (await search.count()) expect(await search.evaluate((node) => { const input = node.querySelector("input"), icon = node.querySelector("svg"); return input.getBoundingClientRect().left + parseFloat(getComputedStyle(input).paddingLeft) > icon.getBoundingClientRect().right + 3; })).toBe(true);
      }
      if (width === 390) await page.screenshot({ path: resolve(directory, "audit-mobile.png"), fullPage: true });
    });
  }
  await check("participante não acessa Administração por URL nem API", async () => {
    await open("/__local/login/participante");
    await open("/admin/usuarios");
    await expect(page.getByText("Acesso restrito ao administrador da plataforma.")).toBeVisible();
    const status = await page.evaluate(async () => {
      const stored = JSON.parse(localStorage.getItem("sb-127-auth-token"));
      return (await fetch("/api/v1/admin/accounts", { headers: { Authorization: `Bearer ${stored.access_token}` } })).status;
    });
    expect(status).toBe(403);
  });
  expect(errors).toEqual([]);
  await open("/__local/login/admin");
} catch (error) {
  await page.screenshot({ path: resolve(directory, "failure.png"), fullPage: true });
  writeFileSync(resolve(directory, "failure.html"), await page.content());
  throw error;
} finally {
  writeFileSync(resolve(directory, "results.json"), JSON.stringify({ target, results, errors }, null, 2));
  await browser.close();
}
