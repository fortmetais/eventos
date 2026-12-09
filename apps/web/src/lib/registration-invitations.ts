import type { RegistrationStatus } from "./types";

export interface RegistrationInvitation {
  id: string;
  name: string;
  phone: string | null;
  teamId: string;
  team: { id: string; name: string };
  status: "PENDING" | "IN_PROGRESS" | "EXPIRED" | "REVOKED" | "COMPLETED";
  expiresAt: string;
  revision: number;
  registration: {
    id: string;
    protocol: string;
    status: RegistrationStatus;
  } | null;
}

export interface RegistrationInvitationShare {
  link: string;
  message: string;
  whatsappLink: string | null;
  expiresAt: string;
}

export const invitationStatusLabels: Record<
  RegistrationInvitation["status"],
  string
> = {
  PENDING: "Aguardando preenchimento",
  IN_PROGRESS: "Em preenchimento",
  EXPIRED: "Expirada",
  REVOKED: "Revogada",
  COMPLETED: "Concluída",
};

export const registrationInvitationBase = (
  organizationId: string,
  campaignId: string,
) =>
  `/organizations/${organizationId}/campaigns/${campaignId}/registration-invitations`;
