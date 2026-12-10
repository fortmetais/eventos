import type { Request, Response } from "express";
import { account } from "../../core/auth.js";
import { invitationToken, pageQuery, param } from "../../core/security.js";
import type { OrganizationsService } from "./organizations.service.js";
import { parseMultipartBody } from "../../core/http-input.js";
import type { PrismaClient } from "@prisma/client";
import {
  discoverOrganizationAuthorizations,
  type ScopedAccessOptions,
} from "../../core/access-policy.js";
import type { AccessManagementService } from "../access-management/access-management.service.js";
const input = (request: Request) =>
  parseMultipartBody(request, "Os dados da organização não puderam ser lidos.");
export class OrganizationsController {
  constructor(
    private service: OrganizationsService,
    private scoped?: {
      db: PrismaClient;
      options: ScopedAccessOptions;
      management: AccessManagementService;
    },
  ) {}
  publicParishes = async (_req: Request, res: Response) => {
    res.json(await this.service.publicParishes());
  };
  list = async (req: Request, res: Response) => {
    const { page, pageSize } = pageQuery.parse(req.query);
    res.json(await this.service.list(page, pageSize));
  };
  create = async (req: Request, res: Response) => {
    res.status(201).json(await this.service.create(input(req), req.file));
  };
  updateOrganization = async (req: Request, res: Response) => {
    res.json(
      await this.service.updateOrganization(
        param(req, "organizationId"),
        account(req),
        input(req),
        req.file,
        true,
      ),
    );
  };
  updateManagedOrganization = async (req: Request, res: Response) => {
    res.json(
      await this.service.updateOrganization(
        param(req, "organizationId"),
        account(req),
        input(req),
        req.file,
      ),
    );
  };
  mine = async (req: Request, res: Response) => {
    const session = req.sessionExpiresAt
      ? { sessionExpiresAt: req.sessionExpiresAt }
      : {};
    if (req.passwordChangeRequired) {
      const current = account(req);
      res.json({
        account: {
          id: current.id,
          email: current.email,
          profile: {},
          platformAdmin: false,
        },
        organizations: [],
        passwordChangeRequired: true,
        ...session,
      });
      return;
    }
    res.json({
      account: account(req),
      organizations: await this.service.mine(account(req).id),
      ...session,
      ...(this.scoped?.options.enabled
        ? {
            scopedAccessEnabled: true,
            scopeOrganizations: await discoverOrganizationAuthorizations(
              this.scoped.db,
              account(req).id,
              this.scoped.options,
            ),
            accessManagement:
              await this.scoped.management.managementCapabilities(
                account(req).id,
              ),
          }
        : {}),
    });
  };
  members = async (req: Request, res: Response) => {
    res.json(await this.service.members(param(req, "organizationId")));
  };
  invite = async (req: Request, res: Response) => {
    res
      .status(201)
      .json(
        await this.service.invite(
          param(req, "organizationId"),
          account(req).id,
          req.body,
        ),
      );
  };
  accept = async (req: Request, res: Response) => {
    res.json(
      await this.service.accept(
        invitationToken(req),
        account(req),
        req.emailVerificationPending
          ? (req.signupInvitationId ?? null)
          : undefined,
      ),
    );
  };
  invitationLink = async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(
      await this.service.invitationLink(
        param(req, "organizationId"),
        param(req, "invitationId"),
        account(req).id,
        req.body,
      ),
    );
  };
  updateMember = async (req: Request, res: Response) => {
    res.json(
      await this.service.updateMember(
        param(req, "organizationId"),
        param(req, "memberId"),
        account(req).id,
        req.body,
      ),
    );
  };
  revoke = async (req: Request, res: Response) => {
    res.json(
      await this.service.revoke(
        param(req, "organizationId"),
        param(req, "invitationId"),
        account(req).id,
      ),
    );
  };
}
