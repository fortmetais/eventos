import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { assert } from "../../core/errors.js";
import { logOperationalEvent } from "../../core/operational-log.js";
import {
  paymentReceiptHash,
  type validatePaymentReceipt,
} from "./payment-receipt-file.js";
import type { PaymentReceiptStorage } from "./payment-receipt-storage.js";

const purpose = "REGISTRATION_PAYMENT_RECEIPT";
const receiptInclude = {
  asset: true,
  createdBy: { select: { profile: true } },
} satisfies Prisma.RegistrationPaymentReceiptInclude;
type Receipt = Prisma.RegistrationPaymentReceiptGetPayload<{
  include: typeof receiptInclude;
}>;
type FileInput = Awaited<ReturnType<typeof validatePaymentReceipt>>;
type ReceiptScope = { organizationId: string; registrationId: string };

function metadata(receipt: Receipt) {
  const profile = receipt.createdBy.profile;
  const name =
    profile && typeof profile === "object" && !Array.isArray(profile)
      ? profile.name
      : null;
  return {
    id: receipt.id,
    name: receipt.name,
    contentType: receipt.asset.mimeType,
    size: receipt.asset.size,
    createdAt: receipt.createdAt,
    authorName:
      typeof name === "string" && name.trim()
        ? name.trim().slice(0, 150)
        : "Conta da organização",
  };
}

export class PaymentReceiptsService {
  constructor(
    private db: PrismaClient,
    private storage: PaymentReceiptStorage,
    private volunteersOnly = false,
  ) {}

  private async requireSchema() {
    const [result] = await this.db.$queryRaw<{ ready: boolean }[]>`
      SELECT to_regclass('inscricoes.comprovantes_pagamento') IS NOT NULL AS ready`;
    assert(
      result?.ready,
      503,
      "Os comprovantes aguardam a atualização 28 do banco.",
      "PAYMENT_RECEIPT_SETUP_REQUIRED",
    );
  }

  private async requireStorage() {
    assert(
      await this.storage.ready(),
      503,
      "O armazenamento privado de comprovantes está indisponível. Tente novamente.",
      "PAYMENT_RECEIPT_STORAGE_UNAVAILABLE",
    );
  }

  private async requireScope(scope: ReceiptScope) {
    const registration = await this.db.registration.findFirst({
      where: {
        id: scope.registrationId,
        campaign: {
          event: {
            organizationId: scope.organizationId,
            organization: { active: true },
          },
          ...(this.volunteersOnly ? { kind: "VOLUNTEER" } : {}),
        },
      },
      select: { id: true },
    });
    assert(registration, 404, "Inscrição não encontrada.");
    await this.requireSchema();
  }

  private receiptScope(scope: ReceiptScope) {
    return {
      registrationId: scope.registrationId,
      asset: { organizationId: scope.organizationId, purpose },
    } satisfies Prisma.RegistrationPaymentReceiptWhereInput;
  }

  private requireBucket(receipt: Receipt) {
    assert(
      receipt.asset.bucket === this.storage.bucket,
      503,
      "O armazenamento deste comprovante está indisponível.",
      "PAYMENT_RECEIPT_STORAGE_UNAVAILABLE",
    );
  }

