import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Prisma, type AuditLog, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { assert } from "../../core/errors.js";
import {
  createPasswordAccount,
  type PasswordAccountCreator,
} from "../../core/password-account.js";
import {
  email,
  hashToken,
  id,
  invitationTokenSchema,
} from "../../core/security.js";
import { requireOrganizationManager } from "../organizations/organization-functions.service.js";
import { registrationAccountInvitationAction as action } from "./registration-account-invitation-audit.js";
import {
  publicSignupEmailHashKey,
  publicSignupEmailMatches,
  registrationContactEmail,
} from "./registration-contact-email.js";

const ninetyDays = 90 * 24 * 60 * 60 * 1000;
const publicSignupLinkLifetime = 30 * 60 * 1000;
const publicSignupResendDelay = 2 * 60 * 1000;
// Audit events require an account. This actor exists only in the application database.
const publicSignupAuditActor = {
  id: "d2035f5e-ef58-5d03-bb9d-bb26e4f4ebfa",
  email: "cadastro.publico@fac.invalid",
};
const unavailableCode = "REGISTRATION_ACCOUNT_INVITATION_UNAVAILABLE";
const mismatchCode = "REGISTRATION_ACCOUNT_INVITATION_EMAIL_MISMATCH";
const detailsSchema = z.object({
  state: z.enum(["ACTIVE", "REVOKED", "ACCEPTED"]),
  email,
  emailSource: z.enum(["REGISTRATION", "MANUAL"]),
  expiresAt: z.iso.datetime(),
  delivery: z.literal("EMAIL").optional(),
  lastRequestedAt: z.iso.datetime().optional(),
});
type Details = z.infer<typeof detailsSchema>;
type InvitationIdentity = Pick<AuditLog, "id" | "organizationId" | "entityId">;
type Database = PrismaClient | Prisma.TransactionClient;
interface PublicSignupMatch {
  registrationId: string;
  organizationId: string;
}
const registrationSelect = {
  id: true,
  accountId: true,
  snapshot: true,
  person: { select: { name: true, email: true, phone: true, birthDate: true } },
} satisfies Prisma.RegistrationSelect;
type LinkedRegistration = Prisma.RegistrationGetPayload<{
  select: typeof registrationSelect;
}>;

export class RegistrationAccountInvitationsService {
  constructor(
    private db: PrismaClient,
    private secret: string | undefined,
    private webUrl: string,
    private createAccount: PasswordAccountCreator = createPasswordAccount,
  ) {}

  private token(record: InvitationIdentity, details: Details) {
    assert(this.secret, 503, "Os convites para conta aguardam configuração.");
    return createHmac("sha256", this.secret)
      .update(
        JSON.stringify([
          action,
          1,
          record.id,
          record.organizationId,
          record.entityId,
          details.email,
          details.expiresAt,
        ]),
      )
      .digest("base64url");
  }

  private async lockRegistration(
    tx: Prisma.TransactionClient,
    organizationId: string,
    registrationId: string,
  ) {
    await tx.$queryRaw`SELECT r.inscricao_id FROM inscricoes.inscricoes r
      JOIN eventos.campanhas c ON c.campanha_id = r.campanha_id
      JOIN eventos.eventos e ON e.evento_id = c.evento_id
      WHERE r.inscricao_id = ${registrationId}::uuid AND e.organizacao_id = ${organizationId}::uuid
      FOR UPDATE OF r`;
  }

  private registration(
    db: Database,
    organizationId: string,
    registrationId: string,
  ) {
    return db.registration.findFirst({
      where: {
        id: registrationId,
        campaign: { event: { organizationId, organization: { active: true } } },
      },
      select: registrationSelect,
    });
  }

