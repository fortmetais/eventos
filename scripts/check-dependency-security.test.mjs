import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, test } from "node:test";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  installedPackage,
  securityFloors,
  verifyDependencyVersions,
  verifyInstalledDependencyCopies,
  verifyUuidVersions,
} from "./check-dependency-security.mjs";

const temporaryRoot = resolve(tmpdir());
const directory = mkdtempSync(join(temporaryRoot, "fac-dependency-security-"));
const root = pathToFileURL(directory + "/");
const vulnerableNodemailerVersions = ["10.6.5", "10.6.6", "10.6.7", "10.6.8"];
after(() => {
  const target = resolve(directory);
  assert.equal(dirname(target), temporaryRoot);
  assert(basename(target).startsWith("fac-dependency-security-"));
  rmSync(target, { recursive: true, force: true });
});

function fixture() {
  const packages = {},
    installed = {};
  for (const [name, version] of Object.entries(securityFloors)) {
    packages[`node_modules/${name}`] = { version };
    installed[name] = {
      version,
      directory: join(directory, "node_modules", name),
    };
  }
  return { lock: { packages }, installed };
}

function verify({ lock, installed }) {
  verifyDependencyVersions(lock, installed, root);
}

test("aceita todas as versões corrigidas, incluindo cópias aninhadas", () => {
  const data = fixture();
  data.lock.packages["node_modules/parent/node_modules/react-router"] = {
    version: "7.18.7",
  };
  verify(data);
});

for (const [name, version] of [
  ["react-router", "7.18.4"],
  ["react-router-dom", "7.18.4"],
  ["vite", "8.3.3"],
  ["vite", "8.3.6"],
  ["rolldown", "1.2.16"],
  ["express-rate-limit", "8.7.1"],
  ["express-rate-limit", "8.7.4"],
  ["form-data", "4.0.6"],
  ["glob", "7.2.3"],
  ["glob", "10.5.0"],
  ["glob", "14.0.5"],
  ["glob", "14.0.9"],
  ["glob", "15.0.4"],
  ["body-parser", "2.3.0"],
  ["ip-address", "10.7.3"],
  ["multer", "2.4.0"],
  ["nodemailer", "10.1.3"],
  ["nodemailer", "10.6.4"],
  ...vulnerableNodemailerVersions.map((version) => ["nodemailer", version]),
  ["parse5", "7.3.0"],
  ["parse5", "8.1.0"],
  ["semver", "7.8.5"],
  ["unzipper", "0.10.14"],
  ["unzipper", "0.12.3"],
  ["unzipper", "0.12.4"],
  ["ws", "8.23.0"],
  ["ws", "8.23.2"],
  ["ws", "8.23.3"],
  ["zod", "3.25.76"],
])
  test(`recusa ${name} ${version} no lockfile`, () => {
    const data = fixture();
    data.lock.packages[`node_modules/${name}`].version = version;
    assert.throws(() => verify(data), new RegExp(`Atualize ${name}`));
  });

for (const [name, version] of [
  ["react-router", "7.18.4"],
  ["react-router-dom", "7.18.4"],
  ["vite", "8.3.6"],
  ["rolldown", "1.2.16"],
  ["express-rate-limit", "8.7.1"],
  ["form-data", "4.0.6"],
  ["glob", "7.2.3"],
  ["nodemailer", "10.6.4"],
  ["parse5", "7.3.0"],
  ["unzipper", "0.12.3"],
  ["ws", "8.23.1"],
])
  test(`recusa uma cópia aninhada vulnerável de ${name}`, () => {
    const data = fixture();
    data.lock.packages[`apps/web/node_modules/parent/node_modules/${name}`] = {
      version,
    };
    assert.throws(() => verify(data), /apps\/web\/node_modules\/parent/);
  });

test("recusa instalação antiga mesmo quando o lockfile está corrigido", () => {
  const data = fixture();
  data.installed["express-rate-limit"].version = "8.7.1";
  assert.throws(() => verify(data), /express-rate-limit instalado está abaixo/);
});

