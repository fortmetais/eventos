import type { Request, Response } from "express";
import { z } from "zod";
import { account } from "../../core/auth.js";
import { draftToken, id, pageQuery, param } from "../../core/security.js";
import type { RegistrationsService } from "./registrations.service.js";
const filters = z.object({
  eventId: id.optional(),
  campaignId: id.optional(),
  teamId: z.union([id, z.literal("NONE")]).optional(),
  origin: z.enum(["PUBLIC_FORM", "IMPORT", "ADMIN_INVITE"]).optional(),
  completeness: z.enum(["PENDING", "COMPLETE"]).optional(),
  presence: z.enum(["VOU", "NAO_IREI", "SEM_RESPOSTA"]).optional(),
  spirituality: z.enum(["SIM", "NAO", "SEM_RESPOSTA"]).optional(),
  q: z.string().trim().max(120).optional(),
  sort: z
    .enum(["NAME_ASC", "NAME_DESC", "RECEIVED_ASC", "ACCEPTED_FIRST"])
    .optional(),
  includeClosed: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  includePendingInvitations: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  status: z
    .enum([
      "RECEIVED",
      "REVIEW",
      "APPROVED",
      "CONFIRMED",
      "WAITLIST",
      "REJECTED",
      "CANCELLED",
    ])
    .optional(),
});
export class RegistrationsController {
  constructor(private service: RegistrationsService) {}
  summary = async (req: Request, res: Response) => {
    res.json(
      await this.service.summary(
        param(req, "organizationId"),
        param(req, "eventId"),
        req.authorization,
      ),
    );
  };
  create = async (req: Request, res: Response) => {
    res
      .status(201)
      .json(await this.service.createDraft(param(req, "campaignId")));
  };
  draft = async (req: Request, res: Response) => {
    res.json(
      await this.service.getDraft(param(req, "draftId"), draftToken(req)),
    );
  };
  save = async (req: Request, res: Response) => {
    res.json(
      await this.service.saveDraft(
        param(req, "draftId"),
        draftToken(req),
        req.body,
      ),
    );
  };
  submit = async (req: Request, res: Response) => {
    res.json(await this.service.submit(param(req, "draftId"), draftToken(req)));
  };
  list = async (req: Request, res: Response) => {
    const { page, pageSize } = pageQuery.parse(req.query);
    res.json(
      await this.service.list(
        param(req, "organizationId"),
        filters.parse(req.query),
        page,
        pageSize,
        req.authorization,
        account(req).platformAdmin || req.membership?.role === "ORGANIZER",
      ),
    );
  };
  detail = async (req: Request, res: Response) => {
    res.json(
      await this.service.detail(
        param(req, "organizationId"),
        param(req, "registrationId"),
        req.authorization,
        req.membership?.role === "ORGANIZER" || account(req).platformAdmin,
      ),
    );
  };
  status = async (req: Request, res: Response) => {
    res.json(
      await this.service.transition(
        param(req, "organizationId"),
        param(req, "registrationId"),
        account(req).id,
        req.body,
        req.authorization,
      ),
    );
  };
  team = async (req: Request, res: Response) => {
    res
      .status(201)
      .json(
        await this.service.createTeam(
          param(req, "organizationId"),
          param(req, "eventId"),
          req.body,
          account(req).id,
          req.authorization,
        ),
      );
  };
  departmentCapacity = async (req: Request, res: Response) => {
    res.json(
      await this.service.departmentCapacity(
        param(req, "organizationId"),
        param(req, "eventId"),
        param(req, "teamId"),
        account(req).id,
        req.body,
        req.authorization,
      ),
    );
  };
  renameDepartment = async (req: Request, res: Response) => {
    res.json(
      await this.service.renameDepartment(
        param(req, "organizationId"),
        param(req, "eventId"),
        param(req, "teamId"),
        account(req).id,
        req.body,
      ),
    );
  };
  deleteDepartment = async (req: Request, res: Response) => {
    res.json(
      await this.service.deleteDepartment(
        param(req, "organizationId"),
        param(req, "eventId"),
        param(req, "teamId"),
        account(req).id,
        req.authorization,
      ),
    );
  };
  assign = async (req: Request, res: Response) => {
    res.json(
      await this.service.assign(
        param(req, "organizationId"),
        param(req, "registrationId"),
        req.body,
        account(req).id,
        req.authorization,
      ),
    );
  };
  health = async (req: Request, res: Response) => {
    res.json(
      await this.service.health(
        param(req, "organizationId"),
        param(req, "registrationId"),
        req.membership!,
        account(req).id,
        req.authorization,
      ),
    );
  };
  healthList = async (req: Request, res: Response) => {
    res.json(
      await this.service.healthList(
        param(req, "organizationId"),
        param(req, "eventId"),
        req.membership!,
        req.authorization,
      ),
    );
  };
  manualLink = async (req: Request, res: Response) => {
    res.json(
      await this.service.manualLink(
        param(req, "organizationId"),
        param(req, "registrationId"),
        account(req).id,
        req.body,
        req.authorization,
      ),
    );
  };
}
