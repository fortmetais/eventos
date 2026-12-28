import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { createServer } from "node:http";
import { _android, chromium, expect, webkit } from "@playwright/test";
import sharp from "sharp";
import { pastePhoto } from "./lib/browser-photo-paste.mjs";

// React real e serviços fictícios: nenhuma conexão com dados ou mensageria reais.
const target = process.env.PREVIEW_URL ?? "http://127.0.0.1:5174";
const historyOnly = process.argv.includes("--history");
const receiptsOnly = process.argv.includes("--receipts");
const infiniteScrollOnly = process.argv.includes("--infinite-scroll");
const departmentsOnly = process.argv.includes("--departments");
const scopedFixture = historyOnly || receiptsOnly;
const photoImage = await sharp({
  create: { width: 200, height: 200, channels: 3, background: "#7564bb" },
})
  .png()
  .toBuffer();
const browserEngine = process.env.BROWSER_ENGINE ?? "chromium";
const mobilePlatform = process.env.BROWSER_MOBILE_PLATFORM;
const androidSerial = process.env.REVIEW_ANDROID_SERIAL;
if (mobilePlatform && mobilePlatform !== "android")
  throw new Error("BROWSER_MOBILE_PLATFORM deve ser android quando informado.");
const viewportWidths = process.env.REVIEW_VIEWPORTS?.split(",").map(Number);
if (
  [historyOnly, receiptsOnly, infiniteScrollOnly, departmentsOnly].filter(
    Boolean,
  ).length > 1
)
  throw new Error("Execute um cenário específico por vez.");
if (!["chromium", "webkit"].includes(browserEngine))
  throw new Error("BROWSER_ENGINE deve ser chromium ou webkit.");
if (androidSerial && (!receiptsOnly || browserEngine !== "chromium"))
  throw new Error("Use REVIEW_ANDROID_SERIAL com --receipts e Chrome.");
if (!["localhost", "127.0.0.1"].includes(new URL(target).hostname))
  throw new Error("Execute somente contra a aplicação local.");
const orgId = "00000000-0000-4000-8000-000000000001";
const eventId = "00000000-0000-4000-8000-000000000003";
const campaignId = "00000000-0000-4000-8000-000000000004";
const teamId = "00000000-0000-4000-8000-000000000005";
const camperCampaignId = "00000000-0000-4000-8000-000000000007";
const camperTeamId = "00000000-0000-4000-8000-000000000008";
const otherEventId = "00000000-0000-4000-8000-000000000006";
const authHost = "auth.encontro.invalid";
const user = {
  id: "00000000-0000-4000-8000-000000000002",
  email: "organizador@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  email_confirmed_at: new Date().toISOString(),
};
const now = Math.floor(Date.now() / 1000);
const jwt = [
  Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url"),
  Buffer.from(
    JSON.stringify({
      sub: user.id,
      aud: "authenticated",
      exp: now + 3600,
      iat: now,
    }),
  ).toString("base64url"),
  "fixture",
].join(".");
const session = {
  access_token: jwt,
  refresh_token: "fixture",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: now + 3600,
  user,
};
const organization = {
  id: orgId,
  name: "Paróquia do teste de inscrições",
  city: "Loanda",
  state: "PR",
  kind: "PARISH",
  active: true,
};
const membership = {
  id: "member",
  organizationId: orgId,
  accountId: user.id,
  organization,
  role: "ORGANIZER",
  active: true,
  healthEventIds: [],
};
const androidDevice = androidSerial
  ? (await _android.devices()).find(
      (device) => device.serial() === androidSerial,
    )
  : undefined;
if (androidSerial && !androidDevice)
  throw new Error("O dispositivo Android informado não está conectado ao ADB.");
androidDevice?.setDefaultTimeout(30_000);
const browser = androidDevice
  ? null
  : await (browserEngine === "webkit" ? webkit : chromium).launch({
      headless: true,
      ...(process.platform === "win32" && browserEngine === "chromium"
        ? {
            executablePath:
              process.env.CHROME_PATH ??
              "C:/Program Files/Google/Chrome/Application/chrome.exe",
          }
        : {}),
    });
function receiptPdfFixture() {
  const stream = "BT /F1 16 Tf 30 140 Td (Comprovante ficticio) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let document = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(document));
    document += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(document);
  document += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1))
    document += `${String(offset).padStart(10, "0")} 00000 n \n`;
  document += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(document);
}
const testReceiptFiles = receiptsOnly && !androidDevice;
const receiptFiles = testReceiptFiles
  ? [
      {
        name: "comprovante-inicial.pdf",
        mimeType: "application/pdf",
        buffer: receiptPdfFixture(),
      },
      {
        name: "comprovante-adicional.jpg",
        mimeType: "image/jpeg",
        buffer: await readFile(
          new URL("../apps/api/public/fac-2027.jpg", import.meta.url),
        ),
      },
    ]
  : [];
