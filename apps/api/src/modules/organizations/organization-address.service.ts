import type { Account, PrismaClient } from "@prisma/client";
import { AppError, assert } from "../../core/errors.js";
import { id } from "../../core/security.js";
import {
  assertAction,
  resolveOrganizationAuthorization,
  type ScopedAccessOptions,
} from "../../core/access-policy.js";
import {
  organizationAddressInput,
  organizationAddressesReady,
  organizationSlug,
} from "../../core/organization-addresses.js";

const notFound = () => new AppError(404, "Organização não encontrada.");

export class OrganizationAddressService {
  constructor(
    private db: PrismaClient,
    private options: ScopedAccessOptions = { enabled: false },
  ) {}

  async resolve(
    actor: Pick<Account, "id" | "platformAdmin">,
    reference: unknown,
  ) {
    const uuid = id.safeParse(reference);
    const alias = organizationSlug.safeParse(reference);
    if (!uuid.success && !alias.success) throw notFound();
    const ready = await organizationAddressesReady(this.db);
    let organizationId = uuid.success ? uuid.data.toLowerCase() : undefined;
    if (!organizationId && ready && alias.success) {
      const [row] = await this.db.$queryRaw<{ id: string }[]>`
        SELECT organizacao_id::text AS id FROM organizacoes.enderecos WHERE slug = ${alias.data}`;
      organizationId = row?.id;
    }
    if (!organizationId) throw notFound();
    try {
      if (this.options.enabled) {
        await resolveOrganizationAuthorization(
          this.db,
          actor.id,
          organizationId,
          this.options,
        );
      } else {
        const visible = await this.db.organization.findFirst({
          where: {
            id: organizationId,
            active: true,
            ...(!actor.platformAdmin && {
              memberships: { some: { accountId: actor.id, active: true } },
            }),
          },
          select: { id: true },
        });
        if (!visible) throw notFound();
      }
    } catch (error) {
      if (error instanceof AppError && [403, 404].includes(error.status))
        throw notFound();
      throw error;
    }
    const [current] = ready
      ? await this.db.$queryRaw<{ slug: string }[]>`
      SELECT slug FROM organizacoes.enderecos WHERE organizacao_id = ${organizationId}::uuid AND atual`
      : [];
    return { id: organizationId, slug: current?.slug ?? null };
  }

  async update(
    actor: Pick<Account, "id">,
    organizationId: string,
    raw: unknown,
  ) {
    const { slug, expectedSlug } = organizationAddressInput.parse(raw);
    return this.db.$transaction(async (tx) => {
      const [organization] = await tx.$queryRaw<
        { id: string; active: boolean }[]
      >`
        SELECT organizacao_id::text AS id, ativo AS active FROM organizacoes.organizacoes
        WHERE organizacao_id = ${organizationId}::uuid FOR UPDATE`;
      if (!organization) throw notFound();
      const currentActor = await tx.account.findUnique({
        where: { id: actor.id },
        select: { platformAdmin: true },
      });
      assert(currentActor, 401, "Entre na sua conta para continuar.");
      if (!currentActor.platformAdmin) {
        if (!organization.active) throw notFound();
        if (this.options.enabled) {
          const authorization = await resolveOrganizationAuthorization(
            tx,
            actor.id,
            organization.id,
            this.options,
          );
          assertAction(authorization, "organization.manage");
        } else {
          const membership = await tx.membership.findFirst({
            where: {
              organizationId: organization.id,
              accountId: actor.id,
              active: true,
              role: "ORGANIZER",
            },
            select: { id: true },
          });
          assert(
            membership,
            403,
            "Você não pode editar o endereço desta organização.",
          );
        }
      }
      assert(
        await organizationAddressesReady(tx),
        503,
        "O endereço personalizado aguarda a atualização 29 do banco.",
        "ORGANIZATION_ADDRESSES_NOT_READY",
      );
      const [previous] = await tx.$queryRaw<{ slug: string }[]>`
        SELECT slug FROM organizacoes.enderecos WHERE organizacao_id = ${organization.id}::uuid AND atual`;
      const current = previous?.slug ?? null;
      assert(
        current === expectedSlug,
        409,
        "O endereço foi alterado em outra tela. Atualize a página e tente novamente.",
        "ORGANIZATION_SLUG_STALE",
      );
      if (current === slug) return { id: organization.id, slug };
      const claimed = await tx.$queryRaw<{ slug: string }[]>`
        INSERT INTO organizacoes.enderecos AS e (slug, organizacao_id, atual)
        VALUES (${slug}, ${organization.id}::uuid, false)
        ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug
          WHERE e.organizacao_id = EXCLUDED.organizacao_id
        RETURNING slug`;
      assert(
        claimed.length === 1,
        409,
        "Este endereço já está em uso. Escolha outro para a organização.",
        "ORGANIZATION_SLUG_CONFLICT",
      );
      await tx.$executeRaw`UPDATE organizacoes.enderecos SET atual = false WHERE organizacao_id = ${organization.id}::uuid AND atual`;
      await tx.$executeRaw`UPDATE organizacoes.enderecos SET atual = true WHERE slug = ${slug} AND organizacao_id = ${organization.id}::uuid`;
      await tx.auditLog.create({
        data: {
          organizationId: organization.id,
          actorId: actor.id,
          entityId: organization.id,
          action: "ORGANIZATION_SLUG_CHANGED",
          details: { previousSlug: current, slug },
        },
      });
      return { id: organization.id, slug };
    });
  }
}
