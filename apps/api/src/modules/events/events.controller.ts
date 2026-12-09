import type { Request, Response } from "express";
import { account } from "../../core/auth.js";
import { pageQuery, param } from "../../core/security.js";
import { publicFilters } from "./events.validation.js";
import { eventReference } from "./event-slug.js";
import type { EventsService } from "./events.service.js";
import { parseMultipartBody } from "../../core/http-input.js";
import { eventArtworkFile } from "./event-artwork-upload.js";
const formInput = (req: Request) =>
  parseMultipartBody(req, "Os dados da ficha não puderam ser lidos.");
export class EventsController {
  constructor(private service: EventsService) {}
  camperForm = async (req: Request, res: Response) => {
    res.json(
      await this.service.camperForm(
        param(req, "organizationId"),
        param(req, "eventId"),
      ),
    );
  };
  publishCamperForm = async (req: Request, res: Response) => {
    res.json(
      await this.service.publishCamperForm(
        param(req, "organizationId"),
        param(req, "eventId"),
        account(req).id,
        formInput(req),
        req.file,
        req.authorization,
      ),
    );
  };
  list = async (req: Request, res: Response) => {
    res.json(
      await this.service.administrative(
        param(req, "organizationId"),
        !req.authorization && req.membership?.role === "HEALTH"
          ? req.membership.healthEventIds
          : undefined,
        req.authorization,
      ),
    );
  };
  create = async (req: Request, res: Response) => {
    res
      .status(201)
      .json(
        await this.service.create(
          param(req, "organizationId"),
          account(req).id,
          formInput(req),
          eventArtworkFile(req, "artwork"),
          eventArtworkFile(req, "mobileArtwork"),
          req.authorization,
        ),
      );
  };
  update = async (req: Request, res: Response) => {
    res.json(
      await this.service.update(
        param(req, "organizationId"),
        param(req, "eventId"),
        formInput(req),
        eventArtworkFile(req, "artwork"),
        eventArtworkFile(req, "mobileArtwork"),
        req.authorization,
      ),
    );
  };
  status = async (req: Request, res: Response) => {
    res.json(
      await this.service.status(
        param(req, "organizationId"),
        param(req, "eventId"),
        account(req).id,
        req.body,
        req.authorization,
      ),
    );
  };
  campaign = async (req: Request, res: Response) => {
    res.json(
      await this.service.saveCampaign(
        param(req, "organizationId"),
        param(req, "eventId"),
        req.body,
        req.authorization,
      ),
    );
  };
  form = async (req: Request, res: Response) => {
    res
      .status(201)
      .json(
        await this.service.form(
          param(req, "organizationId"),
          param(req, "campaignId"),
          formInput(req),
          req.file,
          req.authorization,
        ),
      );
  };
  publishForm = async (req: Request, res: Response) => {
    res.json(
      await this.service.publishForm(
        param(req, "organizationId"),
        param(req, "campaignId"),
        param(req, "formId"),
        req.authorization,
      ),
    );
  };
  publicList = async (req: Request, res: Response) => {
    const { page, pageSize } = pageQuery.parse(req.query);
    res.json(
      await this.service.publicList(
        publicFilters.parse(req.query),
        page,
        pageSize,
      ),
    );
  };
  publicEvent = async (req: Request, res: Response) => {
    res.json(
      await this.service.publicEvent(eventReference.parse(req.params.eventId)),
    );
  };
  publicCampaign = async (req: Request, res: Response) => {
    res.json(await this.service.publicCampaign(param(req, "campaignId")));
  };
  volunteerForm = async (req: Request, res: Response) => {
    res.json(
      await this.service.volunteerForm(
        param(req, "organizationId"),
        param(req, "eventId"),
      ),
    );
  };
  publishVolunteerForm = async (req: Request, res: Response) => {
    res
      .status(201)
      .json(
        await this.service.publishVolunteerForm(
          param(req, "organizationId"),
          param(req, "eventId"),
          account(req).id,
          formInput(req),
          req.file,
          req.authorization,
        ),
      );
  };
}
