import { Router, type RequestHandler } from "express";
import multer from "multer";
import { account, platformAdmin } from "../../core/auth.js";
import { AppError } from "../../core/errors.js";
import { parseMultipartBody } from "../../core/http-input.js";
import { param } from "../../core/security.js";
import {
  eventMedalImageLimit,
  eventMedalProposalLimit,
} from "./event-medal-art.js";
import type { EventMedalsService } from "./event-medals.service.js";

export function medalImageUpload(name: string, count: number): RequestHandler {
  const parse = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: eventMedalImageLimit,
      files: count,
      fields: 1,
      fieldSize: 20_000,
      parts: count + 2,
    },
  }).array(name, count);
  return (req, res, next) =>
    parse(req, res, (error) => {
      if (error && error.code !== "LIMIT_FILE_SIZE") {
        next(
          new AppError(
            400,
            `Envie os dados do pedido e até ${count} ${count === 1 ? "imagem" : "imagens"} no formato indicado.`,
          ),
        );
        return;
      }
      next(error);
    });
}

export function eventMedalsRoutes(
  service: EventMedalsService,
  auth: RequestHandler,
  limit: RequestHandler,
) {
  const routes = Router();
  const admin = [auth, platformAdmin, limit];
  const base = "/organizations/:organizationId/medals";
  const data = (req: Parameters<RequestHandler>[0]) =>
    parseMultipartBody(req, "Os dados da medalha não puderam ser lidos.");

  routes.get(base, ...admin, async (req, res) => {
    res.json(await service.organizationList(param(req, "organizationId")));
  });
  routes.post(
    base,
    ...admin,
    medalImageUpload("image", 1),
    async (req, res) => {
      res
        .status(201)
        .json(
          await service.submit(
            param(req, "organizationId"),
            account(req).id,
            data(req),
            (req.files as Express.Multer.File[] | undefined)?.[0],
          ),
        );
    },
  );
  routes.post(`${base}/:workflowId/decision`, ...admin, async (req, res) => {
    res.json(
      await service.organizationDecision(
        param(req, "organizationId"),
        param(req, "workflowId"),
        account(req).id,
        req.body,
      ),
    );
  });
  routes.get("/admin/medals", ...admin, async (req, res) => {
    res.json(await service.adminList(req.query));
  });
  routes.post(
    "/admin/medals/:workflowId/decision",
    ...admin,
    medalImageUpload("images", eventMedalProposalLimit),
    async (req, res) => {
      res.json(
        await service.adminDecision(
          param(req, "workflowId"),
          account(req).id,
          data(req),
          req.files as Express.Multer.File[] | undefined,
        ),
      );
    },
  );
  return routes;
}
