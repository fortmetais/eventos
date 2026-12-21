export type FormKind = "VOLUNTEER" | "CAMPER";
export type StepId = "identification" | "photo" | "about" | "care" | "review";
export interface FormLayout {
  version: 1;
  kind: FormKind;
  steps: { step: StepId; fields: { key: string; hidden: boolean }[] }[];
}
export interface LayoutForm {
  askCpf: boolean;
  askAddress: boolean;
  askShirt: boolean;
  questions: { id: string; label: string; required: boolean }[];
  volunteer?: unknown;
  camper?: unknown;
  layout?: FormLayout;
}
export interface FormField {
  key: string;
  label: string;
  step: StepId;
  required: boolean;
  protectedReason?: string;
  detail?: string;
}
export const stepIds: StepId[];
export const participantImportSexOptions: readonly string[];
export const shirtSizes: readonly string[];
export const guardianRelationships: readonly string[];
export const emergencyRelationships: readonly string[];
export const stepLabels: string[];
export const healthFields: readonly (readonly [
  "hasAllergies" | "hasMedication" | "hasDiet" | "hasCondition" | "hasNeeds",
  "allergies" | "medication" | "diet" | "condition" | "needs",
  string,
])[];
export function fieldCatalog(form: LayoutForm, kind: FormKind): FormField[];
export function defaultLayout(form: LayoutForm, kind: FormKind): FormLayout;
export function editableLayout(form: LayoutForm, kind: FormKind): FormLayout;
export function validateLayout(form: LayoutForm): string[];
export function syncLegacyFlags<T extends LayoutForm>(form: T): T;
export function orderedFields(
  form: LayoutForm,
  kind: FormKind,
  step: StepId,
  minor?: boolean,
): FormField[];
export function fieldVisible(
  form: LayoutForm,
  kind: FormKind,
  key: string,
): boolean;
export function sanitizeHidden<P extends object, H extends object>(
  form: LayoutForm,
  kind: FormKind,
  payload: P,
  health: H,
): { payload: P; health: H };

// Wire contracts shared by the API schema and the web application.
export interface FormQuestion {
  id: string;
  label: string;
  type: "text" | "number" | "date" | "boolean" | "single" | "multiple";
  required: boolean;
  options: string[];
  hint?: string;
  maxSelections?: number;
  exclusiveOption?: string;
  mustBeTrue?: boolean;
}
export interface FormConfiguration extends LayoutForm {
  banner?: {
    url: string;
    bucket: string;
    key: string;
    width: number;
    height: number;
  } | null;
  questions: FormQuestion[];
  terms: string;
  volunteer?: {
    template: "VOLUNTEER_INTENTION_V1";
    description?: string;
    requirements: string;
    training: string;
  };
  camper?: {
    template: "CAMPER_REGISTRATION_V1";
    description?: string;
    requirements: string;
    arrivalInstructions: string;
  };
}
