import { Prisma } from "@prisma/client";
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

// Keep the SQL lookup and the contact displayed by the registration in sync.
export const registrationContactEmailSql = Prisma.sql`coalesce(r.respostas->>'contactEmail', r.respostas->>'email', p.email)`;
