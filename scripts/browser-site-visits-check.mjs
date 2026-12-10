import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import express from "express";
import { chromium, expect, webkit } from "@playwright/test";
import { createPreviewApp } from "../apps/api/dist/core/preview-app.js";
import { siteVisitsRoutes } from "../apps/api/dist/modules/site-visits/site-visits.routes.js";

// Use only a local server and a fake database. No production calls or stored visitor data.
const api = express();
api.use(express.json());
const application = express();
application.use((_req, res, next) => {
  const setHeader = res.setHeader.bind(res);
  res.setHeader = (name, value) => {
    // This fixture uses HTTP loopback. WebKit otherwise upgrades local assets
    // to HTTPS; retain all remaining production CSP directives.
    const header =
      name.toLowerCase() === "content-security-policy"
        ? String(value)
            .split(";")
            .filter(
              (directive) => directive.trim() !== "upgrade-insecure-requests",
            )
            .join(";")
        : value;
    return setHeader(name, header);
  };
  next();
});
application.use(createPreviewApp(api, { trackVisits: true }));
const writes = [],
  requests = [];
const server = application.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const registrationUrl =
  "https://docs.google.com/forms/d/e/1FAIpQLSe3R2cm8qVkqIzQhNlwC7PQH1s92pFVwJ8iMwcisBKeUAAgnA/viewform?pli=1";
