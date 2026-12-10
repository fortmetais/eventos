export const coordinationRoles = [
  "GENERAL_COORDINATOR",
  "DEPARTMENT_COORDINATOR",
  "TEAM_COORDINATOR",
] as const;
export type CoordinationRole = (typeof coordinationRoles)[number];
export type GrantStatus =
  "PENDING_ACCOUNT" | "ACTIVE" | "SUSPENDED" | "REVOKED";
export type AccessManagerKind = "ADMIN" | "ORGANIZER" | "GENERAL_COORDINATOR";
export interface DepartmentCoordinationSummary {
  ready: boolean;
  canManage: boolean;
  checked: boolean;
  status: GrantStatus | null;
  grantId: string | null;
  revision: number | null;
  departmentId: string | null;
}
export interface CoordinationCandidate {
  kind: "ACCOUNT" | "REGISTRATION";
  id: string;
  name: string;
  protocol: string | null;
  accountLinked: boolean;
  accountId: string | null;
}
export interface CoordinationOptionsResponse {
  ready: boolean;
  canManage: boolean;
  canConfigureAngelsDepartment: boolean;
  angelsDepartmentId: string | null;
  accessSettingsRevision: number;
  departments: { id: string; name: string }[];
  candidatesPage: {
    items: CoordinationCandidate[];
    total: number;
    page: number;
    pageSize: number;
  };
  grants: ManagedGrant[];
}
export interface ManagedOrganization {
  id: string;
  slug?: string | null;
  name: string;
  active: boolean;
  canManageOrganization: boolean;
}
export interface ManagedEvent {
  id: string;
  organizationId: string;
  name: string;
  slug?: string | null;
  status: string;
  angelsDepartmentId: string | null;
  accessSettingsRevision: number;
  canManage: boolean;
  canConfigure: boolean;
}
export interface ManagedGrant {
  id: string;
  organizationId: string;
  eventId: string;
  accountId: string | null;
  sourceRegistrationId: string | null;
  role: CoordinationRole;
  status: GrantStatus;
  effective: boolean;
  ineligibilityReason: string | null;
  departmentId: string | null;
  camperTeamId: string | null;
  revision: number;
  name: string;
  email: string | null;
  canEdit: boolean;
}
export interface ManagedParticipant {
  id: string;
  name: string;
  protocol: string;
  status: string;
  accountId: string | null;
  eventId: string;
  campaignId: string;
  kind: "VOLUNTEER" | "CAMPER";
  departmentId: string | null;
  camperTeamId: string | null;
}
export interface ManagedMember {
  id: string;
  organizationId: string;
  accountId: string;
  name: string;
  email: string;
  role: "ORGANIZER" | "SECRETARY" | "HEALTH";
  active: boolean;
  functionName: string | null;
  canEdit: boolean;
}
export interface AccessManagementResponse {
  viewer: {
    accountId: string;
    managerKind: AccessManagerKind;
    organizationIds: string[];
    eventIds: string[];
  };
  organizations: ManagedOrganization[];
  events: ManagedEvent[];
  members: ManagedMember[];
  grants: ManagedGrant[];
  departments: {
    id: string;
    eventId: string;
    name: string;
    capacity: number | null;
  }[];
  camperTeams: {
    id: string;
    eventId: string;
    campaignId: string;
    name: string;
    capacity: number;
  }[];
  participants: ManagedParticipant[];
  administrators: {
    id: string;
    name: string;
    email: string;
    platformAdmin: boolean;
    revision: number;
  }[];
  pagination: { page: number; pageSize: number; total: number };
  capabilities: {
    canManagePlatform: boolean;
    canManageOrganization: boolean;
    canConfigureAngelsDepartment: boolean;
    grantableRoles: CoordinationRole[];
  };
}
export interface AccessSubjectResponse {
  subject: {
    id: string;
    kind: "ACCOUNT" | "REGISTRATION";
    accountId: string | null;
    name: string;
    email: string | null;
  };
  platformAccess?: {
    platformAdmin: boolean;
    revision: number;
    canEdit: boolean;
  };
  bindings: {
    id: string;
    kind: "PLATFORM" | "ORGANIZATION" | "COORDINATION" | "PARTICIPATION";
    role: string;
    label: string;
    scope: string;
    status: string;
    grantId?: string;
    revision?: number;
  }[];
  permissions: {
    label: string;
    allowed: boolean;
    scope: string;
    source: string;
  }[];
  history: {
    id: string;
    action: string;
    actor: string;
    origin: string;
    createdAt: string;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
  }[];
}
