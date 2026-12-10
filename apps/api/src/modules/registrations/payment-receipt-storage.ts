import { config } from "../../config.js";
import { assert, AppError } from "../../core/errors.js";
import { supabaseAdmin } from "../../core/supabase.js";

export type PaymentReceiptContentType =
  "application/pdf" | "image/jpeg" | "image/png";

export interface PaymentReceiptStorage {
  bucket: string;
  ready(): Promise<boolean>;
  put(
    key: string,
    body: Buffer,
    contentType: PaymentReceiptContentType,
  ): Promise<"created" | "exists">;
  get(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
}

function errorStatus(error: unknown) {
  const detail = error as { status?: unknown; statusCode?: unknown };
  return String(detail.statusCode ?? detail.status ?? "");
}

function storageError() {
  return new AppError(
    503,
    "O armazenamento de comprovantes está indisponível. Tente novamente.",
    "PAYMENT_RECEIPT_STORAGE_UNAVAILABLE",
  );
}

function receiptBucket() {
  return config.SUPABASE_PAYMENT_RECEIPTS_BUCKET;
}

export const paymentReceiptStorage: PaymentReceiptStorage = {
  get bucket() {
    return receiptBucket();
  },
  async ready() {
    const bucket = receiptBucket();
    if (
      [config.SUPABASE_PRIVATE_BUCKET, config.SUPABASE_ARTWORK_BUCKET].includes(
        bucket,
      )
    )
      return false;
    const { data, error } = await supabaseAdmin().storage.getBucket(bucket);
    return !error && data?.public === false;
  },
  async put(key, body, contentType) {
    const { error } = await supabaseAdmin()
      .storage.from(receiptBucket())
      .upload(key, body, {
        contentType,
        upsert: false,
      });
    if (!error) return "created";
    if (
      [
        "409",
        "KeyAlreadyExists",
        "ResourceAlreadyExists",
        "Duplicate",
      ].includes(errorStatus(error))
    )
      return "exists";
    throw storageError();
  },
  async get(key) {
    const { data, error } = await supabaseAdmin()
      .storage.from(receiptBucket())
      .download(key);
    if (error && ["404", "NoSuchKey", "NotFound"].includes(errorStatus(error)))
      return null;
    if (error) throw storageError();
    assert(
      data,
      503,
      "O armazenamento não retornou o comprovante.",
      "PAYMENT_RECEIPT_STORAGE_UNAVAILABLE",
    );
    return Buffer.from(await data.arrayBuffer());
  },
  async remove(key) {
    const { error } = await supabaseAdmin()
      .storage.from(receiptBucket())
      .remove([key]);
    if (error && !["404", "NoSuchKey", "NotFound"].includes(errorStatus(error)))
      throw storageError();
  },
};
