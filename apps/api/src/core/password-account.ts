import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "./errors.js";
import {
  emailVerificationPendingKey,
  signupInvitationKey,
  supabaseAdmin,
} from "./supabase.js";
import { id } from "./security.js";

type AccountAdmin = Pick<SupabaseClient["auth"]["admin"], "createUser">;

export type PasswordAccountCreator = (
  email: string,
  password: string,
  invitationId?: string,
) => Promise<string | null>;

export async function createPasswordAccount(
  email: string,
  password: string,
  invitationId?: string,
  admin: AccountAdmin = supabaseAdmin().auth.admin,
) {
  const { data, error } = await admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: {
      [emailVerificationPendingKey]: true,
      ...(invitationId && { [signupInvitationKey]: invitationId }),
    },
  });
  if (error?.code === "email_exists" || error?.code === "user_already_exists") {
    // Leave the existing account intact. The client still has to authenticate.
    return null;
  }
  if (error?.status === 429)
    throw new AppError(
      429,
      "Aguarde antes de tentar criar a conta novamente.",
      "RATE_LIMIT",
    );
  if (error?.code === "weak_password")
    throw new AppError(
      422,
      "Escolha uma senha mais forte para criar a conta.",
      "WEAK_PASSWORD",
    );
  if (
    error ||
    !data.user ||
    data.user.email?.toLowerCase() !== email ||
    !id.safeParse(data.user.id).success
  )
    throw new AppError(
      503,
      "Não foi possível criar a conta. Tente novamente.",
      "ACCOUNT_CREATION_UNAVAILABLE",
    );
  return data.user.id;
}