  async list(scope: ReceiptScope) {
    await this.requireScope(scope);
    const rows = await this.db.registrationPaymentReceipt.findMany({
      where: { ...this.receiptScope(scope), state: "AVAILABLE" },
      include: receiptInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return { items: rows.map(metadata) };
  }

  private async reserve(
    scope: ReceiptScope,
    actorId: string,
    requestId: string,
    file: FileInput,
  ) {
    const find = () =>
      this.db.registrationPaymentReceipt.findFirst({
        where: { ...this.receiptScope(scope), requestId },
        include: receiptInclude,
      });
    const existing = await find();
    if (existing) return existing;
    const id = randomUUID();
    const objectKey = `organizations/${scope.organizationId}/registrations/${scope.registrationId}/${id}.${file.extension}`;
    try {
      return await this.db.$transaction(async (tx) => {
        const asset = await tx.mediaAsset.create({
          data: {
            organizationId: scope.organizationId,
            bucket: this.storage.bucket,
            objectKey,
            purpose,
            mimeType: file.contentType,
            size: file.size,
          },
          select: { id: true },
        });
        return tx.registrationPaymentReceipt.create({
          data: {
            id,
            registrationId: scope.registrationId,
            assetId: asset.id,
            requestId,
            name: file.name,
            sha256: file.sha256,
            createdById: actorId,
          },
          include: receiptInclude,
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const concurrent = await find();
        if (concurrent) return concurrent;
      }
      throw error;
    }
  }

  async upload(
    scope: ReceiptScope,
    actorId: string,
    requestId: string,
    file: FileInput,
  ) {
    await this.requireScope(scope);
    const reservation = await this.reserve(scope, actorId, requestId, file);

    // Serialize byte upload/finalization with retries for this receipt only.
    // A lost storage response leaves the durable reservation recoverable.
    return this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT comprovante_id FROM inscricoes.comprovantes_pagamento
        WHERE comprovante_id=${reservation.id}::uuid FOR UPDATE`;
        const receipt = await tx.registrationPaymentReceipt.findFirst({
          where: { ...this.receiptScope(scope), id: reservation.id },
          include: receiptInclude,
        });
        assert(receipt, 404, "Comprovante não encontrado.");
        assert(
          receipt.sha256 === file.sha256,
          409,
          "Este envio já foi iniciado com outro arquivo.",
          "PAYMENT_RECEIPT_REQUEST_CONFLICT",
        );
        assert(
          receipt.state !== "REMOVED",
          409,
          "Este comprovante foi removido. Inicie outro envio.",
          "PAYMENT_RECEIPT_REMOVED",
        );
        if (receipt.state === "AVAILABLE")
          return { item: metadata(receipt), created: false };

        this.requireBucket(receipt);
        await this.requireStorage();
        const key = receipt.asset.objectKey;
        const stored = await this.storage.put(key, file.body, file.contentType);
        if (stored === "exists") {
          const previous = await this.storage.get(key);
          assert(
            previous && paymentReceiptHash(previous) === receipt.sha256,
            503,
            "Não foi possível verificar o arquivo armazenado.",
            "PAYMENT_RECEIPT_STORAGE_UNAVAILABLE",
          );
        }
        const available = await tx.registrationPaymentReceipt.update({
          where: { id: receipt.id },
          data: { state: "AVAILABLE" },
          include: receiptInclude,
        });
        await this.audit(
          tx,
          scope,
          receipt.createdById,
          receipt.id,
          "REGISTRATION_PAYMENT_RECEIPT_UPLOADED",
        );
        return { item: metadata(available), created: true };
      },
      { timeout: 60_000 },
    );
  }

  async download(scope: ReceiptScope, receiptId: string) {
    await this.requireScope(scope);
    const receipt = await this.db.registrationPaymentReceipt.findFirst({
      where: { ...this.receiptScope(scope), id: receiptId, state: "AVAILABLE" },
      include: receiptInclude,
    });
    assert(receipt, 404, "Comprovante não encontrado.");
    this.requireBucket(receipt);
    await this.requireStorage();
    const body = await this.storage.get(receipt.asset.objectKey);
    assert(body, 404, "Arquivo do comprovante indisponível.");
    assert(
      paymentReceiptHash(body) === receipt.sha256,
      503,
      "Não foi possível verificar o arquivo armazenado.",
      "PAYMENT_RECEIPT_STORAGE_UNAVAILABLE",
    );
    const current = await this.db.registrationPaymentReceipt.findFirst({
      where: { ...this.receiptScope(scope), id: receiptId, state: "AVAILABLE" },
      select: { id: true },
    });
    assert(current, 404, "Comprovante não encontrado.");
    return { name: receipt.name, contentType: receipt.asset.mimeType, body };
  }

  async remove(scope: ReceiptScope, actorId: string, receiptId: string) {
    await this.requireScope(scope);
    const receipt = await this.db.$transaction(async (tx) => {
      const where = { ...this.receiptScope(scope), id: receiptId };
      const current = await tx.registrationPaymentReceipt.findFirst({
        where,
        include: receiptInclude,
      });
      assert(
        current && current.state !== "UPLOADING",
        404,
        "Comprovante não encontrado.",
      );
      if (current.state === "AVAILABLE") {
        const removed = await tx.registrationPaymentReceipt.updateMany({
          where: { ...where, state: "AVAILABLE" },
          data: { state: "REMOVED", removedAt: new Date() },
        });
        if (removed.count)
          await this.audit(
            tx,
            scope,
            actorId,
            current.id,
            "REGISTRATION_PAYMENT_RECEIPT_REMOVED",
          );
      }
      return current;
    });
    const cleanupPending =
      !receipt.storageRemovedAt && !(await this.removeObject(receipt));
    return { removed: true, cleanupPending };
  }

  private audit(
    tx: Prisma.TransactionClient,
    scope: ReceiptScope,
    actorId: string,
    receiptId: string,
    action: string,
  ) {
    return tx.auditLog.create({
      data: {
        organizationId: scope.organizationId,
        actorId,
        action,
        entityId: receiptId,
        details: { registrationId: scope.registrationId },
      },
    });
  }

  private async removeObject(receipt: Receipt) {
    try {
      this.requireBucket(receipt);
      await this.requireStorage();
      await this.storage.remove(receipt.asset.objectKey);
      await this.db.registrationPaymentReceipt.updateMany({
        where: { id: receipt.id, state: "REMOVED", storageRemovedAt: null },
        data: { storageRemovedAt: new Date() },
      });
      return true;
    } catch {
      logOperationalEvent({
        level: "warn",
        event: "payment_receipt_cleanup_pending",
      });
      return false;
    }
  }

  async cleanup() {
    await this.requireSchema();
    const pending = await this.db.registrationPaymentReceipt.findMany({
      where: { state: "REMOVED", storageRemovedAt: null, asset: { purpose } },
      include: receiptInclude,
      orderBy: [{ removedAt: "asc" }, { id: "asc" }],
    });
    let removed = 0;
    for (const receipt of pending) {
      if (await this.removeObject(receipt)) removed++;
    }
    return {
      attempted: pending.length,
      removed,
      pending: pending.length - removed,
    };
  }
}