for (const version of vulnerableNodemailerVersions)
  test(`recusa nodemailer ${version} instalado com lockfile corrigido`, () => {
    const data = fixture();
    data.installed.nodemailer.version = version;
    assert.throws(() => verify(data), /nodemailer instalado está abaixo/);
  });

for (const version of vulnerableNodemailerVersions)
  test(`recusa nodemailer ${version} aninhado no lockfile com pacote principal corrigido`, () => {
    const data = fixture();
    data.lock.packages["apps/api/node_modules/parent/node_modules/nodemailer"] =
      {
        version,
      };
    assert.throws(
      () => verify(data),
      /Atualize nodemailer: apps\/api\/node_modules\/parent/,
    );
  });

test("recusa uma versão instalada segura que diverge do lockfile", () => {
  const data = fixture();
  data.installed["react-router"].version = "7.18.8";
  assert.throws(
    () => verify(data),
    /react-router instalado diverge do lockfile/,
  );
});

test("verifica todas as resoluções de um pacote com múltiplos consumidores", () => {
  const data = fixture();
  data.installed.glob = [
    data.installed.glob,
    {
      version: "7.2.3",
      directory: join(
        directory,
        "apps/api/node_modules/archiver-utils/node_modules/glob",
      ),
    },
  ];
  assert.throws(() => verify(data), /glob instalado está abaixo/);
});

test("aceita duas resoluções corrigidas de glob, inclusive aninhada", () => {
  const data = fixture();
  const path = "apps/api/node_modules/archiver-utils/node_modules/glob";
  data.lock.packages[path] = { version: securityFloors.glob };
  data.installed.glob = [
    data.installed.glob,
    {
      version: securityFloors.glob,
      directory: join(directory, path),
    },
  ];
  verify(data);
});

test("recusa pacote instalado em caminho ausente do lockfile", () => {
  const data = fixture();
  data.installed["react-router"].directory = join(
    directory,
    "unlocked",
    "react-router",
  );
  assert.throws(
    () => verify(data),
    /react-router instalado diverge do lockfile/,
  );
});

test("exige cada biblioteca monitorada no lockfile", () => {
  const data = fixture();
  delete data.lock.packages["node_modules/express-rate-limit"];
  assert.throws(() => verify(data), /express-rate-limit não foi encontrado/);
});

for (const version of ["7.18.7-rc.1", "7.19.0-beta.1", "invalid", undefined])
  test(`recusa versão não estável ou inválida: ${version}`, () => {
    const data = fixture();
    data.lock.packages["node_modules/react-router"].version = version;
    assert.throws(() => verify(data), /Atualize react-router/);
  });

test("recusa prerelease instalado mesmo quando o lockfile está estável", () => {
  const data = fixture();
  data.installed["react-router"].version = "7.18.7-rc.1";
  assert.throws(() => verify(data), /react-router instalado está abaixo/);
});

for (const name of ["react-router", "react-router-dom"])
  test(`não aceita a linha 8 vulnerável de ${name} como maior que 7.18.7`, () => {
    const data = fixture();
    data.lock.packages[`node_modules/${name}`].version = "8.5.0";
    data.installed[name].version = "8.5.0";
    assert.throws(() => verify(data), new RegExp(`Atualize ${name}`));
    data.lock.packages[`node_modules/${name}`].version = "8.5.1";
    data.installed[name].version = "8.5.1";
    verify(data);
  });

function writePackage(path, name, version) {
  mkdirSync(join(path, "dist"), { recursive: true });
  writeFileSync(
    join(path, "package.json"),
    JSON.stringify({
      name,
      version,
      exports: { ".": "./dist/index.cjs" },
    }),
  );
  writeFileSync(
    join(path, "dist", "index.cjs"),
    "throw new Error('Não execute o pacote ao ler metadados');",
  );
}

function installedFixture() {
  const local = mkdtempSync(join(directory, "installed-"));
  const { lock } = fixture();
  for (const [path, pkg] of Object.entries(lock.packages)) {
    const name = path.slice("node_modules/".length);
    writePackage(join(local, path), name, pkg.version);
  }
  return { local, lock, root: pathToFileURL(local + "/") };
}

