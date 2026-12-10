import { config } from "../src/config.js";
import { supabaseAdmin } from "../src/core/supabase.js";

const storage = supabaseAdmin().storage;
const bucket = config.SUPABASE_PAYMENT_RECEIPTS_BUCKET;
const mimeTypes = ["application/pdf", "image/jpeg", "image/png"];
const fileSizeLimit = 10 * 1024 * 1024;

const { data, error } = await storage.getBucket(bucket);
if (
  error &&
  error.status !== 404 &&
  !["404", "BucketNotFound", "NoSuchBucket"].includes(error.statusCode ?? "")
) {
  throw new Error("Não foi possível consultar o bucket de comprovantes.");
}

if (data) {
  if (
    data.public ||
    data.file_size_limit !== fileSizeLimit ||
    data.allowed_mime_types?.length !== mimeTypes.length ||
    !mimeTypes.every((mimeType) => data.allowed_mime_types?.includes(mimeType))
  ) {
    throw new Error("O bucket de comprovantes existente deve ser privado e limitado a PDF, JPEG e PNG de até 10 MB.");
  }
} else {
  const created = await storage.createBucket(bucket, {
    public: false,
    fileSizeLimit,
    allowedMimeTypes: mimeTypes,
  });
  if (created.error) throw new Error("Não foi possível preparar o bucket privado de comprovantes.");
}

console.info("Armazenamento privado de comprovantes pronto.");
