import { asJsonObject } from "../../core/json-object.js";
import { email, hashToken } from "../../core/security.js";

type RegistrationContact = {
  snapshot: unknown;
  person: { email: string | null };
};

export const publicSignupEmailHashKey = "accountSignupEmailHash";

export function registrationContactEmail(registration: RegistrationContact) {
  const snapshot = asJsonObject(registration.snapshot);
  return email.safeParse(
    snapshot.contactEmail ?? snapshot.email ?? registration.person.email,
  ).data;
}

export function publicSignupEmailMatches(
  registration: RegistrationContact,
  address: string,
) {
  const snapshot = asJsonObject(registration.snapshot);
  if (Object.hasOwn(snapshot, publicSignupEmailHashKey))
    return snapshot[publicSignupEmailHashKey] === hashToken(address);
  return registrationContactEmail(registration) === address;
}

// A scoped contact correction must not redirect automatic account invitations.
export function preservePublicSignupEmail(
  previous: RegistrationContact,
  next: Record<string, unknown>,
) {
  const oldSnapshot = asJsonObject(previous.snapshot);
  if (Object.hasOwn(oldSnapshot, publicSignupEmailHashKey)) return;
  const address = registrationContactEmail(previous);
  next[publicSignupEmailHashKey] = address ? hashToken(address) : null;
}
