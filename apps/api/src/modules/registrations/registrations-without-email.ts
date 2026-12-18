import {
  Prisma,
  type PrismaClient,
  type RegistrationStatus,
} from "@prisma/client";
import { z } from "zod";
import {
  assertAction,
  type OrganizationAuthorization,
} from "../../core/access-policy.js";
import { assert } from "../../core/errors.js";
import { pageQuery } from "../../core/security.js";
import { registrationContactEmailSql } from "./registration-contact-email.js";
import {
  normalizeNameSql,
  normalizeSearch,
  storedStatus,
} from "./registrations.repository.js";

const listQuery = pageQuery.extend({
  q: z.string().trim().max(120).optional(),
});

type RegistrationWithoutEmail = {
  id: string;
  name: string;
  protocol: string;
  status: RegistrationStatus;
  teamName: string | null;
  updatedAt: Date;
};

const registrationStatusSql = Prisma.sql`CASE r.situacao::text ${Prisma.join(
  Object.entries(storedStatus).map(
    ([status, stored]) => Prisma.sql`WHEN ${stored} THEN ${status}`,
  ),
  " ",
)} END`;

function departmentFilter(
  eventId: string,
  authorization: OrganizationAuthorization | undefined,
) {
  // The route has already validated an organizer or platform administrator when scoped access is off.
  if (
    !authorization ||
    authorization.platformAdmin ||
    authorization.organizer ||
    authorization.generalEventIds.includes(eventId)
  )
    return Prisma.empty;

  const departments = authorization.departmentScopes
    .filter((department) => department.eventId === eventId)
    .map((department) => Prisma.sql`${department.id}::uuid`);
  return departments.length
    ? Prisma.sql`AND r.equipe_id IN (${Prisma.join(departments)})`
    : Prisma.sql`AND FALSE`;
}

export async function listRegistrationsWithoutEmail(
  db: PrismaClient,
  organizationId: string,
  campaignId: string,
  input: unknown,
  authorization: OrganizationAuthorization | undefined,
) {
  const { page, pageSize, q } = listQuery.parse(input);
  const campaign = await db.campaign.findFirst({
    where: {
      id: campaignId,
      kind: "VOLUNTEER",
      event: { organizationId, organization: { active: true } },
    },
    select: { eventId: true },
  });
  assert(campaign, 404, "Campanha de servos não encontrada.");
  assertAction(
    authorization,
    "registration.contactEmail.edit",
    campaign.eventId,
  );

  const normalizedName = normalizeNameSql(Prisma.sql`p.nome`);
  const search = q ? normalizeSearch(q) : "";
  const searchFilter = search
    ? Prisma.sql`AND (strpos(${normalizedName}, ${search}) > 0 OR strpos(lower(r.protocolo), ${search}) > 0)`
    : Prisma.empty;
  const matchingRegistrations = Prisma.sql`
    FROM inscricoes.inscricoes r
    JOIN pessoas.pessoas p ON p.pessoa_id = r.pessoa_id AND p.organizacao_id = ${organizationId}::uuid
    WHERE r.campanha_id = ${campaignId}::uuid
      AND coalesce(${registrationContactEmailSql}, '') ~ '^[[:space:]]*$'
      ${departmentFilter(campaign.eventId, authorization)}
      ${searchFilter}`;
  const [items, [count]] = await db.$transaction(
    [
      db.$queryRaw<RegistrationWithoutEmail[]>`
        SELECT r.inscricao_id AS id, p.nome AS name, r.protocolo AS protocol,
          ${registrationStatusSql} AS status,
          (SELECT d.nome FROM eventos.equipes d WHERE d.equipe_id = r.equipe_id
            AND d.evento_id = ${campaign.eventId}::uuid) AS "teamName",
          r.atualizado_em AS "updatedAt"
        ${matchingRegistrations}
        ORDER BY ${normalizedName}, r.inscricao_id
        LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      db.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS total ${matchingRegistrations}`,
    ],
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
  return { items, total: count.total, page, pageSize };
}
