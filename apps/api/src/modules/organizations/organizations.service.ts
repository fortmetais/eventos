import type { Account, Organization, Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { organizationThumbnail } from "../../core/image-thumbnails.js";
import { organizationSlugs } from "../../core/organization-addresses.js";
import type { ArtworkStorage } from "../../core/artwork-storage.js";
import {
  organizationLogoFields,
  uploadOrganizationLogo,
} from "./organization-logo.js";
import { z } from "zod";
import { assert } from "../../core/errors.js";
import { logOperationalEvent } from "../../core/operational-log.js";
import { hashToken, newToken } from "../../core/security.js";
import type { PasswordAccountCreator } from "../../core/password-account.js";
import { requireResolvedTemporaryAccess } from "../../core/temporary-access-operations.js";
import type { InvitationMailer } from "../../core/mail.js";
import { config } from "../../config.js";
import { writeAccessAudit } from "../access-management/access-management.service.js";
import { OrganizationsRepository } from "./organizations.repository.js";
import {
  invitationLinkToken,
  recoverInvitationToken,
} from "./invitation-links.js";
import {
  OrganizationFunctionsService,
  requireOrganizationManager,
  resolveOrganizationFunction,
} from "./organization-functions.service.js";
import {
  invitationSchema,
  membershipSchema,
  organizationSchema,
} from "./organizations.validation.js";

type StoredOrganizationLogo = Pick<
  Organization,
  "logoBucket" | "logoKey" | "logoThumbnailKey"
>;

export class OrganizationsService {
  constructor(
    private repo: OrganizationsRepository,
    private mail: InvitationMailer,
    private logoStorage: ArtworkStorage,
    private invitationLinkSecret = config.REGISTRATION_LINK_SECRET,
    private scopedAccessEnabled = false,
  ) {}
  async list(page: number, pageSize: number) {
    const [items, total] = await this.repo.list(
      (page - 1) * pageSize,
      pageSize,
    );
    const slugs = await organizationSlugs(
      this.repo.db,
      items.map(({ id }) => id),
    );
    return {
      items: items.map((item) => ({
        ...organizationThumbnail(item),
        slug: slugs.get(item.id) ?? null,
      })),
      total,
      page,
      pageSize,
    };
  }
  publicParishes() {
    return this.repo.publicParishes();
  }
  async create(input: unknown, file?: Express.Multer.File) {
    const data = organizationSchema.parse(input);
    const id = randomUUID();
    const logo = file
      ? await uploadOrganizationLogo(this.logoStorage, id, file)
      : null;
    try {
      return organizationThumbnail(
        await this.repo.db.organization.create({
          data: {
            ...data,
            id,
            ...(logo ? organizationLogoFields(logo) : {}),
          },
        }),
      );
    } catch (error) {
      if (logo) await this.removeLogo(logo.bucket, logo.key, logo.thumbnailKey);
      throw error;
    }
  }
  private async removeLogo(
    bucket: string,
    key: string,
    thumbnailKey?: string | null,
  ) {
    if (thumbnailKey) await this.removeLogo(bucket, thumbnailKey);
    await this.logoStorage.remove(bucket, key).catch(() => {
      logOperationalEvent({
        level: "warn",
        event: "organization_logo_cleanup_failed",
      });
    });
  }
  async mine(accountId: string) {
    const members = await this.repo.mine(accountId);
    const slugs = await organizationSlugs(
      this.repo.db,
      members.map(({ organizationId }) => organizationId),
    );
    return members.map((member) => ({
      ...member,
      organization: {
        ...organizationThumbnail(member.organization),
        slug: slugs.get(member.organizationId) ?? null,
      },
    }));
  }
  async members(organizationId: string) {
    const eventsEnabled = await this.repo.eventsAvailable();
    const [members, invitations, events, functions] = await Promise.all([
      this.repo.members(organizationId),
      this.repo.invitations(organizationId),
      eventsEnabled
        ? this.repo.db.event.findMany({
            where: { organizationId },
            select: { id: true, name: true },
            orderBy: { startsAt: "desc" },
          })
        : Promise.resolve([]),
      new OrganizationFunctionsService(this.repo.db).list(organizationId),
    ]);
    return {
      members,
      invitations: invitations.map(({ tokenHash, ...invitation }) => ({
        ...invitation,
        canCopyLink:
          !invitation.acceptedAt &&
          !invitation.revokedAt &&
          invitation.expiresAt > new Date() &&
          Boolean(
            recoverInvitationToken(
              { ...invitation, tokenHash, organizationId },
              this.invitationLinkSecret,
            ),
          ),
      })),
      invitationLinksReady: Boolean(this.invitationLinkSecret),
      events,
      functions,
    };
  }
  async invite(organizationId: string, actorId: string, input: unknown) {
    const data = invitationSchema.parse(input);
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 86400000);
    const token = this.invitationLinkSecret
      ? invitationLinkToken(
          { id, organizationId, email: data.email, expiresAt },
          this.invitationLinkSecret,
        )
      : newToken();
    const { invitation, organization } = await this.repo.db.$transaction(
      async (tx) => {
        const organization = await requireOrganizationManager(
          tx,
          organizationId,
          actorId,
        );
        const selected = await resolveOrganizationFunction(
          tx,
          organizationId,
          data,
        );
        const invitation = await tx.invitation.create({
          data: {
            id,
            email: data.email,
            role: selected.role,
            functionId: selected.id,
            organizationId,
            createdBy: actorId,
            tokenHash: hashToken(token),
            expiresAt,
          },
        });
        return { invitation, organization };
      },
    );
    const link = `${config.WEB_URL}/convite/${token}`;
    const sent = await this.mail.send(data.email, organization.name, link);
    return {
      id: invitation.id,
      expiresAt: invitation.expiresAt,
      delivery: sent ? "sent" : "manual",
      link,
    };
  }
  async invitationLink(
    organizationId: string,
    invitationId: string,
    actorId: string,
    input: unknown,
  ) {
    const { regenerate } = z
      .object({ regenerate: z.boolean().default(false) })
      .strict()
      .parse(input ?? {});
    return this.repo.db.$transaction(async (tx) => {
      await requireOrganizationManager(tx, organizationId, actorId);
      const invitation = await tx.invitation.findFirst({
        where: { id: invitationId, organizationId },
      });
      assert(invitation, 404, "Convite não encontrado nesta organização.");
      assert(
        !invitation.acceptedAt &&
          !invitation.revokedAt &&
          invitation.expiresAt > new Date(),
        410,
        "Este convite já foi aceito, revogado ou expirou. Crie um novo convite se necessário.",
      );
      assert(
        this.invitationLinkSecret,
        503,
        "A cópia de links de convite aguarda configuração do sistema.",
        "INVITATION_LINK_SETUP_REQUIRED",
      );
      let token = recoverInvitationToken(invitation, this.invitationLinkSecret);
      let regenerated = false;
      if (!token) {
        assert(
          regenerate,
          409,
          "O link original deste convite não está disponível. Gere um novo link e compartilhe com a pessoa; o anterior deixará de funcionar.",
          "INVITATION_LINK_UNAVAILABLE",
        );
        token = invitationLinkToken(invitation, this.invitationLinkSecret);
        await tx.invitation.update({
          where: { id: invitation.id },
          data: { tokenHash: hashToken(token) },
        });
        regenerated = true;
        await tx.auditLog.create({
          data: {
            organizationId,
            actorId,
            entityId: invitation.id,
            action: "INVITATION_LINK_REGENERATED",
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          entityId: invitation.id,
          action: "INVITATION_LINK_ACCESSED",
        },
      });
      return {
        link: `${config.WEB_URL.replace(/\/$/, "")}/convite/${token}`,
        expiresAt: invitation.expiresAt,
        regenerated,
      };
    });
  }
  async accept(
    token: string,
    user: Account,
    signupInvitationId?: string | null,
  ) {
    const membership = await this.consumeInvitation(
      token,
      user.email,
      (_tx, invitationId) => {
        assert(
          signupInvitationId === undefined ||
            signupInvitationId === invitationId,
          403,
          "Confirme sua identidade com a organização para aceitar este convite.",
          "ACCOUNT_EMAIL_VERIFICATION_REQUIRED",
        );
        return user.id;
      },
    );
    assert(membership, 409, "Não foi possível concluir o aceite do convite.");
    return membership;
  }

  async createInvitedAccount(
    token: string,
    email: string,
    password: string,
    createAccount: PasswordAccountCreator,
  ) {
    return this.consumeInvitation(token, email, async (tx, invitationId) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${email}, 0))::text AS locked`;
      await requireResolvedTemporaryAccess(tx, email, invitationId);
      const accountId = await createAccount(email, password, invitationId);
      if (!accountId) return null;
      await tx.account.upsert({
        where: { id: accountId },
        create: { id: accountId, email },
        update: {},
      });
      return accountId;
    });
  }

  private async consumeInvitation(
    token: string,
    email: string,
    resolveAccountId: (
      tx: Prisma.TransactionClient,
      invitationId: string,
    ) => string | null | Promise<string | null>,
  ) {
    const target = await this.repo.db.invitation.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { organizationId: true },
    });
    assert(target, 410, "Convite expirado, revogado ou já utilizado.");
    return this.repo.db.$transaction(
      async (tx) => {
        // A mesma ordem de bloqueio usada em funções, convites e membros evita
        // aceitar um convite com perfil anterior durante uma alteração de função.
        await tx.$queryRaw`SELECT organizacao_id FROM organizacoes.organizacoes WHERE organizacao_id = ${target.organizationId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT convite_id FROM organizacoes.convites WHERE hash_token = ${hashToken(token)} FOR UPDATE`;
        const invitation = await tx.invitation.findUnique({
          where: { tokenHash: hashToken(token) },
          include: { organization: true },
        });
        assert(
          invitation &&
            !invitation.acceptedAt &&
            !invitation.revokedAt &&
            invitation.expiresAt > new Date() &&
            invitation.organization.active,
          410,
          "Convite expirado, revogado ou já utilizado.",
        );
        assert(
          invitation.email === email,
          403,
          "Entre com o e-mail que recebeu o convite.",
        );
        const selected = invitation.functionId
          ? await tx.organizationFunction.findFirst({
              where: {
                id: invitation.functionId,
                organizationId: invitation.organizationId,
              },
            })
          : await resolveOrganizationFunction(tx, invitation.organizationId, {
              role: invitation.role,
            });
        assert(selected, 410, "A função do convite não está mais disponível.");
        const accountId = await resolveAccountId(tx, invitation.id);
        if (!accountId) return null; // Contas existentes continuam pelo login e aceite autenticado.
        const existing = await tx.membership.findUnique({
          where: {
            organizationId_accountId: {
              organizationId: invitation.organizationId,
              accountId,
            },
          },
        });
        assert(
          !existing,
          409,
          "Você já possui um vínculo com esta organização. Solicite a atualização ao responsável.",
        );
        const claimed = await tx.invitation.updateMany({
          where: {
            id: invitation.id,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          data: { acceptedAt: new Date() },
        });
        assert(claimed.count === 1, 410, "Convite já utilizado.");
        const membership = await tx.membership.create({
          data: {
            organizationId: invitation.organizationId,
            accountId,
            role: selected.role,
            functionId: selected.id,
          },
        });
        await tx.auditLog.create({
          data: {
            organizationId: invitation.organizationId,
            actorId: accountId,
            action: "INVITATION_ACCEPTED",
            entityId: invitation.id,
          },
        });
        return membership;
      },
      { timeout: 15000 },
    );
  }
  async updateOrganization(
    organizationId: string,
    actor: Account,
    input: unknown,
    file?: Express.Multer.File,
    allowStatusChange = false,
  ) {
    assert(
      !allowStatusChange || actor.platformAdmin,
      403,
      "Acesso restrito ao administrador da plataforma.",
    );
    const data = (
      allowStatusChange
        ? organizationSchema.extend({ active: z.boolean() })
        : organizationSchema
    ).parse(input);
    if (!allowStatusChange)
      await this.repo.db.$transaction((tx) =>
        requireOrganizationManager(tx, organizationId, actor.id),
      );
    assert(
      await this.repo.db.organization.findUnique({
        where: { id: organizationId },
      }),
      404,
      "Organização não encontrada.",
    );
    const logo = file
      ? await uploadOrganizationLogo(this.logoStorage, organizationId, file)
      : null;
    let previous: StoredOrganizationLogo | null = null;
    let result: Organization;
    try {
      result = await this.repo.db.$transaction(async (tx) => {
        if (allowStatusChange)
          await tx.$queryRaw`SELECT organizacao_id FROM organizacoes.organizacoes WHERE organizacao_id = ${organizationId}::uuid FOR UPDATE`;
        const organization = allowStatusChange
          ? await tx.organization.findUnique({ where: { id: organizationId } })
          : await requireOrganizationManager(tx, organizationId, actor.id);
        assert(organization, 404, "Organização não encontrada.");
        const replaced =
          logo ||
          (data.logoUrl !== undefined && data.logoUrl !== organization.logoUrl);
        if (replaced) previous = organization;
        const updated = await tx.organization.update({
          where: { id: organizationId },
          data: {
            ...data,
            ...(logo
              ? organizationLogoFields(logo)
              : replaced
                ? { logoBucket: null, logoKey: null, logoThumbnailKey: null }
                : {}),
          },
        });
        await tx.auditLog.create({
          data: {
            organizationId,
            actorId: actor.id,
            action: "ORGANIZATION_UPDATED",
            entityId: organizationId,
          },
        });
        return updated;
      });
    } catch (error) {
      if (logo) await this.removeLogo(logo.bucket, logo.key, logo.thumbnailKey);
      throw error;
    }
    // Só excluir após confirmar o novo cadastro; nunca usar bucket/chave da requisição.
    const old = previous as StoredOrganizationLogo | null;
    if (old?.logoBucket && old.logoKey)
      await this.removeLogo(old.logoBucket, old.logoKey, old.logoThumbnailKey);
    const slugs = await organizationSlugs(this.repo.db, [result.id]);
    return {
      ...organizationThumbnail(result),
      slug: slugs.get(result.id) ?? null,
    };
  }
  async updateMember(
    organizationId: string,
    memberId: string,
    actorId: string,
    input: unknown,
  ) {
    const data = membershipSchema.parse(input);
    return this.repo.db.$transaction(async (tx) => {
      await requireOrganizationManager(tx, organizationId, actorId);
      const member = await tx.membership.findFirst({
        where: { id: memberId, organizationId },
      });
      assert(member, 404, "Membro não encontrado.");
      const selected = await resolveOrganizationFunction(
        tx,
        organizationId,
        !data.functionId && data.role === member.role && member.functionId
          ? { functionId: member.functionId }
          : data,
        member.functionId,
      );
      if (
        member.role === "ORGANIZER" &&
        member.active &&
        (!data.active || selected.role !== "ORGANIZER")
      ) {
        const others = await tx.membership.count({
          where: {
            organizationId,
            active: true,
            role: "ORGANIZER",
            id: { not: memberId },
          },
        });
        assert(others > 0, 409, "Mantenha pelo menos um organizador ativo.");
      }
      assert(
        (await this.repo.eventsAvailable()) || data.healthEventIds.length === 0,
        422,
        "As permissões de saúde serão configuradas na etapa dos eventos.",
      );
      const events =
        (await this.repo.eventsAvailable()) && data.healthEventIds.length
          ? await tx.event.count({
              where: {
                organizationId,
                id: { in: [...new Set(data.healthEventIds)] },
              },
            })
          : 0;
      assert(
        events === new Set(data.healthEventIds).size,
        422,
        "Selecione eventos desta organização.",
      );
      const result = await tx.membership.update({
        where: { id: memberId },
        data: {
          active: data.active,
          role: selected.role,
          functionId: selected.id,
          healthEventIds: data.healthEventIds,
        },
        include: { function: true },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "MEMBERSHIP_UPDATED",
          entityId: memberId,
        },
      });
      if (this.scopedAccessEnabled)
        await writeAccessAudit(tx, {
          organizationId,
          actorId,
          targetAccountId: member.accountId,
          action: "ORGANIZATION_ACCESS_UPDATED",
          before: {
            role: member.role,
            functionId: member.functionId,
            active: member.active,
            healthEventIds: member.healthEventIds,
          },
          after: {
            role: result.role,
            functionId: result.functionId,
            active: result.active,
            healthEventIds: result.healthEventIds,
          },
        });
      return result;
    });
  }
  async revoke(organizationId: string, invitationId: string, actorId: string) {
    return this.repo.db.$transaction(async (tx) => {
      await requireOrganizationManager(tx, organizationId, actorId);
      const result = await tx.invitation.updateMany({
        where: { id: invitationId, organizationId, acceptedAt: null },
        data: { revokedAt: new Date() },
      });
      assert(result.count, 404, "Convite não encontrado.");
      return { revoked: true };
    });
  }
}