test("confere todas as cópias físicas monitoradas sem executar seus módulos", () => {
  const data = installedFixture();
  const path = "apps/api/node_modules/archiver-utils/node_modules/glob";
  data.lock.packages[path] = { version: securityFloors.glob };
  writePackage(join(data.local, path), "glob", securityFloors.glob);
  verifyInstalledDependencyCopies(data.lock, data.root);
});

test("bloqueia cópia instalada aninhada antiga com lockfile e pacote principal corrigidos", () => {
  const data = installedFixture();
  const path = "apps/api/node_modules/exceljs/node_modules/unzipper";
  data.lock.packages[path] = { version: "0.12.5" };
  writePackage(join(data.local, path), "unzipper", "0.10.14");
  assert.throws(
    () => verifyInstalledDependencyCopies(data.lock, data.root),
    /apps\/api\/node_modules\/exceljs\/node_modules\/unzipper instalado contém versão vulnerável/,
  );
});

for (const version of vulnerableNodemailerVersions)
  test(`bloqueia cópia física aninhada de nodemailer ${version} mesmo com lockfile corrigido`, () => {
    const data = installedFixture();
    const path = "apps/api/node_modules/parent/node_modules/nodemailer";
    data.lock.packages[path] = { version: securityFloors.nodemailer };
    writePackage(join(data.local, path), "nodemailer", version);
    assert.throws(
      () => verifyInstalledDependencyCopies(data.lock, data.root),
      /nodemailer instalado contém versão vulnerável/,
    );
  });

for (const [name, version] of [
  ["vite", "8.3.6"],
  ["rolldown", "1.2.16"],
  ["semver", "7.8.5"],
  ["ws", "8.23.3"],
])
  test(`bloqueia cópia física vulnerável de ${name} mesmo com lockfile corrigido`, () => {
    const data = installedFixture();
    const path = `apps/web/node_modules/vitest/node_modules/${name}`;
    data.lock.packages[path] = { version: securityFloors[name] };
    writePackage(join(data.local, path), name, version);
    assert.throws(
      () => verifyInstalledDependencyCopies(data.lock, data.root),
      new RegExp(`${name} instalado contém versão vulnerável`),
    );
  });

test("bloqueia cópia aninhada instalada segura que diverge do lockfile", () => {
  const data = installedFixture();
  const path = "node_modules/superagent/node_modules/form-data";
  data.lock.packages[path] = { version: "4.0.7" };
  writePackage(join(data.local, path), "form-data", "4.0.8");
  assert.throws(
    () => verifyInstalledDependencyCopies(data.lock, data.root),
    /form-data instalado diverge do lockfile/,
  );
});

test("não ignora cópia monitorada ausente na instalação", () => {
  const data = installedFixture();
  data.lock.packages["node_modules/superagent/node_modules/form-data"] = {
    version: "4.0.7",
  };
  assert.throws(
    () => verifyInstalledDependencyCopies(data.lock, data.root),
    /form-data não está instalado em node_modules\/superagent/,
  );
});

test("confere a identidade do pacote físico no caminho monitorado", () => {
  const data = installedFixture();
  writePackage(
    join(data.local, "node_modules/ws"),
    "pacote-inesperado",
    "8.23.0",
  );
  assert.throws(
    () => verifyInstalledDependencyCopies(data.lock, data.root),
    /Pacote instalado inesperado em node_modules\/ws/,
  );
});

test("resolve a cópia de unzipper usada pelo ExcelJS em vez da versão segura na raiz", () => {
  const base = join(directory, "exceljs-consumer");
  const excel = join(base, "node_modules/exceljs");
  const direct = join(base, "node_modules/unzipper");
  const nested = join(excel, "node_modules/unzipper");
  writePackage(excel, "exceljs", "4.4.0");
  writePackage(direct, "unzipper", "0.12.5");
  writePackage(nested, "unzipper", "0.10.14");
  const consumer = createRequire(join(base, "consumer.cjs"));
  const excelConsumer = createRequire(consumer.resolve("exceljs"));
  assert.equal(installedPackage(consumer, "unzipper").version, "0.12.5");
  const data = fixture();
  data.installed.unzipper = installedPackage(excelConsumer, "unzipper");
  assert.throws(() => verify(data), /unzipper instalado está abaixo/);
});

