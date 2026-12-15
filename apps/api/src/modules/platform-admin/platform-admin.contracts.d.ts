export interface AdminPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface AdminOrganization {
  id: string;
  name: string;
  slug: string | null;
  city: string;
  state: string;
  kind: string;
  active: boolean;
  logoUrl?: string | null;
  logoThumbnailUrl?: string | null;
  contact?: string;
  cnpj?: string | null;
  legalName?: string | null;
  tradeName?: string | null;
  postalCode?: string | null;
  street?: string | null;
  number?: string | null;
  complement?: string | null;
  neighborhood?: string | null;
  _count: { events: number; memberships: number };
}
export interface AdminSummary {
  organizations: { total: number; active: number; suspended: number };
  accounts: { total: number; blocked: number };
  events: { total: number; published: number; ongoing: number };
  registrations: { total: number; byStatus: Record<string, number> };
  updatedAt: string;
}
export interface AdminAccountOrganization {
  id: string;
  name: string;
  slug: string | null;
  role: string;
  active: boolean;
}
export interface AdminAccount {
  id: string;
  name: string;
  email: string;
  platformAdmin: boolean;
  createdAt: string;
  blockedAt: string | null;
  authSyncPending: boolean;
  revision: number;
  organizations: AdminAccountOrganization[];
}
export interface AdminAccountDetail extends AdminAccount {
  blockedReason: string | null;
  sessionsValidAfter: string | null;
  grants: {
    id: string;
    role: string;
    status: string;
    eventId: string;
    eventName: string;
    organizationId: string;
    departmentName: string | null;
    teamName: string | null;
  }[];
  audit: AdminAuditItem[];
}
export interface AdminEvent {
  id: string;
  name: string;
  slug: string | null;
  imageUrl?: string | null;
  imageThumbnailUrl?: string | null;
  mobileImageUrl?: string | null;
  status: string;
  startDate: string;
  endDate: string;
  city: string;
  typeName: string;
  organization: { id: string; name: string; slug: string | null };
  registrations: number;
  campaigns: {
    id: string;
    kind: "CAMPER" | "VOLUNTEER";
    registrations: number;
    paused: boolean;
  }[];
}
export interface AdminAuditItem {
  id: string;
  source: "ORGANIZATION" | "ACCESS" | "PLATFORM";
  action: string;
  createdAt: string;
  actorId: string | null;
  actorName: string;
  targetName: string | null;
  organizationId: string | null;
  organizationName: string | null;
  eventId: string | null;
  eventName: string | null;
  summary: string;
  changedFields: string[];
}
export interface AdminRequest {
  id: string;
  kind: string;
  title: string;
  status: string;
  updatedAt: string;
  organization: { id: string; name: string; slug: string | null };
  event: { id: string; name: string; slug: string | null };
}
export interface AdminRequests extends AdminPage<AdminRequest> {
  available: boolean;
  message?: string;
}
export interface PlatformInfo {
  name: string;
  supportEmail: string;
  supportPhone: string | null;
}
export interface AdminSettings extends PlatformInfo {
  revision: number;
  updatedAt: string | null;
}
export interface AdminEventTypeTemplate {
  id: string;
  name: string;
  description: string | null;
  active: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
}
export interface AdminMessageTemplate {
  id: string;
  name: string;
  kind: "CAMPER" | "VOLUNTEER";
  body: string;
  active: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
}
export interface AdminDiagnostics {
  checks: {
    id: string;
    label: string;
    status: "ok" | "warning" | "unavailable";
    message: string;
  }[];
  updatedAt: string;
}
export interface OrganizationPlatformTemplates {
  eventTypes: AdminEventTypeTemplate[];
  messageTemplates: AdminMessageTemplate[];
}
