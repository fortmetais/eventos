import type { FormConfiguration as FormConfig } from "@fac/form-layout";
import type { OrganizationAuthorization } from "./organization-permissions";
import type { DepartmentCoordinationSummary } from "./access-management";
export type {
  FormConfiguration as FormConfig,
  FormQuestion as Question,
} from "@fac/form-layout";
export type Role = "ORGANIZER" | "SECRETARY" | "HEALTH";
export type RegistrationStatus =
  | "RECEIVED"
  | "REVIEW"
  | "APPROVED"
  | "CONFIRMED"
  | "WAITLIST"
  | "REJECTED"
  | "CANCELLED";
export interface Organization {
  id: string;
  slug?: string | null;
  name: string;
  kind: string;
  city: string;
  state: string;
  contact?: string;
  cnpj?: string | null;
  legalName?: string | null;
  tradeName?: string | null;
  postalCode?: string | null;
  street?: string | null;
  number?: string | null;
  complement?: string | null;
  neighborhood?: string | null;
  logoUrl?: string | null;
  logoThumbnailUrl?: string | null;
  active: boolean;
  _count?: { events: number; memberships: number };
}
export interface Membership {
  id: string;
  organizationId: string;
  accountId: string;
  role: Role;
  functionId?: string | null;
  function?: OrganizationFunction | null;
  active: boolean;
  healthEventIds: string[];
  organization?: Organization;
  account?: { id: string; email: string };
}
export interface OrganizationFunction {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  role: Role;
  active: boolean;
  defaultRole?: Role | null;
  _count?: { members: number; invitations: number };
}
export interface Account {
  id: string;
  email: string;
  platformAdmin: boolean;
  profile: Profile;
}
export interface Access {
  account: Account;
  organizations: (Membership & { organization: Organization })[];
  sessionExpiresAt?: string;
  passwordChangeRequired?: boolean;
  scopedAccessEnabled?: boolean;
  scopeOrganizations?: ScopeOrganization[];
  accessManagement?: {
    available: boolean;
    canManage: boolean;
    managerKind: "ADMIN" | "ORGANIZER" | "GENERAL_COORDINATOR" | null;
    organizationIds: string[];
    eventIds: string[];
  };
}
export interface ScopeOrganization {
  organizationId: string;
  organization: Organization;
  membership: Membership | null;
  authorization: OrganizationAuthorization;
}
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface FormVersion {
  id: string;
  version: number;
  config: FormConfig;
  publishedAt: string | null;
}
export interface Campaign {
  id: string;
  kind: "CAMPER" | "VOLUNTEER";
  opensAt: string;
  closesAt: string;
  paused: boolean;
  capacity: number | null;
  allowWaitlist: boolean;
  open?: boolean;
  forms?: FormVersion[];
  _count?: { registrations: number };
}
export interface Team {
  id: string;
  name: string;
  eventId: string;
  campaignId?: string;
  kind?: "CAMPER" | "VOLUNTEER";
  capacity?: number | null;
  occupied?: number;
  available?: number | null;
}
export interface EventEdition {
  spiritualityStartsAt?: string | null;
  departmentsReady?: boolean;
  hasRegistrations?: boolean;
  id: string;
  organizationId: string;
  name: string;
  slug?: string | null;
  mobileImageUrl?: string | null;
  description: string;
  imageUrl?: string | null;
  imageThumbnailUrl?: string | null;
  location: string;
  city: string;
  startsAt: string;
  endsAt: string;
  status: "DRAFT" | "PUBLISHED" | "CANCELLED" | "COMPLETED";
  organization?: Organization;
  type: { name: string };
  campaigns: Campaign[];
  teams: Team[];
}
export interface EventRegistrationCounts {
  total: number;
  byStatus: Record<RegistrationStatus, number>;
  candidateGoing: number | null;
}
export interface EventRegistrationSummary {
  eventId: string;
  generatedAt: string;
  presenceAvailable: boolean;
  totals: EventRegistrationCounts;
  campaigns: (EventRegistrationCounts & {
    id: string;
    kind: "CAMPER" | "VOLUNTEER";
  })[];
  departmentsAvailable?: boolean;
  departments?: {
    id: string;
    campaignId?: string;
    kind?: "CAMPER" | "VOLUNTEER";
    name: string;
    capacity: number | null;
    occupied: number;
    available: number | null;
    occupiedByCampaign: Record<string, number>;
  }[];
}
export interface PublicCampaign extends Campaign {
  event: EventEdition & { organization: Organization };
  form: FormVersion;
  open: boolean;
}
export type Answer = string | number | boolean | string[];
export interface Payload {
  name?: string;
  birthDate?: string;
  phone?: string;
  email?: string;
  contactEmail?: string;
  cpf?: string;
  address?: string;
  shirt?: string;
  photoAssetId?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  emergencyAlternativePhone?: string;
  emergencyRelationship?: string;
  guardianName?: string;
  guardianPhone?: string;
  guardianEmail?: string;
  guardianRelationship?: string;
  guardianAuthorization?: boolean;
  availability?: string;
  preferredTeamId?: string;
  termsAccepted?: boolean;
  imageAuthorized?: boolean;
  answers?: Record<string, Answer>;
}
export interface Health {
  hasAllergies?: boolean;
  allergies?: string;
  hasMedication?: boolean;
  medication?: string;
  hasDiet?: boolean;
  diet?: string;
  hasCondition?: boolean;
  condition?: string;
  hasNeeds?: boolean;
  needs?: string;
}
export interface DraftCredential {
  id: string;
  token: string;
  expiresAt: string;
}
export interface Draft {
  id: string;
  campaignId: string;
  payload?: Payload;
  health?: Health;
  form: FormVersion;
  submitted: boolean;
  registration?: {
    id: string;
    protocol: string;
    status: RegistrationStatus;
    accountId?: string | null;
  };
  guardian?: import("./guardian").GuardianSummary | null;
  email?: string;
}
export interface RegistrationDecisionSummary {
  ready: boolean;
  notice: null | {
    id: string;
    kind: "ACEITE" | "RECUSA";
    emailStatus: string;
    emailSentAt: string | null;
    whatsappSentAt: string | null;
    confirmedAt: string | null;
    declinedAt?: string | null;
    revokedAt?: string | null;
    expiresAt: string;
    active: boolean;
    expired: boolean;
    spirituality?: {
      startsAt: string;
      answer: boolean | null;
      respondedAt: string | null;
      canRespond: boolean;
    } | null;
  };
}
export type RegistrationHistorySource =
  | "AUDIT"
  | "STATUS"
  | "PRESENCE"
  | "SPIRITUALITY"
  | "LEGACY_PRESENCE"
  | "LEGACY_SPIRITUALITY";