test("identifica versão por entry point quando package.json não é exportado", () => {
  const base = join(directory, "exports-fixture");
  mkdirSync(base, { recursive: true });
  const pkg = join(base, "node_modules", "express-rate-limit");
  writePackage(pkg, "express-rate-limit", "8.7.5");
  const consumer = createRequire(join(base, "consumer.cjs"));
  assert.throws(() => consumer.resolve("express-rate-limit/package.json"), {
    code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
  });
  assert.deepEqual(installedPackage(consumer, "express-rate-limit"), {
    version: "8.7.5",
    directory: pkg,
  });
});

test("usa a cópia de react-router realmente resolvida pelo react-router-dom", () => {
  const base = join(directory, "consumer-fixture");
  const dom = join(base, "node_modules", "react-router-dom");
  const directRouter = join(base, "node_modules", "react-router");
  const nestedRouter = join(dom, "node_modules", "react-router");
  writePackage(dom, "react-router-dom", "7.18.7");
  writePackage(directRouter, "react-router", "7.18.7");
  writePackage(nestedRouter, "react-router", "7.18.4");
  const webRequire = createRequire(join(base, "consumer.cjs"));
  const domRequire = createRequire(webRequire.resolve("react-router-dom"));
  assert.equal(installedPackage(webRequire, "react-router").version, "7.18.7");
  assert.deepEqual(installedPackage(domRequire, "react-router"), {
    version: "7.18.4",
    directory: nestedRouter,
  });
  const data = fixture();
  data.installed["react-router"] = installedPackage(domRequire, "react-router");
  assert.throws(() => verify(data), /react-router instalado está abaixo/);
});

test("preserva o override UUID em todas as cópias e na resolução do ExcelJS", () => {
  verifyUuidVersions(
    {
      packages: {
        "node_modules/uuid": { version: "11.1.1" },
        "node_modules/exceljs/node_modules/uuid": { version: "11.1.1" },
      },
    },
    "11.1.1",
    "11.1.1",
  );
});

test("bloqueia a regressão UUID aninhada introduzida por npm antigo", () => {
  assert.throws(
    () =>
      verifyUuidVersions(
        {
          packages: {
            "node_modules/uuid": { version: "11.1.1" },
            "node_modules/exceljs/node_modules/uuid": { version: "8.3.2" },
          },
        },
        "11.1.1",
        "11.1.1",
      ),
    /O lockfile contém UUID diferente/,
  );
});

test("bloqueia o UUID instalado antigo mesmo com lockfile corrigido", () => {
  assert.throws(
    () =>
      verifyUuidVersions(
        {
          packages: {
            "node_modules/uuid": { version: "11.1.1" },
          },
        },
        "8.3.2",
        "11.1.1",
      ),
    /UUID instalado diverge/,
  );
});

test("bloqueia ausência do UUID no lockfile", () => {
  assert.throws(
    () => verifyUuidVersions({ packages: {} }, "11.1.1", "11.1.1"),
    /O lockfile contém UUID diferente/,
  );
});

const apiRequire = createRequire(
  new URL("../apps/api/package.json", import.meta.url),
);

test("nodemailer não entrega a um domínio escondido por um segundo @ sem vírgula", async () => {
  // GHSA-2rr7-3r8j-j22f: o domínio final não pode virar nome de exibição.
  const nodemailer = apiRequire("nodemailer");
  const transporter = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  try {
    for (const to of [
      "user@outside.example @allowed.example",
      "user@outside.example\u00a0@allowed.example",
      "user@outside.example(comentario)@allowed.example",
      'user@outside.example "@allowed.example"',
      "<user@outside.example> @allowed.example",
    ]) {
      const result = await transporter.sendMail({
        from: "organizacao@example.test",
        to,
        subject: "Mensagem fictícia",
        text: "Somente teste em memória, sem entrega SMTP.",
      });
      assert.deepEqual(result.envelope.to, [], to);
    }
  } finally {
    transporter.close();
  }
});

