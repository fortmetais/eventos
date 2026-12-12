import type { PrismaClient } from "@prisma/client";
import { Router, type Request, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { account, organizationAccess } from "../../core/auth.js";
import type { ScopedAccessOptions } from "../../core/access-policy.js";
import { AppError } from "../../core/errors.js";
import { id, param } from "../../core/security.js";
import {
  paymentReceiptFileLimit,
  validatePaymentReceipt,
} from "./payment-receipt-file.js";
import {
  paymentReceiptStorage,
  type PaymentReceiptStorage,
} from "./payment-receipt-storage.js";
import { PaymentReceiptsService } from "./payment-receipts.service.js";

const file = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: paymentReceiptFileLimit + 1,
    files: 1,
    fields: 2,
    fieldSize: 2_000,
    parts: 4,
  },
}).single("file");

const readFile: RequestHandler = (req, res, next) => {
  file(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE")
      return next(
        new AppError(
          413,
          "Escolha um comprovante com até 10 MB.",
          "FILE_TOO_LARGE",
        ),
      );
    next(
      new AppError(
        422,
        "Confira o arquivo e envie um comprovante por vez.",
        "PAYMENT_RECEIPT_UPLOAD_INVALID",
      ),
    );
  });
};

function scope(req: Request) {
  return {
    organizationId: param(req, "organizationId"),
    registrationId: param(req, "registrationId"),
    authorization: req.authorization,
  };
}

export function paymentReceiptRoutes(
  db: PrismaClient,
  auth: RequestHandler,
  limit: RequestHandler,
  volunteersOnly = false,
  accessOptions?: ScopedAccessOptions,
  storage: PaymentReceiptStorage = paymentReceiptStorage,
) {
  const router = Router();
  const authorize = organizationAccess(
    db,
    ["ORGANIZER"],
    true,
    "registration.paymentReceipts.read",
    accessOptions,
  );
  const authorizeUpload = organizationAccess(
    db,
    ["ORGANIZER"],
    true,
    "registration.paymentReceipts.upload",
    accessOptions,
  );
  const authorizeRemoval = organizationAccess(
    db,
    ["ORGANIZER"],
    true,
    "registration.paymentReceipts.manage",
    accessOptions,
  );
  const service = new PaymentReceiptsService(db, storage, volunteersOnly);
  const base =
    "/organizations/:organizationId/registrations/:registrationId/payment-receipts";
  router.get(base, auth, authorize, async (req, res) => {
    res.json(await service.list(scope(req)));
  });
  router.post(
    base,
    auth,
    authorizeUpload,
    limit,
    readFile,
    authorizeUpload,
    async (req, res) => {
      const requestId = id.parse(req.body?.requestId);
      const description =
        z.string().trim().max(500).optional().parse(req.body?.description) ||
        null;
      const data = await service.upload(
        scope(req),
        account(req).id,
        requestId,
        await validatePaymentReceipt(req.file),
        description,
      );
      res.status(data.created ? 201 : 200).json(data.item);
    },
  );
  for (const disposition of ["download", "preview"] as const)
    router.get(
      `${base}/:receiptId/${disposition}`,
      auth,
      authorize,
      limit,
      async (req, res) => {
        const data = await service.download(
          scope(req),
          param(req, "receiptId"),
        );
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Content-Security-Policy", "sandbox");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.attachment(data.name);
        if (disposition === "preview")
          res.setHeader(
            "Content-Disposition",
            String(res.getHeader("Content-Disposition")).replace(
              /^attachment/,
              "inline",
            ),
          );
        res.type(data.contentType).send(data.body);
      },
    );
  router.delete(
    `${base}/:receiptId`,
    auth,
    authorizeRemoval,
    limit,
    async (req, res) => {
      res.json(
        await service.remove(
          scope(req),
          account(req).id,
          param(req, "receiptId"),
        ),
      );
    },
  );
  return router;
}
