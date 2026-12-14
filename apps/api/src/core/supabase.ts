import {
  createClient,
  type SupabaseClient,
  type User,
} from "@supabase/supabase-js";
import { config } from "../config.js";
import { AppError } from "./errors.js";
import type { IdentityResolver } from "./auth.js";
import {
  passwordAuthenticationTime,
  passwordSessionDeadline,
  passwordSessionIsCurrent,
} from "./password-session.js";
import { id } from "./security.js";

export const emailVerificationPendingKey = "fac_email_verification_pending";
export const signupInvitationKey = "fac_initial_invitation_id";

export function hasVerifiedAccountEmail(user: User | null | undefined) {
  return (
    Boolean(user?.email && user.email_confirmed_at) &&
    user?.app_metadata?.[emailVerificationPendingKey] !== true
  );
}

export async function verifyAccountEmail(
  accountId: string,
  expectedEmail?: string,
) {
  const { data, error } =
    await supabaseAdmin().auth.admin.getUserById(accountId);
  return (
    !error &&
    hasVerifiedAccountEmail(data.user) &&
    (expectedEmail === undefined ||
      data.user?.email?.toLowerCase() === expectedEmail)
  );
}

let client: SupabaseClient | undefined;
export function supabaseAdmin() {
  if (!config.SUPABASE_URL || !config.SUPABASE_SERVICE_ROLE_KEY)
    throw new AppError(
      503,
      "O acesso e o armazenamento ainda não foram configurados.",
      "SETUP_REQUIRED",
    );
  return (client ??= createClient(
    config.SUPABASE_URL,
    config.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  ));
}
export const resolveSupabaseIdentity: IdentityResolver = async (token) => {
  const { data, error } = await supabaseAdmin().auth.getUser(token);
  if (error?.code === "user_banned")
    throw new AppError(
      403,
      "Sua conta está bloqueada. Entre em contato com a administração.",
      "ACCOUNT_BLOCKED",
    );
  if (error || !data.user?.email || !data.user.email_confirmed_at) return null;
  const deadline = passwordSessionDeadline(token);
  if (
    !deadline ||
    !passwordSessionIsCurrent(token, data.user.app_metadata?.pw_changed_after)
  )
    return null;
  if (Date.now() >= deadline.getTime())
    throw new AppError(
      401,
      "Sua sessão de 5 horas expirou. Entre novamente para continuar.",
      "SESSION_EXPIRED",
    );
  const signupInvitation = id.safeParse(
    data.user.app_metadata?.[signupInvitationKey],
  );
  return {
    id: data.user.id,
    email: data.user.email,
    ...(data.user.created_at ? { createdAt: data.user.created_at } : {}),
    sessionExpiresAt: deadline.toISOString(),
    passwordAuthenticatedAt: passwordAuthenticationTime(token)!.toISOString(),
    ...(!hasVerifiedAccountEmail(data.user)
      ? { emailVerificationPending: true }
      : {}),
    ...(signupInvitation.success && {
      signupInvitationId: signupInvitation.data,
    }),
    ...(data.user.app_metadata?.must_change_password === true
      ? { passwordChangeRequired: true }
      : {}),
  };
};
export interface PrivateStorage {
  upload(key: string, buffer: Buffer): Promise<void>;
  signedUrl(key: string): Promise<string>;
  signedUrls?(keys: string[]): Promise<Map<string, string>>;
  remove(key: string): Promise<void>;
}
async function requirePrivateBucket() {
  const { data, error } = await supabaseAdmin().storage.getBucket(
    config.SUPABASE_PRIVATE_BUCKET,
  );
  if (error || !data || data.public)
    throw new AppError(
      503,
      "O armazenamento privado de fotos ainda não está disponível.",
      "PRIVATE_STORAGE_REQUIRED",
    );
}
export const privateStorage: PrivateStorage = {
  async upload(key, buffer) {
    await requirePrivateBucket();
    const { error } = await supabaseAdmin()
      .storage.from(config.SUPABASE_PRIVATE_BUCKET)
      .upload(key, buffer, { contentType: "image/webp", upsert: false });
    if (error)
      throw new AppError(
        503,
        "Não foi possível guardar sua foto. Tente novamente.",
        "STORAGE_UNAVAILABLE",
      );
  },
  async signedUrl(key) {
    await requirePrivateBucket();
    const { data, error } = await supabaseAdmin()
      .storage.from(config.SUPABASE_PRIVATE_BUCKET)
      .createSignedUrl(key, 120);
    if (error || !data)
      throw new AppError(503, "Foto indisponível no momento.");
    return data.signedUrl;
  },
  async signedUrls(keys) {
    await requirePrivateBucket();
    const { data, error } = await supabaseAdmin()
      .storage.from(config.SUPABASE_PRIVATE_BUCKET)
      .createSignedUrls(keys, 120);
    if (error) throw new AppError(503, "Imagens indisponíveis no momento.");
    const urls = new Map<string, string>();
    for (const { path, signedUrl, error: objectError } of data) {
      if (path && signedUrl && !objectError) urls.set(path, signedUrl);
    }
    return urls;
  },
  async remove(key) {
    const { error } = await supabaseAdmin()
      .storage.from(config.SUPABASE_PRIVATE_BUCKET)
      .remove([key]);
    if (error) throw new AppError(503, "Não foi possível remover o arquivo.");
  },
};
