import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";

export async function localPlatformDatabase(root, options = {}) {
  root = resolve(root);
  const pgBin = process.env.PG_BIN ?? (process.platform === "win32" ? "C:/Program Files/PostgreSQL/12/bin" : "");
  const binary = (name) => pgBin ? join(pgBin, name + (process.platform === "win32" ? ".exe" : "")) : name;
  if (pgBin && !existsSync(binary("initdb"))) throw new Error("Informe PG_BIN com os binários PostgreSQL locais.");
  const local = join(root, ".local");
  mkdirSync(local, { recursive: true });
  const data = mkdtempSync(join(local, "platform-admin-postgres-"));
  if (!resolve(data).startsWith(local + (process.platform === "win32" ? "\\" : "/"))) throw new Error("Pasta de dados fora da área local.");

  const port = await new Promise((resolvePort, reject) => {
    const socket = createServer();
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", () => { const selected = socket.address().port; socket.close(() => resolvePort(selected)); });
  });
  const databaseName = options.databaseName ?? "fac_platform_admin_local";
  if (!["fac_platform_admin_local", "fac_platform_admin_tests"].includes(databaseName)) throw new Error("Nome de banco local inválido.");
  const url = `postgresql://fac_admin_local@127.0.0.1:${port}/${databaseName}?schema=acesso`;
  const env = { ...process.env, NODE_ENV: "test", PGCLIENTENCODING: "UTF8", DATABASE_URL: url, DIRECT_URL: url, DOTENV_CONFIG_PATH: join(data, "empty.env") };
  function run(command, args, extraEnv = {}) {
    const result = spawnSync(command, args, { cwd: root, env: { ...env, ...extraEnv }, encoding: "utf8", stdio: "inherit", windowsHide: true });
    if (result.error || result.status !== 0) throw new Error(`${command.split(/[\\/]/).pop()} falhou: ${result.error?.message ?? result.stderr ?? result.stdout ?? `código ${result.status}`}`);
    return result.stdout;
  }
  let started = false;
  const close = () => { if (started) { started = false; run(binary("pg_ctl"), ["-D", data, "-w", "-m", "fast", "stop"]); } };
  try {
    run(binary("initdb"), ["-D", data, "-U", "fac_admin_local", "--auth-local=trust", "--auth-host=trust", "--encoding=UTF8", "--locale=C"]);
    writeFileSync(join(data, "empty.env"), "# Ambiente fictício; não carregar credenciais reais.\n");
    run(binary("pg_ctl"), ["-D", data, "-l", join(data, "server.log"), "-o", `-p ${port} -h 127.0.0.1 -c fsync=off -c synchronous_commit=off`, "-w", "start"]);
    started = true;
    run(binary("psql"), ["-h", "127.0.0.1", "-p", String(port), "-U", "fac_admin_local", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE ${databaseName}`]);
    const npmCli = options.npmCli ?? process.env.npm_execpath;
    if (!npmCli) throw new Error("Inicie pelo comando npm run dev:admin-local ou informe npmCli.");
    run(process.execPath, [npmCli, "run", "db:deploy", "-w", "@fac/api"], { DATABASE_URL: url.split("?")[0], DIRECT_URL: url.split("?")[0] });
    return { url, env, data, close, run, applyManual(file) { return run(binary("psql"), ["-h", "127.0.0.1", "-p", String(port), "-U", "fac_admin_local", "-d", databaseName, "-v", "ON_ERROR_STOP=1", "-f", join(root, "database/manual", file)]); } };
  } catch (error) { close(); throw error; }
}