  private activeInvitations(
    db: Database,
    organizationId: string,
    registrationId: string,
  ) {
    return db.auditLog.findMany({
      where: {
        action,
        organizationId,
        entityId: registrationId,
        details: { path: ["state"], equals: "ACTIVE" },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }

  private async revokeInvitations(
    tx: Prisma.TransactionClient,
    records: AuditLog[],
    actorId: string,
  ) {
    for (const record of records) {
      const details = detailsSchema.parse(record.details);
      await tx.auditLog.update({
        where: { id: record.id },
        data: {
          details: {
            ...details,
            state: "REVOKED",
            revokedBy: actorId,
            revokedAt: new Date().toISOString(),
          },
        },
      });
    }
  }

  async issue(
    organizationId: string,
    registrationId: string,
    actorId: string,
    input: { email?: string; renew?: boolean },
  ) {
    assert(this.secret, 503, "Os convites para conta aguardam configuração.");
    const providedEmail = input.email ? email.parse(input.email) : undefined;
    return this.db.$transaction(async (tx) => {
      await requireOrganizationManager(tx, organizationId, actorId);
      await this.lockRegistration(tx, organizationId, registrationId);
      const registration = await this.registration(
        tx,
        organizationId,
        registrationId,
      );
      assert(registration, 404, "Inscrição não encontrada nesta paróquia.");
      assert(
        !registration.accountId,
        409,
        "Esta inscrição já está vinculada a uma conta.",
      );
      const records = (
        await this.activeInvitations(tx, organizationId, registrationId)
      ).filter(
        (record) => detailsSchema.parse(record.details).delivery !== "EMAIL",
      );
      const current = records[0];
      const currentDetails = detailsSchema.safeParse(current?.details).data;
      const savedEmail = registrationContactEmail(registration);
      assert(
        !providedEmail || !savedEmail || providedEmail === savedEmail,
        422,
        "Use o e-mail registrado na ficha do participante.",
        mismatchCode,
      );
      const active =
        current &&
        currentDetails &&
        Date.parse(currentDetails.expiresAt) > Date.now();
      const destination =
        savedEmail ??
        providedEmail ??
        (active && !input.renew ? currentDetails.email : undefined);
      assert(
        destination,
        422,
        "Informe o e-mail da pessoa para gerar o convite.",
        "REGISTRATION_ACCOUNT_INVITATION_EMAIL_REQUIRED",
      );
      if (active && !input.renew) {
        assert(
          this.emailStillMatches(registration, currentDetails) &&
            destination === currentDetails.email,
          409,
          "O e-mail do participante mudou. Gere um novo convite.",
          mismatchCode,
        );
        return this.link(current, currentDetails, registration.person.phone);
      }
      await this.revokeInvitations(tx, records, actorId);
      const details: Details = {
        state: "ACTIVE",
        email: destination,
        emailSource: savedEmail ? "REGISTRATION" : "MANUAL",
        expiresAt: new Date(Date.now() + ninetyDays).toISOString(),
      };
      const record = await tx.auditLog.create({
        data: {
          id: randomUUID(),
          organizationId,
          actorId,
          action,
          entityId: registrationId,
          details,
        },
      });
      return this.link(record, details, registration.person.phone);
    });
  }

  private async publicSignupMatch(db: Database, address: string) {
    // Match the same saved address as registrationEmail and keep shared addresses ambiguous.
    const matches = await db.$queryRaw<PublicSignupMatch[]>`
      SELECT r.inscricao_id AS "registrationId", e.organizacao_id AS "organizationId"
      FROM inscricoes.inscricoes r
      JOIN eventos.campanhas c ON c.campanha_id = r.campanha_id
      JOIN eventos.eventos e ON e.evento_id = c.evento_id
      JOIN organizacoes.organizacoes o ON o.organizacao_id = e.organizacao_id
      JOIN pessoas.pessoas p ON p.pessoa_id = r.pessoa_id AND p.organizacao_id = o.organizacao_id
      WHERE o.ativo
        AND r.conta_id IS NULL
        AND r.situacao NOT IN ('RECUSADA', 'CANCELADA')
        AND e.situacao <> 'CANCELADO'
        AND CASE WHEN r.respostas ? ${publicSignupEmailHashKey}
          THEN r.respostas->>${publicSignupEmailHashKey} = ${hashToken(address)}
          ELSE lower(btrim(coalesce(r.respostas->>'contactEmail', r.respostas->>'email', p.email))) = ${address}
        END
      LIMIT 2
    `;
    return matches.length === 1 ? matches[0] : null;
  }

  async requestPublicSignup(
    requestedEmail: string,
    send: (email: string, link: string) => Promise<boolean>,
  ): Promise<void> {
    assert(this.secret, 503, "Os convites para conta aguardam configuração.");
    const address = email.parse(requestedEmail);
    const match = await this.publicSignupMatch(this.db, address);
    if (!match) return;

    const { organizationId, registrationId } = match;
    const invitation = await this.db.$transaction(async (tx) => {
      await this.lockRegistration(tx, organizationId, registrationId);
      const current = await this.publicSignupMatch(tx, address);
      if (current?.registrationId !== registrationId) return null;
      const registration = await this.registration(
        tx,
        organizationId,
        registrationId,
      );
      if (!registration || !publicSignupEmailMatches(registration, address))
        return null;

      const record = await tx.auditLog.findFirst({
        where: {
          action,
          organizationId,
          entityId: registrationId,
          AND: [
            { details: { path: ["delivery"], equals: "EMAIL" } },
            { details: { path: ["email"], equals: address } },
          ],
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      const details = detailsSchema.safeParse(record?.details).data;
      const now = Date.now();
      if (
        details?.lastRequestedAt &&
        now - Date.parse(details.lastRequestedAt) < publicSignupResendDelay
      )
        return null;

      const lastRequestedAt = new Date(now).toISOString();
      if (
        record &&
        details?.state === "ACTIVE" &&
        Date.parse(details.expiresAt) > now
      ) {
        await tx.auditLog.update({
          where: { id: record.id },
          data: { details: { ...details, lastRequestedAt } },
        });
        return this.link(record, details, registration.person.phone);
      }

      await tx.account.createMany({
        data: [publicSignupAuditActor],
        skipDuplicates: true,
      });
      const signup: Details = {
        state: "ACTIVE",
        email: address,
        emailSource: "REGISTRATION",
        delivery: "EMAIL",
        expiresAt: new Date(now + publicSignupLinkLifetime).toISOString(),
        lastRequestedAt,
      };
      const created = await tx.auditLog.create({
        data: {
          id: randomUUID(),
          organizationId,
          actorId: publicSignupAuditActor.id,
          action,
          entityId: registrationId,
          details: signup,
        },
      });
      return this.link(created, signup, registration.person.phone);
    });
    if (invitation) await send(address, invitation.link);
  }

  private link(record: InvitationIdentity, details: Details, phone: string) {
    const link = new URL(`/cadastro/inscricao/${record.id}`, this.webUrl);
    link.hash = new URLSearchParams({
      token: this.token(record, details),
    }).toString();
    return {
      link: link.toString(),
      expiresAt: details.expiresAt,
      email: details.email,
      phone,
    };
  }

  async revoke(
    organizationId: string,
    registrationId: string,
    actorId: string,
  ) {
    await this.db.$transaction(async (tx) => {
      await requireOrganizationManager(tx, organizationId, actorId);
      await this.lockRegistration(tx, organizationId, registrationId);
      assert(
        await this.registration(tx, organizationId, registrationId),
        404,
        "Inscrição não encontrada nesta paróquia.",
      );
      await this.revokeInvitations(
        tx,
        await this.activeInvitations(tx, organizationId, registrationId),
        actorId,
      );
    });
  }

  private async credential(db: Database, invitationId: string, token: string) {
    const record = await db.auditLog.findFirst({
      where: { id: invitationId, action },
    });
    const details = detailsSchema.safeParse(record?.details).data;
    assert(
      record && details && invitationTokenSchema.safeParse(token).success,
      401,
      "Link do convite inválido.",
      unavailableCode,
    );
    assert(
      timingSafeEqual(
        Buffer.from(token),
        Buffer.from(this.token(record, details)),
      ),
      401,
      "Link do convite inválido.",
      unavailableCode,
    );
    this.assertAvailable(details);
    return { record, details };
  }

  private assertAvailable(details: Details) {
    assert(
      details.state === "ACTIVE" && Date.parse(details.expiresAt) > Date.now(),
      410,
      "Este convite expirou, foi revogado ou já foi usado. Procure a paróquia.",
      unavailableCode,
    );
  }

  private emailStillMatches(
    registration: LinkedRegistration,
    details: Details,
  ) {
    if (details.delivery === "EMAIL")
      return publicSignupEmailMatches(registration, details.email);
    const savedEmail = registrationContactEmail(registration);
    return (
      savedEmail === details.email ||
      (!savedEmail && details.emailSource === "MANUAL")
    );
  }

  private async availableRegistration(
    db: Database,
    record: InvitationIdentity,
    details: Details,
  ) {
    const registration = await this.registration(
      db,
      record.organizationId,
      record.entityId,
    );
    const publicMatch =
      details.delivery === "EMAIL"
        ? await this.publicSignupMatch(db, details.email)
        : null;
    assert(
      registration &&
        !registration.accountId &&
        this.emailStillMatches(registration, details) &&
        (details.delivery !== "EMAIL" ||
          publicMatch?.registrationId === record.entityId),
      410,
      "Este convite está indisponível. Procure a paróquia.",
      unavailableCode,
    );
    return registration;
  }

  async read(invitationId: string, token: string) {
    const { record, details } = await this.credential(
      this.db,
      invitationId,
      token,
    );
    const registration = await this.availableRegistration(
      this.db,
      record,
      details,
    );
    return {
      email: details.email,
      name: registration.person.name,
      ...(details.delivery === "EMAIL" && {
        profile: {
          phone: registration.person.phone || undefined,
          birthDate: registration.person.birthDate.toISOString().slice(0, 10),
        },
      }),
    };
  }

  private async redeem(
    invitationId: string,
    token: string,
    resolveAccount: (expectedEmail: string) => Promise<string | null>,
  ) {
    const { record } = await this.credential(this.db, invitationId, token);
    return this.db.$transaction(
      async (tx) => {
        await this.lockRegistration(tx, record.organizationId, record.entityId);
        const current = await this.credential(tx, invitationId, token);
        await this.availableRegistration(tx, current.record, current.details);
        const acceptedAccountId = await resolveAccount(current.details.email);
        if (acceptedAccountId === null) return { email: current.details.email };
        this.assertAvailable(current.details);
        await tx.account.upsert({
          where: { id: acceptedAccountId },
          create: { id: acceptedAccountId, email: current.details.email },
          update: {},
        });
        const linked = await tx.registration.updateMany({
          where: {
            id: current.record.entityId,
            accountId: null,
            campaign: {
              event: {
                organizationId: current.record.organizationId,
                organization: { active: true },
              },
            },
          },
          data: { accountId: acceptedAccountId },
        });
        assert(
          linked.count === 1,
          410,
          "Este convite está indisponível. Procure a paróquia.",
          unavailableCode,
        );
        await tx.auditLog.update({
          where: { id: invitationId },
          data: {
            details: {
              ...current.details,
              state: "ACCEPTED",
              acceptedAccountId,
              acceptedAt: new Date().toISOString(),
            },
          },
        });
        return { email: current.details.email, linked: true as const };
      },
      { timeout: 30_000 },
    );
  }

  async signup(invitationId: string, token: string, password: string) {
    return this.redeem(invitationId, token, async (expectedEmail) => {
      const accountId = await this.createAccount(expectedEmail, password);
      return accountId === null ? null : id.parse(accountId);
    });
  }

  async accept(
    invitationId: string,
    token: string,
    account: { id: string; email: string },
  ) {
    return this.redeem(invitationId, token, async (expectedEmail) => {
      assert(
        email.safeParse(account.email).data === expectedEmail,
        403,
        "Entre com o e-mail indicado no convite.",
        mismatchCode,
      );
      return account.id;
    });
  }
}
