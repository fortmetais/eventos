import { describe, expect, it } from "vitest";
import { openapi } from "../src/openapi.js";

type DocumentObject = Record<string, unknown>;
type MediaType = { schema: DocumentObject };
type DocumentResponse = {
  description: string;
  content?: Record<string, MediaType>;
  headers?: DocumentObject;
};
type DocumentOperation = {
  security?: Record<string, string[]>[];
  parameters?: {
    name: string;
    in: string;
    required?: boolean;
    schema: DocumentObject;
  }[];
  requestBody?: { required: boolean; content: Record<string, MediaType> };
  responses: Record<string, DocumentResponse>;
};
type SchemaName = keyof typeof openapi.components.schemas;

function isDocumentObject(value: unknown): value is DocumentObject {
  return value !== null && typeof value === "object";
}

function references(value: unknown, location = "#"): [string, string][] {
  if (!isDocumentObject(value)) return [];
  return Object.entries(value).flatMap(([key, nested]) =>
    key === "$ref" && typeof nested === "string"
      ? [[location, nested]]
      : references(nested, `${location}/${key}`),
  );
}

function resolve(reference: string): unknown {
  expect(reference).toMatch(/^#\//);
  return reference
    .slice(2)
    .split("/")
    .reduce<unknown>((value, part) => {
      const key = part.replaceAll("~1", "/").replaceAll("~0", "~");
      expect(
        isDocumentObject(value) && Object.hasOwn(value, key),
        reference,
      ).toBe(true);
      return isDocumentObject(value) ? value[key] : undefined;
    }, openapi);
}

function operation(path: string, method: string) {
  const published = openapi.paths[path]?.[method];
  expect(published, `${method} ${path}`).toBeDefined();
  return published as DocumentOperation;
}

const campaignInvitations =
  "/organizations/{organizationId}/campaigns/{campaignId}/registration-invitations";
const registrationAccountInvitation =
  "/organizations/{organizationId}/registrations/{registrationId}/account-invitation";
const publicAccountInvitation =
  "/public/registration-account-invitations/{invitationId}";
const receiptPath =
  "/organizations/{organizationId}/registrations/{registrationId}/payment-receipts";

const correctedOperations = [
  [
    "post",
    "/public/accounts",
    "OrganizationPasswordAccountRequest",
    "201",
    "OrganizationPasswordAccountCreated",
  ],
  [
    "post",
    registrationAccountInvitation,
    "RegistrationAccountInvitationRequest",
    "200",
    "RegistrationAccountInvitationLink",
  ],
  [
    "post",
    "/public/registration-account-signup/request",
    "RegistrationAccountSignupRequest",
    "202",
    null,
  ],
  [
    "post",
    `${publicAccountInvitation}/read`,
    "RegistrationInvitationToken",
    "200",
    "RegistrationAccountInvitationPreview",
  ],
  [
    "post",
    `${publicAccountInvitation}/signup`,
    "RegistrationAccountInvitationSignup",
    "201",
    "RegistrationAccountSignupResult",
  ],
  [
    "post",
    "/me/registration-account-invitations/{invitationId}/accept",
    "RegistrationInvitationToken",
    "200",
    "RegistrationAccountInvitationAcceptance",
  ],
  [
    "post",
    campaignInvitations,
    "RegistrationInvitationCreate",
    "201",
    "RegistrationInvitationSummary",
  ],
  [
    "patch",
    `${campaignInvitations}/{invitationId}`,
    "RegistrationInvitationDestination",
    "200",
    "RegistrationInvitationSummary",
  ],
  [
    "post",
    `${campaignInvitations}/{invitationId}/renew`,
    "RegistrationInvitationRevision",
    "200",
    "RegistrationInvitationSummary",
  ],
  [
    "post",
    `${campaignInvitations}/{invitationId}/revoke`,
    "RegistrationInvitationRevision",
    "200",
    "RegistrationInvitationSummary",
  ],
  [
    "post",
    "/public/registration-invitations/{invitationId}/open",
    "RegistrationInvitationToken",
    "200",
    "RegistrationInvitationOpened",
  ],
  [
    "post",
    "/organizations/{organizationId}/events/{eventId}/meetings",
    "MeetingCreate",
    "201",
    "MeetingDetail",
  ],
] as const satisfies readonly (readonly [
  string,
  string,
  SchemaName,
  string,
  SchemaName | null,
])[];

describe("OpenAPI document", () => {
  it("documents strict audited department renaming while preserving the capacity endpoint", () => {
    const path =
      "/organizations/{organizationId}/events/{eventId}/teams/{teamId}";
    const rename = operation(path, "patch");
    expect(rename.security).toEqual([{ BearerAuth: [] }]);
    expect(rename.requestBody).toMatchObject({
      required: true,
      content: {
        "application/json": {
          schema: { $ref: "#/components/schemas/DepartmentRename" },
        },
      },
    });
    const body = openapi.components.schemas.DepartmentRename;
    expect(body.additionalProperties).toBe(false);
    expect(body.required).toEqual(["name", "expectedName"]);
    expect(body.properties.name).toMatchObject({
      type: "string",
      minLength: 2,
      maxLength: 100,
    });
    expect(body.properties.expectedName).toMatchObject({
      type: "string",
      minLength: 1,
      maxLength: 100,
    });
    expect(
      rename.responses["200"].content?.["application/json"].schema,
    ).toEqual({ $ref: "#/components/schemas/Department" });
    expect(rename.responses).toHaveProperty("409");
    expect(
      operation(path, "put").requestBody?.content["application/json"].schema,
    ).toEqual({ $ref: "#/components/schemas/DepartmentCapacity" });
    expect(
      openapi.components.schemas.Department.properties.capacity,
    ).toMatchObject({ nullable: true });
  });

  it("resolves every reference across paths and components", () => {
    const publishedReferences = references(openapi);
    expect(publishedReferences.length).toBeGreaterThan(0);
    for (const [location, reference] of publishedReferences)
      expect(
        resolve(reference),
        `${location} aponta para ${reference}`,
      ).toBeDefined();
  });

  it.each(correctedOperations)(
    "documents %s %s with the real request and success response",
    (method, path, requestSchema, status, responseSchema) => {
      const published = operation(path, method);
      expect(published.requestBody?.required).toBe(
        path !== registrationAccountInvitation,
      );
      expect(
        published.requestBody?.content["application/json"]?.schema,
      ).toEqual({
        $ref: `#/components/schemas/${requestSchema}`,
      });
      expect(
        Object.keys(published.responses).filter((code) => code.startsWith("2")),
      ).toEqual([status]);
      const response = published.responses[status];
      if (responseSchema) {
        expect(response.content?.["application/json"]?.schema).toEqual({
          $ref: `#/components/schemas/${responseSchema}`,
        });
      } else {
        expect(response).not.toHaveProperty("content");
      }
    },
  );

  it("keeps both states of an avulsa draft and the permitted meeting groups", () => {
    const { RegistrationInvitationOpened, MeetingCreate } =
      openapi.components.schemas;
    const draft = RegistrationInvitationOpened.properties.draft as {
      oneOf: Array<{
        properties: { submitted: { enum: boolean[] } };
        required: string[];
      }>;
    };
    expect(
      draft.oneOf.map(({ properties }) => properties.submitted.enum),
    ).toEqual([[false], [true]]);
    expect(draft.oneOf[0].required).toEqual(
      expect.arrayContaining(["payload", "health", "expiresAt"]),
    );
    expect(draft.oneOf[1].required).toEqual(
      expect.arrayContaining(["registration", "guardian", "email"]),
    );
    expect(
      MeetingCreate.oneOf.map(({ required }) => required.slice(3)),
    ).toEqual([["departmentId"], ["departmentIds"], ["camperTeamId"], []]);
  });

  it("keeps multipart uploads and authenticated binary downloads", () => {
    const uploads = operation(receiptPath, "post").requestBody?.content;
    expect(uploads?.["multipart/form-data"].schema).toMatchObject({
      required: ["file", "requestId"],
      properties: {
        file: { type: "string", format: "binary" },
        description: { type: "string", maxLength: 500 },
      },
    });
    const download = operation(`${receiptPath}/{receiptId}/download`, "get")
      .responses["200"];
    expect(download.headers).toHaveProperty("Content-Disposition");
    expect(download.headers?.["Cache-Control"]).toMatchObject({
      schema: { enum: ["no-store"] },
    });
    expect(download.content?.["application/pdf"]?.schema).toEqual({
      type: "string",
      format: "binary",
    });
    const forms = operation(
      "/organizations/{organizationId}/campaigns/{campaignId}/forms",
      "post",
    ).requestBody?.content;
    expect(forms?.["multipart/form-data"].schema).toMatchObject({
      required: ["data"],
      properties: { banner: { type: "string", format: "binary" } },
    });
  });

  it("documents authenticated inline previews and nullable descriptions without changing downloads", () => {
    const preview = operation(`${receiptPath}/{receiptId}/preview`, "get");
    expect(preview.security).toEqual(
      operation(`${receiptPath}/{receiptId}/download`, "get").security,
    );
    expect(preview.security).not.toEqual([]);
    const response = preview.responses["200"];
    expect(response.headers).toMatchObject({
      "Content-Disposition": { schema: { pattern: "^inline(?:;|$)" } },
      "Cache-Control": { schema: { enum: ["no-store"] } },
      "Content-Security-Policy": { schema: { enum: ["sandbox"] } },
      "X-Content-Type-Options": { schema: { enum: ["nosniff"] } },
    });
    expect(Object.keys(response.content ?? {})).toEqual([
      "application/pdf",
      "image/jpeg",
      "image/png",
    ]);
    for (const media of Object.values(response.content ?? {}))
      expect(media.schema).toEqual({ type: "string", format: "binary" });
    const receipt = openapi.components.schemas.RegistrationPaymentReceipt;
    expect(receipt.properties.description).toMatchObject({
      type: "string",
      nullable: true,
      maxLength: 500,
    });
    expect(receipt.required).toContain("description");
  });

  it("adds receipt audit kinds while retaining the correction feed and detail contracts", () => {
    const {
      RegistrationCorrectionFeed: feed,
      RegistrationCorrectionDetail: detail,
    } = openapi.components.schemas;
    const item = feed.properties.items as {
      items: { properties: DocumentObject; required: string[] };
    };
    const kinds = [
      "DATA_CORRECTION",
      "PAYMENT_RECEIPT_ADDED",
      "PAYMENT_RECEIPT_REMOVED",
      "ASSIGNMENT_CHANGED",
      "DECISION_CHANGED",
      "PRESENCE_RESPONDED",
      "SPIRITUALITY_RESPONDED",
    ];
    expect(item.items.properties.kind).toEqual({ type: "string", enum: kinds });
    expect(item.items.required).toEqual(
      expect.arrayContaining([
        "id",
        "registrationId",
        "participantName",
        "protocol",
        "actorName",
        "createdAt",
        "fields",
        "kind",
      ]),
    );
    expect(item.items.required).not.toContain("receiptName");
    expect(item.items.properties.receiptName).toMatchObject({ type: "string" });
    expect(item.items.properties.id).toEqual({
      type: "string",
      format: "uuid",
    });
    expect(item.items.required).toEqual(
      expect.arrayContaining([
        "source",
        "key",
        "actorKind",
        "actorId",
        "types",
      ]),
    );
    expect(item.items.properties.actorId).toMatchObject({ nullable: true });
    expect(item.items.properties.types).toMatchObject({
      type: "array",
      items: {
        enum: [
          "DATA",
          "PHOTO",
          "RECEIPT",
          "ASSIGNMENT",
          "DECISION",
          "PRESENCE",
          "SPIRITUALITY",
        ],
      },
    });
    expect(detail.properties.kind).toEqual({ type: "string", enum: kinds });
    expect(detail.required).toEqual(
      expect.arrayContaining(["id", "changes", "kind"]),
    );
    expect(detail.required).not.toContain("receiptName");
    const changes = detail.properties.changes as {
      items: { properties: DocumentObject; required: string[] };
    };
    expect(changes.items.required).toEqual([
      "field",
      "label",
      "before",
      "after",
    ]);
    expect(changes.items.properties.before).toEqual({
      $ref: "#/components/schemas/RegistrationCorrectionValue",
    });
    expect(changes.items.properties.after).toEqual({
      $ref: "#/components/schemas/RegistrationCorrectionValue",
    });
    expect(changes.items.properties.beforeKnown).toMatchObject({
      type: "boolean",
    });
    expect(changes.items.properties.afterKnown).toMatchObject({
      type: "boolean",
    });
    for (const protectedField of [
      "token",
      "objectKey",
      "downloadUrl",
      "previewUrl",
    ])
      expect(item.items.properties).not.toHaveProperty(protectedField);
  });

  it("documents optional scoped history without narrowing the remaining registration fields", () => {
    const {
      RegistrationWithHistory: registration,
      RegistrationHistoryEntry: entry,
    } = openapi.components.schemas;
    expect(registration.additionalProperties).toBe(true);
    expect(registration).not.toHaveProperty("required");
    expect(registration.properties.corrections).toMatchObject({
      type: "array",
      nullable: true,
      items: { $ref: "#/components/schemas/RegistrationHistoryEntry" },
    });
    expect(entry.required).toEqual(
      expect.arrayContaining([
        "id",
        "kind",
        "createdAt",
        "actor",
        "reason",
        "changes",
      ]),
    );
    expect(entry.required).not.toContain("receiptName");
    const actor = entry.properties.actor as { properties: DocumentObject };
    expect(actor.properties.id).toMatchObject({
      format: "uuid",
      nullable: true,
    });
    expect(actor.properties.email).toMatchObject({
      type: "string",
      nullable: true,
    });
    expect(
      operation(
        "/organizations/{organizationId}/registrations/{registrationId}",
        "get",
      ).responses["200"].content?.["application/json"].schema,
    ).toEqual({ $ref: "#/components/schemas/RegistrationWithHistory" });
  });

  it("documents scoped history filters and actor options without exposing a global account catalogue", () => {
    const base =
      "/organizations/{organizationId}/events/{eventId}/registration-corrections";
    const feed = operation(base, "get");
    const parameters = Object.fromEntries(
      (feed.parameters ?? []).map((parameter) => [parameter.name, parameter]),
    );
    expect(parameters.campaignId.required).toBe(true);
    expect(parameters.type.schema).toEqual({
      $ref: "#/components/schemas/RegistrationHistoryType",
    });
    expect(parameters.actorKind.schema).toEqual({
      $ref: "#/components/schemas/RegistrationHistoryActorKind",
    });
    expect(parameters.actorId.schema).toMatchObject({
      type: "string",
      format: "uuid",
    });
    const detail = operation(`${base}/{auditId}`, "get");
    expect(
      detail.parameters?.find((parameter) => parameter.name === "source")
        ?.schema,
    ).toMatchObject({
      default: "AUDIT",
      enum: [
        "AUDIT",
        "STATUS",
        "PRESENCE",
        "SPIRITUALITY",
        "LEGACY_PRESENCE",
        "LEGACY_SPIRITUALITY",
      ],
    });
    const actors = operation(`${base}/actors`, "get");
    expect(actors.security).toEqual(feed.security);
    expect(
      actors.parameters
        ?.filter((parameter) => parameter.in === "query")
        .map((parameter) => parameter.name),
    ).toEqual(["campaignId", "registrationId"]);
    expect(
      actors.responses["200"].content?.["application/json"].schema,
    ).toEqual({ $ref: "#/components/schemas/RegistrationHistoryActors" });
    const list = openapi.components.schemas.RegistrationHistoryActors.properties
      .items as {
      items: { properties: DocumentObject };
    };
    expect(Object.keys(list.items.properties)).toEqual([
      "actorKind",
      "actorId",
      "name",
    ]);
  });
});
