function tokenPayload(token: string): { iat?: unknown; amr?: unknown } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return null;
    const payload: unknown = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    );
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

/** Check the authentication method only after Supabase verifies this token. */
export function isPasswordSession(token: string) {
  const methods = tokenPayload(token)?.amr;
  return (
    Array.isArray(methods) &&
    methods.some(
      (entry: unknown) =>
        entry !== null &&
        typeof entry === "object" &&
        "method" in entry &&
        entry.method === "password",
    )
  );
}

/** Called only after Supabase has verified the token and returned fresh app_metadata. */
export function passwordSessionIsCurrent(token: string, changedAfter: unknown) {
  if (changedAfter === undefined) return true;
  if (typeof changedAfter !== "string") return false;
  const cutoff = Date.parse(changedAfter);
  if (!Number.isFinite(cutoff)) return false;
  const iat = tokenPayload(token)?.iat;
  return (
    typeof iat === "number" && Number.isFinite(iat) && iat * 1000 >= cutoff
  );
}
