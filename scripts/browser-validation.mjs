import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { preview } from "vite";

const server = await preview({
  root: fileURLToPath(new URL("../apps/web/", import.meta.url)),
  preview: { host: "127.0.0.1", port: 0, strictPort: true },
});

try {
  const address = server.httpServer.address();
  assert(address && typeof address === "object", "A prévia local não iniciou.");
  process.env.PREVIEW_URL = `http://127.0.0.1:${address.port}`;

  await import("./browser-event-import-check.mjs");
  await import("./browser-camper-check.mjs");
  await import("./browser-receipt-file-read-check.mjs");
  await import("./browser-meetings-check.mjs");
} finally {
  await new Promise((resolve, reject) => {
    server.httpServer.close((error) => (error ? reject(error) : resolve()));
  });
}
