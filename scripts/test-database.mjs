import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const windows = process.platform === "win32";
const pgBin =
  process.env.PG_BIN ?? (windows ? "C:/Program Files/PostgreSQL/12/bin" : "");
const binary = (name) =>
  pgBin ? join(pgBin, `${name}${windows ? ".exe" : ""}`) : name;
const npmCli = process.env.npm_execpath;
if (!npmCli)
  throw new Error("Execute este script pelo comando npm run test:database.");
function run(file, args, env = process.env) {
  const result = spawnSync(file, args, {
    cwd: root,
    // Os arquivos SQL são UTF-8. No Windows, psql pode usar WIN1252 por
    // padrão e gravar acentos corrompidos nas funções do banco descartável.
    // Os testes e seus subprocessos também precisam herdar esta codificação.
    env: { ...env, PGCLIENTENCODING: "UTF8" },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${file} terminou com código ${result.status}`);
}
const local = join(root, ".local");
mkdirSync(local, { recursive: true });
const data = mkdtempSync(join(local, "test-postgres-"));
if (!existsSync(binary("initdb")) && pgBin)
  throw new Error("Informe PG_BIN com os binários PostgreSQL instalados.");
const port = await new Promise((resolvePort, reject) => {
  const server = createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const port = server.address().port;
    server.close(() => resolvePort(port));
  });
});
let started = false;
try {
  run(binary("initdb"), [
    "-D",
    data,
    "-U",
    "fac_test",
    "--auth-local=trust",
    "--auth-host=trust",
    "--encoding=UTF8",
    "--locale=C",
  ]);
  const log = join(data, "server.log");
  const socketOptions = windows ? "" : " -c unix_socket_directories=";
  try {
    run(binary("pg_ctl"), [
      "-D",
      data,
      "-l",
      log,
      "-o",
      `-p ${port} -h 127.0.0.1 -c fsync=off -c synchronous_commit=off${socketOptions}`,
      "-w",
      "start",
    ]);
    started = true;
  } catch (error) {
    if (existsSync(log)) console.error(readFileSync(log, "utf8"));
    throw error;
  }
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_tests",
  ]);
  const url = `postgresql://fac_test@127.0.0.1:${port}/fac_tests`;
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_initial_tests",
  ]);
  for (const script of [
    "01_acesso_e_administrador.sql",
    "02_organizacoes_e_responsaveis.sql",
    "21_correcoes_fichas.sql",
    "20_auditoria_acesso_temporario.sql",
    "11_funcoes_organizacao.sql",
    "03_pessoas_e_participantes.sql",
  ]) {
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      "fac_initial_tests",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      join(root, "database", "manual", script),
    ]);
  }
  const env = {
    ...process.env,
    NODE_ENV: "test",
    DATABASE_URL: url,
    DIRECT_URL: url,
    TEST_DATABASE_URL: `${url}?schema=acesso`,
    TEST_PLATFORM_ADMIN_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_platform_admin_tests?schema=acesso`,
    TEST_INITIAL_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_initial_tests?schema=acesso`,
    TEST_EVENTS_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_events_tests?schema=acesso`,
    TEST_VOLUNTEER_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_volunteer_tests?schema=acesso`,
    TEST_CAMPER_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_camper_tests?schema=acesso`,
    TEST_NOTICE_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_notice_tests?schema=acesso`,
    TEST_DEPARTMENT_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_department_tests?schema=acesso`,
    TEST_FUNCTION_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_function_tests?schema=acesso`,
    TEST_IMPORT_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_import_tests?schema=acesso`,
    TEST_EVENT_IMPORT_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_event_import_tests?schema=acesso`,
    TEST_REGISTRATION_CORRECTIONS_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_registration_corrections_tests?schema=acesso`,
    TEST_EVENT_SUMMARY_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_event_summary_tests?schema=acesso`,
    TEST_TEMPORARY_ACCESS_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_temporary_access_tests?schema=acesso`,
    TEST_SCOPED_ACCESS_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_scoped_access_tests?schema=acesso`,
    TEST_ACCESS_MANAGEMENT_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_scoped_access_tests?schema=acesso`,
    TEST_MEETINGS_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_meetings_tests?schema=acesso`,
    TEST_EVENT_ATTENDANCE_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_event_attendance_tests?schema=acesso`,
    TEST_EVENT_MEDALS_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_event_medals_tests?schema=acesso`,
    TEST_REGISTRATION_INVITATIONS_DATABASE_URL: `postgresql://fac_test@127.0.0.1:${port}/fac_registration_invitations_tests?schema=acesso`,
  };
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_events_tests",
  ]);
  for (const script of [
    "01_acesso_e_administrador.sql",
    "02_organizacoes_e_responsaveis.sql",
    "21_correcoes_fichas.sql",
    "20_auditoria_acesso_temporario.sql",
    "11_funcoes_organizacao.sql",
    "03_pessoas_e_participantes.sql",
    "05_eventos_e_periodos.sql",
    "14_banners_e_url_evento.sql",
  ]) {
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      "fac_events_tests",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      join(root, "database", "manual", script),
    ]);
  }
  // A etapa aditiva deve poder ser reaplicada a uma instalação gradual.
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "fac_events_tests",
    "-v",
    "ON_ERROR_STOP=1",
    "-f",
    join(root, "database/manual/14_banners_e_url_evento.sql"),
  ]);
  run(process.execPath, [npmCli, "run", "db:deploy"], env);
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_volunteer_tests",
  ]);
  for (const script of [
    "01_acesso_e_administrador.sql",
    "02_organizacoes_e_responsaveis.sql",
    "21_correcoes_fichas.sql",
    "20_auditoria_acesso_temporario.sql",
    "11_funcoes_organizacao.sql",
    "03_pessoas_e_participantes.sql",
    "05_eventos_e_periodos.sql",
    "14_banners_e_url_evento.sql",
    "06_fichas_servos_e_inscricoes.sql",
    "08_departamentos_e_vagas.sql",
    "09_autorizacao_responsavel.sql",
    "22_gestao_campistas_por_campanha.sql",
  ]) {
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      "fac_volunteer_tests",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      join(root, "database", "manual", script),
    ]);
  }
  // Campistas usam a instalação manual e também seus convites públicos.
  // Preserve a base gradual de servos, que testa a ausência de avisos.
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_camper_tests TEMPLATE fac_volunteer_tests",
  ]);
  for (const script of [
    "07_avisos_e_confirmacao_servos.sql",
    "18_respostas_presenca.sql",
    "19_respostas_espiritualidade.sql",
  ]) {
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      "fac_camper_tests",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      join(root, "database", "manual", script),
    ]);
  }
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_notice_tests",
  ]);
  for (const script of [
    "01_acesso_e_administrador.sql",
    "02_organizacoes_e_responsaveis.sql",
    "21_correcoes_fichas.sql",
    "20_auditoria_acesso_temporario.sql",
    "11_funcoes_organizacao.sql",
    "03_pessoas_e_participantes.sql",
    "05_eventos_e_periodos.sql",
    "14_banners_e_url_evento.sql",
    "06_fichas_servos_e_inscricoes.sql",
    "07_avisos_e_confirmacao_servos.sql",
    "18_respostas_presenca.sql",
    "19_respostas_espiritualidade.sql",
    "08_departamentos_e_vagas.sql",
    "22_gestao_campistas_por_campanha.sql",
  ]) {
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      "fac_notice_tests",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      join(root, "database", "manual", script),
    ]);
  }
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_department_tests",
  ]);
  for (const script of [
    "01_acesso_e_administrador.sql",
    "02_organizacoes_e_responsaveis.sql",
    "21_correcoes_fichas.sql",
    "20_auditoria_acesso_temporario.sql",
    "11_funcoes_organizacao.sql",
    "03_pessoas_e_participantes.sql",
    "05_eventos_e_periodos.sql",
    "14_banners_e_url_evento.sql",
    "06_fichas_servos_e_inscricoes.sql",
    "08_departamentos_e_vagas.sql",
    "22_gestao_campistas_por_campanha.sql",
  ])
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      "fac_department_tests",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      join(root, "database", "manual", script),
    ]);
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_function_tests",
  ]);
  for (const file of [
    join(root, "database/manual/01_acesso_e_administrador.sql"),
    join(root, "database/manual/02_organizacoes_e_responsaveis.sql"),
    join(root, "database/manual/21_correcoes_fichas.sql"),
    join(root, "database/manual/20_auditoria_acesso_temporario.sql"),
    join(root, "apps/api/tests/fixtures/organization-functions-legacy.sql"),
    join(root, "database/manual/11_funcoes_organizacao.sql"),
    join(root, "database/manual/05_eventos_e_periodos.sql"),
    join(root, "database/manual/14_banners_e_url_evento.sql"),
  ])
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      "fac_function_tests",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      file,
    ]);
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_import_tests",
  ]);
  for (const script of [
    "01_acesso_e_administrador.sql",
    "02_organizacoes_e_responsaveis.sql",
    "21_correcoes_fichas.sql",
    "20_auditoria_acesso_temporario.sql",
    "11_funcoes_organizacao.sql",
    "03_pessoas_e_participantes.sql",
    "05_eventos_e_periodos.sql",
    "14_banners_e_url_evento.sql",
    "06_fichas_servos_e_inscricoes.sql",
    "08_departamentos_e_vagas.sql",
    "09_autorizacao_responsavel.sql",
    "13_cadastros_anteriores.sql",
    "22_gestao_campistas_por_campanha.sql",
  ])
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      "fac_import_tests",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      join(root, "database/manual", script),
    ]);
  // Ensaiar a atualização aditiva nas bases graduais que já têm inscrições.
  for (const database of [
    "fac_volunteer_tests",
    "fac_camper_tests",
    "fac_notice_tests",
    "fac_department_tests",
    "fac_import_tests",
  ])
    for (const script of [
      "13_cadastros_anteriores.sql",
      "16_importacao_candidaturas.sql",
      "21_correcoes_fichas.sql",
      "17_mensagens_aceite.sql",
      "19_respostas_espiritualidade.sql",
      "22_gestao_campistas_por_campanha.sql",
      "23_gestao_acessos_hierarquicos.sql",
      "24_reunioes_presencas.sql",
      "25_inscricoes_avulsas.sql",
      "26_reunioes_multiplos_departamentos.sql",
      "27_avulsas_na_chamada.sql",
      "28_comprovantes_pagamento.sql",
      "29_enderecos_organizacoes.sql",
      "30_composicao_atual_reunioes_abertas.sql",
      "31_descricao_comprovantes_pagamento.sql",
      "36_fotos_reunioes.sql",
    ])
      run(binary("psql"), [
        "-h",
        "127.0.0.1",
        "-p",
        String(port),
        "-U",
        "fac_test",
        "-d",
        database,
        "-v",
        "ON_ERROR_STOP=1",
        "-f",
        join(root, "database/manual", script),
      ]);
  // A configuração opcional do evento também funciona antes da etapa de inscrições.
  for (const database of ["fac_events_tests", "fac_function_tests"])
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      database,
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      join(root, "database/manual/19_respostas_espiritualidade.sql"),
    ]);
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_event_import_tests",
  ]);
  const eventImportUrl = `postgresql://fac_test@127.0.0.1:${port}/fac_event_import_tests`;
  run(process.execPath, [npmCli, "run", "db:deploy"], {
    ...env,
    DATABASE_URL: eventImportUrl,
    DIRECT_URL: eventImportUrl,
  });
  // O SQL manual também deve aceitar reaplicação numa instalação por migrations.
  for (let attempt = 0; attempt < 2; attempt++)
    for (const script of [
      "20_auditoria_acesso_temporario.sql",
      "16_importacao_candidaturas.sql",
      "21_correcoes_fichas.sql",
      "17_mensagens_aceite.sql",
      "19_respostas_espiritualidade.sql",
      "22_gestao_campistas_por_campanha.sql",
      "24_reunioes_presencas.sql",
      "25_inscricoes_avulsas.sql",
      "26_reunioes_multiplos_departamentos.sql",
      "27_avulsas_na_chamada.sql",
      "28_comprovantes_pagamento.sql",
      "29_enderecos_organizacoes.sql",
      "30_composicao_atual_reunioes_abertas.sql",
      "31_descricao_comprovantes_pagamento.sql",
      "36_fotos_reunioes.sql",
    ])
      run(binary("psql"), [
        "-h",
        "127.0.0.1",
        "-p",
        String(port),
        "-U",
        "fac_test",
        "-d",
        "fac_event_import_tests",
        "-v",
        "ON_ERROR_STOP=1",
        "-f",
        join(root, "database/manual", script),
      ]);
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_temporary_access_tests",
  ]);
  for (const script of [
    "01_acesso_e_administrador.sql",
    "02_organizacoes_e_responsaveis.sql",
    "21_correcoes_fichas.sql",
    "11_funcoes_organizacao.sql",
    "20_auditoria_acesso_temporario.sql",
    "20_auditoria_acesso_temporario.sql",
  ])
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      "fac_temporary_access_tests",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      join(root, "database/manual", script),
    ]);
  // Correções e importações possuem bases independentes para testar em paralelo.
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_registration_corrections_tests TEMPLATE fac_event_import_tests",
  ]);
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_event_summary_tests TEMPLATE fac_event_import_tests",
  ]);
  // Algumas suítes reaplicam DDL na mesma base; não executar arquivos da API em paralelo.
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_scoped_access_tests TEMPLATE fac_event_import_tests",
  ]);
  for (let attempt = 0; attempt < 2; attempt++)
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      "fac_scoped_access_tests",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      join(root, "database/manual/23_gestao_acessos_hierarquicos.sql"),
    ]);
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_meetings_tests TEMPLATE fac_event_import_tests",
  ]);
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_registration_invitations_tests TEMPLATE fac_event_import_tests",
  ]);
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_event_attendance_tests TEMPLATE fac_event_import_tests",
  ]);
  for (let attempt = 0; attempt < 2; attempt++)
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      "fac_event_attendance_tests",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      join(root, "database/manual/32_conferencia_presenca_medalhas.sql"),
    ]);
  run(binary("psql"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "fac_test",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE fac_event_medals_tests TEMPLATE fac_event_import_tests",
  ]);
  for (let attempt = 0; attempt < 2; attempt++)
    run(binary("psql"), [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "fac_test",
      "-d",
      "fac_event_medals_tests",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      join(root, "database/manual/33_fluxos_medalhas_eventos.sql"),
    ]);
  // Prisma also reads the new account security columns in older staged fixtures.
  // Add only those nullable/defaulted columns; keep their historical schemas intact.
  const fixtureDatabases = [...new Set(Object.entries(env)
    .filter(([key]) => key.startsWith("TEST_") && key.endsWith("DATABASE_URL"))
    .map(([, value]) => new URL(value).pathname.slice(1)))].filter((name) => name !== "fac_platform_admin_tests");
  for (const fixture of fixtureDatabases) run(binary("psql"), [
    "-h", "127.0.0.1", "-p", String(port), "-U", "fac_test", "-d", fixture,
    "-v", "ON_ERROR_STOP=1", "-c", `DO $$ BEGIN IF to_regclass('acesso.contas') IS NOT NULL THEN
      ALTER TABLE acesso.contas ADD COLUMN IF NOT EXISTS bloqueado_em timestamptz(3),
      ADD COLUMN IF NOT EXISTS motivo_bloqueio text,
      ADD COLUMN IF NOT EXISTS sessoes_validas_apos timestamptz(3),
      ADD COLUMN IF NOT EXISTS sincronizacao_auth_pendente boolean NOT NULL DEFAULT false;
    END IF; END $$;`,
  ]);
  run(binary("psql"), ["-h", "127.0.0.1", "-p", String(port), "-U", "fac_test", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", "CREATE DATABASE fac_platform_admin_tests TEMPLATE fac_event_import_tests"]);
  for (let attempt = 0; attempt < 2; attempt++) run(binary("psql"), [
    "-h", "127.0.0.1", "-p", String(port), "-U", "fac_test", "-d", "fac_platform_admin_tests",
    "-v", "ON_ERROR_STOP=1", "-f", join(root, "database/manual/35_administracao_plataforma.sql"),
  ]);
  run(
    process.execPath,
    [npmCli, "run", "test", "-w", "@fac/api", "--", "--no-file-parallelism"],
    env,
  );
  run(process.execPath, [npmCli, "run", "test", "-w", "@fac/web"], env);
} finally {
  if (started) run(binary("pg_ctl"), ["-D", data, "-w", "-m", "fast", "stop"]);
  console.info(
    "Banco de teste isolado encerrado. Nenhuma base existente foi utilizada.",
  );
}
