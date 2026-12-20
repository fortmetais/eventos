import { createHash } from "node:crypto";
import { z } from "zod";
import { config } from "../../config.js";
import { AppError, assert } from "../../core/errors.js";
import { paymentReceiptFileLimit } from "../registrations/payment-receipt-file.js";

function providerError() {
  return new AppError(
    503,
    "O Google Drive não respondeu. Tente novamente.",
    "CAMPER_RECEIPT_DRIVE_UNAVAILABLE",
  );
}

async function googleFetch(url: string, init: RequestInit) {
  try {
    return await fetch(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw providerError();
  }
}

export async function camperReceiptToken(organizationId: string) {
  const {
    CAMPER_IMPORT_DRIVE_ORGANIZATION_ID: allowedOrganization,
    CAMPER_IMPORT_DRIVE_FOLDER_ID: folderId,
    CAMPER_IMPORT_DRIVE_CLIENT_ID: clientId,
    CAMPER_IMPORT_DRIVE_CLIENT_SECRET: clientSecret,
    CAMPER_IMPORT_DRIVE_REFRESH_TOKEN: refreshToken,
  } = config;
  assert(
    allowedOrganization === organizationId &&
      folderId &&
      clientId &&
      clientSecret &&
      refreshToken,
    503,
    "Configure o acesso à pasta de comprovantes do Google Drive desta paróquia.",
    "CAMPER_RECEIPT_DRIVE_NOT_CONFIGURED",
  );
  const response = await googleFetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw providerError();
  }
  const auth = z
    .object({ access_token: z.string().min(1) })
    .safeParse(await response.json());
  if (!auth.success) throw providerError();
  return { token: auth.data.access_token, folderId };
}

export function camperReceiptFileIds(references: string[]) {
  return [
    ...new Set(
      references.flatMap((reference) => {
        const url = URL.parse(reference);
        if (
          !url ||
          url.origin !== "https://drive.google.com" ||
          url.username ||
          url.password
        )
          return [];
        const fileId =
          /^\/file\/d\/([\w-]+)(?:\/|$)/.exec(url.pathname)?.[1] ??
          (["/open", "/uc"].includes(url.pathname)
            ? url.searchParams.get("id")
            : null);
        return fileId && /^[\w-]{8,200}$/.test(fileId) ? [fileId] : [];
      }),
    ),
  ];
}

export function camperReceiptRequestId(fileId: string) {
  const value = createHash("sha256")
    .update("camper-drive-receipt:" + fileId)
    .digest("hex");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-8${value.slice(13, 16)}-8${value.slice(17, 20)}-${value.slice(20, 32)}`;
}

export async function downloadCamperReceipt(
  fileId: string,
  access: Awaited<ReturnType<typeof camperReceiptToken>>,
) {
  // Only contact the Drive API and validate the canonical parent before fetching bytes.
  const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
  const init = { headers: { Authorization: `Bearer ${access.token}` } };
  const info = await googleFetch(
    `${base}?supportsAllDrives=true&fields=name,mimeType,size,trashed,parents`,
    init,
  );
  if (!info.ok) {
    await info.body?.cancel();
    throw new AppError(
      422,
      "O comprovante está indisponível na pasta autorizada.",
    );
  }
  const metadata = z
    .object({
      name: z.string(),
      size: z.string().regex(/^\d+$/),
      mimeType: z.enum(["application/pdf", "image/jpeg", "image/png"]),
      parents: z.array(z.string()),
      trashed: z.boolean().optional(),
    })
    .safeParse(await info.json());
  assert(
    metadata.success &&
      !metadata.data.trashed &&
      metadata.data.parents.includes(access.folderId),
    422,
    "Confira se o arquivo PDF, JPEG ou PNG está na pasta autorizada.",
  );
  assert(
    Number(metadata.data.size) <= paymentReceiptFileLimit,
    413,
    "O comprovante excede 10 MB.",
  );
  const content = await googleFetch(
    `${base}?alt=media&supportsAllDrives=true`,
    init,
  );
  if (!content.ok || !content.body) {
    await content.body?.cancel();
    throw new AppError(
      422,
      "O Google Drive não liberou o download deste comprovante.",
    );
  }
  const reader = content.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.length;
      assert(
        size <= paymentReceiptFileLimit,
        413,
        "O comprovante excede 10 MB.",
      );
      chunks.push(Buffer.from(chunk.value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return { originalname: metadata.data.name, buffer: Buffer.concat(chunks) };
}