test("nodemailer preserva a caixa completa em partes locais com espaços ou comentários junto ao ponto", async () => {
  // GHSA-7j7x-qp4q-rwj3: não entregar somente ao último átomo local.
  const nodemailer = apiRequire("nodemailer");
  const transporter = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  try {
    for (const [to, expected] of [
      ["victim . attacker@corp.example", "victim.attacker@corp.example"],
      ["user(x).name@example.test", "user.name@example.test"],
      ["a.b . c.d@example.test", "a.b.c.d@example.test"],
    ]) {
      const result = await transporter.sendMail({
        from: "organizacao@example.test",
        to,
        subject: "Mensagem fictícia",
        text: "Somente teste em memória, sem entrega SMTP.",
      });
      assert.deepEqual(result.envelope.to, [expected], to);
    }
  } finally {
    transporter.close();
  }
});

test("nodemailer preserva nomes, endereços normais e múltiplos destinatários separados por vírgula", async () => {
  const nodemailer = apiRequire("nodemailer");
  const transporter = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  try {
    const result = await transporter.sendMail({
      from: "Organização <organizacao@example.test>",
      to: "Primeira Pessoa <primeira.pessoa@example.test>, segunda@example.test",
      subject: "Mensagem fictícia",
      text: "Somente teste em memória, sem entrega SMTP.",
    });
    assert.equal(result.envelope.from, "organizacao@example.test");
    assert.deepEqual(result.envelope.to, [
      "primeira.pessoa@example.test",
      "segunda@example.test",
    ]);
  } finally {
    transporter.close();
  }
});

test("form-data impede injetar cabeçalhos pelo nome do campo ou do arquivo", () => {
  const superagentRequire = createRequire(apiRequire.resolve("superagent"));
  const FormData = superagentRequire("form-data");
  for (const [field, filename] of [
    ['nome"\r\nX-Injected: campo', "anexo.txt"],
    ["anexo", 'arquivo.txt"\r\nX-Injected: arquivo'],
  ]) {
    const form = new FormData();
    form.append(field, Buffer.from("conteúdo permitido"), { filename });
    const multipart = form.getBuffer().toString();
    assert(!multipart.includes("\r\nX-Injected:"));
    assert.equal((multipart.match(/Content-Disposition:/g) ?? []).length, 1);
    assert(multipart.includes("conteúdo permitido"));
  }
});

test("form-data impede CRLF em contentType e cabeçalhos extras sem alterar aspas ou charset", () => {
  const consumer = createRequire(apiRequire.resolve("superagent"));
  const FormData = consumer("form-data");
  const contentType = 'text/plain; charset="utf-8"';
  for (const options of [
    { contentType: contentType + "\r\nX-Injected: tipo" },
    { contentType, header: { "X-Extra\r\nX-Injected": "chave" } },
    {
      contentType,
      header: { "X-Extra": 'modo="permitido"\r\nX-Injected: valor' },
    },
    {
      contentType,
      header: { "X-Extra": ["primeiro", "segundo\r\nX-Injected: lista"] },
    },
  ]) {
    const form = new FormData();
    form.append("anexo", Buffer.from("conteúdo permitido"), {
      filename: "dados.txt",
      ...options,
    });
    const multipart = form.getBuffer().toString();
    assert(!multipart.includes("\r\nX-Injected:"));
    assert(multipart.includes(contentType));
    assert(multipart.includes("conteúdo permitido"));
    if (typeof options.header?.["X-Extra"] === "string")
      assert(multipart.includes('modo="permitido"'));
  }
});

