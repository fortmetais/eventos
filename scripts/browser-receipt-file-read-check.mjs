import assert from "node:assert/strict";
import { mkdir, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

// Only disposable fake files and HTTP on this computer. No accounts or real uploads.
const root = fileURLToPath(new URL("../", import.meta.url));
const local = resolve(root, ".local");
const source = resolve(local, "receipt-file-handle-fixture.jpg");
const reportPath = resolve(local, "receipt-file-handle-reproduction.json");
for (const target of [source, reportPath]) {
  const path = relative(local, target);
  assert(path && !path.startsWith("..") && !isAbsolute(path));
}
await mkdir(local, { recursive: true });
const fixture = (length, value) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(length, value),
    Buffer.from([0xff, 0xd9]),
  ]);
const original = fixture(1024, 0x41),
  changed = fixture(2048, 0x42);
const received = [],
  failures = [];
const server = createServer((req, res) => {
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end('<!doctype html><input id="file" type="file" accept="image/jpeg">');
    return;
  }
  if (req.method !== "POST" || !req.url?.startsWith("/upload?")) {
    res.writeHead(404).end();
    return;
  }
  const phase = new URL(req.url, "http://127.0.0.1").searchParams.get("phase");
  const entry = {
    phase,
    bytesReceived: 0,
    ended: false,
    aborted: false,
    originalBytesPresent: false,
  };
  received.push(entry);
  const chunks = [];
  req.on("data", (chunk) => {
    chunks.push(chunk);
    entry.bytesReceived += chunk.length;
  });
  req.on("aborted", () => {
    entry.aborted = true;
  });
  req.on("error", () => {
    entry.aborted = true;
  });
  req.on("end", () => {
    entry.ended = true;
    entry.originalBytesPresent = Buffer.concat(chunks).includes(original);
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(
      JSON.stringify({ originalBytesPresent: entry.originalBytesPresent }),
    );
  });
});
let browser;
try {
  await new Promise((done, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", done);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH ??
      (process.platform === "win32"
        ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
        : undefined),
    headless: true,
    args: ["--no-proxy-server"],
  });
  const page = await browser.newPage();
  page.on("requestfailed", (req) => {
    if (req.url().startsWith(`${origin}/upload?`))
      failures.push({
        phase: new URL(req.url()).searchParams.get("phase"),
        errorText: req.failure()?.errorText,
      });
  });
  await page.goto(origin);
  let sequence = 0;
  async function scenario(phase, snapshot, modify) {
    await writeFile(source, original);
    const selectedAt = new Date(Date.now() - 30_000 + sequence++ * 10_000);
    await utimes(source, selectedAt, selectedAt);
    await page.locator("#file").setInputFiles(source);
    const metadata = await page.evaluate(async (useSnapshot) => {
      const input = document.querySelector("#file"),
        file = input.files[0];
      const properties = {
        size: file.size,
        lastModified: file.lastModified,
        type: file.type,
      };
      let prepared = file;
      if (useSnapshot) {
        const bytes = await new Promise((done, reject) => {
          const reader = new FileReader();
          reader.onload = () =>
            reader.result instanceof ArrayBuffer
              ? done(reader.result)
              : reject(new Error("Leitura sem bytes."));
          reader.onerror = () =>
            reject(reader.error ?? new Error("Falha de leitura."));
          reader.onabort = () => reject(new Error("Leitura interrompida."));
          reader.readAsArrayBuffer(file);
        });
        prepared = new File([bytes], file.name, {
          type: file.type,
          lastModified: file.lastModified,
        });
      }
      window.pendingFile = prepared;
      input.value = "";
      return {
        ...properties,
        inputCleared: input.files.length === 0,
        snapshot: useSnapshot,
      };
    }, snapshot);
    if (modify) {
      await writeFile(source, changed);
      const future = new Date(Date.now() + 90_000);
      await utimes(source, future, future);
    }
    const result = await page.evaluate(async (label) => {
      const body = new FormData();
      body.append("file", window.pendingFile);
      try {
        const response = await fetch(`/upload?phase=${label}`, {
          method: "POST",
          body,
        });
        return {
          status: response.status,
          result: await response.json(),
          errorName: null,
        };
      } catch (error) {
        return {
          status: null,
          errorName: error.name,
          errorMessage: error.message,
        };
      }
    }, phase);
    return { phase, metadata, ...result };
  }
  const control = await scenario("control", false, false);
  const stale = await scenario("stale", false, true);
  const snapshot = await scenario("snapshot", true, true);
  for (const result of [control, snapshot]) {
    assert.equal(result.status, 200);
    assert.equal(result.result.originalBytesPresent, true);
    assert.equal(result.metadata.inputCleared, true);
  }
  assert.equal(stale.status, null);
  assert.equal(stale.errorName, "TypeError");
  assert(
    failures.some(
      (entry) =>
        entry.phase === "stale" &&
        entry.errorText?.includes("ERR_UPLOAD_FILE_CHANGED"),
    ),
  );
  assert.equal(received.filter((entry) => entry.phase === "stale").length, 0);
  assert(
    received.every(
      (entry) => entry.ended && !entry.aborted && entry.originalBytesPresent,
    ),
  );
  const report = {
    checkedAt: new Date().toISOString(),
    browser: await browser.version(),
    originalBytes: original.length,
    modifiedBytes: changed.length,
    control,
    stale,
    snapshot,
    requestFailures: failures,
    serverRequests: received,
    interpretation:
      "Reproduz arquivo de disco alterado após seleção; limpar o input sozinho passou. Snapshot FileReader preservou os bytes. Não comprova a causa no telefone do usuário.",
  };
  await writeFile(reportPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  try {
    if (browser) await browser.close();
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
}
