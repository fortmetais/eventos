import { asJsonObject } from "../../core/json-object.js";
import { email } from "../../core/security.js";

type RegistrationContact = {
  snapshot: unknown;
  person: { email: string | null };
};

export function registrationContactEmail(registration: RegistrationContact) {
  const snapshot = asJsonObject(registration.snapshot);
  return email.safeParse(
    snapshot.contactEmail ?? snapshot.email ?? registration.person.email,
  ).data;
}
