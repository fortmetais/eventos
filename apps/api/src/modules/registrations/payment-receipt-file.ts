import { createHash } from "node:crypto";
import sharp from "sharp";
import { AppError, assert } from "../../core/errors.js";
import type { PaymentReceiptContentType } from "./payment-receipt-storage.js";

export const paymentReceiptFileLimit = 10 * 1024 * 1024;
const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const extensions = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
} satisfies Record<PaymentReceiptContentType, string>;

export function paymentReceiptHash(buffer: Buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function invalidFile() {
  return new AppError(
    422,
    "Selecione um arquivo PDF, JPEG ou PNG válido.",
    "PAYMENT_RECEIPT_INVALID_FILE",
  );
}

async function contentType(body: Buffer): Promise<PaymentReceiptContentType> {
  if (/^%PDF-[12]\.[0-9]/.test(body.subarray(0, 8).toString("ascii"))) {
    if (!/%%EOF[\x00\t\n\f\r ]*$/.test(body.subarray(-1024).toString("latin1")))
      throw invalidFile();
    return "application/pdf";
  }
  const expectedFormat = body.subarray(0, pngHeader.length).equals(pngHeader)
    ? "png"
    : body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff
      ? "jpeg"
      : null;
  if (!expectedFormat) throw invalidFile();
  try {
    const image = sharp(body, {
      limitInputPixels: 40_000_000,
      failOn: "truncated",
    });
    const metadata = await image.metadata();
    if (metadata.format !== expectedFormat || (metadata.pages ?? 1) !== 1)
      throw invalidFile();
    await image.stats();
  } catch {
    throw invalidFile();
  }
  return expectedFormat === "png" ? "image/png" : "image/jpeg";
}

export async function validatePaymentReceipt(
  file: Pick<Express.Multer.File, "buffer" | "originalname"> | undefined,
) {
  assert(
    file && file.buffer.length > 0,
    422,
    "Selecione o comprovante para enviar.",
    "PAYMENT_RECEIPT_FILE_REQUIRED",
  );
  assert(
    file.buffer.length <= paymentReceiptFileLimit,
    413,
    "Escolha um comprovante com até 10 MB.",
    "FILE_TOO_LARGE",
  );
  const type = await contentType(file.buffer);
  const extension = extensions[type];
  const name =
    file.originalname
      .split(/[/\\]/)
      .at(-1)!
      .normalize("NFKC")
      .replace(/\.[^.]*$/, "")
      .replace(/[^\p{L}\p{N} ._-]/gu, " ")
      .replace(/\s+/g, " ")
      .replace(/^[. ]+|[. ]+$/g, "")
      .trim()
      .slice(0, 110) || "Comprovante de pagamento";
  return {
    body: file.buffer,
    contentType: type,
    extension,
    name: `${name}.${extension}`,
    size: file.buffer.length,
    sha256: paymentReceiptHash(file.buffer),
  };
}
