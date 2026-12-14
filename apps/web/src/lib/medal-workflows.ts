import type { Campaign, Page } from "./types";

export type MedalKind = Campaign["kind"];
export type MedalRequestType = "SUBMIT" | "CREATE";
export type MedalWorkflowStatus =
  "ADMIN_REVIEW" | "ORG_REVIEW" | "ORG_CHANGES" | "ADMIN_CHANGES" | "APPROVED";

export interface MedalEvent {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string;
  slug?: string | null;
  location?: string | null;
  city?: string | null;
  description?: string | null;
  status?: "DRAFT" | "PUBLISHED" | "COMPLETED" | "CANCELLED";
}

export interface MedalDesign {
  id: string;
  label: string;
  source: "ORGANIZATION" | "ADMIN";
  imageUrl: string | null;
  round: number;
  createdAt: string;
}

export interface MedalWorkflow {
  id: string;
  organization: {
    id: string;
    name: string;
    slug?: string | null;
    active?: boolean;
  };
  event: MedalEvent;
  kind: MedalKind;
  status: MedalWorkflowStatus;
  requestType: MedalRequestType;
  title: string;
  brief: string;
  feedback: string | null;
  round: number;
  revision: number;
  updatedAt: string;
  publishedDesign: MedalDesign | null;
  designs: MedalDesign[];
}

export interface OrganizationMedalsData {
  events: (MedalEvent & { kinds: MedalKind[] })[];
  items: MedalWorkflow[];
}

export interface AdminMedalsData extends Page<MedalWorkflow> {
  organizations: MedalWorkflow["organization"][];
}

export const medalKindLabels: Record<MedalKind, string> = {
  VOLUNTEER: "Servo",
  CAMPER: "Campista",
};

export const medalRequestLabels: Record<MedalRequestType, string> = {
  SUBMIT: "Avaliação de arte enviada",
  CREATE: "Pedido de criação",
};

export const medalWorkflowLabels: Record<MedalWorkflowStatus, string> = {
  ADMIN_REVIEW: "Em análise pela Administração",
  ORG_REVIEW: "Aguardando aprovação da organização",
  ORG_CHANGES: "Aguardando ajustes da organização",
  ADMIN_CHANGES: "Aguardando ajustes da Administração",
  APPROVED: "No quadro do evento",
};