for (const transport of ["stream", "json"])
  for (const reuse of ["defaults", "message"])
    test(`nodemailer ${transport} não reaproveita anexos privados entre mensagens (${reuse})`, async () => {
      const nodemailer = apiRequire("nodemailer");
      const attachments = [
        { filename: "padrao.txt", content: Buffer.from("padrão público") },
      ];
      const original = structuredClone(attachments);
      // Os dois transportes compõem em memória: nenhum endereço SMTP é usado.
      const transporter = nodemailer.createTransport(
        {
          ...(transport === "stream"
            ? { streamTransport: true, buffer: true }
            : { jsonTransport: true }),
          attachDataUrls: true,
          disableFileAccess: true,
          disableUrlAccess: true,
        },
        reuse === "defaults" ? { attachments } : {},
      );
      const shared = {
        from: "organizacao@example.test",
        to: "primeiro@example.test",
        ...(reuse === "message" ? { attachments } : {}),
      };
      try {
        const image = Buffer.from(
          "imagem privada da primeira candidatura",
        ).toString("base64");
        const first = await transporter.sendMail({
          ...shared,
          html: `<p>Primeira mensagem</p><img src="data:image/png;base64,${image}">`,
        });
        const second = await transporter.sendMail({
          ...shared,
          to: "segundo@example.test",
          html: "<p>Outra candidatura, sem imagem</p>",
        });
        assert(first.message.toString().includes("image-1.png"));
        assert(second.message.toString().includes("padrao.txt"));
        assert(!second.message.toString().includes("image-1"));
        assert(!second.message.toString().includes(image));
        assert.equal(attachments.length, 1);
        assert.equal(attachments[0].filename, original[0].filename);
        assert(Buffer.isBuffer(attachments[0].content));
        assert.equal(attachments[0].content.toString(), "padrão público");
      } finally {
        transporter.close();
      }
    });