const useWebKit = process.env.BROWSER_ENGINE === "webkit";
const screenshotSuffix = useWebKit ? "-webkit" : "";
const viewports = [
  [1366, 900, "LARGE"],
  [390, 844, "SMALL"],
  [320, 568, "SMALL"],
  [844, 390, "MEDIUM"],
  [1920, 1080, "LARGE"],
  [2560, 1080, "LARGE"],
  [1024, 768, "LARGE"],
  [3440, 1440, "LARGE"],
  [3840, 1080, "LARGE"],
];
mkdirSync(".local/screenshots", { recursive: true });
api.use("/api/v1", (req, _res, next) => {
  requests.push({
    origin: req.header("Origin"),
    cookiePresent: req.header("Cookie") !== undefined,
    fetchSite: req.header("Sec-Fetch-Site"),
    body: req.body,
  });
  next();
});
api.use(
  "/api/v1",
  siteVisitsRoutes(
    {
      siteVisitDaily: {
        async upsert(input) {
          writes.push(input);
          return {};
        },
      },
    },
    { origin, rateLimits: false },
  ),
);
let browser;
async function count(total) {
  for (let i = 0; i < 50 && writes.length < total; i++)
    await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(writes.length, total);
}
try {
  browser = await (useWebKit ? webkit : chromium).launch({
    headless: true,
    ...(process.platform === "win32" && !useWebKit
      ? {
          executablePath:
            process.env.CHROME_PATH ??
            "C:/Program Files/Google/Chrome/Application/chrome.exe",
        }
      : {}),
  });
  for (const [width, height, screen] of viewports) {
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: width < 768,
    });
    const externalRequests = [];
    await context.route(
      (url) => url.origin !== origin,
      async (route) => {
        const url = route.request().url();
        if (url !== registrationUrl) return route.abort();
        externalRequests.push(url);
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: '<!doctype html><meta charset="utf-8"><title>Formulário simulado</title><p>Teste local</p>',
        });
      },
    );
    const page = await context.newPage();
    const errors = [],
      assetRequests = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => assetRequests.push(request.url()));
    const start = writes.length;
    await page.goto(origin, { waitUntil: "load" });
    await count(start + 1);
    assert.equal(writes[start].create.screen, screen);
    assert.equal(writes[start].create.pageViews, 1);
    const notice = page.getByRole("link", {
      name: "Quero me inscrever como campista",
      exact: true,
    });
    assert.equal(await notice.getAttribute("href"), registrationUrl);
    assert.equal(await notice.getAttribute("target"), "_blank");
    assert.equal(await notice.getAttribute("rel"), "noopener noreferrer");
    assert.equal(await notice.count(), 1);
    const musicControl = await page.locator("#music-toggle").boundingBox();
    assert(
      musicControl && musicControl.width >= 44 && musicControl.height >= 44,
    );
    assert(
      musicControl.y >= 0 && musicControl.x + musicControl.width <= width,
      "O controle de música deve permanecer inteiro na tela.",
    );
    const desktopArtwork = width >= 1024 && width / height >= 4 / 3;
    const posterImage = page.locator(".poster");
    const renderedImage = await posterImage.evaluate((image) => ({
      path: new URL(image.currentSrc).pathname,
      width: image.naturalWidth,
      height: image.naturalHeight,
    }));
    if (desktopArtwork) {
      assert.deepEqual(renderedImage, {
        path: "/fac-2027-desktop-v4.webp",
        width: 2172,
        height: 724,
      });
    } else {
      assert.match(renderedImage.path, /^\/fac-2027-(720|1024)-v3\.webp$/);
      assert(Math.abs(renderedImage.height - renderedImage.width * 1.5) <= 1);
    }
    assert.equal(await page.locator(".poster-panorama").count(), 0);
    assert(
      assetRequests.some((url) => new URL(url).pathname === renderedImage.path),
      "A fonte selecionada deve ser baixada pelo navegador.",
    );
    assert.equal(
      assetRequests.some((url) => url.endsWith("/fac-2027-desktop-v4.webp")),
      desktopArtwork,
    );
    assert(
      !assetRequests.some((url) => url.endsWith("/fac-2027-panorama-v3.webp")),
      "O panorama antigo não deve ser carregado pela página.",
    );
    const overlayMetrics = await notice.evaluate((button) => {
      const bounds = button.getBoundingClientRect(),
        style = getComputedStyle(button);
      const lines = [...button.querySelectorAll("span")].map((line) =>
        line.getBoundingClientRect().toJSON(),
      );
      return {
        lines,
        bounds: bounds.toJSON(),
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        font: style.font,
        lineHeight: style.lineHeight,
        clientWidth: button.clientWidth,
        clientHeight: button.clientHeight,
        scrollWidth: button.scrollWidth,
        scrollHeight: button.scrollHeight,
      };
    });
    writeFileSync(
      `.local/poster-viagem-button-metrics-${width}x${height}${screenshotSuffix}.json`,
      JSON.stringify(overlayMetrics, null, 2),
    );
    assert.equal(overlayMetrics.backgroundColor, "rgba(0, 0, 0, 0)");
    assert.equal(overlayMetrics.backgroundImage, "none");
    assert.equal(overlayMetrics.lines.length, 1);
    assert(
      overlayMetrics.lines.every((line) => line.width <= 2 && line.height <= 2),
      "O texto acessível não deve duplicar visualmente o botão impresso na arte.",
    );
    assert.equal((await notice.textContent()).trim(), "QUERO ME INSCREVER");
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    const box = await notice.boundingBox();
    const poster = await posterImage.boundingBox();
    assert(box && poster);
    assert.equal(
      await posterImage.getAttribute("src"),
      "/fac-2027.jpg?v=viagem-20261125-v3",
    );
    if (desktopArtwork) {
      const documentWidth = await page.evaluate(
        () => document.documentElement.clientWidth,
      );
      assert(Math.abs(poster.width - Math.max(documentWidth, 3 * height)) < 1);
      assert(Math.abs(poster.y) < 1);
      assert(Math.abs(poster.width / poster.height - 3) < 0.001);
      assert(Math.abs(poster.x + poster.width / 2 - documentWidth / 2) < 1);
      assert.equal(
        await page.locator(".music-player").evaluate(
          (element) => getComputedStyle(element).position,
        ),
        "fixed",
      );
      assert(
        musicControl.x + musicControl.width > documentWidth - 44,
        "O controle de música deve ficar no canto superior direito do visor.",
      );
      if (width / height > 3) {
        assert(poster.height > height);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
        const scrolledMusic = await page.locator("#music-toggle").boundingBox();
        assert(scrolledMusic && Math.abs(scrolledMusic.y - musicControl.y) < 1);
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      } else {
        assert(Math.abs(poster.height - height) < 1);
      }
    }
    const fractions = desktopArtwork
      ? { left: 0.4261, top: 0.6761, width: 0.134, height: 0.0767 }
      : { left: 0.203, top: 0.682, width: 0.594, height: 0.083 };
    assert(Math.abs((box.x - poster.x) / poster.width - fractions.left) < 0.002);
    assert(Math.abs((box.y - poster.y) / poster.height - fractions.top) < 0.002);
    assert(Math.abs(box.width / poster.width - fractions.width) < 0.002);
    assert(Math.abs(box.height / poster.height - fractions.height) < 0.002);
    assert(box.x + box.width <= poster.x + poster.width);
    assert(box.y + box.height < poster.y + poster.height * 0.77);
    assert(
      await notice.evaluate((link) => {
        const touchArea = getComputedStyle(link, "::after");
        return Number.parseFloat(touchArea.height) >= 44;
      }),
      "A área de toque deve ter pelo menos 44 px sem ampliar o desenho do botão.",
    );
    await page.screenshot({
      path: `.local/screenshots/poster-viagem-${width}x${height}${screenshotSuffix}.png`,
      fullPage: true,
    });
    if (width === 1366) {
      const idleShadow = await notice.evaluate(
        (link) => getComputedStyle(link).boxShadow,
      );
      await notice.hover();
      await expect
        .poll(() => notice.evaluate((link) => getComputedStyle(link).boxShadow))
        .not.toBe(idleShadow);
      await page.waitForTimeout(250);
      await page.screenshot({
        path: `.local/screenshots/poster-viagem-hover-desktop${screenshotSuffix}.png`,
        fullPage: true,
      });
      await page.mouse.move(0, 0);
      await page.keyboard.press("Tab");
      // WebKit can skip links in its default tab order.
      if (useWebKit) await notice.focus();
      await expect(notice).toBeFocused();
      assert(await notice.evaluate((link) => link.matches(":focus-visible")));
      assert(
        await notice.evaluate(
          (link) => Number.parseFloat(getComputedStyle(link).outlineWidth) >= 2,
        ),
      );
      await expect
        .poll(() => notice.evaluate((link) => getComputedStyle(link).boxShadow))
        .not.toBe(idleShadow);
      await page.screenshot({
        path: `.local/screenshots/poster-viagem-focus-desktop${screenshotSuffix}.png`,
        fullPage: true,
      });
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert(
        await notice.evaluate((link) =>
          [link, "::before"].every((target) => {
            const style =
              typeof target === "string"
                ? getComputedStyle(link, target)
                : getComputedStyle(target);
            return [style.transitionDuration, style.animationDuration].every(
              (value) =>
                value
                  .split(",")
                  .every((duration) => Number.parseFloat(duration) === 0),
            );
          }),
        ),
        "O efeito deve respeitar a preferência por movimento reduzido.",
      );
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.keyboard.press("Tab");
    }
    await page.locator("#background-music").evaluate((audio) => {
      audio.pause();
      audio.dispatchEvent(new Event("error"));
    });
    const musicError = page.getByRole("status");
    assert(await musicError.isVisible());
    assert.equal(
      await musicError.textContent(),
      "Não foi possível tocar a música. Tente novamente.",
    );
    const errorBounds = await musicError.boundingBox();
    assert(errorBounds);
    assert(
      errorBounds.y >= box.y + box.height ||
        errorBounds.y + errorBounds.height <= box.y ||
        errorBounds.x >= box.x + box.width ||
        errorBounds.x + errorBounds.width <= box.x,
      "O aviso de falha da música não pode cobrir o botão de inscrição.",
    );
    assert.equal(
      await musicError.evaluate(
        (message) => getComputedStyle(message).pointerEvents,
      ),
      "none",
    );
    await page.screenshot({
      path: `.local/screenshots/poster-viagem-audio-fallback-${width}x${height}${screenshotSuffix}.png`,
      fullPage: true,
    });
    const popupOpened = page.waitForEvent("popup");
    if (width === 844) {
      await notice.focus();
      await page.keyboard.press("Enter");
    } else if (width < 768)
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const popup = await popupOpened;
    await popup.waitForLoadState("domcontentloaded");
    assert.equal(popup.url(), registrationUrl);
    assert.equal(await popup.title(), "Formulário simulado");
    assert.equal(await popup.evaluate(() => window.opener), null);
    assert.deepEqual(externalRequests, [registrationUrl]);
    await count(start + 2);
    assert.equal(writes[start + 1].create.registrationClicks, 1);
    assert.equal(writes[start + 1].create.pageViews, 0);
    await popup.close();
    assert.equal(context.pages().length, 1);
    assert.equal(page.url(), `${origin}/`);
    if (!useWebKit) {
      // Keep the native-network cookie regression in the Chromium run.
      const nativeContext = await browser.newContext({
        viewport: { width, height },
        hasTouch: width < 768,
      });
      await nativeContext.addCookies([
        { name: "existing_cookie", value: "fixture", url: origin },
      ]);
      const nativePage = await nativeContext.newPage();
      nativePage.on("pageerror", (error) => errors.push(error.message));
      await nativePage.goto(origin, { waitUntil: "domcontentloaded" });
      await count(start + 3);
      assert.equal(writes[start + 2].create.pageViews, 1);
      const nativeLink = nativePage.getByRole("link", {
        name: "Quero me inscrever como campista",
        exact: true,
      });
      await nativeLink.evaluate((link) =>
        link.addEventListener("click", (event) => event.preventDefault(), {
          once: true,
        }),
      );
      await nativeLink.click();
      await count(start + 4);
      assert.equal(writes[start + 3].create.registrationClicks, 1);
      assert.equal(writes[start + 3].create.pageViews, 0);
      assert.equal(nativeContext.pages().length, 1);
      assert.equal(nativePage.url(), `${origin}/`);
      await nativeContext.close();
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  const requestsPerEvent = viewports.length * (useWebKit ? 1 : 2);
  assert.equal(requests.length, requestsPerEvent * 2);
  writeFileSync(
    `.local/poster-visits-requests${screenshotSuffix}.json`,
    JSON.stringify(requests, null, 2),
  );
  assert.equal(
    requests.filter((request) => request.body.event === "view").length,
    requestsPerEvent,
  );
  assert.equal(
    requests.filter((request) => request.body.event === "registration_click")
      .length,
    requestsPerEvent,
  );
  assert(
    requests.every((request) => request.origin === origin),
    "Todas as visitas e cliques devem vir da mesma origem local.",
  );
  assert(
    requests.every((request) => request.cookiePresent === false),
    "O navegador deve respeitar credentials: omit, sem enviar o cookie da fixture.",
  );
  assert(
    requests.every(
      (request) =>
        Object.keys(request.body).sort().join(",") === "event,screen",
    ),
  );
  console.log(
    `Cartaz validado em ${viewports.length} tamanhos no ${useWebKit ? "WebKit" : "Chromium"}. A arte horizontal foi selecionada em computadores, e o retrato permaneceu no celular. O botão acompanha a imagem e funciona por mouse, toque e teclado. A falha de áudio não bloqueia a inscrição. O Google Forms e os registros de visitas e cliques foram simulados localmente.`,
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
