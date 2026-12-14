import type { Access, OwnRegistration } from "./types";
import { eventReference, publicEventPath } from "./event-presentation";
import { organizationPath } from "./organization-address";
import { canOrganizationAction } from "./organization-permissions";

export function profileMeetingDestination(
  registration: OwnRegistration,
  access: Access | null | undefined,
  flags: { scopedAccessEnabled?: boolean } = {},
): { to: string; kind: "event" | "overview" } {
  const event = registration.campaign.event;
  const organization = event.organization;
  const publicDestination = {
    to: publicEventPath(event),
    kind: "event" as const,
  };
  // Older responses do not identify the organization. Do not infer it from a name.
  if (!access || !organization.id) return publicDestination;
  const scoped =
    access.scopedAccessEnabled === true || flags.scopedAccessEnabled === true;
  const scope = scoped
    ? access.scopeOrganizations?.find(
        (item) => item.organizationId === organization.id,
      )
    : undefined;
  const membership = !scoped
    ? access.organizations.find(
        (item) =>
          item.organizationId === organization.id && item.active !== false,
      )
    : undefined;
  const visible =
    !scope?.authorization.visibleEventIds ||
    scope.authorization.visibleEventIds.includes(event.id);
  const canOpenOverview =
    access.account.platformAdmin ||
    (visible &&
      canOrganizationAction(
        { membership, authorization: scope?.authorization },
        "event.read",
        event.id,
      ));
  if (!canOpenOverview) return publicDestination;
  const parameters = new URLSearchParams({ evento: eventReference(event) });
  return {
    to: organizationPath(
      { id: organization.id, slug: organization.slug },
      `?${parameters}`,
    ),
    kind: "overview",
  };
}