test(
  "nodemailer preserva cabeçalhos na mesma origem e os remove no redirecionamento para outra origem",
  { timeout: 10_000 },
  async () => {
    const fetchAttachment = apiRequire("nodemailer/lib/fetch");
    const received = new Map();
    const receiver = createServer((request, response) => {
      received.set("cross", request.headers);
      response.end("anexo fictício");
    });
    const origin = createServer((request, response) => {
      if (request.url === "/same") {
        received.set("same", request.headers);
        response.end("anexo fictício");
      } else {
        response.writeHead(302, {
          location:
            request.url === "/redirect-same"
              ? "/same"
              : `http://127.0.0.1:${receiver.address().port}/anexo`,
        });
        response.end();
      }
    });
    try {
      receiver.listen(0, "127.0.0.1");
      await once(receiver, "listening");
      origin.listen(0, "127.0.0.1");
      await once(origin, "listening");
      const headers = {
        "X-Candidate-Key": "segredo-fictício",
        "X-Tenant-Context": "organizacao-ficticia",
        Authorization: "Bearer fixture",
      };
      const originalHeaders = { ...headers };
      for (const path of ["redirect-same", "redirect-cross"]) {
        const stream = fetchAttachment(
          `http://127.0.0.1:${origin.address().port}/${path}`,
          { headers },
        );
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        assert.equal(Buffer.concat(chunks).toString(), "anexo fictício");
      }
      for (const [name, value] of Object.entries(headers)) {
        assert.equal(received.get("same")[name.toLowerCase()], value);
        assert.equal(received.get("cross")[name.toLowerCase()], undefined);
      }
      assert.deepEqual(headers, originalHeaders);
    } finally {
      for (const server of [origin, receiver]) {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
    }
  },
);

test("as duas cópias de archiver-utils preservam glob.sync, expansão e exclusões", () => {
  const excelRequire = createRequire(apiRequire.resolve("exceljs"));
  const archiverRequire = createRequire(excelRequire.resolve("archiver"));
  const zipStreamRequire = createRequire(archiverRequire.resolve("zip-stream"));
  const base = join(directory, "glob-compatibility");
  for (const file of [
    "docs/a.txt",
    "docs/ignorar.txt",
    "docs/oculto/b.txt",
    "imagens/c.png",
    "imagens/d.jpg",
  ]) {
    mkdirSync(dirname(join(base, file)), { recursive: true });
    writeFileSync(join(base, file), "dado fictício");
  }
  for (const consumer of [archiverRequire, zipStreamRequire]) {
    const utils = consumer("archiver-utils");
    const resolved = createRequire(consumer.resolve("archiver-utils"));
    assert.equal(typeof resolved("glob").sync, "function");
    const files = utils.file.expand(
      { cwd: base, ignore: "**/oculto/**", filter: "isFile" },
      ["{docs,imagens}/**/*.{txt,png}", "!**/ignorar.*"],
    );
    assert.deepEqual(files.map((file) => file.replaceAll("\\", "/")).sort(), [
      "docs/a.txt",
      "imagens/c.png",
    ]);
  }
});

for (const method of ["stream", "directory"])
  test(
    `unzipper ${method} bloqueia travessia para diretório irmão com prefixo comum`,
    { timeout: 10_000 },
    async () => {
      const excelRequire = createRequire(apiRequire.resolve("exceljs"));
      const unzipper = excelRequire("unzipper");
      const JSZip = excelRequire("jszip");
      const destinationName = `zip-${method}`;
      const destination = join(directory, destinationName);
      const escaped = join(directory, `${destinationName}-evil`, "escaped.txt");
      const unsafeName = `../${destinationName}-evil/escaped.txt`;
      const zip = new JSZip();
      zip.file(unsafeName, "somente dado fictício", { createFolders: false });
      zip.file("inside/normal.txt", "arquivo permitido");
      const buffer = await zip.generateAsync({
        type: "nodebuffer",
        compression: "STORE",
      });
      const opened = await unzipper.Open.buffer(buffer);
      assert(
        opened.files.some((file) => file.path === unsafeName),
        "O ZIP de teste deve preservar a entrada de travessia.",
      );
      mkdirSync(destination, { recursive: true });
      if (method === "stream") {
        const extract = unzipper.Extract({ path: destination });
        const complete = extract.promise();
        Readable.from([buffer]).pipe(extract);
        await complete;
      } else await opened.extract({ path: destination });
      assert.equal(existsSync(escaped), false);
      assert.equal(
        readFileSync(join(destination, "inside/normal.txt"), "utf8"),
        "arquivo permitido",
      );
    },
  );

test("a execução direta do checker realmente valida a instalação, inclusive no Windows", () => {
  const output = execFileSync(
    process.execPath,
    [
      fileURLToPath(
        new URL("./check-dependency-security.mjs", import.meta.url),
      ),
    ],
    {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {},
      encoding: "utf8",
      timeout: 10_000,
      windowsHide: true,
    },
  );
  assert.match(output, /UUID 11\.1\.1 conferido/);
  assert.match(output, /todas as cópias instaladas/);
});

test("o limiter real preserva cinco requisições quando Object.prototype.max está contaminado", () => {
  // Keep this attack simulation outside the test runner and any application
  // process. No app config, production credentials, database or remote HTTP.
  const code = `
    import assert from "node:assert/strict";
    import { once } from "node:events";
    import express from "express";
    import request from "supertest";
    import { rateLimit } from "express-rate-limit";

    const app = express();
    const previous = Object.getOwnPropertyDescriptor(Object.prototype, "max");
    try {
      Object.prototype.max = 1_000_000_000;
      const options = { windowMs: 60_000 };
      assert.equal(options.max, 1_000_000_000);
      assert.equal(Object.hasOwn(options, "max"), false);
      assert.equal(Object.hasOwn(options, "limit"), false);
      app.use(rateLimit(options));
    } finally {
      if (previous) Object.defineProperty(Object.prototype, "max", previous);
      else delete Object.prototype.max;
    }
    app.get("/", (_req, res) => res.sendStatus(200));
    const statuses = [];
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      for (let i = 0; i < 6; i++) statuses.push((await request(server).get("/")).status);
      assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    console.log(JSON.stringify(statuses));
  `;
  const output = execFileSync(
    process.execPath,
    ["--input-type=module", "--eval", code],
    {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {},
      encoding: "utf8",
      timeout: 15_000,
      windowsHide: true,
    },
  );
  assert.deepEqual(JSON.parse(output.trim()), [200, 200, 200, 200, 200, 429]);
});