mkdirSync(".local/screenshots", { recursive: true });
try {
  for (const viewport of [
    { width: 1536, height: 1000 },
    { width: 390, height: 844 },
    { width: 320, height: 740 },
    { width: 430, height: 932 },
  ].filter(({ width }) =>
    androidDevice
      ? width === 390
      : !viewportWidths || viewportWidths.includes(width),
  )) {
    const mobile = viewport.width <= 800;
    const screenLabel = mobile
      ? viewport.width === 390
        ? "mobile"
        : `mobile-${viewport.width}`
      : "desktop";
    const screenshotLabel =
      browserEngine === "webkit"
        ? `${screenLabel}-webkit`
        : mobile && mobilePlatform === "android"
          ? `${screenLabel}-android`
          : screenLabel;
    const context = androidDevice
      ? await androidDevice.launchBrowser({
          pkg: "com.android.chrome",
          viewport,
          isMobile: true,
          hasTouch: true,
        })
      : await browser.newContext({
          viewport,
          isMobile: mobile,
          hasTouch: mobile,
          ...(mobile && mobilePlatform === "android"
            ? {
                userAgent: `Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${browser.version()} Mobile Safari/537.36`,
              }
            : {}),
        });
    await context.addInitScript((value) => {
      if (window.top !== window) return;
      localStorage.setItem("sb-auth-auth-token", JSON.stringify(value));
    }, session);
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (value) => {
            window.__fixtureClipboard = value;
          },
          write: async (items) => {
            window.__fixtureClipboard = await (
              await items[0].getType("text/plain")
            ).text();
          },
        },
      });
    });
    const errors = [],
      queries = [],
      changes = [],
      historyRequests = [],
      receiptRequests = [];
    const noticeReadFailures = new Set();
    const receipts = new Map();
    const receiptRequestIds = new Set();
    let specialAccessAllowed = true;
    let receiptCoordinator = false;
    let failDepartmentRename = true;
    const departmentRenames = [];
    let failNextScrollBatch = infiniteScrollOnly;
    let emails = 0,
      detailReads = 0,
      noticeReads = 0,
      noticeRenewals = 0,
      guardianRenewals = 0,
      testingResponseFilters = false;
    const event = {
      id: eventId,
      organizationId: orgId,
      name: "3º Acampamento FAC",
      description: "Evento fictício",
      startsAt: "2028-02-05",
      endsAt: "2028-02-09",
      location: "Comunidade Santa Teresinha",
      city: "Loanda",
      status: "PUBLISHED",
      spiritualityStartsAt: "2026-11-14T17:00:00.000Z",
      type: { name: "FAC" },
      departmentsReady: true,
      imageThumbnailUrl: `${target}/fixture-banner.svg`,
      imageUrl: `${target}/fixture-banner.svg`,
      campaigns: [
        {
          id: campaignId,
          kind: "VOLUNTEER",
          opensAt: "2026-10-01T00:00:00Z",
          closesAt: "2027-02-01T23:59:00Z",
          paused: false,
          allowWaitlist: true,
          _count: { registrations: 4 },
        },
        {
          id: camperCampaignId,
          kind: "CAMPER",
          opensAt: "2026-11-01T00:00:00Z",
          closesAt: "2027-03-01T23:59:00Z",
          paused: false,
          capacity: 20,
          allowWaitlist: true,
          _count: { registrations: 2 },
        },
      ],
      teams: [
        {
          id: teamId,
          eventId,
          name: "SECRETARIA",
          capacity: 5,
          occupied: 1,
          available: 4,
        },
      ],
    };
    const camperTeams = [
      {
        id: camperTeamId,
        campaignId: camperCampaignId,
        kind: "CAMPER",
        eventId,
        name: "EQUIPE AZUL",
        capacity: 10,
        occupied: 0,
        available: 10,
      },
    ];
    const people = [
      "Ágata Silva",
      "Bruno Souza",
      "Carla Oliveira",
      "Daniel Lima",
    ];
    const rows = people.map((name, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 11).padStart(12, "0")}`,
      protocol: `INS-TESTE-${index + 1}`,
      person: { name, phone: "44999999999" },
      status: index === 2 ? "REJECTED" : index === 1 ? "APPROVED" : "RECEIVED",
      origin: index === 1 ? "IMPORT" : "PUBLIC_FORM",
      ...(index === 1
        ? {
            importData: {
              pending: [
                "Adicionar foto do participante.",
                "Aceitar os termos atuais da inscrição.",
              ],
            },
            pendingInformation: [
              "Adicionar foto do participante.",
              "Aceitar os termos atuais da inscrição.",
            ],
          }
        : {}),
      accountId: user.id,
      team: index === 1 ? event.teams[0] : null,
      createdAt: `2026-10-${index + 10}T12:00:00Z`,
      updatedAt: "2026-11-11T12:00:00Z",
      snapshot: {
        name,
        phone: "44999999999",
        email: "candidato@example.test",
        birthDate: "1990-01-01",
        answers: {},
      },
      history: [],
      photo: {
        available: index === 0,
        editable: !scopedFixture,
        version: index === 0 ? "00000000-0000-4000-8000-000000000099" : "none",
      },
      campaign: {
        ...event.campaigns[0],
        event: {
          id: eventId,
          name: event.name,
          startsAt: event.startsAt,
          spiritualityStartsAt: event.spiritualityStartsAt,
        },
      },
      form: { config: { questions: [], terms: "Termos fictícios" } },
    }));
    const corrections = [
      {
        id: "00000000-0000-4000-8000-000000000041",
        registrationId: rows[0].id,
        participantName: people[0],
        protocol: rows[0].protocol,
        actorName: "Secretaria de Teste",
        createdAt: "2026-11-12T15:00:00.000Z",
        fields: ["Nome completo"],
        source: "AUDIT",
        actorKind: "USER",
        actorId: user.id,
        types: ["DATA"],
      },
      {
        id: "00000000-0000-4000-8000-000000000042",
        registrationId: rows[1].id,
        participantName: people[1],
        protocol: rows[1].protocol,
        actorName: "Coordenação de Teste",
        createdAt: "2026-11-11T15:00:00.000Z",
        fields: ["Cidade"],
        source: "AUDIT",
        actorKind: "USER",
        actorId: user.id,
        types: ["DATA"],
      },
    ];
    if (historyOnly) {
      for (const [index, kind, name, createdAt] of [
        [
          2,
          "PAYMENT_RECEIPT_ADDED",
          "comprovante-parcela-1.pdf",
          "2026-11-12T16:15:00.000Z",
        ],
        [
          3,
          "PAYMENT_RECEIPT_REMOVED",
          "comprovante-removido.jpg",
          "2026-11-13T17:30:00.000Z",
        ],
      ]) {
        const added = kind === "PAYMENT_RECEIPT_ADDED";
        const entry = {
          id: `00000000-0000-4000-8000-00000000004${index + 1}`,
          registrationId: rows[index].id,
          participantName: people[index],
          protocol: rows[index].protocol,
          actorName: added ? "Organizadora de Teste" : "Administrador de Teste",
          createdAt,
          kind,
          receiptName: name,
          fields: ["Comprovante de pagamento"],
          source: "AUDIT",
          actorKind: "USER",
          actorId: user.id,
          types: ["RECEIPT"],
        };
        corrections.push(entry);
        rows[index].corrections = [
          {
            id: entry.id,
            source: entry.source,
            actorKind: entry.actorKind,
            actorId: entry.actorId,
            createdAt,
            actor: {
              id: user.id,
              name: entry.actorName,
              email: "gestor@example.test",
            },
            kind,
            receiptName: name,
            reason: added ? "Comprovante adicionado." : "Comprovante removido.",
            changes: [
              {
                field: "paymentReceipt",
                label: "Comprovante de pagamento",
                before: added ? null : name,
                after: added ? name : null,
              },
            ],
          },
        ];
      }
      const activityFixtures = [
        {
          source: "AUDIT",
          kind: "ASSIGNMENT_CHANGED",
          types: ["ASSIGNMENT"],
          actorKind: "USER",
          actorId: user.id,
          actorName: "Organizadora de Teste",
          changes: [
            {
              field: "team",
              label: "Departamento",
              before: "ANJOS",
              after: "SECRETARIA",
            },
          ],
        },
        {
          source: "STATUS",
          kind: "DECISION_CHANGED",
          types: ["DECISION"],
          actorKind: "SYSTEM",
          actorId: "3e303ff1-5e1a-557a-8420-5ec1e858278e",
          actorName: "Sistema FAC",
          origin: "AUTOMATIC",
          cause: "PRESENCE_RESPONSE",
          changes: [
            {
              field: "status",
              label: "Decisão",
              before: "Aceita",
              after: "Confirmada",
            },
          ],
        },
        {
          source: "PRESENCE",
          kind: "PRESENCE_RESPONDED",
          types: ["PRESENCE"],
          actorKind: "PARTICIPANT_LINK",
          actorId: null,
          actorName: "Resposta pelo link pessoal",
          changes: [
            {
              field: "presence",
              label: "Participação no evento",
              before: "Não irei",
              after: "Vou participar",
            },
          ],
        },
        {
          source: "SPIRITUALITY",
          kind: "SPIRITUALITY_RESPONDED",
          types: ["SPIRITUALITY"],
          actorKind: "PARTICIPANT_LINK",
          actorId: null,
          actorName: "Resposta pelo link pessoal",
          spiritualityAt: "2026-11-14T17:00:00.000Z",
          changes: [
            {
              field: "spirituality",
              label: "Espiritualidade",
              before: null,
              after: "Sim",
            },
          ],
        },
      ];
      for (const [index, fixture] of activityFixtures.entries()) {
        const entry = {
          ...fixture,
          id: `00000000-0000-4000-8000-00000000005${index}`,
          registrationId: rows[0].id,
          participantName: people[0],
          protocol: rows[0].protocol,
          createdAt: `2026-11-${14 + index}T15:00:00.000Z`,
          fields: fixture.changes.map(({ label }) => label),
        };
        corrections.push(entry);
        rows[0].corrections ??= [];
        rows[0].corrections.push({
          ...entry,
          reason: "Registro fictício do histórico.",
          actor: { id: fixture.actorId, name: fixture.actorName, email: null },
        });
      }
    }
    const previousName = "Ágata da Silva (valor anterior)";
    Object.assign(rows[0].snapshot, {
      phone: "44988776655",
      email: "privado@example.test",
      cpf: "123.456.789-09",
      address: "Rua de Testes, 123",
      emergencyName: "Contato de Emergência Fictício",
      emergencyPhone: "44985554433",
      emergencyRelationship: "Mãe",
      answers: { "test-experience": "Resposta reservada da ficha." },
    });
    rows[0].form.config.questions = [
      {
        id: "test-experience",
        label: "Experiência informada",
        type: "text",
        required: false,
      },
    ];
    rows[0].history = [
      {
        id: "history-fixture",
        toStatus: "REVIEW",
        createdAt: "2026-11-10T12:00:00Z",
        reason: "Análise preliminar fictícia.",
      },
    ];
    rows[1].accountId = null;
    Object.assign(rows[1].snapshot, {
      birthDate: "2012-01-01",
      guardianName: "Responsável Fictício",
      guardianPhone: "44982221100",
      guardianRelationship: "Mãe",
    });
    rows[1].importData.source = {
      fileName: "Inscrições anteriores de teste.csv",
    };
    rows[1].importData.original = {
      headers: ["Nome", "Observação original"],
      cells: [rows[1].person.name, "Resposta original reservada."],
    };
    const camperRows = ["Campista Ana", "Campista Bia"].map((name, index) => ({
      ...structuredClone(rows[3]),
      id: `00000000-0000-4000-8000-${String(index + 21).padStart(12, "0")}`,
      protocol: `INS-CAMPISTA-${index + 1}`,
      person: { name, phone: "44999999999" },
      snapshot: { ...rows[3].snapshot, name },
      campaign: { ...event.campaigns[1], event: rows[3].campaign.event },
      team: null,
    }));
    const notices = new Map();
    const guardian = {
      id: "guardian-fixture",
      signedAt: null,
      expiresAt: "2028-01-10T12:00:00Z",
      emailStatus: "PENDENTE",
      expired: false,
      active: true,
      link: `${target}/autorizacao/guardian-fixture#token=fixture`,
      whatsappLink: "https://wa.me/5544982221100?text=Autorizacao-ficticia",
      email: "responsavel@example.test",
      signedData: null,
      signature: null,
      termsText: "Termo fictício reservado.",
      receiptHash: null,
    };
    function makeNotice(row) {
      const shortLink = `${target}/r#fixture-${row.id}`;
      const message = `Olá, ${row.person.name}! ${row.campaign.kind === "CAMPER" ? "Equipe" : "Departamento"}: ${row.team?.name ?? "A definir pela paróquia"}. Confirme pelo link: ${shortLink}`;
      return {
        id: `notice-${row.id}`,
        kind: "ACEITE",
        emailStatus: "PENDENTE",
        emailSentAt: null,
        whatsappSentAt: null,
        confirmedAt: null,
        declinedAt: null,
        spirituality: {
          startsAt: event.spiritualityStartsAt,
          answer: row.spiritualityResponse ?? null,
          respondedAt: row.spiritualityRespondedAt ?? null,
          canRespond: true,
        },
        expiresAt: "2028-01-10T12:00:00Z",
        active: true,
        expired: false,
        email: row.snapshot.email,
        message,
        link: `${target}/resposta/fixture#token=fixture`,
        shortLink,
        whatsappLink: `https://wa.me/5544999999999?text=${encodeURIComponent(message)}`,
      };
    }
    notices.set(rows[1].id, makeNotice(rows[1]));
    const filteringRows = Array.from({ length: 25 }, (_, index) => {
      const row = structuredClone(rows[3]);
      row.id = `00000000-0000-4000-8000-${String(index + 301).padStart(12, "0")}`;
      row.protocol = `INS-FILTROS-${index + 1}`;
      row.person.name =
        [
          "Pessoa fictícia Ana Exemplo",
          "Pessoa fictícia Beatriz Exemplo",
          "Pessoa fictícia Caio Exemplo",
          "Pessoa fictícia Diana Exemplo",
        ][index] ?? `Pessoa fictícia ${String(index + 1).padStart(2, "0")}`;
      row.snapshot.name = row.person.name;
      row.status = index === 2 ? "REVIEW" : "APPROVED";
      row.team = [0, 2].includes(index) ? event.teams[0] : null;
      row.spiritualityResponse =
        index === 2 ? null : index === 1 ? false : true;
      row.spiritualityAt =
        row.spiritualityResponse === null ? null : event.spiritualityStartsAt;
      row.spiritualityRespondedAt =
        row.spiritualityResponse === null ? null : "2026-11-12T12:00:00.000Z";
      if (index !== 2) {
        const notice = makeNotice(row);
        if (index === 1) notice.declinedAt = "2026-11-12T12:00:00.000Z";
        else if (index !== 3) notice.confirmedAt = "2026-11-12T12:00:00.000Z";
        notices.set(row.id, notice);
      }
      return row;
    });
    const scrollRows = infiniteScrollOnly
      ? Array.from({ length: 105 }, (_, index) => {
          const row = structuredClone(rows[0]);
          const position = String(index + 1).padStart(3, "0");
          row.id = `00000000-0000-4000-8000-${String(index + 601).padStart(12, "0")}`;
          row.protocol = `INS-ROLAGEM-${position}`;
          row.person.name = `Pessoa de rolagem ${position}`;
          row.snapshot.name = row.person.name;
          return row;
        })
      : [];
    function summary(row) {
      const notice = notices.get(row.id);
      if (!notice) return { ready: true, notice: null };
      const { link, shortLink, whatsappLink, message, email, ...safe } = notice;
      return { ready: true, notice: safe };
    }
    const json = (route, value, status = 200, headers = {}) =>
      route.fulfill({
        status,
        headers,
        contentType: "application/json",
        body: JSON.stringify(value),
      });
    const receiptUploadServer = testReceiptFiles
      ? createServer(async (request, response) => {
          response.setHeader("Content-Type", "application/json");
          response.setHeader(
            "Access-Control-Allow-Origin",
            new URL(target).origin,
          );
          if (request.method === "OPTIONS") {
            response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
            response.setHeader(
              "Access-Control-Allow-Headers",
              "Authorization, Content-Type",
            );
            response.statusCode = 204;
            response.end();
            return;
          }
          try {
            assert.equal(request.method, "POST");
            assert.equal(request.headers.authorization, `Bearer ${jwt}`);
            const contentType = request.headers["content-type"];
            assert.match(contentType, /^multipart\/form-data; boundary=/i);
            const chunks = [];
            for await (const chunk of request) chunks.push(chunk);
            const form = await new Response(Buffer.concat(chunks), {
              headers: { "Content-Type": contentType },
            }).formData();
            const file = form.get("file");
            const requestId = form.get("requestId");
            assert.equal(typeof requestId, "string");
            assert(!receiptRequestIds.has(requestId));
            receiptRequestIds.add(requestId);
            assert(file instanceof File);
            const expected = receiptFiles.find(
              ({ name }) => name === file.name,
            );
            assert(expected);
            assert.equal(file.type, expected.mimeType);
            const bytes = Buffer.from(await file.arrayBuffer());
            assert.deepEqual(bytes, expected.buffer);
            const id = `00000000-0000-4000-8000-${String(61 + receiptRequestIds.size).padStart(12, "0")}`;
            const metadata = {
              id,
              name: file.name,
              description: form.get("description")?.trim() || null,
              contentType: file.type,
              size: file.size,
              createdAt: "2026-11-12T15:00:00.000Z",
              authorName: "Secretaria de Teste",
            };
            receipts.set(id, { metadata, bytes });
            response.statusCode = 201;
            response.end(JSON.stringify(metadata));
          } catch (error) {
            errors.push(error.message);
            response.statusCode = 500;
            response.end("{}");
          }
        })
      : null;
    if (receiptUploadServer) {
      receiptUploadServer.listen(0, "127.0.0.1");
      await once(receiptUploadServer, "listening");
    }
    await context.route("**/*", async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      // O visor de PDF do Chrome usa recursos internos, sem conexão externa.
      if (
        receiptsOnly &&
        ((url.protocol === "chrome:" && url.hostname === "resources") ||
          (url.protocol === "chrome-extension:" &&
            url.hostname === "mhjfbmdgcfjbbpaeojofohoefgiehjai"))
      )
        return route.continue();
      if (url.hostname === authHost) {
        const headers = {
          "access-control-allow-origin": "*",
          "access-control-allow-headers":
            "authorization,apikey,content-type,x-client-info,x-supabase-api-version",
          "access-control-allow-methods": "GET,POST,OPTIONS",
        };
        if (request.method() === "OPTIONS")
          return route.fulfill({ status: 204, headers });
        if (url.pathname.endsWith("/user"))
          return json(route, user, 200, headers);
      }
      if (new URL(route.request().url()).pathname === "/api/v1/platform-info")
        return route.fulfill({ json: { name: "FAC" } });
      if (url.pathname === "/api/v1/config")
        return json(route, {
          supabaseUrl: `https://${authHost}`,
          supabaseAnonKey: "sb_publishable_test",
          eventsEnabled: true,
          eventManagementEnabled: true,
          ...(scopedFixture ? { scopedAccessEnabled: true } : {}),
        });
      if (url.pathname === "/api/v1/me/access") {
        const receiptOrganizer =
          receiptsOnly && specialAccessAllowed && !receiptCoordinator;
        return json(route, {
          account: {
            id: user.id,
            email: user.email,
            profile: {},
            platformAdmin: false,
          },
          organizations: !scopedFixture || receiptOrganizer ? [membership] : [],
          ...(scopedFixture
            ? {
                scopedAccessEnabled: true,
                scopeOrganizations: [
                  {
                    organizationId: orgId,
                    organization,
                    membership: receiptOrganizer ? membership : null,
                    authorization: {
                      roleLabel: receiptOrganizer
                        ? "Organizador"
                        : receiptCoordinator
                          ? "Coordenação de departamento"
                          : "Coordenação geral",
                      scopedRole: receiptOrganizer
                        ? null
                        : receiptCoordinator
                          ? "DEPARTMENT_COORDINATOR"
                          : "EVENT_COORDINATOR",
                      permissions: receiptOrganizer
                        ? [
                            "registration.paymentReceipts.read",
                            "registration.paymentReceipts.upload",
                            "registration.paymentReceipts.manage",
                          ]
                        : [],
                      eventPermissions: {
                        [eventId]: [
                          "event.read",
                          "registration.read",
                          ...(historyOnly && specialAccessAllowed
                            ? ["registration.correctionHistory.read"]
                            : []),
                          ...(receiptCoordinator && specialAccessAllowed
                            ? [
                                "registration.paymentReceipts.read",
                                "registration.paymentReceipts.upload",
                              ]
                            : []),
                        ],
                      },
                      visibleEventIds: [eventId],
                      departmentIds: receiptCoordinator ? [teamId] : [],
                      camperTeamIds: [],
                      canManageAccess: false,
                    },
                  },
                ],
              }
            : {}),
        });
      }
      const base = `/api/v1/organizations/${orgId}`;
      const historyBase = `${base}/events/${eventId}/registration-corrections`;
      if (
        historyOnly &&
        (url.pathname === historyBase ||
          url.pathname.startsWith(`${historyBase}/`))
      ) {
        const params = url.searchParams;
        assert.equal(request.method(), "GET");
        assert.equal(params.get("campaignId"), campaignId);
        const id = url.pathname.slice(historyBase.length + 1);
        historyRequests.push({ id, params });
        if (!specialAccessAllowed) return json(route, {}, 403);
        if (id === "actors")
          return json(route, {
            items: [
              {
                actorKind: "USER",
                actorId: user.id,
                name: "Organizadora de Teste",
              },
              {
                actorKind: "SYSTEM",
                actorId: "3e303ff1-5e1a-557a-8420-5ec1e858278e",
                name: "Sistema FAC",
              },
              {
                actorKind: "PARTICIPANT_LINK",
                actorId: null,
                name: "Resposta pelo link pessoal",
              },
            ],
          });
        if (id) {
          const entry = corrections.find(
            (item) =>
              item.id === id &&
              item.source === (params.get("source") ?? "AUDIT"),
          );
          assert(entry, "Registro do histórico deve existir");
          if (entry.kind)
            return json(route, {
              id,
              source: entry.source,
              actorKind: entry.actorKind,
              actorId: entry.actorId,
              kind: entry.kind,
              receiptName: entry.receiptName,
              origin: entry.origin,
              cause: entry.cause,
              spiritualityAt: entry.spiritualityAt,
              changes: rows
                .find((row) => row.id === entry.registrationId)
                .corrections.find(
                  (record) =>
                    record.id === id && record.source === entry.source,
                ).changes,
            });
          return json(route, {
            id,
            changes: [
              {
                field: "name",
                label: "Nome completo",
                before: previousName,
                after: people[0],
              },
            ],
          });
        }
        const q = params.get("q")?.toLowerCase();
        const from = params.get("from");
        const to = params.get("to");
        const registrationId = params.get("registrationId");
        const type = params.get("type");
        const actorKind = params.get("actorKind");
        const actorId = params.get("actorId");
        const items = corrections.filter((entry) => {
          const date = entry.createdAt.slice(0, 10);
          return (
            (!q ||
              `${entry.participantName} ${entry.protocol}`
                .toLowerCase()
                .includes(q)) &&
            (!from || date >= from) &&
            (!to || date <= to) &&
            (!type || entry.types.includes(type)) &&
            (!actorKind || entry.actorKind === actorKind) &&
            (!actorId || entry.actorId === actorId) &&
            (!registrationId || entry.registrationId === registrationId)
          );
        });
        const nextPage = params.get("cursor") === "fixture-next";
        return json(route, {
          items: nextPage ? items.slice(1) : items.slice(0, 1),
          nextCursor: !nextPage && items.length > 1 ? "fixture-next" : null,
        });
      }
      const receiptsBase = `${base}/registrations/${rows[0].id}/payment-receipts`;
      if (
        receiptsOnly &&
        (url.pathname === receiptsBase ||
          url.pathname.startsWith(`${receiptsBase}/`))
      ) {
        const suffix = url.pathname.slice(receiptsBase.length);
        const method = request.method();
        receiptRequests.push(`${method} ${suffix || "/"}`);
        assert.equal(request.headers().authorization, `Bearer ${jwt}`);
        if (!specialAccessAllowed) return json(route, {}, 403);
        if (method === "GET" && !suffix)
          return json(route, {
            items: [...receipts.values()].map(({ metadata }) => metadata),
          });
        // A leitura do POST pelo interceptador do WebKit omite os bytes dos arquivos.
        if (method === "POST" && !suffix)
          return route.continue({
            url: `http://127.0.0.1:${receiptUploadServer.address().port}${receiptsBase}`,
          });
        const [, id, downloadSuffix] = suffix.split("/");
        const receipt = receipts.get(id);
        if (
          receipt &&
          method === "GET" &&
          ["download", "preview"].includes(downloadSuffix)
        )
          return route.fulfill({
            status: 200,
            body: receipt.bytes,
            contentType: receipt.metadata.contentType,
            headers: {
              "Content-Disposition": `${downloadSuffix === "preview" ? "inline" : "attachment"}; filename="${receipt.metadata.name}"`,
              "Cache-Control": "no-store",
              "Content-Security-Policy": "sandbox",
              "X-Content-Type-Options": "nosniff",
            },
          });
        if (receipt && method === "DELETE" && !downloadSuffix) {
          receipts.delete(id);
          return json(route, { removed: true, cleanupPending: false });
        }
        errors.push(`Comprovante inesperado: ${method} ${suffix}`);
        return json(route, {}, 404);
      }
      if (
        !receiptsOnly &&
        request.method() === "GET" &&
        url.pathname.startsWith(`${base}/registrations/`) &&
        url.pathname.endsWith("/payment-receipts")
      )
        return json(route, { items: [] });
      if (url.pathname === `${base}/events`)
        return json(route, [
          event,
          ...(scopedFixture
            ? []
            : [
                {
                  ...event,
                  id: otherEventId,
                  name: "Retiro de formação",
                  teams: [],
                  campaigns: [],
                },
              ]),
        ]);
      if (
        url.pathname === `${base}/campaigns/${campaignId}/teams` &&
        request.method() === "GET"
      )
        return json(
          route,
          event.teams.map((team) => ({
            ...team,
            campaignId,
            kind: "VOLUNTEER",
          })),
        );
      if (
        url.pathname === `${base}/campaigns/${camperCampaignId}/teams` &&
        request.method() === "GET"
      )
        return json(route, camperTeams);
      if (
        url.pathname === `${base}/events/${eventId}/teams/${teamId}` &&
        request.method() === "PATCH"
      ) {
        const body = request.postDataJSON();
        departmentRenames.push(body);
        assert.deepEqual(Object.keys(body).sort(), ["expectedName", "name"]);
        assert.equal(body.expectedName, event.teams[0].name);
        if (failDepartmentRename) {
          failDepartmentRename = false;
          return json(
            route,
            {
              error: {
                message: "Conflito fictício ao editar o nome. Tente novamente.",
              },
            },
            409,
          );
        }
        event.teams[0].name = body.name
          .normalize("NFC")
          .trim()
          .replace(/\s+/g, " ")
          .toLocaleUpperCase("pt-BR");
        return json(route, event.teams[0]);
      }
      if (url.pathname === `${base}/registrations`) {
        const requestedCampaign = url.searchParams.get("campaignId");
        assert(
          [campaignId, camperCampaignId].includes(requestedCampaign),
          "A listagem deve fixar a campanha.",
        );
        queries.push(url.searchParams.toString());
        const requestedPage = Number(url.searchParams.get("page") ?? 1);
        const pageSize = Number(url.searchParams.get("pageSize"));
        assert.equal(pageSize, 50);
        if (failNextScrollBatch && requestedPage === 2) {
          failNextScrollBatch = false;
          return json(
            route,
            { error: { message: "Falha fictícia no segundo lote." } },
            503,
          );
        }
        const q = (url.searchParams.get("q") ?? "")
          .normalize("NFD")
          .replace(/\p{Diacritic}/gu, "")
          .toLowerCase();
        let result = (
          requestedCampaign === camperCampaignId
            ? camperRows
            : infiniteScrollOnly
              ? scrollRows
              : testingResponseFilters
                ? filteringRows
                : rows
        ).filter(
          (row) =>
            (url.searchParams.get("includeClosed") !== "false" ||
              !["REJECTED", "CANCELLED"].includes(row.status)) &&
            row.person.name
              .normalize("NFD")
              .replace(/\p{Diacritic}/gu, "")
              .toLowerCase()
              .includes(q),
        );
        if (url.searchParams.get("status"))
          result = result.filter(
            (row) => row.status === url.searchParams.get("status"),
          );
        if (url.searchParams.get("teamId"))
          result = result.filter((row) =>
            url.searchParams.get("teamId") === "NONE"
              ? !row.team
              : row.team?.id === url.searchParams.get("teamId"),
          );
        if (url.searchParams.get("presence"))
          result = result.filter((row) => {
            const notice = notices.get(row.id);
            const response =
              notice?.active && notice.kind === "ACEITE"
                ? notice.declinedAt
                  ? "NAO_IREI"
                  : notice.confirmedAt
                    ? "VOU"
                    : "SEM_RESPOSTA"
                : "SEM_RESPOSTA";
            return response === url.searchParams.get("presence");
          });
        if (url.searchParams.get("spirituality"))
          result = result.filter((row) => {
            const configured =
              row.campaign.kind === "VOLUNTEER" &&
              row.campaign.event.spiritualityStartsAt;
            const answered =
              row.spiritualityAt === configured &&
              row.spiritualityResponse != null;
            const response = answered
              ? row.spiritualityResponse
                ? "SIM"
                : "NAO"
              : "SEM_RESPOSTA";
            return (
              configured && response === url.searchParams.get("spirituality")
            );
          });
        const sort = url.searchParams.get("sort");
        result.sort((a, b) =>
          sort === "RECEIVED_ASC"
            ? a.createdAt.localeCompare(b.createdAt)
            : sort === "NAME_DESC"
              ? b.person.name.localeCompare(a.person.name, "pt-BR")
              : sort === "ACCEPTED_FIRST"
                ? Number(["APPROVED", "CONFIRMED"].includes(b.status)) -
                    Number(["APPROVED", "CONFIRMED"].includes(a.status)) ||
                  a.person.name.localeCompare(b.person.name, "pt-BR")
                : a.person.name.localeCompare(b.person.name, "pt-BR"),
        );
        return json(route, {
          items: result
            .slice((requestedPage - 1) * pageSize, requestedPage * pageSize)
            .map((row) => ({ ...row, decisionSummary: summary(row) })),
          total: result.length,
          page: requestedPage,
          pageSize,
        });
      }
      const match = url.pathname.match(
        new RegExp(`^${base}/registrations/([^/]+)(.*)$`),
      );
      if (match) {
        const row = [
            ...rows,
            ...camperRows,
            ...filteringRows,
            ...scrollRows,
          ].find((item) => item.id === match[1]),
          suffix = match[2];
        if (!row) return json(route, {}, 404);
        if (suffix === "/photo") {
          if (request.method() === "POST") {
            assert.equal(row.photo.editable, true);
            assert.equal(url.searchParams.get("version"), row.photo.version);
            assert(
              request
                .headers()
                ["content-type"].startsWith("multipart/form-data"),
            );
            const id = "00000000-0000-4000-8000-000000000098";
            row.photo = { available: true, editable: true, version: id };
            row.snapshot.photoAssetId = id;
            return json(
              route,
              { id, url: `${target}/fixture-participant.svg` },
              201,
            );
          }
          return json(route, { url: `${target}/fixture-participant.svg` });
        }
        if (!suffix) {
          detailReads++;
          return json(route, { ...row, decisionSummary: summary(row) });
        }
        if (suffix === "/guardian")
          return json(route, {
            ready: true,
            needsAuthorization: row.id === rows[1].id,
            authorization: row.id === rows[1].id ? guardian : null,
          });
        if (suffix === "/guardian/renew") {
          guardianRenewals++;
          guardian.link = `${target}/autorizacao/guardian-fixture#token=renewed-${guardianRenewals}`;
          return json(route, {
            ready: true,
            needsAuthorization: true,
            authorization: guardian,
          });
        }
        if (suffix === "/team" && request.method() === "PUT") {
          const { teamId: value } = request.postDataJSON();
          const availableTeams =
            row.campaign.kind === "CAMPER" ? camperTeams : event.teams;
          assert(
            !value || availableTeams.some((team) => team.id === value),
            "Equipe deve pertencer à campanha.",
          );
          row.team = value ? availableTeams.find((t) => t.id === value) : null;
          if (notices.has(row.id))
            notices.set(row.id, { ...notices.get(row.id), ...makeNotice(row) });
          changes.push("team");
          return json(route, row);
        }
        if (suffix === "/status" && request.method() === "PATCH") {
          const body = request.postDataJSON();
          assert(body.reason?.length >= 3);
          row.status = body.status;
          changes.push(body.status);
          if (body.status === "APPROVED") notices.set(row.id, makeNotice(row));
          else if (
            [
              "RECEIVED",
              "REVIEW",
              "WAITLIST",
              "REJECTED",
              "CANCELLED",
            ].includes(body.status) &&
            notices.has(row.id)
          )
            notices.get(row.id).active = false;
          if (["REJECTED", "CANCELLED"].includes(body.status)) row.team = null;
          return json(route, row);
        }
        if (suffix === "/decision-notice") {
          noticeReads++;
          if (noticeReadFailures.delete(row.id))
            return json(
              route,
              {
                error: {
                  code: "SERVICE_UNAVAILABLE",
                  message:
                    "Falha fictícia ao preparar o convite. Tente novamente.",
                },
              },
              503,
            );
          return json(route, {
            ready: true,
            notice: notices.get(row.id) ?? null,
          });
        }
        if (suffix.startsWith("/decision-notice/")) {
          const notice = notices.get(row.id);
          assert(notice);
          if (suffix.endsWith("/whatsapp-sent"))
            notice.whatsappSentAt = new Date().toISOString();
          else if (suffix.endsWith("/email")) {
            notice.emailStatus = "ENVIADA";
            notice.emailSentAt = new Date().toISOString();
            emails++;
          } else if (suffix.endsWith("/renew")) {
            noticeRenewals++;
            notice.expired = false;
            notice.expiresAt = "2028-01-11T12:00:00Z";
            notice.shortLink = `${target}/r#renewed-fixture-${noticeRenewals}`;
          }
          return json(route, { ready: true, notice });
        }
      }
      if (url.pathname === "/fixture-banner.svg")
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="300"><rect width="800" height="300" fill="#10285d"/><text x="40" y="180" fill="#f4c158" font-size="70">FAC 2028</text></svg>',
        });
      if (url.pathname === "/fixture-participant.svg")
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#e3def7"/><circle cx="50" cy="35" r="21" fill="#7564bb"/><path d="M10 100V85a40 30 0 0 1 80 0v15" fill="#7564bb"/></svg>',
        });
      if (url.hostname === "wa.me")
        return route.fulfill({
          contentType: "text/html",
          body: "<p>Conversa fictícia do WhatsApp</p>",
        });
      if (url.pathname.startsWith("/api/v1/")) {
        errors.push(`API inesperada: ${url.pathname}`);
        return json(route, {}, 400);
      }
      if (url.hostname === "fonts.googleapis.com")
        return route.fulfill({ contentType: "text/css", body: "" });
      if (url.origin === new URL(target).origin) return route.continue();
      errors.push(`Destino externo: ${url.hostname}`);
      return route.abort();
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(15000);
    try {
      if (infiniteScrollOnly) {
        const registrationsUrl = `${target}/organizacao/${orgId}/inscricoes?evento=${eventId}&campaign=${campaignId}&q=rolagem&page=2`;
        const names = page.locator("tbody .review-person strong");
        const sentinel = page.getByTestId("load-more-sentinel");
        const search = page.getByRole("searchbox");
        const pages = (requests = queries) =>
          requests.map((request) => new URLSearchParams(request).get("page"));
        await page.goto(registrationsUrl);
        await expect(names).toHaveCount(50);
        await expect(names.first()).toHaveText(scrollRows[0].person.name);
        await expect(page).toHaveURL((url) => !url.searchParams.has("page"));
        assert.deepEqual([...new Set(pages())], ["1"]);
        await expect(
          page.getByRole("button", { name: "Anterior" }),
        ).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Próxima" })).toHaveCount(
          0,
        );
        await expect(
          page.getByText("105 inscrições encontradas", { exact: true }),
        ).toBeVisible();

        await sentinel.scrollIntoViewIfNeeded();
        const retry = page.getByRole("button", { name: "Tentar novamente" });
        await expect(retry).toBeVisible();
        await expect(names).toHaveCount(50);
        await retry.click();
        await expect(names).toHaveCount(100);
        await expect(names.first()).toHaveText(scrollRows[0].person.name);
        await expect(names.last()).toHaveText(scrollRows[99].person.name);
        if (!mobile) {
          const modes = page.getByRole("group", { name: "Modo de exibição" });
          await modes.getByRole("button", { name: "Cards" }).click();
          await expect(
            page
              .getByRole("list", { name: "Inscrições em cards" })
              .getByRole("listitem"),
          ).toHaveCount(100);
        }
        await sentinel.scrollIntoViewIfNeeded();
        await expect(names).toHaveCount(105);
        await expect(names).toHaveText(
          scrollRows.map((row) => row.person.name),
        );
        await expect(
          page.getByRole("button", { name: "Carregar mais inscrições" }),
        ).toHaveCount(0);
        assert.equal(pages().filter((number) => number === "2").length, 2);
        assert.equal(pages().filter((number) => number === "3").length, 1);

        const lastName = scrollRows.at(-1).person.name;
        await page
          .getByRole("button", { name: `Abrir ficha de ${lastName}` })
          .click();
        const ficha = page.getByRole("dialog", {
          name: "Ficha do participante",
        });
        await expect(
          ficha.getByRole("heading", { name: lastName }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(ficha).toHaveCount(0);
        await expect(names).toHaveCount(105);
        assert.equal(new URL(page.url()).searchParams.get("q"), "rolagem");

        const beforeRefresh = queries.length;
        scrollRows.at(-1).team = event.teams[0];
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await expect
          .poll(() => [...new Set(pages(queries.slice(beforeRefresh)))].sort())
          .toEqual(["1", "2", "3"]);
        await expect(names).toHaveCount(105);
        await expect(
          page.getByRole("combobox", { name: `Departamento de ${lastName}` }),
        ).toHaveValue(teamId);
        await search.scrollIntoViewIfNeeded();
        await search.fill("rolagem 105");
        await expect(search).toHaveValue("rolagem 105");
        await expect(page).toHaveURL(
          (url) => url.searchParams.get("q") === "rolagem 105",
        );
        await expect(names).toHaveText([lastName]);
        assert.deepEqual(errors, []);
        console.log(`Rolagem em lotes de 50 validada em ${screenshotLabel}.`);
        continue;
      }
      if (historyOnly) {
        const registrationsUrl = `${target}/organizacao/${orgId}/inscricoes?evento=${eventId}&campaign=${campaignId}`;
        const historyTab = page.getByRole("tab", {
          name: "Histórico de edições",
        });
        const historyPanel = page.getByRole("tabpanel", {
          name: "Histórico de edições",
        });
        const name = page.getByLabel("Nome ou protocolo", { exact: true });

        await page.goto(registrationsUrl);
        await expect(historyTab).toBeVisible();
        assert.equal(
          historyRequests.length,
          0,
          "O histórico deve carregar sob demanda.",
        );
        const tablist = page.getByRole("tablist");
        await tablist
          .getByRole("tab", { name: "Inscrições", exact: true })
          .focus();
        await page.keyboard.press("End");
        await expect(historyTab).toBeFocused();
        await expect(historyTab).toHaveAttribute("aria-selected", "true");
        await expect(historyPanel).toBeVisible();
        await expect(page).toHaveURL(
          (url) => url.searchParams.get("aba") === "historico",
        );
        await expect(
          historyPanel.getByText(people[0], { exact: true }),
        ).toBeVisible();
        await expect(
          historyPanel.getByText("Secretaria de Teste"),
        ).toBeVisible();
        await expect(page.getByText(previousName)).toHaveCount(0);
        await historyPanel
          .getByRole("button", { name: "Carregar mais" })
          .click();
        await expect(
          historyPanel.getByText(people[1], { exact: true }),
        ).toBeVisible();
        assert(
          historyRequests.some(
            ({ params }) => params.get("cursor") === "fixture-next",
          ),
        );

        const addedReceipt = historyPanel
          .getByRole("listitem")
          .filter({ hasText: "comprovante-parcela-1.pdf" });
        const removedReceipt = historyPanel
          .getByRole("listitem")
          .filter({ hasText: "comprovante-removido.jpg" });
        await expect(
          addedReceipt.getByText("Adicionado por", { exact: true }),
        ).toBeVisible();
        await expect(
          addedReceipt.getByText("Organizadora de Teste", { exact: true }),
        ).toBeVisible();
        await expect(addedReceipt.locator("time")).toHaveText(
          /12\/11\/2026.*13:15/,
        );
        await expect(
          removedReceipt.getByText("Removido por", { exact: true }),
        ).toBeVisible();
        await expect(
          removedReceipt.getByText("Administrador de Teste", { exact: true }),
        ).toBeVisible();
        await expect(removedReceipt.locator("time")).toHaveText(
          /13\/11\/2026.*14:30/,
        );
        const assignmentCard = historyPanel
          .getByRole("listitem")
          .filter({ hasText: "Departamento / equipe alterado" });
        // Locate mixed-source cards by their category, never by a shared UUID alone.
        const presenceCard = historyPanel
          .getByRole("listitem")
          .filter({ hasText: "Resposta de participação" });
        const spiritualityCard = historyPanel
          .getByRole("listitem")
          .filter({ hasText: "Resposta da espiritualidade" });
        await expect(assignmentCard).toBeVisible();
        await assignmentCard
          .getByRole("button", {
            name: `Ver alterações de ${people[0]}`,
          })
          .click();
        await expect(
          assignmentCard.getByText("ANJOS", { exact: true }),
        ).toBeVisible();
        await expect(
          assignmentCard.getByText("SECRETARIA", { exact: true }),
        ).toBeVisible();
        await expect(
          presenceCard.getByText("Participante pelo link", { exact: true }),
        ).toBeVisible();
        await expect(spiritualityCard).toBeVisible();
        assert(
          historyRequests.some(
            ({ id, params }) =>
              id === "00000000-0000-4000-8000-000000000050" &&
              params.get("source") === "AUDIT",
          ),
        );
        for (const [card, participant, label] of [
          [addedReceipt, people[2], "Comprovante adicionado"],
          [removedReceipt, people[3], "Comprovante removido"],
        ]) {
          await expect(
            card.getByText(label, { exact: true }).first(),
          ).toBeVisible();
          await card
            .getByRole("button", { name: `Ver alterações de ${participant}` })
            .click();
          await expect(card.getByText("Antes", { exact: true })).toHaveCount(0);
          await expect(card.getByText("Depois", { exact: true })).toHaveCount(
            0,
          );
        }
        await addedReceipt
          .getByRole("button", { name: `Abrir ficha de ${people[2]}` })
          .click();
        const receiptSheet = page.getByRole("dialog", {
          name: "Ficha do participante",
        });
        await expect(
          receiptSheet.getByRole("heading", { name: people[2] }),
        ).toBeVisible();
        const receiptHistory = receiptSheet.getByRole("button", {
          name: "Histórico e vínculo",
        });
        if ((await receiptHistory.getAttribute("aria-expanded")) !== "true")
          await receiptHistory.click();
        await expect(
          receiptSheet
            .getByText("Comprovante adicionado", { exact: true })
            .first(),
        ).toBeVisible();
        await expect(
          receiptSheet
            .getByText("comprovante-parcela-1.pdf", { exact: true })
            .first(),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(receiptSheet).toHaveCount(0);
        await page.screenshot({
          path: `.local/screenshots/review-receipt-history-${screenshotLabel}.png`,
          fullPage: !mobile,
        });

        if (browserEngine === "webkit") await name.tap();
        await name.fill(rows[0].protocol);
        await expect(name).toHaveValue(rows[0].protocol);
        if (browserEngine === "webkit")
          await page.getByLabel("De", { exact: true }).tap();
        await page.getByLabel("De", { exact: true }).fill("2026-11-12");
        await expect(page.getByLabel("De", { exact: true })).toHaveValue(
          "2026-11-12",
        );
        if (browserEngine === "webkit")
          await page.getByLabel("Até", { exact: true }).tap();
        await page.getByLabel("Até", { exact: true }).fill("2026-11-13");
        await expect(page.getByLabel("Até", { exact: true })).toHaveValue(
          "2026-11-13",
        );
        await page.getByLabel("Até", { exact: true }).press("Tab");
        await historyPanel
          .getByRole("button", { name: "Filtrar", exact: true })
          .click();
        await expect(
          historyPanel.getByText(people[1], { exact: true }),
        ).toHaveCount(0);
        await expect
          .poll(() =>
            historyRequests.some(
              ({ id, params }) =>
                !id &&
                params.get("q") === rows[0].protocol &&
                params.get("from") === "2026-11-12" &&
                params.get("to") === "2026-11-13",
            ),
          )
          .toBe(true);
        await expect(page).toHaveURL(
          (url) =>
            url.searchParams.get("historicoBusca") === rows[0].protocol &&
            url.searchParams.get("historicoDe") === "2026-11-12" &&
            url.searchParams.get("historicoAte") === "2026-11-13",
        );
        await historyPanel
          .getByRole("button", { name: `Ver alterações de ${people[0]}` })
          .click();
        await expect(page.getByText(previousName)).toBeVisible();
        assert(historyRequests.some(({ id }) => id === corrections[0].id));

        const openFicha = historyPanel.getByRole("button", {
          name: `Abrir ficha de ${people[0]}`,
        });
        const openSheet = async () => {
          const before = detailReads;
          await openFicha.press("Enter");
          const ficha = page.getByRole("dialog", {
            name: "Ficha do participante",
          });
          await expect(
            ficha.getByRole("heading", { name: people[0] }),
          ).toBeVisible();
          assert(
            detailReads > before,
            "A ficha deve carregar na inscrição apropriada.",
          );
          return ficha;
        };
        const ficha = await openSheet();
        await page.keyboard.press("Escape");
        await expect(ficha).toHaveCount(0);
        await expect(historyTab).toHaveAttribute("aria-selected", "true");
        await expect(name).toHaveValue(rows[0].protocol);
        await expect(page).toHaveURL(
          (url) =>
            url.searchParams.get("aba") === "historico" &&
            url.searchParams.get("historicoBusca") === rows[0].protocol &&
            !url.searchParams.has("inscricao"),
        );
        await expect(openFicha).toBeFocused();
        await page.screenshot({
          path: `.local/screenshots/review-history-${screenshotLabel}.png`,
          fullPage: true,
        });
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );

        await openFicha.click();
        await expect(
          ficha.getByRole("heading", { name: people[0] }),
        ).toBeVisible();
        await ficha
          .getByRole("button", { name: "Histórico e vínculo" })
          .click();
        await ficha
          .getByRole("button", { name: "Ver histórico de edições" })
          .click();
        await expect(ficha).toHaveCount(0);
        await expect(historyTab).toHaveAttribute("aria-selected", "true");
        await expect(page).toHaveURL(
          (url) => url.searchParams.get("historicoInscricao") === rows[0].id,
        );
        await expect
          .poll(() =>
            historyRequests.some(
              ({ params }) => params.get("registrationId") === rows[0].id,
            ),
          )
          .toBe(true);
        await page.goto(`${registrationsUrl}&aba=historico`);
        await historyPanel
          .getByLabel("Tipo", { exact: true })
          .selectOption("SPIRITUALITY");
        await historyPanel
          .getByLabel("Responsável", { exact: true })
          .selectOption("PARTICIPANT_LINK");
        await historyPanel
          .getByRole("button", { name: "Filtrar", exact: true })
          .click();
        await expect(page).toHaveURL(
          (url) =>
            url.searchParams.get("historicoTipo") === "SPIRITUALITY" &&
            url.searchParams.get("historicoResponsavel") === "PARTICIPANT_LINK",
        );
        await expect(spiritualityCard).toBeVisible();
        await expect(presenceCard).toHaveCount(0);
        await expect(addedReceipt).toHaveCount(0);
        assert(
          historyRequests.some(
            ({ id, params }) =>
              !id &&
              params.get("type") === "SPIRITUALITY" &&
              params.get("actorKind") === "PARTICIPANT_LINK",
          ),
        );
        await page.reload();
        await expect(
          historyPanel.getByLabel("Tipo", { exact: true }),
        ).toHaveValue("SPIRITUALITY");
        await expect(
          historyPanel.getByLabel("Responsável", { exact: true }),
        ).toHaveValue("PARTICIPANT_LINK");
        const unsavedSearch = historyPanel.getByLabel("Nome ou protocolo", {
          exact: true,
        });
        if (browserEngine === "webkit") await unsavedSearch.tap();
        await unsavedSearch.fill("Busca ainda não aplicada");
        corrections.unshift({
          ...corrections.find((entry) => entry.source === "SPIRITUALITY"),
          id: "00000000-0000-4000-8000-000000000099",
          createdAt: "2026-11-18T15:00:00.000Z",
        });
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await expect(
          historyPanel.getByText(
            "Há novas alterações. Atualize para exibi-las.",
          ),
        ).toBeVisible();
        await expect(unsavedSearch).toHaveValue("Busca ainda não aplicada");
        await expect(historyPanel.getByRole("listitem")).toHaveCount(1);
        await historyPanel
          .getByRole("button", { name: "Atualizar histórico", exact: true })
          .click();
        await expect(
          historyPanel.getByText(
            "Há novas alterações. Atualize para exibi-las.",
          ),
        ).toHaveCount(0);
        await expect(unsavedSearch).toHaveValue("Busca ainda não aplicada");
        await historyPanel
          .getByRole("button", { name: "Carregar mais", exact: true })
          .click();
        await expect(historyPanel.getByRole("listitem")).toHaveCount(2);
        await page.screenshot({
          path: `.local/screenshots/review-operational-history-${screenshotLabel}.png`,
          fullPage: true,
        });
        specialAccessAllowed = false;
        const permittedReadCount = historyRequests.length;
        await page.goto(`${registrationsUrl}&aba=historico`);
        await expect(
          page.getByRole("tabpanel", { name: "Inscrições", exact: true }),
        ).toBeVisible();
        await expect(historyTab).toHaveCount(0);
        assert.equal(historyRequests.length, permittedReadCount);
        assert.deepEqual(errors, []);
        console.log(`Histórico de edições validado em ${screenshotLabel}.`);
        continue;
      }
      if (receiptsOnly) {
        const registrationsUrl = `${target}/organizacao/${orgId}/inscricoes?evento=${eventId}&campaign=${campaignId}`;
        const openFicha = page.getByRole("button", {
          name: `Abrir ficha de ${people[0]}`,
        });
        const ficha = page.getByRole("dialog", {
          name: "Ficha do participante",
        });
        const section = ficha.getByRole("button", {
          name: "Comprovantes de pagamento",
          exact: true,
        });
        const file = ficha.getByLabel("Arquivo do comprovante", {
          exact: true,
        });
        const shortcut = ficha.getByRole("button", {
          name: "Comprovantes",
          exact: true,
        });
        async function checkMobileReceiptShortcut() {
          receiptCoordinator = true;
          rows[0].team = event.teams[0];
          await page.goto(registrationsUrl);
          await openFicha.click();
          await expect(shortcut).toBeInViewport();
          const shortcutBounds = await shortcut.boundingBox();
          const nameBounds = await ficha
            .getByRole("heading", { name: people[0], exact: true })
            .boundingBox();
          assert(shortcutBounds && nameBounds);
          assert(shortcutBounds.height >= 44);
          assert(shortcutBounds.y >= nameBounds.y + nameBounds.height);
          await section.click();
          await expect(section).toHaveAttribute("aria-expanded", "false");
          await ficha
            .getByRole("heading", { name: people[0], exact: true })
            .scrollIntoViewIfNeeded();
          await shortcut.tap();
          await expect(section).toHaveAttribute("aria-expanded", "true");
          await expect(section).toBeFocused();
          await expect(file).toBeInViewport();

          // Keep the detail response available to check the UI scope independently.
          rows[0].team = null;
          const inScopeRequestCount = receiptRequests.length;
          await page.goto(registrationsUrl);
          await openFicha.click();
          await expect(
            ficha.getByRole("heading", { name: people[0] }),
          ).toBeVisible();
          await expect(shortcut).toHaveCount(0);
          await expect(section).toHaveCount(0);
          assert.equal(receiptRequests.length, inScopeRequestCount);
          rows[0].team = event.teams[0];
        }

        if (androidDevice) {
          await checkMobileReceiptShortcut();
          const userAgent = await page.evaluate(() => navigator.userAgent);
          assert.match(userAgent, /Android.*Chrome\//);
          assert.deepEqual(errors, []);
          console.log(
            `Atalho e escopo validados no Chrome para Android (${userAgent.match(/Chrome\/([\d.]+)/)?.[1]}).`,
          );
          continue;
        }

        const [pdf, image] = receiptFiles;

        await page.goto(registrationsUrl);
        await openFicha.click();
        await expect(section).toBeVisible();
        await expect(section).toHaveAttribute("aria-expanded", String(mobile));
        if (!mobile) {
          await expect(shortcut).toHaveCount(0);
          assert.deepEqual(receiptRequests, []);
          await section.click();
        }
        await expect(file).toBeVisible();
        await expect.poll(() => receiptRequests).toEqual(["GET /"]);

        await file.setInputFiles(receiptFiles);
        await ficha
          .getByLabel(`Descrição de ${pdf.name} (opcional)`, { exact: true })
          .fill("Primeira parcela");
        const attach = ficha.getByRole("button", {
          name: "Anexar comprovantes",
          exact: true,
        });
        await expect(attach).toBeEnabled();
        if (browserEngine === "webkit") await attach.press("Enter");
        else await attach.click();
        for (const upload of receiptFiles) {
          await expect(
            ficha.getByRole("button", { name: `Visualizar ${upload.name}` }),
          ).toBeVisible();
        }
        assert.equal(receiptRequestIds.size, 2);
        assert.equal(receipts.size, 2);
        await expect(
          ficha.getByText("Primeira parcela", { exact: true }),
        ).toBeVisible();
        assert.deepEqual(
          [...receipts.values()].map(({ metadata }) => metadata.description),
          ["Primeira parcela", null],
        );

        const automaticDownloads = [];
        const trackDownload = (download) => automaticDownloads.push(download);
        page.on("download", trackDownload);
        await ficha
          .getByRole("button", { name: `Visualizar ${image.name}` })
          .click();
        const preview = page.getByRole("dialog", {
          name: "Prévia do comprovante",
        });
        await expect(preview).toBeVisible();
        const previewImage = preview.getByRole("img");
        await expect(previewImage).toHaveAttribute("src", /^blob:/);
        await expect
          .poll(() =>
            previewImage.evaluate(
              (element) => element.complete && element.naturalWidth > 0,
            ),
          )
          .toBe(true);
        await expect(
          preview.getByRole("button", { name: `Baixar ${image.name}` }),
        ).toBeEnabled();
        assert.deepEqual(automaticDownloads, []);
        await page.screenshot({
          path: `.local/screenshots/review-receipts-preview-${screenshotLabel}.png`,
        });
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        await preview.getByRole("button", { name: "Fechar janela" }).click();
        await expect(preview).toHaveCount(0);
        await ficha
          .getByRole("button", { name: `Visualizar ${pdf.name}` })
          .click();
        await expect(preview).toBeVisible();
        await expect(
          preview.getByRole("link", { name: "Abrir prévia em outra aba" }),
        ).toHaveAttribute("href", /^blob:/);
        if (browserEngine === "chromium" && !mobile) {
          await expect
            .poll(() =>
              page
                .frames()
                .some((frame) =>
                  frame
                    .url()
                    .startsWith(
                      "chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/",
                    ),
                ),
            )
            .toBe(true);
          const viewer = page
            .frames()
            .find((frame) =>
              frame
                .url()
                .startsWith(
                  "chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/",
                ),
            );
          await viewer.waitForLoadState("load");
          await expect(viewer.locator("pdf-viewer")).toBeVisible();
          await expect
            .poll(() =>
              viewer
                .locator("pdf-viewer")
                .evaluate((element) => element.getLoadSucceededForTesting()),
            )
            .toBe(true);
        }
        await page.screenshot({
          path: `.local/screenshots/review-receipts-preview-pdf-${screenshotLabel}.png`,
        });
        assert.deepEqual(automaticDownloads, []);
        page.off("download", trackDownload);

        const [download] = await Promise.all([
          page.waitForEvent("download"),
          preview.getByRole("button", { name: `Baixar ${pdf.name}` }).click(),
        ]);
        assert.equal(download.suggestedFilename(), pdf.name);
        assert.match(download.url(), /^blob:/);
        assert.deepEqual(await readFile(await download.path()), pdf.buffer);
        await preview.getByRole("button", { name: "Fechar janela" }).click();
        await expect(preview).toHaveCount(0);

        const remove = ficha.getByRole("button", {
          name: `Remover ${pdf.name}`,
        });
        const confirm = page.getByRole("dialog", {
          name: "Remover comprovante",
        });
        await remove.click();
        await expect(confirm).toBeVisible();
        await confirm
          .getByRole("button", { name: "Cancelar", exact: true })
          .click();
        await expect(confirm).toHaveCount(0);
        await expect(remove).toBeVisible();
        assert(
          !receiptRequests.some((request) => request.startsWith("DELETE")),
        );
        await remove.click();
        await confirm
          .getByRole("button", { name: "Remover comprovante", exact: true })
          .click();
        await expect(remove).toHaveCount(0);
        await expect(
          ficha.getByRole("button", { name: `Visualizar ${image.name}` }),
        ).toBeVisible();
        assert.equal(receipts.size, 1);
        await page.screenshot({
          path: `.local/screenshots/review-receipts-${screenshotLabel}.png`,
        });
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );

        if (mobile) await checkMobileReceiptShortcut();

        specialAccessAllowed = false;
        const permittedReadCount = receiptRequests.length;
        await page.goto(registrationsUrl);
        await openFicha.click();
        await expect(
          ficha.getByRole("heading", { name: people[0] }),
        ).toBeVisible();
        await expect(shortcut).toHaveCount(0);
        await expect(section).toHaveCount(0);
        assert.equal(receiptRequests.length, permittedReadCount);
        assert.deepEqual(errors, []);
        console.log(
          `Comprovantes de pagamento validados em ${screenshotLabel}.`,
        );
        continue;
      }
      await page.goto(`${target}/organizacao/${orgId}/inscricoes`);
      await expect(
        page.getByText(event.name, { exact: true }).first(),
      ).toBeVisible();
      if (mobile) {
        const menu = page.getByRole("button", {
          name: "Menu da paróquia",
          exact: true,
        });
        await expect(menu).toHaveAttribute("aria-expanded", "false");
        await menu.tap();
        await expect(
          page.getByRole("navigation", { name: "Paróquia", exact: true }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(menu).toHaveAttribute("aria-expanded", "false");
      }
      await page.screenshot({
        path: `.local/screenshots/review-events-${screenLabel}.png`,
        fullPage: true,
      });
      await expect(
        page.getByRole("button", {
          name: `Campistas — ${event.name} — 2 inscrições`,
        }),
      ).toBeVisible();
      assert.equal(
        queries.length,
        0,
        "Os cards não devem carregar uma listagem misturada.",
      );
      await page
        .getByRole("button", { name: `Servos — ${event.name} — 4 inscrições` })
        .click();
      assert.equal(
        new URL(page.url()).searchParams.get("campaign"),
        campaignId,
      );
      await expect(
        page.getByRole("tab", { name: "Inscrições", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(
        page.getByText("Ágata Silva", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Carla Oliveira", { exact: true }),
      ).toHaveCount(0);
      assert.equal(
        noticeReads,
        0,
        "A tabela não deve carregar aviso individual por linha.",
      );
      assert.equal(
        detailReads,
        0,
        "A tabela não deve carregar ficha individual por linha.",
      );
      const displayMode = page.getByRole("group", {
        name: "Modo de exibição",
        exact: true,
      });
      const expandAllCardActions = page.getByRole("button", {
        name: "Expandir todas",
        exact: true,
      });
      async function checkCardActions() {
        const first = page.getByRole("button", {
          name: `Expandir ações de ${people[0]}`,
          exact: true,
        });
        const second = page.getByRole("button", {
          name: `Expandir ações de ${people[1]}`,
          exact: true,
        });
        const decision = page.getByRole("combobox", {
          name: `Decisão de ${people[0]}`,
          exact: true,
        });
        await expect(first).toHaveAttribute("aria-expanded", "false");
        await expect(second).toHaveAttribute("aria-expanded", "false");
        await expect(decision).toHaveCount(0);
        if (mobile) {
          const filtersBounds = await page
            .getByRole("button", { name: "Filtros", exact: true })
            .boundingBox();
          const bulkBounds = await expandAllCardActions.boundingBox();
          assert(filtersBounds && bulkBounds);
          assert(bulkBounds.x >= filtersBounds.x + filtersBounds.width);
          assert(
            Math.abs(
              bulkBounds.y +
                bulkBounds.height -
                filtersBounds.y -
                filtersBounds.height,
            ) <= 1,
          );
        }
        const collapsedCard = page.getByRole("listitem").filter({ has: first });
        const collapsedBounds = await collapsedCard.boundingBox();
        assert(collapsedBounds && collapsedBounds.height <= 172);
        await expect(
          page.getByRole("button", { name: `Abrir ficha de ${people[0]}` }),
        ).toBeVisible();
        await first.press("Enter");
        await expect(decision).toBeVisible();
        await expect(second).toHaveAttribute("aria-expanded", "false");
        await expandAllCardActions.click();
        const collapseAll = page.getByRole("button", {
          name: "Recolher todas",
          exact: true,
        });
        await expect(expandAllCardActions).toHaveCount(0);
        await expect(
          page.getByRole("combobox", { name: `Decisão de ${people[1]}` }),
        ).toBeVisible();
        await collapseAll.click();
        await expect(first).toHaveAttribute("aria-expanded", "false");
        await expect(second).toHaveAttribute("aria-expanded", "false");
        await expect(decision).toHaveCount(0);
      }
      await page
        .getByText(people[0], { exact: true })
        .first()
        .scrollIntoViewIfNeeded();
      await expect(
        page.getByRole("img", { name: `Foto de ${people[0]}` }),
      ).toBeVisible();
      await page.screenshot({
        path: `.local/screenshots/review-photos-${screenLabel}.png`,
        fullPage: true,
      });
      async function editPhoto(name) {
        const row = [...rows, ...camperRows].find(
          (item) => item.person.name === name,
        );
        const before = { status: row.status, team: row.team };
        const previousVersion = row.photo.version;
        await page
          .getByRole("button", {
            name: `${row.photo.available ? "Trocar" : "Adicionar"} foto de ${name}`,
            exact: true,
          })
          .click();
        const dialog = page.getByRole("dialog", {
          name: `Foto de ${name}`,
          exact: true,
        });
        if (mobile) {
          await dialog
            .getByLabel("Arquivo da foto de identificação")
            .setInputFiles({
              name: "foto-ficticia.png",
              mimeType: "image/png",
              buffer: photoImage,
            });
        } else {
          await pastePhoto(dialog, photoImage);
        }
        await expect(
          dialog.getByRole("button", { name: "Usar esta foto" }),
        ).toBeEnabled();
        assert.equal(row.photo.version, previousVersion);
        await page.screenshot({
          path: `.local/screenshots/review-photo-editor-${screenLabel}.png`,
        });
        await dialog.getByRole("button", { name: "Usar esta foto" }).click();
        await expect(dialog).toBeHidden();
        assert.notEqual(row.photo.version, previousVersion);
        await expect(
          page.getByRole("button", {
            name: `Trocar foto de ${name}`,
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          page.getByRole("img", { name: `Foto de ${name}`, exact: true }),
        ).toBeVisible();
        assert.deepEqual({ status: row.status, team: row.team }, before);
      }
      await editPhoto(people[0]);
      if (mobile) {
        await editPhoto(people[1]);
        await expect(displayMode).toHaveCount(0);
        await expect(
          page.getByRole("list", { name: "Inscrições em cards", exact: true }),
        ).toBeVisible();
        await checkCardActions();
        await expandAllCardActions.click();
      } else {
        await expect(displayMode).toBeVisible();
        await expect(
          displayMode.getByRole("button", { name: "Lista", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        await expect(page.getByRole("table")).toBeVisible();
        const beforeModeParams = new URL(page.url()).searchParams;
        const beforeModeReads = queries.length;
        await displayMode
          .getByRole("button", { name: "Cards", exact: true })
          .click();
        const cardList = page.getByRole("list", {
          name: "Inscrições em cards",
          exact: true,
        });
        await expect(cardList).toBeVisible();
        await expect(
          displayMode.getByRole("button", { name: "Cards", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        assert.equal(new URL(page.url()).searchParams.get("exibicao"), "cards");
        const afterModeParams = new URL(page.url()).searchParams;
        afterModeParams.delete("exibicao");
        assert.equal(afterModeParams.toString(), beforeModeParams.toString());
        assert.equal(
          queries.length,
          beforeModeReads,
          "Trocar a exibição não deve consultar novamente as inscrições.",
        );
        assert(
          queries.every((query) => !new URLSearchParams(query).has("exibicao")),
        );
        await expect(cardList.getByRole("listitem")).toHaveCount(3);
        await checkCardActions();
        await expandAllCardActions.click();
        await editPhoto(people[1]);
        const brunoCard = cardList.getByRole("listitem").filter({
          has: page.getByText("Bruno Souza", { exact: true }),
        });
        const originalRowCount = rows.length;
        for (const [index, name] of [
          "Eduardo Lima",
          "Fernanda Alves",
          "Gabriel Costa",
          "Helena Santos",
          "Igor Nunes",
          "Júlia Rocha",
        ].entries()) {
          const extra = structuredClone(rows[3]);
          extra.id = `00000000-0000-4000-8000-${String(index + 100).padStart(12, "0")}`;
          extra.protocol = `INS-GRADE-${index + 1}`;
          extra.person.name = name;
          extra.snapshot.name = name;
          rows.push(extra);
        }
        await page
          .getByRole("button", { name: "Atualizar inscrições", exact: true })
          .click();
        await expect(cardList.getByRole("listitem")).toHaveCount(9);
        for (const [width, height, columns] of [
          [1366, 900, 3],
          [1600, 1000, 4],
          [1920, 1080, 5],
        ]) {
          await page.setViewportSize({ width, height });
          await expect(cardList).toBeVisible();
          await expect
            .poll(async () =>
              cardList.evaluate(
                (node) =>
                  getComputedStyle(node)
                    .gridTemplateColumns.split(/\s+/)
                    .filter(Boolean).length,
              ),
            )
            .toBe(columns);
          const cardBounds = await brunoCard.boundingBox();
          assert(
            cardBounds && cardBounds.width >= 299,
            "Os cartões devem conservar largura confortável.",
          );
          const firstGridCard = await cardList
            .getByRole("listitem")
            .first()
            .boundingBox();
          const lastFirstRow = await cardList
            .getByRole("listitem")
            .nth(columns - 1)
            .boundingBox();
          const firstSecondRow = await cardList
            .getByRole("listitem")
            .nth(columns)
            .boundingBox();
          assert(
            firstGridCard &&
              lastFirstRow &&
              firstSecondRow &&
              Math.abs(firstGridCard.y - lastFirstRow.y) <= 1 &&
              firstSecondRow.y >= firstGridCard.y + firstGridCard.height,
            "A grade deve ocupar as colunas disponíveis antes de iniciar a próxima linha.",
          );
          const controls = [
            brunoCard.getByRole("combobox", {
              name: "Decisão de Bruno Souza",
              exact: true,
            }),
            brunoCard.getByRole("button", {
              name: "Convite não enviado: Bruno Souza",
              exact: true,
            }),
            brunoCard.getByRole("button", {
              name: "Enviar convite por WhatsApp para Bruno Souza",
              exact: true,
            }),
            brunoCard.getByRole("button", {
              name: "Copiar link do candidato Bruno Souza",
              exact: true,
            }),
          ];
          const bounds = await Promise.all(
            controls.map((control) => control.boundingBox()),
          );
          assert(
            bounds.every(Boolean),
            "Os controles devem permanecer disponíveis no cartão de computador.",
          );
          for (let index = 0; index < bounds.length; index++) {
            const box = bounds[index];
            assert(
              box.height >= 44 && box.width >= 44,
              "Os controles devem manter área de clique adequada.",
            );
            assert(
              Math.abs(box.y - bounds[0].y) <= 1,
              "Decisão, convite e compartilhamento devem permanecer alinhados nos cards do computador.",
            );
            if (index)
              assert(
                box.x >= bounds[index - 1].x + bounds[index - 1].width - 1,
                "Controles não podem se sobrepor.",
              );
          }
          const detail = await brunoCard
            .getByRole("button", {
              name: "Abrir ficha de Bruno Souza",
              exact: true,
            })
            .boundingBox();
          assert(
            detail &&
              detail.x > cardBounds.x + cardBounds.width / 2 &&
              detail.y - cardBounds.y <= 16,
            "A ficha deve ficar no canto superior direito também no computador.",
          );
          assert(
            await page.evaluate(
              () =>
                document.documentElement.scrollWidth <= window.innerWidth + 1,
            ),
            "A grade não pode causar rolagem horizontal.",
          );
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.screenshot({
            path: `.local/screenshots/review-desktop-cards-${columns}-columns.png`,
            fullPage: true,
          });
        }
        await page.setViewportSize({ width: 1200, height: 800 });
        await expect(displayMode).toHaveCount(0);
        await expect(page.getByRole("table")).toBeVisible();
        assert.equal(new URL(page.url()).searchParams.get("exibicao"), "cards");
        await page.setViewportSize({ width: 1280, height: 1400 });
        await expect(displayMode).toHaveCount(0);
        await expect(page.getByRole("table")).toBeVisible();
        await page.setViewportSize(viewport);
        await expect(cardList).toBeVisible();
        await expect(
          displayMode.getByRole("button", { name: "Cards", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        rows.splice(originalRowCount);
        await page
          .getByRole("button", { name: "Atualizar inscrições", exact: true })
          .click();
        await expect(cardList.getByRole("listitem")).toHaveCount(3);
        const listReads = queries.length;
        await displayMode
          .getByRole("button", { name: "Lista", exact: true })
          .click();
        await expect(page.getByRole("table")).toBeVisible();
        assert.equal(
          queries.length,
          listReads,
          "Voltar à lista não consulta novamente as inscrições.",
        );
        await displayMode
          .getByRole("button", { name: "Cards", exact: true })
          .click();
        await expect(cardList).toBeVisible();
        // The remaining desktop journey exercises all existing actions in cards.
      }
      const pendingCandidate = page.locator("tbody tr").filter({
        has: page.getByText("Ágata Silva", { exact: true }),
      });
      const pendingWhatsApp = pendingCandidate.getByRole("button", {
        name: "Enviar convite por WhatsApp para Ágata Silva",
        exact: true,
      });
      await expect(page.getByRole("tooltip")).toHaveCount(0);
      await expect(
        page.getByText("Disponível após o aceite", { exact: true }),
      ).toHaveCount(0);
      await expect(pendingWhatsApp).toHaveAttribute("aria-disabled", "true");
      const pendingCardBefore = await pendingCandidate.boundingBox();
      const pendingNoticeReads = noticeReads;
      const pendingPageCount = context.pages().length;
      // aria-disabled describes the blocked action, while the native button
      // still receives a click to explain why no conversation can be opened.
      if (mobile) await pendingWhatsApp.tap({ force: true });
      else await pendingWhatsApp.click({ force: true });
      const blockedHint = page.getByRole("tooltip");
      await expect(blockedHint).toHaveText("Disponível após o aceite");
      const hintBounds = await blockedHint.boundingBox();
      const pendingCardAfter = await pendingCandidate.boundingBox();
      assert(
        hintBounds &&
          hintBounds.x >= 0 &&
          hintBounds.y >= 0 &&
          hintBounds.x + hintBounds.width <= viewport.width &&
          hintBounds.y + hintBounds.height <= viewport.height,
        "O aviso pequeno deve permanecer dentro da tela.",
      );
      assert(
        pendingCardBefore &&
          pendingCardAfter &&
          Math.abs(pendingCardAfter.height - pendingCardBefore.height) <= 1,
        "O aviso não deve aumentar a altura do cartão.",
      );
      assert.equal(
        noticeReads,
        pendingNoticeReads,
        "Tentar abrir WhatsApp antes do aceite não consulta o convite.",
      );
      assert.equal(
        context.pages().length,
        pendingPageCount,
        "O aviso não deve abrir outra aba.",
      );
      await page.screenshot({
        path: `.local/screenshots/review-whatsapp-blocked-${screenLabel}.png`,
        fullPage: false,
      });
      await page.keyboard.press("Escape");
      await expect(blockedHint).toHaveCount(0);
      if (mobile) await pendingWhatsApp.tap({ force: true });
      else await pendingWhatsApp.click({ force: true });
      await expect(blockedHint).toBeVisible();
      await pendingCandidate.getByText("Ágata Silva", { exact: true }).click();
      await expect(blockedHint).toHaveCount(0);
      assert.equal(noticeReads, pendingNoticeReads);
      assert.equal(context.pages().length, pendingPageCount);
      if (!mobile) {
        const toolbar = page.locator(".review-toolbar");
        const controls = [
          toolbar.getByRole("searchbox"),
          toolbar.getByRole("combobox", { name: /^Ordenar/ }),
          toolbar.locator(".review-closed-toggle"),
          toolbar.getByRole("button", {
            name: "Atualizar inscrições",
            exact: true,
          }),
          toolbar.getByRole("button", { name: "Filtros", exact: true }),
        ];
        const bounds = await Promise.all(
          controls.map((control) => control.boundingBox()),
        );
        assert(
          bounds.every(Boolean),
          "Todos os controles da barra devem estar visíveis.",
        );
        const measurement = bounds.map((box, index) => ({
          control: ["busca", "ordenação", "ocultar", "atualizar", "filtros"][
            index
          ],
          ...box,
        }));
        for (const box of bounds) {
          assert(
            Math.abs(box.height - 46) <= 1,
            "Busca, ordenação e botões devem ter a mesma altura de 46 px. Medidas: " +
              JSON.stringify(measurement),
          );
          assert(
            Math.abs(box.y - bounds[0].y) <= 1,
            "Os controles da barra devem estar alinhados no topo. Medidas: " +
              JSON.stringify(measurement),
          );
        }
        assert(
          bounds[2].width >= 44 && bounds[2].width <= 48,
          "Ocultar inscrições deve ser um botão compacto de ícone.",
        );
        await expect(controls[2]).toHaveAttribute("aria-pressed", "false");
        await expect(controls[2]).toHaveAttribute(
          "title",
          "Mostrar recusadas e canceladas",
        );
        await page.screenshot({
          path: ".local/screenshots/review-toolbar-desktop.png",
          fullPage: true,
        });
      }
      const importedCandidate = page
        .locator("tbody tr")
        .filter({ has: page.getByText("Bruno Souza", { exact: true }) });
      await expect(
        importedCandidate.getByText("Complementação pendente", { exact: true }),
      ).toHaveCount(0);
      await importedCandidate
        .getByRole("button", {
          name: "Ver pendências de Bruno Souza",
          exact: true,
        })
        .click();
      const pendingDialog = page.getByRole("dialog", {
        name: "Informações pendentes",
        exact: true,
      });
      await expect(pendingDialog).toContainText(
        "Adicionar foto do participante.",
      );
      await expect(pendingDialog).toContainText(
        "Aceitar os termos atuais da inscrição.",
      );
      await page.screenshot({
        path: `.local/screenshots/review-pending-${screenLabel}.png`,
        fullPage: true,
      });
      await page.keyboard.press("Escape");
      await expect(pendingDialog).toHaveCount(0);
      await expect(
        importedCandidate.getByRole("button", {
          name: /Enviar convite por WhatsApp/,
        }),
      ).toBeEnabled();
      if (mobile) {
        await page.evaluate(() => window.scrollTo(0, 0));
        const firstDepartment = page.getByRole("combobox", {
          name: "Departamento de Ágata Silva",
          exact: true,
        });
        await expect(
          page.getByText("Ágata Silva", { exact: true }),
        ).toBeInViewport();
        await firstDepartment.evaluate((control) =>
          control.scrollIntoView({ block: "center", behavior: "instant" }),
        );
        await expect(firstDepartment).toBeInViewport({ ratio: 1 });
        const bounds = await firstDepartment.boundingBox();
        assert(
          bounds && bounds.width <= viewport.width,
          "O primeiro departamento deve ficar visível ao levar o cartão à tela.",
        );
        assert.equal(
          await firstDepartment.evaluate(
            (node) => getComputedStyle(node).fontSize,
          ),
          "16px",
        );
        assert(
          bounds.height >= 44,
          "Campos precisam de área adequada ao toque.",
        );
        const firstCard = page.locator("tbody tr").filter({
          has: page.getByText("Ágata Silva", { exact: true }),
        });
        const cardBounds = await firstCard.boundingBox();
        const toggleBounds = await firstCard
          .getByRole("button", { name: "Recolher ações de Ágata Silva" })
          .boundingBox();
        assert(
          cardBounds &&
            toggleBounds &&
            cardBounds.height - toggleBounds.height <= 330,
          "O conteúdo do cartão móvel expandido deve continuar compacto.",
        );
        const nameFont = await firstCard
          .locator(".review-person-heading strong")
          .evaluate((node) =>
            Number.parseFloat(getComputedStyle(node).fontSize),
          );
        assert(
          nameFont <= 14,
          "O nome deve usar a escala compacta de até 14 px no celular.",
        );
        const actionBounds = await Promise.all([
          firstCard
            .getByRole("button", {
              name: "Abrir ficha de Ágata Silva",
              exact: true,
            })
            .boundingBox(),
          firstCard
            .getByRole("button", {
              name: "Enviar convite por WhatsApp para Ágata Silva",
              exact: true,
            })
            .boundingBox(),
          firstCard
            .getByRole("button", {
              name: "Copiar link do candidato Ágata Silva",
              exact: true,
            })
            .boundingBox(),
        ]);
        assert(
          actionBounds.every(Boolean),
          "Ficha, WhatsApp e cópia devem permanecer disponíveis no cartão.",
        );
        for (const action of actionBounds) {
          assert(
            action.width >= 44 && action.height >= 44 && action.height <= 48,
            "Ações compactas devem preservar área de toque de pelo menos 44 px.",
          );
        }
        const [fichaBounds, whatsappBounds, copyBounds] = actionBounds;
        const headingBounds = await firstCard
          .locator(".review-person-heading")
          .boundingBox();
        assert(
          fichaBounds.x > cardBounds.x + cardBounds.width / 2 &&
            fichaBounds.y >= cardBounds.y &&
            fichaBounds.y - cardBounds.y <= 16 &&
            fichaBounds.x + fichaBounds.width <=
              cardBounds.x + cardBounds.width,
          "A ficha deve ficar no canto superior direito, dentro do cartão.",
        );
        assert(
          headingBounds && Math.abs(headingBounds.y - fichaBounds.y) <= 5,
          "O nome deve permanecer no cabeçalho, ao lado do ícone da ficha.",
        );
        assert(
          Math.abs(whatsappBounds.y - copyBounds.y) <= 1 &&
            whatsappBounds.y > fichaBounds.y + fichaBounds.height,
          "WhatsApp e cópia devem ficar juntos abaixo do cabeçalho, separados da ficha.",
        );
        const mainControls = await Promise.all([
          importedCandidate
            .getByRole("combobox", {
              name: "Decisão de Bruno Souza",
              exact: true,
            })
            .boundingBox(),
          importedCandidate
            .getByRole("button", {
              name: "Convite não enviado: Bruno Souza",
              exact: true,
            })
            .boundingBox(),
          importedCandidate
            .getByRole("button", {
              name: "Enviar convite por WhatsApp para Bruno Souza",
              exact: true,
            })
            .boundingBox(),
          importedCandidate
            .getByRole("button", {
              name: "Copiar link do candidato Bruno Souza",
              exact: true,
            })
            .boundingBox(),
        ]);
        assert(
          mainControls.every(Boolean),
          "Decisão, convite e compartilhamento devem permanecer acessíveis.",
        );
        for (const control of mainControls) {
          assert(
            control.width >= 44 && control.height >= 44 && control.height <= 48,
            "Os quatro controles precisam manter área de toque de 44 px.",
          );
        }
        const [decision, inviteAction, whatsapp, copy] = mainControls;
        assert(
          Math.abs(decision.y - inviteAction.y) <= 1 &&
            Math.abs(whatsapp.y - copy.y) <= 1 &&
            whatsapp.y >= decision.y + decision.height &&
            inviteAction.x >= decision.x + decision.width &&
            copy.x >= whatsapp.x + whatsapp.width,
          "Decisão e convite devem ficar juntos, com o compartilhamento abaixo, sem sobreposição.",
        );
        assert.equal(
          await firstCard
            .locator(".review-cell-detail .review-action-label")
            .isVisible(),
          true,
          "A ficha deve ter rótulo visível no celular.",
        );
        const whatsappLabel = importedCandidate.getByText("WhatsApp", {
          exact: true,
        });
        await expect(whatsappLabel).toBeVisible();
        const whatsappLabelBounds = await whatsappLabel.boundingBox();
        assert(
          whatsappLabelBounds &&
            whatsappLabelBounds.height <= whatsapp.height - 8 &&
            whatsappLabelBounds.x + whatsappLabelBounds.width <=
              whatsapp.x + whatsapp.width,
          "O rótulo de WhatsApp deve caber por inteiro no botão.",
        );
        await expect(
          importedCandidate.getByText("Copiar link", { exact: true }),
        ).toBeVisible();
        const name = await firstCard
          .locator(".review-person-heading strong")
          .elementHandle();
        const ficha = await firstCard
          .getByRole("button", {
            name: "Abrir ficha de Ágata Silva",
            exact: true,
          })
          .elementHandle();
        assert(name && ficha);
        await name.evaluate((node) => {
          node.textContent = "Adaiane Possidônio Brunieri de Oliveira Silva";
        });
        const longNameBounds = await name.boundingBox();
        const longNameFicha = await ficha.boundingBox();
        assert(
          longNameBounds &&
            longNameFicha &&
            longNameBounds.x + longNameBounds.width <= longNameFicha.x,
          "O nome longo deve quebrar a linha sem passar por baixo do ícone da ficha.",
        );
        await name.evaluate((node) => {
          node.textContent = "Ágata Silva";
        });
        const importedName = await importedCandidate
          .locator(".review-person-heading strong")
          .boundingBox();
        const pendingIcon = await importedCandidate
          .getByRole("button", {
            name: "Ver pendências de Bruno Souza",
            exact: true,
          })
          .boundingBox();
        assert(
          importedName &&
            pendingIcon &&
            pendingIcon.x >= importedName.x + importedName.width,
          "O ícone de pendências deve continuar depois do nome.",
        );
        await page.screenshot({
          path: `.local/screenshots/review-mobile-inline-actions-${screenLabel}.png`,
          fullPage: true,
        });
      }
      await page.getByRole("tab", { name: "Departamentos e vagas" }).click();
      const createDepartment = page.getByRole("button", {
        name: "Novo departamento",
        exact: true,
      });
      // WebKit does not focus buttons on touch; exercise keyboard focus restoration.
      if (browserEngine === "webkit") {
        await createDepartment.focus();
        await expect(createDepartment).toBeFocused();
        await createDepartment.press("Enter");
      } else await createDepartment.click();
      const departmentDialog = page.getByRole("dialog", {
        name: "Novo departamento",
        exact: true,
      });
      await expect(
        departmentDialog.getByLabel(/Nome do departamento/),
      ).toBeVisible();
      await expect(departmentDialog.getByLabel(/Vagas/)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(departmentDialog).toBeHidden();
      await expect(createDepartment).toBeFocused();
      await expect(
        page.getByRole("button", { name: /Salvar vagas de SECRETARIA/ }),
      ).toBeVisible();
      const editDepartment = page.getByRole("button", {
        name: "Editar nome do departamento SECRETARIA",
        exact: true,
      });
      if (browserEngine === "webkit") {
        await editDepartment.focus();
        await expect(editDepartment).toBeFocused();
        await editDepartment.press("Enter");
      } else await editDepartment.click();
      const editDepartmentDialog = page.getByRole("dialog", {
        name: "Editar departamento",
        exact: true,
      });
      const departmentNameInput = editDepartmentDialog.getByLabel(
        "Nome do departamento",
        { exact: true },
      );
      await expect(departmentNameInput).toHaveValue("SECRETARIA");
      await expect(
        editDepartmentDialog.getByRole("button", {
          name: "Salvar nome",
          exact: true,
        }),
      ).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(editDepartmentDialog).toBeHidden();
      await expect(editDepartment).toBeFocused();
      assert.equal(
        departmentRenames.length,
        0,
        "Cancelar não pode editar o departamento.",
      );
      await editDepartment.click();
      if (browserEngine === "webkit") await departmentNameInput.tap();
      await departmentNameInput.fill("Secretaria de apoio");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("alertdialog")).toHaveText(
        /Descartar alterações não salvas/,
      );
      await page
        .getByRole("button", { name: "Continuar editando", exact: true })
        .click();
      const saveDepartmentName = editDepartmentDialog.getByRole("button", {
        name: "Salvar nome",
        exact: true,
      });
      await saveDepartmentName.click();
      await expect(editDepartmentDialog.getByRole("alert")).toHaveText(
        /Conflito fictício/,
      );
      await expect(departmentNameInput).toHaveValue("Secretaria de apoio");
      assert.equal(event.teams[0].name, "SECRETARIA");
      await saveDepartmentName.click();
      await expect(editDepartmentDialog).toBeHidden();
      await expect(
        page.locator(".department-capacity-summary strong"),
      ).toHaveText("SECRETARIA DE APOIO");
      assert.equal(event.teams[0].id, teamId);
      assert.equal(event.teams[0].capacity, 5);
      assert.deepEqual(departmentRenames, [
        { name: "Secretaria de apoio", expectedName: "SECRETARIA" },
        { name: "Secretaria de apoio", expectedName: "SECRETARIA" },
      ]);
      await page.screenshot({
        path: `.local/screenshots/review-renamed-department-${screenLabel}.png`,
        fullPage: !mobile,
      });
      await page.getByRole("tab", { name: "Inscrições", exact: true }).click();
      await expect(
        page.getByRole("combobox", {
          name: "Departamento de Bruno Souza",
          exact: true,
        }),
      ).toHaveValue(teamId);
      await expect(
        page
          .getByRole("combobox", {
            name: "Departamento de Bruno Souza",
            exact: true,
          })
          .locator("option:checked"),
      ).toContainText("SECRETARIA DE APOIO");
      await page
        .getByRole("tab", { name: "Departamentos e vagas", exact: true })
        .click();
      await page
        .getByRole("button", {
          name: "Editar nome do departamento SECRETARIA DE APOIO",
          exact: true,
        })
        .click();
      if (browserEngine === "webkit") await departmentNameInput.tap();
      await departmentNameInput.fill("SECRETARIA");
      await saveDepartmentName.click();
      await expect(editDepartmentDialog).toBeHidden();
      await expect(
        page.locator(".department-capacity-summary strong"),
      ).toHaveText("SECRETARIA");
      if (mobile)
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          "A gestão dos departamentos deve caber na largura do celular.",
        );
      if (departmentsOnly) {
        assert.deepEqual(errors, []);
        console.log(
          `Edição de departamentos: cancelamento, conflito, preservação de alocação e atualização validados em ${screenshotLabel}.`,
        );
        continue;
      }
      await page.getByRole("tab", { name: "Inscrições", exact: true }).click();
      const search = page.getByRole("searchbox", { name: /pesquis|busc/i });
      await expect(
        page.getByText("Bruno Souza", { exact: true }),
      ).toBeVisible();
      await search.fill("agata");
      await expect
        .poll(() =>
          queries.some((q) => new URLSearchParams(q).get("q") === "agata"),
        )
        .toBe(true);
      await expect(page.getByText("Bruno Souza", { exact: true })).toHaveCount(
        0,
      );
      await page.reload();
      await expect(search).toHaveValue("agata");
      await search.fill("");
      await expect(
        page.getByText("Bruno Souza", { exact: true }),
      ).toBeVisible();
      if (await expandAllCardActions.isVisible())
        await expandAllCardActions.click();
      const openFilters = async () => {
        const trigger = page.getByRole("button", { name: /^Filtros(?:,|$)/ });
        if ((await trigger.getAttribute("aria-expanded")) !== "true")
          await trigger.click();
      };
      const closeFilters = async () => {
        const trigger = page.getByRole("button", { name: /^Filtros(?:,|$)/ });
        if (mobile && (await trigger.getAttribute("aria-expanded")) === "true")
          await trigger.click();
      };
      const ordering = page.getByRole("combobox", { name: /^Ordenar/ });
      await expect(ordering).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Atualizar inscrições" }),
      ).toBeVisible();
      await ordering.selectOption("NAME_DESC");
      await expect(
        page.locator("tbody tr .review-person strong").first(),
      ).toHaveText("Daniel Lima");
      await page
        .getByRole("button", { name: /Recusadas e canceladas ocultas/i })
        .click();
      await expect(page.locator(".review-closed-toggle")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(
        page.getByText("Carla Oliveira", { exact: true }),
      ).toBeVisible();
      await ordering.selectOption("ACCEPTED_FIRST");
      await expect(
        page.locator("tbody tr .review-person strong").first(),
      ).toHaveText("Bruno Souza");
      await ordering.selectOption("RECEIVED_ASC");
      await expect(
        page.locator("tbody tr .review-person strong").first(),
      ).toHaveText("Ágata Silva");
      await ordering.selectOption("NAME_ASC");
      await page
        .getByRole("button", { name: /Recusadas e canceladas visíveis/i })
        .click();
      await expect(page.locator(".review-closed-toggle")).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      await expect(
        page.getByText("Carla Oliveira", { exact: true }),
      ).toHaveCount(0);
      const candidate = page
        .locator("tr, article")
        .filter({ has: page.getByText("Ágata Silva", { exact: true }) })
        .last();
      await candidate
        .getByRole("combobox", { name: /departamento/i })
        .selectOption(teamId);
      await expect(candidate).toContainText(/sem reserva/i);
      await candidate
        .getByRole("combobox", { name: /decis/i })
        .selectOption("APPROVED");
      await expect(candidate).toContainText("Convite não enviado");
      assert.equal(emails, 0, "Aceitar não envia e-mail.");
      assert(changes.includes("APPROVED") && changes.includes("team"));
      await page.screenshot({
        path: `.local/screenshots/review-registrations-${screenLabel}.png`,
        fullPage: true,
      });
      if (mobile) {
        await page
          .getByText("Daniel Lima", { exact: true })
          .scrollIntoViewIfNeeded();
        await expect(search).toBeInViewport();
        await expect(
          page.getByRole("button", { name: /^Filtros(?:,|$)/ }),
        ).toBeInViewport();
      }
      await candidate.getByRole("button", { name: /ficha/i }).click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("heading", { name: "Ágata Silva" }),
      ).toBeVisible();
      await expect(
        dialog.getByRole("heading", { name: "Ágata Silva", exact: true }),
      ).toHaveCount(1);
      for (const title of [
        "Dados pessoais e contato",
        "Participação e respostas",
        "Contato de emergência",
        "Histórico e vínculo",
      ]) {
        await expect(
          dialog.getByRole("button", { name: title, exact: true }),
        ).toHaveAttribute("aria-expanded", "false");
      }
      for (const title of ["Departamento e decisão", "Convite e presença"]) {
        await expect(
          dialog.getByRole("button", { name: title, exact: true }),
        ).toHaveAttribute("aria-expanded", String(mobile));
      }
      if (mobile) {
        const summary = dialog.getByRole("region", {
          name: "Resumo da inscrição",
        });
        await expect(summary).toContainText("Decisão gravada");
        await expect(summary).toContainText("Aceita");
        await expect(summary).toContainText("SECRETARIA");
        await expect(
          summary.getByRole("button", { name: "Editar ficha" }),
        ).toBeVisible();
        await expect(
          dialog.getByRole("button", { name: "Anexar comprovante" }),
        ).toBeVisible();
      }
      for (const value of [
        "44988776655",
        "privado@example.test",
        "123.456.789-09",
        "Rua de Testes, 123",
        "Contato de Emergência Fictício",
        "Resposta reservada da ficha.",
        "Análise preliminar fictícia.",
      ])
        await expect(dialog.getByText(value, { exact: true })).toBeHidden();
      await expect(
        dialog.getByRole("textbox", { name: "Link do candidato", exact: true }),
      ).toHaveCount(0);
      await expect(
        dialog.getByRole("region", {
          name: "Mensagem para o candidato",
          exact: true,
        }),
      ).toBeHidden();
      await page.screenshot({
        path: `.local/screenshots/review-detail-initial-${screenLabel}.png`,
        fullPage: false,
      });
      const personalSection = dialog.getByRole("button", {
        name: "Dados pessoais e contato",
        exact: true,
      });
      await personalSection.click();
      await expect(
        dialog.getByText("privado@example.test", { exact: true }),
      ).toBeVisible();
      await expect(
        dialog.getByText("123.456.789-09", { exact: true }),
      ).toBeVisible();
      await personalSection.click();
      await expect(
        dialog.getByText("privado@example.test", { exact: true }),
      ).toBeHidden();
      const answersSection = dialog.getByRole("button", {
        name: "Participação e respostas",
        exact: true,
      });
      await answersSection.click();
      await expect(
        dialog.getByText("Resposta reservada da ficha.", { exact: true }),
      ).toBeVisible();
      await answersSection.click();
      const emergencySection = dialog.getByRole("button", {
        name: "Contato de emergência",
        exact: true,
      });
      await emergencySection.click();
      await expect(
        dialog.getByText("Contato de Emergência Fictício", { exact: true }),
      ).toBeVisible();
      await emergencySection.click();
      const historySection = dialog.getByRole("button", {
        name: "Histórico e vínculo",
        exact: true,
      });
      await historySection.click();
      await expect(
        dialog.getByText("Análise preliminar fictícia.", { exact: true }),
      ).toBeVisible();
      await historySection.click();
      const decisionSection = dialog.getByRole("button", {
        name: "Departamento e decisão",
        exact: true,
      });
      if (!mobile) await decisionSection.click();
      await expect(dialog.getByLabel("Alocar em departamento")).toHaveValue(
        teamId,
      );
      await expect(
        dialog.getByLabel("Decisão sobre a candidatura"),
      ).toHaveValue(
        await candidate.getByRole("combobox", { name: /decis/i }).inputValue(),
      );
      await expect(
        dialog
          .getByLabel("Decisão sobre a candidatura")
          .locator("option:checked"),
      ).toHaveText("Aceita");
      await expect(
        dialog.getByRole("button", { name: "Salvar decisão" }),
      ).toBeDisabled();
      await page.screenshot({
        path: `.local/screenshots/review-detail-expanded-${screenLabel}.png`,
        fullPage: false,
      });
      await dialog
        .getByLabel("Decisão sobre a candidatura")
        .selectOption("WAITLIST");
      await decisionSection.click();
      await expect(
        dialog.getByLabel("Decisão sobre a candidatura"),
      ).toBeHidden();
      await decisionSection.click();
      await expect(
        dialog.getByLabel("Decisão sobre a candidatura"),
      ).toHaveValue("WAITLIST");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await page.getByRole("button", { name: "Continuar editando" }).click();
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Descartar e fechar" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(
        candidate.getByRole("button", { name: /ficha/i }),
      ).toBeFocused();
      await importedCandidate
        .getByRole("button", {
          name: "Abrir ficha de Bruno Souza",
          exact: true,
        })
        .click();
      const importedDialog = page.getByRole("dialog");
      await expect(
        importedDialog.getByRole("heading", {
          name: "Bruno Souza",
          exact: true,
        }),
      ).toHaveCount(1);
      const importSection = importedDialog.getByRole("button", {
        name: "Importação e pendências",
        exact: true,
      });
      await expect(importSection).toHaveAttribute("aria-expanded", "false");
      await expect(
        importedDialog.getByText("Resposta original reservada.", {
          exact: true,
        }),
      ).toBeHidden();
      await importedDialog
        .getByRole("button", { name: "Ver informações pendentes", exact: true })
        .click();
      await expect(importSection).toHaveAttribute("aria-expanded", "true");
      await expect(importSection).toBeFocused();
      await expect(
        importedDialog.getByText("Adicionar foto do participante.", {
          exact: true,
        }),
      ).toBeVisible();
      await page.screenshot({
        path: `.local/screenshots/review-import-pending-section-${screenLabel}.png`,
        fullPage: false,
      });
      await importSection.click();
      const guardianSection = importedDialog.getByRole("button", {
        name: "Responsável e autorização",
        exact: true,
      });
      const guardianPanel = importedDialog.getByRole("region", {
        name: "Responsável e autorização",
        exact: true,
      });
      await expect(guardianSection).toHaveAttribute(
        "aria-expanded",
        String(mobile),
      );
      await expect(
        importedDialog.getByRole("textbox", {
          name: "Link do responsável",
          exact: true,
        }),
      ).toHaveCount(0);
      if (!mobile) await guardianSection.click();
      const guardianWhatsApp = guardianPanel.getByRole("link", {
        name: "Enviar autorização pelo WhatsApp ao responsável",
        exact: true,
      });
      await expect(guardianWhatsApp).toBeVisible();
      await expect(
        guardianPanel.getByRole("button", {
          name: "Copiar link do responsável",
          exact: true,
        }),
      ).toBeVisible();
      const beforeGuardianRenew = guardianRenewals;
      await guardianPanel
        .getByRole("button", { name: "Renovar link", exact: true })
        .click();
      await expect(
        guardianPanel.getByRole("button", {
          name: "Confirmar renovação",
          exact: true,
        }),
      ).toBeVisible();
      assert.equal(guardianRenewals, beforeGuardianRenew);
      await guardianPanel
        .getByRole("button", { name: "Manter link atual", exact: true })
        .click();
      assert.equal(guardianRenewals, beforeGuardianRenew);
      await guardianSection.click();
      const importedHistory = importedDialog.getByRole("button", {
        name: "Histórico e vínculo",
        exact: true,
      });
      await importedHistory.click();
      const linkEmail = importedDialog.getByRole("textbox", {
        name: /^E-mail verificado da conta/,
      });
      await linkEmail.fill("novo-vinculo@example.test");
      await importedHistory.click();
      await importedHistory.click();
      await expect(linkEmail).toHaveValue("novo-vinculo@example.test");
      await linkEmail.fill("");
      await page.keyboard.press("Escape");
      await expect(importedDialog).toHaveCount(0);
      await candidate
        .getByRole("button", {
          name: "Copiar link do candidato Ágata Silva",
          exact: true,
        })
        .click();
      await expect
        .poll(() => page.evaluate(() => window.__fixtureClipboard))
        .toBe(notices.get(rows[0].id).shortLink);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      assert.equal(
        notices.get(rows[0].id).whatsappSentAt,
        null,
        "Copiar o link não registra envio.",
      );
      const shareName = "Enviar convite por WhatsApp para Ágata Silva";
      const preparedLink = candidate.getByRole("link", {
        name: shareName,
        exact: true,
      });
      const tabsBeforePreparation = context.pages().length;
      noticeReadFailures.add(rows[0].id);
      await candidate
        .getByRole("button", { name: shareName, exact: true })
        .click();
      await expect(candidate.getByRole("alert")).toContainText(
        "Falha fictícia ao preparar o convite",
      );
      await expect(preparedLink).toHaveCount(0);
      assert.equal(
        context.pages().length,
        tabsBeforePreparation,
        "Falha ao preparar não abre uma aba em branco.",
      );
      await candidate
        .getByRole("button", { name: shareName, exact: true })
        .click();
      await expect(preparedLink).toHaveAttribute(
        "href",
        notices.get(rows[0].id).whatsappLink,
      );
      await expect(candidate.getByRole("alert")).toHaveCount(0);
      await expect(candidate).toContainText(
        "Mensagem pronta. Toque no WhatsApp para abrir.",
      );
      await expect(preparedLink).toHaveAttribute("target", "_blank");
      await expect(preparedLink).toHaveAttribute("rel", /noopener/);
      await expect(preparedLink).toHaveAttribute("rel", /noreferrer/);
      assert.equal(
        context.pages().length,
        tabsBeforePreparation,
        "O primeiro toque prepara o link sem abrir outra aba.",
      );
      await expect(
        candidate.getByRole("button", { name: /Marcar como enviado/i }),
      ).toHaveCount(0);
      assert.equal(notices.get(rows[0].id).whatsappSentAt, null);
      await search.fill("bruno");
      await expect(page.getByText("Ágata Silva", { exact: true })).toHaveCount(
        0,
      );
      await importedCandidate
        .getByRole("button", {
          name: "Enviar convite por WhatsApp para Bruno Souza",
          exact: true,
        })
        .click();
      const brunoLink = importedCandidate.getByRole("link", {
        name: "Enviar convite por WhatsApp para Bruno Souza",
        exact: true,
      });
      await expect(brunoLink).toHaveAttribute(
        "href",
        notices.get(rows[1].id).whatsappLink,
      );
      assert(
        new URL(await brunoLink.getAttribute("href")).searchParams
          .get("text")
          .includes("Bruno Souza"),
      );
      assert(
        !new URL(await brunoLink.getAttribute("href")).searchParams
          .get("text")
          .includes("Ágata Silva"),
      );
      assert.equal(
        context.pages().length,
        tabsBeforePreparation,
        "Preparar outro candidato continua sem abrir abas.",
      );
      await search.fill("");
      await expect(
        page.getByText("Ágata Silva", { exact: true }),
      ).toBeVisible();
      await expect(preparedLink).toHaveCount(0);
      await candidate
        .getByRole("button", { name: shareName, exact: true })
        .click();
      await expect(preparedLink).toHaveAttribute(
        "href",
        notices.get(rows[0].id).whatsappLink,
      );
      // Advance only the browser's wall clock to exercise expiry during the
      // second gesture; no real waiting, backend mutation or message is needed.
      await page.clock.setFixedTime(new Date("2029-01-01T12:00:00.000Z"));
      if (mobile) await preparedLink.tap();
      else await preparedLink.click();
      await expect(candidate.getByRole("alert")).toContainText(/expir/i);
      assert.equal(
        context.pages().length,
        tabsBeforePreparation,
        "Um link que expirou entre os toques não abre aba.",
      );
      assert.equal(notices.get(rows[0].id).whatsappSentAt, null);
      await page.clock.setFixedTime(new Date());
      await candidate
        .getByRole("button", { name: shareName, exact: true })
        .click();
      await expect(preparedLink).toHaveAttribute(
        "href",
        notices.get(rows[0].id).whatsappLink,
      );
      assert.equal(context.pages().length, tabsBeforePreparation);
      await page.screenshot({
        path: `.local/screenshots/review-whatsapp-prepared-${screenLabel}.png`,
        fullPage: true,
        animations: "disabled",
      });
      const popupPromise = context.waitForEvent("page");
      if (mobile) await preparedLink.tap();
      else await preparedLink.click();
      const whatsappPage = await popupPromise;
      await expect(whatsappPage).toHaveURL(
        notices.get(rows[0].id).whatsappLink,
      );
      assert.equal(
        await whatsappPage.evaluate(() => window.opener === null),
        true,
      );
      await whatsappPage.close();
      assert.equal(context.pages().length, tabsBeforePreparation);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(candidate).toContainText(
        "Abertura solicitada. Após enviar a mensagem, marque como enviado.",
      );
      assert.equal(notices.get(rows[0].id).whatsappSentAt, null);
      await candidate
        .getByRole("button", { name: /Marcar como enviado/i })
        .click();
      await expect(candidate).toContainText("Aguardando resposta");
      await candidate
        .getByRole("button", {
          name: "Aguardando resposta: Ágata Silva",
          exact: true,
        })
        .click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(
        page.getByRole("dialog").getByText(/Envio pelo WhatsApp registrado/),
      ).toBeVisible();
      const inviteDialog = page.getByRole("dialog");
      await expect(
        inviteDialog.getByRole("textbox", {
          name: "Link do candidato",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        inviteDialog.getByRole("region", {
          name: "Mensagem para o candidato",
          exact: true,
        }),
      ).toBeHidden();
      await inviteDialog
        .getByRole("button", { name: "Ver mensagem", exact: true })
        .click();
      await expect(
        inviteDialog.getByRole("region", {
          name: "Mensagem para o candidato",
          exact: true,
        }),
      ).toContainText(notices.get(rows[0].id).message);
      await inviteDialog
        .getByRole("button", { name: "Ocultar mensagem", exact: true })
        .click();
      await expect(
        inviteDialog.getByRole("region", {
          name: "Mensagem para o candidato",
          exact: true,
        }),
      ).toBeHidden();
      await page.evaluate(() => {
        navigator.clipboard.writeText = async () => {
          throw new Error("Clipboard indisponível no teste");
        };
      });
      await inviteDialog
        .getByRole("button", { name: "Copiar link do candidato", exact: true })
        .click();
      await expect(
        inviteDialog.getByRole("button", {
          name: "Exibir link para copiar manualmente",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        inviteDialog.getByRole("textbox", {
          name: "Link do candidato",
          exact: true,
        }),
      ).toHaveCount(0);
      await inviteDialog
        .getByRole("button", {
          name: "Exibir link para copiar manualmente",
          exact: true,
        })
        .click();
      await expect(
        inviteDialog.getByRole("textbox", {
          name: "Link do candidato",
          exact: true,
        }),
      ).toHaveValue(notices.get(rows[0].id).shortLink);
      await page.evaluate(() => {
        navigator.clipboard.writeText = async (value) => {
          window.__fixtureClipboard = value;
        };
      });
      const beforeNoticeRenew = noticeRenewals;
      await inviteDialog
        .getByRole("button", { name: "Renovar link", exact: true })
        .click();
      await expect(
        inviteDialog.getByRole("button", {
          name: "Confirmar renovação",
          exact: true,
        }),
      ).toBeVisible();
      assert.equal(
        noticeRenewals,
        beforeNoticeRenew,
        "Pedir renovação não pode invalidar o link imediatamente.",
      );
      await inviteDialog
        .getByRole("button", { name: "Manter link atual", exact: true })
        .click();
      assert.equal(noticeRenewals, beforeNoticeRenew);
      await inviteDialog
        .getByRole("button", { name: "Renovar link", exact: true })
        .click();
      await inviteDialog
        .getByRole("button", { name: "Confirmar renovação", exact: true })
        .click();
      await expect.poll(() => noticeRenewals).toBe(beforeNoticeRenew + 1);
      await page.keyboard.press("Escape");
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: `.local/screenshots/review-quick-share-${screenLabel}.png`,
        fullPage: true,
      });
      if (mobile) {
        for (const name of [
          "Enviar convite por WhatsApp para Ágata Silva",
          "Copiar link do candidato Ágata Silva",
        ]) {
          const actionBounds = await candidate
            .getByLabel(name, { exact: true })
            .boundingBox();
          assert(
            actionBounds &&
              actionBounds.width >= 44 &&
              actionBounds.height >= 44 &&
              actionBounds.height <= 80,
            "Compartilhamento precisa de botões legíveis e área de toque adequada.",
          );
        }
      }
      notices.get(rows[0].id).confirmedAt = new Date().toISOString();
      await openFilters();
      await page
        .getByRole("button", { name: /atualizar (lista|inscri)/i })
        .click();
      await closeFilters();
      await expect(candidate).toContainText("Vou participar");
      notices.get(rows[1].id).confirmedAt = new Date().toISOString();
      await importedCandidate
        .getByRole("combobox", { name: /Decisão de/ })
        .selectOption("CONFIRMED");
      await expect(
        importedCandidate.getByRole("combobox", { name: /Decisão de/ }),
      ).toHaveValue("CONFIRMED");
      assert.equal(rows[1].status, "CONFIRMED");
      assert.equal(
        rows[1].importData.pending.length,
        2,
        "Confirmar vaga não apaga pendências.",
      );
      await expect(
        importedCandidate.getByRole("button", {
          name: "Ver pendências de Bruno Souza",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        importedCandidate.getByLabel(/Enviar convite por WhatsApp/),
      ).toBeEnabled();
      await page.screenshot({
        path: `.local/screenshots/review-presence-${screenLabel}.png`,
        fullPage: true,
      });
      await candidate
        .getByRole("combobox", { name: /Decisão de/ })
        .selectOption("RECEIVED");
      await expect(
        candidate.getByRole("combobox", { name: /Decisão de/ }),
      ).toHaveValue("RECEIVED");
      await expect(
        candidate.getByRole("combobox", { name: /Departamento de/ }),
      ).toHaveValue(teamId);
      await expect(candidate).toContainText("Indicado — sem reserva");
      await expect(
        candidate.getByRole("button", { name: /Enviar convite por WhatsApp/ }),
      ).toHaveAttribute("aria-disabled", "true");
      assert.equal(
        notices.get(rows[0].id).active,
        false,
        "Reabrir invalida o convite anterior.",
      );
      await candidate
        .getByRole("combobox", { name: /Decisão de/ })
        .selectOption("REVIEW");
      await expect(
        candidate.getByRole("combobox", { name: /Decisão de/ }),
      ).toHaveValue("REVIEW");
      await candidate
        .getByRole("combobox", { name: /Decisão de/ })
        .selectOption("APPROVED");
      await expect(candidate).toContainText("Convite não enviado");
      assert.equal(
        notices.get(rows[0].id).confirmedAt,
        null,
        "O novo aceite não reutiliza presença anterior.",
      );
      assert.equal(
        emails,
        0,
        "Corrigir decisões não envia e-mail automaticamente.",
      );
      await page.screenshot({
        path: `.local/screenshots/review-reopened-${screenLabel}.png`,
        fullPage: true,
      });
      await page.goto(
        `${target}/organizacao/${orgId}/inscricoes?inscricao=${rows[0].id}`,
      );
      await expect(
        page.getByRole("dialog").getByRole("heading", { name: "Ágata Silva" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "A página não pode ter rolagem horizontal.",
      );
      testingResponseFilters = true;
      await page.goto(
        `${target}/organizacao/${orgId}/inscricoes?evento=${eventId}&campaign=${campaignId}&q=ficticia&sort=NAME_DESC&page=2`,
      );
      await expect(page.locator("tbody tr .review-person strong")).toHaveCount(
        25,
      );
      await expect(page).toHaveURL((url) => !url.searchParams.has("page"));
      const campFilter = page.getByRole("combobox", {
        name: "Participação no acampamento",
        exact: true,
      });
      const spiritualityFilter = page.getByRole("combobox", {
        name: "Espiritualidade",
        exact: true,
      });
      const openResponseFilters = async () => {
        const trigger = page.getByRole("button", {
          name: mobile ? /^Filtros(?:,|$)/ : "Filtros",
          exact: !mobile,
        });
        await expect(trigger).toBeVisible();
        if ((await trigger.getAttribute("aria-expanded")) !== "true")
          await trigger.click();
        await expect(campFilter).toBeVisible();
      };
      const assertResponseQuery = async (presence, spirituality) => {
        await expect
          .poll(() => new URL(page.url()).searchParams.get("presence") ?? "")
          .toBe(presence);
        await expect
          .poll(
            () => new URL(page.url()).searchParams.get("spirituality") ?? "",
          )
          .toBe(spirituality);
        const params = new URL(page.url()).searchParams;
        assert.equal(params.get("q"), "ficticia");
        assert.equal(
          params.get("page"),
          null,
          "Mudar a resposta reinicia os lotes.",
        );
        await expect
          .poll(() =>
            queries.some((query) => {
              const apiParams = new URLSearchParams(query);
              return (
                (apiParams.get("presence") ?? "") === presence &&
                (apiParams.get("spirituality") ?? "") === spirituality &&
                apiParams.get("page") === "1" &&
                apiParams.get("q") === "ficticia"
              );
            }),
          )
          .toBe(true);
      };
      const assertResponseDetail = async (
        row,
        campAnswer,
        spiritualityAnswer,
        screenshot,
      ) => {
        await page
          .getByRole("button", {
            name: `Abrir ficha de ${row.person.name}`,
            exact: true,
          })
          .click();
        const responseDialog = page.getByRole("dialog");
        await responseDialog
          .getByRole("button", {
            name: "Participação e respostas",
            exact: true,
          })
          .click();
        const answers = responseDialog.locator(
          ".registration-detail-invitation-answers",
        );
        await expect(
          answers.getByRole("heading", {
            name: "Respostas ao convite",
            exact: true,
          }),
        ).toBeVisible();
        const camp = answers
          .locator("dt")
          .filter({ hasText: /^Participação no acampamento$/ })
          .locator("..");
        const spirituality = answers
          .locator("dt")
          .filter({ hasText: /^Participação na espiritualidade$/ })
          .locator("..");
        await expect(camp.locator("dd strong")).toHaveText(campAnswer);
        await expect(spirituality.locator("dd strong")).toHaveText(
          spiritualityAnswer,
        );
        await expect(spirituality).toContainText("14/11/2026");
        if (campAnswer !== "Não respondeu")
          await expect(camp).toContainText("Respondido em");
        if (spiritualityAnswer !== "Não respondeu")
          await expect(spirituality).toContainText("Respondido em");
        await answers.scrollIntoViewIfNeeded();
        if (screenshot)
          await page.screenshot({
            path: `.local/screenshots/review-invitation-answers-${screenshot}-${screenLabel}.png`,
            fullPage: false,
            animations: "disabled",
          });
        await page.keyboard.press("Escape");
        await expect(responseDialog).toHaveCount(0);
        await expect
          .poll(() => new URL(page.url()).searchParams.has("inscricao"))
          .toBe(false);
      };
      await openResponseFilters();
      await campFilter.selectOption("SEM_RESPOSTA");
      await assertResponseQuery("SEM_RESPOSTA", "");
      assert.equal(new URL(page.url()).searchParams.get("sort"), "NAME_DESC");
      await closeFilters();
      await expect(page.locator("tbody tr .review-person strong")).toHaveText([
        filteringRows[3].person.name,
        filteringRows[2].person.name,
      ]);
      await openResponseFilters();
      await spiritualityFilter.selectOption("SEM_RESPOSTA");
      await assertResponseQuery("SEM_RESPOSTA", "SEM_RESPOSTA");
      await closeFilters();
      await expect(page.locator("tbody tr .review-person strong")).toHaveText([
        filteringRows[2].person.name,
      ]);
      await page.reload();
      await openResponseFilters();
      await expect(campFilter).toHaveValue("SEM_RESPOSTA");
      await expect(spiritualityFilter).toHaveValue("SEM_RESPOSTA");
      await spiritualityFilter.evaluate((element) =>
        element.scrollIntoView({ block: "center", behavior: "instant" }),
      );
      await expect(spiritualityFilter).toBeInViewport();
      await page.screenshot({
        path: `.local/screenshots/review-response-filters-${screenLabel}.png`,
        fullPage: !mobile,
        animations: "disabled",
      });
      await closeFilters();
      await assertResponseDetail(
        filteringRows[2],
        "Não respondeu",
        "Não respondeu",
        "pending",
      );
      await openResponseFilters();
      await campFilter.selectOption("VOU");
      await assertResponseQuery("VOU", "SEM_RESPOSTA");
      await spiritualityFilter.selectOption("NAO");
      await assertResponseQuery("VOU", "NAO");
      await closeFilters();
      await expect(page.locator("tbody tr .review-person strong")).toHaveCount(
        0,
      );
      await openResponseFilters();
      await campFilter.selectOption("NAO_IREI");
      await assertResponseQuery("NAO_IREI", "NAO");
      await closeFilters();
      await expect(page.locator("tbody tr .review-person strong")).toHaveText([
        filteringRows[1].person.name,
      ]);
      await assertResponseDetail(
        filteringRows[1],
        "Não irei",
        "Não",
        "declined",
      );
      await openResponseFilters();
      await campFilter.selectOption("VOU");
      await assertResponseQuery("VOU", "NAO");
      await spiritualityFilter.selectOption("SIM");
      await assertResponseQuery("VOU", "SIM");
      await closeFilters();
      await expect(page.locator("tbody tr .review-person strong")).toHaveCount(
        22,
      );
      await expect(
        page.getByRole("button", { name: "Carregar mais inscrições" }),
      ).toHaveCount(0);
      await assertResponseDetail(
        filteringRows[0],
        "Vou participar",
        "Sim",
        "confirmed",
      );
      await openResponseFilters();
      await campFilter.selectOption("SEM_RESPOSTA");
      await assertResponseQuery("SEM_RESPOSTA", "SIM");
      await closeFilters();
      await expect(page.locator("tbody tr .review-person strong")).toHaveText([
        filteringRows[3].person.name,
      ]);
      await assertResponseDetail(filteringRows[3], "Não respondeu", "Sim");
      await openResponseFilters();
      if (mobile)
        await page
          .getByRole("button", { name: "Limpar filtros", exact: true })
          .click();
      else {
        await campFilter.selectOption("");
        await assertResponseQuery("", "SIM");
        await spiritualityFilter.selectOption("");
      }
      await expect(campFilter).toHaveValue("");
      await expect(spiritualityFilter).toHaveValue("");
      await assertResponseQuery("", "");
      await closeFilters();
      await expect(page.locator("tbody tr .review-person strong")).toHaveCount(
        25,
      );
      const teamQueryStart = queries.length;
      await page.goto(
        `${target}/organizacao/${orgId}/inscricoes?evento=${eventId}&campaign=${campaignId}&q=ficticia&sort=NAME_DESC&page=2`,
      );
      await expect(page.locator("tbody tr .review-person strong")).toHaveCount(
        25,
      );
      await expect(page).toHaveURL((url) => !url.searchParams.has("page"));
      const teamFilter = page.getByRole("combobox", {
        name: "Equipe/departamento",
        exact: true,
      });
      const assertTeamQuery = async (
        team,
        presence = "",
        spirituality = "",
        preserveSort = true,
      ) => {
        await expect
          .poll(() => new URL(page.url()).searchParams.get("team") ?? "")
          .toBe(team);
        await expect
          .poll(() => new URL(page.url()).searchParams.get("presence") ?? "")
          .toBe(presence);
        await expect
          .poll(
            () => new URL(page.url()).searchParams.get("spirituality") ?? "",
          )
          .toBe(spirituality);
        const params = new URL(page.url()).searchParams;
        assert.equal(params.get("q"), "ficticia");
        if (preserveSort) assert.equal(params.get("sort"), "NAME_DESC");
        assert.equal(
          params.get("page"),
          null,
          "Mudar a equipe reinicia os lotes.",
        );
        await expect
          .poll(() =>
            queries.slice(teamQueryStart).some((query) => {
              const apiParams = new URLSearchParams(query);
              return (
                (apiParams.get("teamId") ?? "") === team &&
                !apiParams.has("team") &&
                (apiParams.get("presence") ?? "") === presence &&
                (apiParams.get("spirituality") ?? "") === spirituality &&
                apiParams.get("page") === "1" &&
                apiParams.get("q") === "ficticia"
              );
            }),
          )
          .toBe(true);
      };
      await openResponseFilters();
      await expect(teamFilter.locator("option")).toHaveText([
        "Todos",
        "Sem departamento",
        "SECRETARIA",
      ]);
      await teamFilter.selectOption(teamId);
      await assertTeamQuery(teamId);
      await closeFilters();
      await expect(page.locator("tbody tr .review-person strong")).toHaveText([
        filteringRows[2].person.name,
        filteringRows[0].person.name,
      ]);
      const indicated = page.locator("tr").filter({
        has: page.getByText(filteringRows[2].person.name, { exact: true }),
      });
      await expect(indicated).toContainText("Indicado — sem reserva");
      assert.equal(filteringRows[0].status, "APPROVED");
      assert.equal(filteringRows[2].status, "REVIEW");
      await openResponseFilters();
      await teamFilter.evaluate((element) =>
        element.scrollIntoView({ block: "center", behavior: "instant" }),
      );
      await expect(teamFilter).toBeInViewport();
      await page.screenshot({
        path: `.local/screenshots/review-team-filter-${screenLabel}.png`,
        fullPage: !mobile,
        animations: "disabled",
      });
      await campFilter.selectOption("VOU");
      await assertTeamQuery(teamId, "VOU");
      await spiritualityFilter.selectOption("SIM");
      await assertTeamQuery(teamId, "VOU", "SIM");
      await closeFilters();
      await expect(page.locator("tbody tr .review-person strong")).toHaveText([
        filteringRows[0].person.name,
      ]);
      await page.reload();
      await openResponseFilters();
      await expect(teamFilter).toHaveValue(teamId);
      await expect(campFilter).toHaveValue("VOU");
      await expect(spiritualityFilter).toHaveValue("SIM");
      await teamFilter.selectOption("NONE");
      await assertTeamQuery("NONE", "VOU", "SIM");
      await closeFilters();
      await expect(page.locator("tbody tr .review-person strong")).toHaveCount(
        21,
      );
      await expect(
        page.getByText(filteringRows[0].person.name, { exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Carregar mais inscrições" }),
      ).toHaveCount(0);
      await openResponseFilters();
      await campFilter.selectOption("");
      await assertTeamQuery("NONE", "", "SIM");
      await spiritualityFilter.selectOption("");
      await assertTeamQuery("NONE");
      await closeFilters();
      await expect(
        page.getByText("23 inscrições encontradas", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(filteringRows[2].person.name, { exact: true }),
      ).toHaveCount(0);
      await openResponseFilters();
      if (mobile)
        await page
          .getByRole("button", { name: "Limpar filtros", exact: true })
          .click();
      else await teamFilter.selectOption("");
      await expect(teamFilter).toHaveValue("");
      await assertTeamQuery("", "", "", !mobile);
      await closeFilters();
      await expect(
        page.getByText("25 inscrições encontradas", { exact: true }),
      ).toBeVisible();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "Filtros de resposta e ficha não podem criar rolagem horizontal.",
      );

      testingResponseFilters = false;
      const beforeChooserQueries = queries.length;
      await page.goto(
        `${target}/organizacao/${orgId}/inscricoes?evento=${eventId}`,
      );
      await expect(
        page.getByRole("button", {
          name: `Campistas — ${event.name} — 2 inscrições`,
        }),
      ).toBeVisible();
      assert.equal(
        queries.length,
        beforeChooserQueries,
        "Link antigo de evento deve pedir campanha.",
      );
      await page
        .getByRole("button", {
          name: `Campistas — ${event.name} — 2 inscrições`,
        })
        .click();
      const camperRow = page.locator("tbody tr").filter({
        has: page.locator(".review-person strong", {
          hasText: "Campista Ana",
        }),
      });
      await expect(camperRow).toBeVisible();
      await editPhoto("Campista Ana");
      if (mobile) await expandAllCardActions.click();
      assert.equal(
        new URL(page.url()).searchParams.get("campaign"),
        camperCampaignId,
      );
      const camperTeam = camperRow.getByRole("combobox", {
        name: "Equipe de Campista Ana",
      });
      await expect(
        camperTeam.locator("option", { hasText: "EQUIPE AZUL" }),
      ).toHaveCount(1);
      await expect(
        camperTeam.locator("option", { hasText: "SECRETARIA" }),
      ).toHaveCount(0);
      await camperTeam.selectOption(camperTeamId);
      await expect(camperTeam).toHaveValue(camperTeamId);
      await expect(camperRow).toContainText("Indicado — sem reserva");
      await camperTeam.selectOption("");
      const camperDecision = camperRow.getByRole("combobox", {
        name: "Decisão de Campista Ana",
      });
      await camperDecision.selectOption("APPROVED");
      await expect(camperDecision).toHaveValue("APPROVED");
      await camperDecision.selectOption("CONFIRMED");
      await expect(camperDecision).toHaveValue("CONFIRMED");
      await expect(camperTeam.locator('option[value=""]')).toBeEnabled();
      await camperTeam.selectOption(camperTeamId);
      await expect(camperTeam).toHaveValue(camperTeamId);
      await camperTeam.selectOption("");
      await expect(camperTeam).toHaveValue("");
      await page
        .getByRole("button", {
          name: mobile ? /^Filtros(?:,|$)/ : "Filtros",
          exact: !mobile,
        })
        .click();
      await expect(
        page.getByRole("combobox", { name: "Equipe", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: "Campanha", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("combobox", { name: "Espiritualidade", exact: true }),
      ).toHaveCount(0);
      await closeFilters();
      await page.screenshot({
        path: `.local/screenshots/review-campers-${screenLabel}.png`,
        fullPage: true,
      });
      await page.goto(
        `${target}/organizacao/${orgId}/inscricoes?evento=${otherEventId}&campaign=${campaignId}&inscricao=${camperRows[0].id}`,
      );
      await expect(
        page
          .getByRole("dialog")
          .getByRole("heading", { name: "Campista Ana", exact: true }),
      ).toBeVisible();
      await expect
        .poll(() => new URL(page.url()).searchParams.get("evento"))
        .toBe(eventId);
      await expect
        .poll(() => new URL(page.url()).searchParams.get("campaign"))
        .toBe(camperCampaignId);
      await page.keyboard.press("Escape");

      assert.deepEqual(errors, []);
      console.log(
        `Inscrições ${screenLabel}: respostas, filtro por equipe ou departamento, URL, recarga e limpeza de filtros aprovados.`,
      );
    } catch (error) {
      if (errors.length) console.error(errors);
      await page.screenshot({
        path: `.local/screenshots/review-error-${screenshotLabel}.png`,
        fullPage: true,
      });
      throw error;
    } finally {
      await context.close();
      receiptUploadServer?.close();
    }
  }
} finally {
  await browser?.close();
  await androidDevice?.close();
}
