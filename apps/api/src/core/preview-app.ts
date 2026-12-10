import express, { type Express } from "express";
import helmet from "helmet";
import { createHostedApp } from "./hosted-app.js";
import { createTemporaryApp } from "./temporary-app.js";

const posterAssets = new Set([
  "/fac-2027.jpg",
  "/fac-2027-720-v1.webp",
  "/fac-2027-1041-v1.webp",
  "/fac-2027-720-v2.webp",
  "/fac-2027-1024-v2.webp",
  "/fac-2027-720-v3.webp",
  "/fac-2027-1024-v3.webp",
  "/fac-2027-panorama-v3.webp",
  "/fac-2027-desktop-v4.webp",
  "/pagina-temporaria.css",
  "/lazaro.mp3",
  "/musica.js",
  "/visitas-v1.js",
  "/favicon.svg",
  "/favicon.ico",
]);

function within(path: string, prefix: string) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** Keeps the poster at home while serving public participation flows and protected panels. */
export function createPreviewApp(
  api: Express,
  options: {
    webRoot?: string;
    supabaseUrl?: string;
    trustProxy?: number;
    trackVisits?: boolean;
  } = {},
) {
  const temporary = createTemporaryApp({
    trustProxy: options.trustProxy,
    trackVisits: options.trackVisits,
  });
  const hosted = createHostedApp(api, { ...options, temporaryHome: true });
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", options.trustProxy ?? 0);

  // Select the response owner before applying its CSP; the poster forbids Auth connections.
  app.use((req, res, next) => {
    let path: string;
    try {
      path = decodeURIComponent(req.path).toLowerCase();
    } catch {
      next();
      return;
    }
    // A decoded traversal must not let static serving escape the allowed /assets prefix.
    if (
      path.includes("\\") ||
      path.split("/").some((segment) => segment.startsWith("."))
    ) {
      next();
      return;
    }
    if (within(path, "/api")) {
      if (within(path, "/api/v1/openapi")) {
        next();
        return;
      }
      // The API keeps its own authentication, authorization, errors and unknown-route responses.
      api(req, res, next);
      return;
    }
    if (path === "/" || posterAssets.has(path)) {
      temporary(req, res, next);
      return;
    }
    const withoutTrailingSlash = path.replace(/\/+$/, "");
    if (
      [
        "/entrar",
        "/cadastro",
        "/nova-senha",
        "/meu-perfil",
        "/r",
        "/acessos",
      ].includes(withoutTrailingSlash) ||
      [
        "/convite",
        "/admin",
        "/organizacao",
        "/eventos",
        "/inscricao",
        "/completar-inscricao",
        "/cadastro/inscricao",
        "/resposta",
        "/autorizacao",
      ].some((prefix) => within(path, prefix)) ||
      path.startsWith("/assets/")
    ) {
      hosted(req, res, next);
      return;
    }
    next();
  });

  // Only blocked/unknown paths reach this middleware, so it cannot replace the React CSP.
  app.use(helmet());
  app.use((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (within(req.path.toLowerCase(), "/api")) {
      res.status(503).json({
        error: {
          code: "TEMPORARY_SITE",
          message: "As funcionalidades estarão disponíveis em breve.",
        },
      });
      return;
    }
    res.status(404).json({
      error: { code: "NOT_FOUND", message: "Recurso não encontrado." },
    });
  });
  return app;
}
