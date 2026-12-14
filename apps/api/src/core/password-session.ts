const passwordSessionLifetimeMs = 5 * 60 * 60 * 1000;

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

/** Call only after the identity provider has verified the token. */
export function passwordAuthenticationTime(token: string) {
  const methods = tokenPayload(token)?.amr;
  if (!Array.isArray(methods)) return null;
  const passwordMethod = methods.find(
    (entry: unknown) =>
      entry !== null &&
      typeof entry === "object" &&
      "method" in entry &&
      entry.method === "password",
  );
  const timestamp: unknown = passwordMethod?.timestamp;
  if (
    typeof timestamp !== "number" ||
    !Number.isSafeInteger(timestamp) ||
    timestamp <= 0
  )
    return null;
  const authenticatedAt = new Date(timestamp * 1000);
  return Number.isNaN(authenticatedAt.getTime()) ? null : authenticatedAt;
}

/** The verified password authentication time survives access token refreshes. */
export function passwordSessionDeadline(token: string) {
  const authenticatedAt = passwordAuthenticationTime(token);
  if (!authenticatedAt) return null;
  const deadline = new Date(
    authenticatedAt.getTime() + passwordSessionLifetimeMs,
  );
  return Number.isNaN(deadline.getTime()) ? null : deadline;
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
