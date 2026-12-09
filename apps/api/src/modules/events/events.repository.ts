import { Prisma, type PrismaClient } from "@prisma/client";
import {
  eventThumbnail,
  organizationThumbnail,
} from "../../core/image-thumbnails.js";
import { DepartmentsRepository, basicTeam } from "./departments.repository.js";
import {
  registrationWhere,
  type OrganizationAuthorization,
} from "../../core/access-policy.js";
import { campaignInRegistrationScope } from "../registrations/scoped-registration-access.js";
export const publicOrganization = {
  id: true,
  name: true,
  city: true,
  state: true,
  logoUrl: true,
  logoKey: true,
  logoThumbnailKey: true,
} as const;
export class EventsRepository {
  constructor(
    public db: PrismaClient,
    private volunteersOnly = false,
  ) {}
  async administrative(
    organizationId: string,
    authorizedEvents?: string[],
    authorization?: OrganizationAuthorization,
  ) {
    const events = await this.db.event.findMany({
      where: {
        organizationId,
        ...(authorizedEvents ? { id: { in: authorizedEvents } } : {}),
        ...(authorization?.visibleEventIds !== undefined &&
        authorization.visibleEventIds !== null
          ? { AND: { id: { in: authorization.visibleEventIds } } }
          : {}),
      },
      include: {
        type: true,
        campaigns: {
          ...(this.volunteersOnly
            ? { where: { kind: "VOLUNTEER" as const } }
            : {}),
          include: {
            forms: {
              orderBy: { version: "desc" },
              ...(authorization &&
              !authorization.organizer &&
              !authorization.platformAdmin
                ? { where: { publishedAt: { not: null } } }
                : {}),
            },
            _count: {
              select: {
                registrations: authorization
                  ? { where: registrationWhere(authorization) }
                  : true,
              },
            },
          },
        },
        teams: { select: basicTeam },
      },
      orderBy: { startsAt: "desc" },
    });
    const repo = new DepartmentsRepository(this.db);
    const teams = await repo.list(
      organizationId,
      events.map((event) => event.id),
      authorization,
    );
    const departmentsReady = await repo.ready();
    return events.map((event) => ({
      ...eventThumbnail(event),
      campaigns: event.campaigns.filter(
        (campaign) =>
          authorization?.healthEventIds.includes(event.id) ||
          campaignInRegistrationScope(authorization, event.id, campaign.kind),
      ),
      teams: teams.filter((team) => team.eventId === event.id),
      departmentsReady,
    }));
  }
  async publicList(where: Prisma.EventWhereInput, skip: number, take: number) {
    const [items, total] = await this.db.$transaction([
      this.db.event.findMany({
        where,
        skip,
        take,
        orderBy: { startsAt: "asc" },
        include: {
          organization: { select: publicOrganization },
          type: true,
          campaigns: {
            ...(this.volunteersOnly
              ? { where: { kind: "VOLUNTEER" as const } }
              : {}),
            select: {
              id: true,
              kind: true,
              opensAt: true,
              closesAt: true,
              paused: true,
              forms: {
                where: { publishedAt: { not: null } },
                select: { id: true },
                take: 1,
              },
            },
          },
        },
      }),
      this.db.event.count({ where }),
    ]);
    return [
      items.map((event) => ({
        ...eventThumbnail(event),
        organization: organizationThumbnail(event.organization),
      })),
      total,
    ] as const;
  }
}
