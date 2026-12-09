import { useOutletContext } from "react-router-dom";
import type { Membership, Organization } from "./types";
import type { OrganizationAuthorization } from "./organization-permissions";
export type OrgContext = {
  organizationId: string;
  membership: Membership | null;
  organization: Organization;
  authorization?: OrganizationAuthorization;
};
export function useOrganization() {
  return useOutletContext<OrgContext>();
}