export type RegistrationHistoryActorKind =
  "USER" | "SYSTEM" | "PARTICIPANT_LINK" | "UNKNOWN";
export type RegistrationHistoryType =
  | "DATA"
  | "PHOTO"
  | "RECEIPT"
  | "ASSIGNMENT"
  | "DECISION"
  | "PRESENCE"
  | "SPIRITUALITY";
export type RegistrationHistoryKind =
  | "DATA_CORRECTION"
  | "PAYMENT_RECEIPT_ADDED"
  | "PAYMENT_RECEIPT_REMOVED"
  | "ASSIGNMENT_CHANGED"
  | "DECISION_CHANGED"
  | "PRESENCE_RESPONDED"
  | "SPIRITUALITY_RESPONDED";
export interface RegistrationHistoryEntry {
  id: string;
  key?: string;
  source?: RegistrationHistorySource;
  kind?: RegistrationHistoryKind;
  types?: RegistrationHistoryType[];
  receiptName?: string;
  actorKind?: RegistrationHistoryActorKind;
  actorId?: string | null;
  createdAt: string;
  actor: { id: string | null; name: string | null; email: string | null };
  reason: string;
  origin?: string;
  cause?: string;
  spiritualityAt?: string | null;
  changes: {
    field: string;
    label: string;
    before: Answer | null;
    after: Answer | null;
    beforeKnown?: boolean;
    afterKnown?: boolean;
  }[];
}

export interface Registration {
  photo?: { available: boolean; version: string; editable?: boolean };
  departmentCoordination?: DepartmentCoordinationSummary;
  corrections?: RegistrationHistoryEntry[];
  spiritualityResponse?: boolean | null;
  spiritualityRespondedAt?: string | null;
  spiritualityAt?: string | null;
  decisionSummary?: RegistrationDecisionSummary;
  pendingInformation?: string[];
  updatedAt?: string;
  origin?: "PUBLIC_FORM" | "IMPORT" | "ADMIN_INVITE";
  importData?: {
    pending?: string[];
    source?: {
      batchId?: string;
      rowId?: string;
      fileName?: string;
      submittedAt?: string | null;
    };
    historical?: Record<string, unknown>;
    original?: { headers: string[]; cells: string[] };
    departmentIds?: string[];
  } | null;
  noticeWarning?: string;
  accountId?: string | null;
  form?: FormVersion;
  id: string;
  protocol: string;
  status: RegistrationStatus;
  snapshot: Payload;
  createdAt: string;
  person: { name: string; email: string | null; phone: string };
  team: Team | null;
  campaign: Campaign & { event: EventEdition };
  history: {
    id: string;
    fromStatus: RegistrationStatus;
    toStatus: RegistrationStatus;
    reason: string;
    createdAt: string;
  }[];
}
export interface OwnRegistration {
  id: string;
  protocol: string;
  status: RegistrationStatus;
  snapshot: Payload;
  createdAt: string;
  team: { name: string } | null;
  campaign: {
    kind: "CAMPER" | "VOLUNTEER";
    event: {
      id: string;
      slug?: string | null;
      name: string;
      imageUrl?: string | null;
      imageThumbnailUrl?: string | null;
      mobileImageUrl?: string | null;
      startsAt: string;
      endsAt: string;
      organization: { id?: string; slug?: string | null; name: string };
    };
  };
}
export interface Profile {
  name?: string;
  phone?: string;
  birthDate?: string;
  city?: string;
  photoAssetId?: string;
}
export const statusLabels: Record<RegistrationStatus, string> = {
  RECEIVED: "Recebida",
  REVIEW: "Em análise",
  APPROVED: "Aprovada",
  CONFIRMED: "Confirmada",
  WAITLIST: "Lista de espera",
  REJECTED: "Recusada",
  CANCELLED: "Cancelada",
};
export function registrationDecisionLabel(
  status: RegistrationStatus,
  campaign: Campaign["kind"],
) {
  return status === "APPROVED" && campaign === "VOLUNTEER"
    ? "Aceita"
    : statusLabels[status];
}
export const roleLabels: Record<Role, string> = {
  ORGANIZER: "Organizador",
  SECRETARY: "Secretaria",
  HEALTH: "Saúde",
};
export function date(value: string) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(
    new Date(value),
  );
}
export function dateTime(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}
