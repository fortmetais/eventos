import express from "express";
import helmet from "helmet";
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { localPlatformDatabase } from "./lib/local-platform-database.mjs";
import { seedLocalPlatformAdmin, localAdminPassword } from "./lib/local-platform-seed.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.ADMIN_LOCAL_PORT ?? 5197);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Use uma porta local válida.");
const origin = `http://127.0.0.1:${port}`;
const testMode = process.argv.includes("--test");
const database = await localPlatformDatabase(root, { databaseName: testMode ? "fac_platform_admin_tests" : "fac_platform_admin_local" });
let server, db;
let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (server) { server.closeAllConnections(); await new Promise((done) => server.close(done)); }
  if (db) await db.$disconnect();
  database.close();
}
process.once("SIGINT", () => void shutdown().finally(() => process.exit(0)));
process.once("SIGTERM", () => void shutdown().finally(() => process.exit(0)));
try {
  Object.assign(process.env, database.env, {
    NODE_ENV: "development", HOST: "127.0.0.1", PORT: String(port), WEB_URL: origin,
    TEMPORARY_SITE: "false", SERVE_WEB: "true", TRUST_PROXY: "0",
    EVENTS_ENABLED: "true", EVENT_MANAGEMENT_ENABLED: "true", SCOPED_ACCESS_ENABLED: "true", MEETINGS_ENABLED: "true",
    VOLUNTEER_REGISTRATIONS_ENABLED: "true", CAMPER_REGISTRATIONS_ENABLED: "true", REGISTRATION_PREFILL_ENABLED: "false",
    SITE_VISIT_TRACKING_ENABLED: "false", SUPABASE_URL: origin,
    SUPABASE_ANON_KEY: "local-only-anon-key", SUPABASE_SERVICE_ROLE_KEY: "local-only-secret-key",
    SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: "",
    SMTP_HOST: "", SMTP_USER: "", SMTP_PASSWORD: "", SMTP_FROM: "",
    REGISTRATION_LINK_SECRET: "local-fixture-only-never-use-with-real-accounts-2026",
  });
  const apiRequire = createRequire(new URL("../apps/api/package.json", import.meta.url));
  const { PrismaClient } = apiRequire("@prisma/client");
  db = new PrismaClient({ datasourceUrl: database.url });
  const data = testMode ? { actors: [] } : await seedLocalPlatformAdmin(db);
  const actors = new Map(data.actors.map((actor) => [actor.key, actor]));
  const secret = randomBytes(32);
  const refreshes = new Map();
  const bans = new Set(data.actors.filter((actor) => actor.blocked).map((actor) => actor.id));
  let providerFailure = false;
  const user = (actor) => ({ id: actor.id, email: actor.email, aud: "authenticated", role: "authenticated", email_confirmed_at: "2026-01-01T00:00:00Z", app_metadata: { fac_email_verification_pending: false }, user_metadata: { full_name: actor.name }, created_at: "2026-01-01T00:00:00Z" });
  function sign(payload) {
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return `${header}.${body}.${createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url")}`;
  }
  function verified(token) {
    try {
      const [head, body, signature, extra] = token.split(".");
      if (extra || !signature) return null;
      const expected = createHmac("sha256", secret).update(`${head}.${body}`).digest();
      const given = Buffer.from(signature, "base64url");
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
      const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
      if (payload.exp * 1000 <= Date.now()) return null;
      const actor = data.actors.find((item) => item.id === payload.sub);
      return actor ? { actor, payload } : null;
    } catch { return null; }
  }
  function session(actor, authenticationTime = Math.floor(Date.now() / 1000)) {
    const now = Math.floor(Date.now() / 1000);
    const refresh = randomBytes(20).toString("hex");
    const payload = { sub: actor.id, aud: "authenticated", role: "authenticated", email: actor.email, iat: now, exp: authenticationTime + 5 * 3600, amr: [{ method: "password", timestamp: authenticationTime }], session_id: randomUUID() };
    refreshes.set(refresh, { actor, authenticationTime });
    return { access_token: sign(payload), refresh_token: refresh, token_type: "bearer", expires_in: Math.max(0, payload.exp - now), expires_at: payload.exp, user: user(actor) };
  }
  const resolveIdentity = async (token) => {
    const current = verified(token);
    if (!current) return null;
    return { id: current.actor.id, email: current.actor.email, createdAt: user(current.actor).created_at, passwordAuthenticatedAt: new Date(current.payload.amr[0].timestamp * 1000).toISOString(), sessionExpiresAt: new Date(current.payload.exp * 1000).toISOString() };
  };
  const platformSecurityProvider = { async setBlocked(accountId, blocked) { if (providerFailure) throw new Error("Falha simulada do provedor local."); if (blocked) bans.add(accountId); else bans.delete(accountId); } };
  if (testMode) {
    const files = readdirSync(join(root, "apps/api/tests")).filter((name) => /^(platform-admin|platform-account-security).*\.test\.ts$/.test(name)).map((name) => `tests/${name}`);
    const result = spawnSync(process.execPath, [process.env.npm_execpath, "run", "test", "-w", "@fac/api", "--", ...files, "--no-file-parallelism"], { cwd: root, env: { ...process.env, TEST_PLATFORM_ADMIN_DATABASE_URL: database.url, TEST_PLATFORM_SECURITY_DATABASE_URL: database.url }, stdio: "inherit", windowsHide: true });
    process.exitCode = result.status ?? 1;
    await shutdown();
  } else {
    const [{ createApp }, { createHostedApp }] = await Promise.all([import("../apps/api/dist/app.js"), import("../apps/api/dist/core/hosted-app.js")]);
    const memory = new Map();
    const storage = { async upload(key, buffer) { memory.set(key, buffer); }, async remove(key) { memory.delete(key); }, async signedUrl() { return `${origin}/__local/avatar.svg`; }, async signedUrls(keys) { return new Map(keys.map((key) => [key, `${origin}/__local/avatar.svg`])); } };
    const api = createApp({ db, resolveIdentity, platformSecurityProvider, platformAdminLocalMode: true, storage, receiptStorage: undefined, accessAccountVerifier: async () => true, mail: { send: async () => false }, decisionEmail: { send: async () => "SEM_CONFIGURACAO" }, registrationSignupMailer: async () => false, rateLimits: false, eventsEnabled: true, eventManagementEnabled: true, scopedAccessEnabled: true, meetingsEnabled: true, siteVisitTrackingEnabled: false, eventAttendance: { live: false } });
    const app = express();
    app.disable("x-powered-by");
    app.use(helmet({ contentSecurityPolicy: { directives: { connectSrc: ["'self'"], imgSrc: ["'self'", "data:", "blob:"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"] } } }));
    app.use((req, res, next) => { if (!["localhost", "127.0.0.1"].includes(req.hostname)) { res.sendStatus(403); return; } res.set("Cache-Control", "no-store"); next(); });
    app.use(express.json({ limit: "150kb" }));
    app.all("/auth/v1/token", async (req, res) => {
      const previous = refreshes.get(req.body?.refresh_token);
      const actor = req.query.grant_type === "refresh_token" ? previous?.actor : data.actors.find((item) => item.email === String(req.body?.email).toLowerCase());
      if (!actor || bans.has(actor.id) || (req.query.grant_type !== "refresh_token" && req.body?.password !== localAdminPassword)) { res.status(400).json({ error: "invalid_grant", error_code: "invalid_credentials", message: "Confira seu e-mail e sua senha de teste." }); return; }
      res.json(session(actor, previous?.authenticationTime));
    });
    app.get("/auth/v1/user", (req, res) => { const current = verified(req.get("Authorization")?.replace(/^Bearer /, "") ?? ""); res.status(current ? 200 : 401).json(current ? user(current.actor) : { message: "Sessão local inválida." }); });
    app.post("/auth/v1/logout", (_req, res) => res.status(204).end());
    app.all("/auth/v1/*path", (_req, res) => res.status(503).json({ message: "Operação de autenticação não disponível na demonstração local." }));
    app.all("/storage/v1/*path", (_req, res) => res.status(503).json({ message: "Storage externo não é utilizado nesta demonstração." }));
    const defaultSession = session(actors.get("admin"));
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
    app.get("/__local/", (_req, res) => res.type("html").send(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Administração local · testes</title><link rel="stylesheet" href="/__local/local.css"></head><body class="local-launcher"><main><h1>Administração · testes locais</h1><p>Banco PostgreSQL descartável e contas fictícias. Nenhum dado, conta ou mensagem de produção é utilizado.</p><p>Senha de todas as contas de teste: <strong>${localAdminPassword}</strong></p><nav>${data.actors.map((actor) => `<a href="/__local/login/${actor.key}">${escapeHtml(actor.name)}<small>${escapeHtml(actor.email)}</small></a>`).join("")}</nav><h2>O que testar</h2><ul><li>Busque contas, organizações e eventos e carregue mais de 50 usuários.</li><li>Bloqueie a conta fictícia, teste o segundo administrador e encerre sessões.</li><li>Edite configurações, tipos de eventos e mensagens sem alterar configurações das organizações automaticamente.</li><li>Confira o histórico e teste com uma conta sem acesso administrativo.</li></ul><p>Reiniciar este comando cria outro banco vazio e dados novos.</p><form action="/__local/provider-failure" method="post"><button>Alternar falha simulada do provedor de autenticação (${providerFailure ? "ativada" : "desativada"})</button></form><a href="/admin">Abrir Administração</a></main></body></html>`));
    app.get("/__local/login/:actor", async (req, res) => {
      const actor = actors.get(req.params.actor);
      if (!actor) { res.sendStatus(404); return; }
      const record = await db.account.findUnique({ where: { id: actor.id } });
      if (record.blockedAt || bans.has(actor.id)) { res.status(403).type("html").send('<p>Esta conta fictícia está bloqueada. Desbloqueie-a usando outro administrador.</p><a href="/__local/">Voltar</a>'); return; }
      res.type("html").send(`<!doctype html><html><head><meta charset="utf-8"><script src="/__local/bootstrap.js?actor=${actor.key}" defer></script></head><body>Entrando na conta de teste...</body></html>`);
    });
    app.get("/__local/bootstrap.js", async (req, res) => {
      const selected = actors.get(req.query.actor);
      const value = selected ? session(selected) : defaultSession;
      const forced = Boolean(selected);
      const destination = (selected ?? actors.get("admin")).platformAdmin ? "/admin" : "/meu-perfil";
      res.type("application/javascript").send(`(() => { if (!['127.0.0.1','localhost'].includes(location.hostname)) throw new Error('Somente local'); const key='sb-127-auth-token'; if (${forced} || !sessionStorage.getItem('fac-admin-local-initialized')) { localStorage.setItem(key,${JSON.stringify(JSON.stringify(value))}); sessionStorage.setItem('fac-admin-local-initialized','true'); } if (${forced}) {location.replace(${JSON.stringify(destination)});return;} const ready=()=>{const bar=document.createElement('aside');bar.id='local-admin-banner';bar.innerHTML='<strong>Ambiente local · dados fictícios</strong> <a href="/__local/">Trocar usuário / instruções</a>';document.body.prepend(bar);}; if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready(); const originalOpen=window.open;window.open=(url,...args)=>{if(url && new URL(String(url),location.href).origin!==location.origin){alert('Nenhuma mensagem ou conexão externa é enviada nos testes locais.');return null;}return originalOpen.call(window,url,...args);};document.addEventListener('click',(event)=>{const a=event.target.closest?.('a[href]');if(a&&new URL(a.href,location.href).origin!==location.origin){event.preventDefault();alert('Link externo bloqueado no ambiente de teste.');}},true);})();`);
    });
    app.get("/__local/local.css", (_req, res) => res.type("text/css").send('body.local-launcher{margin:0;background:#f6f7fc;color:#17273b;font:16px/1.6 system-ui}.local-launcher main{max-width:960px;margin:24px auto;padding:24px}.local-launcher nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}.local-launcher nav a,.local-launcher button{padding:12px;border:1px solid #dadbe6;border-radius:10px;background:white;color:#5543b4;text-decoration:none;cursor:pointer}.local-launcher small{display:block}#local-admin-banner{display:flex;flex-wrap:wrap;gap:8px 20px;padding:8px 20px;background:#163c36;color:white;font:13px/1.5 system-ui}#local-admin-banner a{color:white}'));
    app.get("/__local/avatar.svg", (_req, res) => res.type("image/svg+xml").send('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#e9e4f7"/><circle cx="100" cy="70" r="30" fill="#8875bc"/><path d="M30 190a70 70 0 01140 0" fill="#8875bc"/></svg>'));
    app.post("/__local/provider-failure", (_req, res) => { providerFailure = !providerFailure; res.redirect(303, "/__local/"); });
    const index = readFileSync(join(root, "apps/web/dist/index.html"), "utf8").replace("</head>", '<link rel="stylesheet" href="/__local/local.css"><script src="/__local/bootstrap.js"></script></head>');
    app.use((req, res, next) => { if ((req.method === "GET" || req.method === "HEAD") && req.accepts("html") && !req.path.startsWith("/api/") && !req.path.startsWith("/assets/") && !req.path.includes(".")) { res.type("html").send(index); return; } next(); });
    app.use(createHostedApp(api, { webRoot: join(root, "apps/web/dist"), supabaseUrl: origin, trustProxy: 0 }));
    server = app.listen(port, "127.0.0.1", () => {
      writeFileSync(join(root, ".local/platform-admin-local.json"), JSON.stringify({ origin, database: database.url, dataDirectory: database.data, actors: data.actors.map(({ key, email, name }) => ({ key, email, name })), password: localAdminPassword, pid: process.pid }, null, 2));
      console.log(`Administração local: ${origin}/__local/\nPainel: ${origin}/admin\nContas e banco fictícios. Produção não é utilizada. Ctrl+C encerra a prévia e o banco isolado.`);
    });
  }
} catch (error) { console.error(error instanceof Error ? error.message : "Falha no ambiente local."); await shutdown(); process.exitCode = 1; }
