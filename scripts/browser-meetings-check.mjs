import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, expect } from "@playwright/test";
import sharp from "sharp";

// Somente serviços fictícios: nunca envia presença, cargos ou reuniões à produção.
const target = process.env.PREVIEW_URL ?? "http://127.0.0.1:5174";
const origin = new URL(target).origin;
const photoImage = await sharp(
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#d5d1ed"/><circle cx="100" cy="75" r="40" fill="#7564bb"/><path d="M20 200v-30a80 65 0 0 1 160 0v30" fill="#7564bb"/></svg>',
  ),
)
  .png()
  .toBuffer();
const photoPreview = "https://photos.meetings.invalid/participant.png";
assert(["127.0.0.1", "localhost"].includes(new URL(target).hostname));
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const orgId = id(1),
  eventId = id(2),
  departmentId = id(3),
  camperTeamId = id(4),
  kitchenId = id(7),
  recreationId = id(8);
const authHost = "auth.meetings.invalid";
const user = {
  id: id(5),
  email: "gestor@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
};
const now = Math.floor(Date.now() / 1000);
const session = {
  access_token: [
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
  ].join("."),
  refresh_token: "fixture",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: now + 3600,
  user,
};
const organization = {
  id: orgId,
  name: "Comunidade fictícia de reuniões",
  city: "Loanda",
  state: "PR",
  kind: "PARISH",
  active: true,
};
const membership = {
  id: id(6),
  organizationId: orgId,
  accountId: user.id,
  organization,
  role: "ORGANIZER",
  active: true,
  healthEventIds: [],
};
const groups = [
  {
    key: "COORDINATORS",
    groupKind: "COORDINATORS",
    departmentId: null,
    camperTeamId: null,
    label: "Coordenação do evento",
  },
  {
    key: `DEPARTMENT:${departmentId}`,
    groupKind: "DEPARTMENT",
    departmentId,
    camperTeamId: null,
    label: "SECRETARIA",
  },
  {
    key: `DEPARTMENT:${kitchenId}`,
    groupKind: "DEPARTMENT",
    departmentId: kitchenId,
    camperTeamId: null,
    label: "COZINHA",
  },
  {
    key: `DEPARTMENT:${recreationId}`,
    groupKind: "DEPARTMENT",
    departmentId: recreationId,
    camperTeamId: null,
    label: "RECREAÇÃO",
  },
  {
    key: `CAMPER_TEAM:${camperTeamId}`,
    groupKind: "CAMPER_TEAM",
    departmentId: null,
    camperTeamId,
    label: "Equipe Verde",
  },
];
const candidates = [
  ["Júlia de Teste", "SECRETARIA", departmentId],
  ["Fábio Importado", "SECRETARIA", departmentId],
  ["Marta de Teste", "COZINHA", kitchenId],
  ["Paulo de Teste", "RECREAÇÃO", recreationId],
].map(([name, groupLabel, departmentId], i) => ({
  identityKey: `person:${id(20 + i)}`,
  name,
  protocol: `INS-FICTICIO-${i + 1}`,
  groupLabel,
  departmentId,
}));
const selectedGroups = (departmentIds) =>
  groups.filter((group) => departmentIds.includes(group.departmentId));
const rosterFor = (departmentIds) => {
  const labels = new Set(selectedGroups(departmentIds).map((g) => g.label));
  return candidates.filter((person) => labels.has(person.groupLabel));
};
const addition = {
  identityKey: `person:${id(25)}`,
  name: "Novo participante fictício",
  protocol: "INS-FICTICIO-4",
  groupLabel: "SECRETARIA",
  departmentId,
};
const permissions = [
  "event.read",
  "meeting.read",
  "meeting.manage",
  "organization.manage",
  "registration.read",
];
const browser = await chromium.launch({
  headless: true,
  ...(process.platform === "win32"
    ? {
        executablePath:
          process.env.CHROME_PATH ??
          "C:/Program Files/Google/Chrome/Application/chrome.exe",
      }
    : {}),
});
mkdirSync(".local/screenshots", { recursive: true });
try {
  for (const width of [1536, 430, 390, 320]) {
    const context = await browser.newContext({
      viewport: { width, height: width < 800 ? 900 : 1000 },
      isMobile: width < 800,
      hasTouch: width < 800,
      timezoneId: "America/Los_Angeles",
    });
    await context.addInitScript(
      (value) =>
        localStorage.setItem("sb-auth-auth-token", JSON.stringify(value)),
      session,
    );
    const failures = [],
      state = {
        meetings: [],
        gallery: new Map(),
        sequence: 100,
        conflict: false,
        metadataAllowed: true,
        limitedDepartment: null,
        displaced: false,
        changes: [],
        attendanceRequests: [],
        fullRosterRequests: 0,
      };
    const event = {
      id: eventId,
      slug: "3-fac-2027",
      organizationId: orgId,
      name: "Evento fictício de reuniões",
      startsAt: "2027-02-05",
      endsAt: "2027-02-09",
      status: "PUBLISHED",
      city: "Loanda",
      campaigns: [],
      teams: [],
      type: { name: "FAC" },
    };
    const base = `/api/v1/organizations/${orgId}/events/${eventId}`;
    const history = (detail, action, before = {}, after = {}) =>
      detail.history.unshift({
        id: id(++state.sequence),
        action,
        actorName: "Gestor fictício",
        createdAt: new Date().toISOString(),
        details: { before, after },
      });
    const counts = (detail) => {
      const active = detail.attendees.filter((p) => !p.excludedAt);
      detail.meeting.counts = {
        total: active.length,
        present: active.filter((p) => p.presence === "PRESENT").length,
        absent: active.filter((p) => p.presence === "ABSENT").length,
        notMarked: active.filter((p) => p.presence === "NOT_MARKED").length,
      };
      detail.capabilities = {
        edit: detail.meeting.status === "OPEN",
        editMetadata:
          !state.limitedDepartment &&
          state.metadataAllowed &&
          detail.meeting.status === "OPEN",
        manageMeeting:
          !state.limitedDepartment && detail.meeting.status === "OPEN",
        reopen:
          !state.limitedDepartment && detail.meeting.status === "COMPLETED",
      };
      return detail;
    };
    const visibleDetail = (detail) => {
      if (!state.limitedDepartment) return counts(detail);
      const departments = detail.meeting.departments.filter(
        ({ id }) => id === state.limitedDepartment,
      );
      return counts({
        ...detail,
        meeting: {
          ...detail.meeting,
          departments,
          departmentId: state.limitedDepartment,
          departmentIds: departments.map(({ id }) => id),
          groupLabel: departments.map(({ name }) => name).join(", "),
        },
        attendees: detail.attendees.filter(
          ({ departmentId }) => departmentId === state.limitedDepartment,
        ),
        history: [],
      });
    };
    const foldAttendanceName = (value) =>
      value
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase();
    const attendanceGroup = (person, departments) =>
      departments.some(({ id }) => id === person.departmentId)
        ? person.departmentId
        : "unassigned";
    const attendanceSummary = (detail, changed) => {
      const current = visibleDetail(detail);
      const departments = current.meeting.departments ?? [];
      const active = current.attendees.filter((person) => !person.excludedAt);
      return {
        ...current,
        attendees: changed ? [changed] : [],
        attendanceDepartmentCounts: Object.fromEntries(
          [...departments.map(({ id }) => id), "unassigned"].map((id) => {
            const matching = active.filter(
              (person) => attendanceGroup(person, departments) === id,
            );
            return [
              id,
              {
                total: matching.length,
                present: matching.filter(
                  (person) => person.presence === "PRESENT",
                ).length,
                absent: matching.filter(
                  (person) => person.presence === "ABSENT",
                ).length,
                notMarked: matching.filter(
                  (person) => person.presence === "NOT_MARKED",
                ).length,
              },
            ];
          }),
        ),
        excludedAttendees: current.attendees
          .filter((person) => person.excludedAt)
          .map(({ id, name }) => ({ id, name })),
      };
    };
    const attendee = (candidate) => ({
      ...candidate,
      id: id(++state.sequence),
      presence: "NOT_MARKED",
      notes: "",
      revision: 0,
      markedAt: null,
      excludedAt: null,
      outsideGroup: false,
      photo: {
        available: candidate.name === candidates[0].name,
        editable: true,
        version: candidate.name === candidates[0].name ? id(999) : "none",
      },
    });
    const json = (route, value, status = 200, headers = {}) =>
      route.fulfill({
        status,
        headers,
        contentType: "application/json",
        body: JSON.stringify(value),
      });
    await context.route("**/*", async (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        method = request.method();
      if (request.url() === photoPreview)
        return route.fulfill({ contentType: "image/png", body: photoImage });
      if (url.hostname === authHost) {
        const headers = {
          "access-control-allow-origin": "*",
          "access-control-allow-headers":
            "authorization,apikey,content-type,x-client-info,x-supabase-api-version",
          "access-control-allow-methods": "GET,POST,OPTIONS",
        };
        if (method === "OPTIONS")
          return route.fulfill({ status: 204, headers });
        return json(
          route,
          url.pathname.endsWith("/user") ? user : session,
          200,
          headers,
        );
      }
      if (url.pathname === "/api/v1/config")
        return json(route, {
          supabaseUrl: `https://${authHost}`,
          supabaseAnonKey: "sb_publishable_fixture",
          eventsEnabled: true,
          eventManagementEnabled: true,
          scopedAccessEnabled: true,
          meetingsEnabled: true,
          meetingsReady: true,
        });
      if (url.pathname === "/api/v1/platform-info")
        return json(route, { name: "FAC" });
      if (url.pathname === "/api/v1/me/access")
        return json(route, {
          account: {
            id: user.id,
            email: user.email,
            profile: {},
            platformAdmin: false,
          },
          organizations: [membership],
          scopedAccessEnabled: true,
          scopeOrganizations: [
            {
              organizationId: orgId,
              organization,
              membership,
              authorization: {
                roleLabel: "Organizador",
                scopedRole: null,
                permissions,
                eventPermissions: {},
                visibleEventIds: null,
                departmentIds: [],
                camperTeamIds: [],
                canManageAccess: false,
              },
            },
          ],
        });
      if (url.pathname === `/api/v1/organizations/${orgId}/events`)
        return json(route, [event]);
      if (url.pathname === `${base}/meeting-options`)
        return json(route, { groups });
      if (url.pathname === `${base}/meeting-options/candidates`) {
        const departmentIds = url.searchParams.get("departmentIds")?.split(",");
        const items = departmentIds ? rosterFor(departmentIds) : candidates;
        return json(route, { items, total: items.length });
      }
      if (url.pathname === `${base}/meetings` && method === "GET") {
        const fold = (s) =>
          s
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase();
        const rows = state.meetings
          .filter(
            (d) =>
              (!url.searchParams.get("q") ||
                fold(d.meeting.title).includes(
                  fold(url.searchParams.get("q")),
                )) &&
              (!url.searchParams.get("status") ||
                d.meeting.status === url.searchParams.get("status")),
          )
          .map((d) => visibleDetail(d).meeting);
        return json(route, {
          items: rows,
          total: rows.length,
          page: 1,
          pageSize: 20,
        });
      }
      if (url.pathname === `${base}/meetings` && method === "POST") {
        const body = request.postDataJSON();
        assert.equal(
          body.startsAt,
          "2026-12-15T20:45:00.000Z",
          "A entrada 17:45 de Brasília independe do fuso do navegador.",
        );
        assert.equal(body.groupKind, "DEPARTMENT");
        assert.deepEqual(
          [...body.departmentIds].sort(),
          [departmentId, kitchenId].sort(),
        );
        const departments = selectedGroups(body.departmentIds);
        const detail = {
          meeting: {
            id: id(++state.sequence),
            eventId,
            title: body.title,
            startsAt: body.startsAt,
            timeZone: body.timeZone,
            groupKind: body.groupKind,
            departmentId: body.departmentIds[0],
            departmentIds: body.departmentIds,
            departments: departments.map(({ departmentId, label }) => ({
              id: departmentId,
              name: label,
            })),
            camperTeamId: null,
            groupLabel: departments
              .map((department) => department.label)
              .join(" · "),
            status: "OPEN",
            revision: 0,
            notes: body.notes ?? "",
            counts: {},
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          attendees: rosterFor(body.departmentIds)
            .filter(
              (c) =>
                !body.participantKeys ||
                body.participantKeys.includes(c.identityKey),
            )
            .map(attendee),
          history: [],
          capabilities: { edit: true, editMetadata: true, reopen: false },
        };
        counts(detail);
        history(detail, "MEETING_CREATED");
        state.meetings.push(detail);
        state.changes.push("create");
        return json(route, attendanceSummary(detail), 201);
      }
      if (url.pathname.startsWith(`${base}/meetings/`)) {
        const [meetingId, operation, attendeeId, resource] = url.pathname
          .slice(`${base}/meetings/`.length)
          .split("/");
        const detail = state.meetings.find((d) => d.meeting.id === meetingId);
        assert(detail, `Reunião fictícia reconhecida: ${meetingId}`);
        const summary = url.searchParams.get("attendance") === "summary";
        if (operation === "photos") {
          const items = state.gallery.get(meetingId) ?? [];
          const canManage =
            state.metadataAllowed &&
            !state.limitedDepartment &&
            detail.meeting.status === "OPEN";
          if (method === "GET")
            return json(
              route,
              attendeeId ? { url: photoPreview } : { items, canManage },
            );
          assert(canManage);
          if (method === "POST") {
            assert(
              request
                .headers()
                ["content-type"].startsWith("multipart/form-data"),
            );
            const photo = {
              id: id(++state.sequence),
              createdAt: detail.meeting.startsAt,
            };
            state.gallery.set(meetingId, [photo, ...items]);
            return json(route, photo, 201);
          }
          assert.equal(method, "DELETE");
          state.gallery.set(
            meetingId,
            items.filter(({ id }) => id !== attendeeId),
          );
          return route.fulfill({ status: 204 });
        }
        if (resource === "photo") {
          const person = detail.attendees.find(
            (person) => person.id === attendeeId,
          );
          assert(person);
          assert(
            !state.limitedDepartment ||
              person.departmentId === state.limitedDepartment,
          );
          if (method === "GET") return json(route, { url: photoPreview });
          assert(
            request.headers()["content-type"].startsWith("multipart/form-data"),
          );
          assert.equal(url.searchParams.get("version"), person.photo.version);
          person.photo = {
            available: true,
            editable: true,
            version: id(++state.sequence),
          };
          state.changes.push("photo");
          return json(
            route,
            { id: person.photo.version, url: photoPreview },
            201,
          );
        }
        if (method === "GET" && operation === "attendees") {
          const visible = visibleDetail(detail);
          const departments = visible.meeting.departments ?? [];
          const presence = url.searchParams.get("presence");
          const departmentId = url.searchParams.get("departmentId");
          const name = foldAttendanceName(url.searchParams.get("q") ?? "");
          const page = Number(url.searchParams.get("page"));
          const pageSize = Number(url.searchParams.get("pageSize"));
          assert.equal(pageSize, 50);
          assert(page >= 1);
          state.attendanceRequests.push({
            page,
            pageSize,
            name,
            presence,
            departmentId,
          });
          const matching = visible.attendees.filter(
            (person) =>
              !person.excludedAt &&
              (!departmentId ||
                attendanceGroup(person, departments) === departmentId) &&
              (!presence || person.presence === presence) &&
              foldAttendanceName(person.name).includes(name),
          );
          const order = new Map(
            departments.map(({ id }, index) => [id, index]),
          );
          const rank = (person) =>
            order.get(person.departmentId) ?? departments.length;
          matching.sort(
            (first, second) =>
              rank(first) - rank(second) ||
              first.name.localeCompare(second.name, "pt-BR") ||
              first.id.localeCompare(second.id),
          );
          return json(route, {
            items: matching.slice((page - 1) * pageSize, page * pageSize),
            total: matching.length,
            page,
            pageSize,
          });
        }
        if (method === "GET" || operation === "sync") {
          if (!summary) state.fullRosterRequests++;
          return json(
            route,
            summary ? attendanceSummary(detail) : visibleDetail(detail),
          );
        }
        const body = request.postDataJSON();
        if (operation === "roster-preview")
          return json(route, {
            revision: detail.meeting.revision,
            additions: state.displaced ? [addition] : [],
            departures: state.displaced ? [detail.attendees[0]] : [],
          });
        if (operation === "attendees") {
          const person = detail.attendees.find((p) => p.id === attendeeId);
          assert(person);
          assert(
            !state.limitedDepartment ||
              person.departmentId === state.limitedDepartment,
          );
          assert.equal(detail.meeting.status, "OPEN");
          if (state.conflict) {
            state.conflict = false;
            person.revision++;
            detail.meeting.revision++;
            return json(
              route,
              {
                error: {
                  code: "MEETING_CONFLICT",
                  message:
                    "Esta reunião foi alterada por outro gestor. Atualize os dados antes de salvar.",
                },
              },
              409,
            );
          }
          assert.equal(body.revision, person.revision);
          const before = { presence: person.presence, notes: person.notes };
          if (body.presence !== undefined) {
            person.presence = body.presence;
            person.markedAt = new Date().toISOString();
          }
          if (body.notes !== undefined) person.notes = body.notes;
          person.revision++;
          detail.meeting.revision++;
          history(detail, "MEETING_ATTENDANCE_UPDATED", before, {
            presence: person.presence,
            notes: person.notes,
          });
          state.changes.push("attendee");
          return json(
            route,
            summary ? attendanceSummary(detail, person) : visibleDetail(detail),
          );
        }
        assert.equal(body.revision, detail.meeting.revision);
        if (operation === "lifecycle") {
          detail.meeting.status = {
            complete: "COMPLETED",
            reopen: "OPEN",
            cancel: "CANCELLED",
          }[body.action];
          assert(detail.meeting.status);
          detail.meeting.revision++;
          history(
            detail,
            {
              complete: "MEETING_COMPLETED",
              reopen: "MEETING_REOPENED",
              cancel: "MEETING_CANCELLED",
            }[body.action],
          );
          state.changes.push(body.action);
        } else if (operation === "roster") {
          assert.deepEqual(
            body.removeIds,
            [],
            "Marcações existentes não podem ser removidas.",
          );
          assert(body.addKeys.includes(addition.identityKey));
          detail.attendees.push(attendee(addition));
          detail.attendees[0].outsideGroup = true;
          detail.meeting.revision++;
          history(detail, "MEETING_ROSTER_UPDATED");
          state.changes.push("roster");
        } else {
          assert.equal(method, "PATCH");
          assert.equal(state.metadataAllowed, true);
          const before = {
            title: detail.meeting.title,
            notes: detail.meeting.notes,
          };
          for (const key of ["title", "startsAt", "notes"])
            if (body[key] !== undefined) detail.meeting[key] = body[key];
          detail.meeting.revision++;
          history(detail, "MEETING_UPDATED", before, {
            title: detail.meeting.title,
            notes: detail.meeting.notes,
          });
          state.changes.push("metadata");
        }
        return json(
          route,
          summary ? attendanceSummary(detail) : counts(detail),
        );
      }
      if (url.pathname.startsWith("/api/v1/")) {
        failures.push(`Chamada inesperada: ${method} ${url.pathname}`);
        return json(route, {}, 404);
      }
      if (url.origin !== origin) return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => failures.push(error.message));
    const capture = async (name) => {
      // As capturas comparam disposição; o foco por teclado é verificado nos
      // percursos de navegação e não precisa encobrir o título nesta evidência.
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement)
          document.activeElement.blur();
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
        `Sem rolagem horizontal em ${width}px: ${name}`,
      );
      await page.screenshot({
        path: `.local/screenshots/meetings-${width}-${name}.png`,
        fullPage: true,
      });
    };
    await page.goto(
      `${target}/organizacao/${orgId}/reunioes?evento=${eventId}#reunioes`,
    );
    await expect
      .poll(() => new URL(page.url()).searchParams.get("evento"))
      .toBe(event.slug);
    assert.equal(new URL(page.url()).hash, "#reunioes");
    await expect(
      page.getByRole("heading", { name: "Reuniões", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Nenhuma reunião encontrada", { exact: true }),
    ).toBeVisible();
    await capture("lista");
    await page
      .getByRole("button", { name: "Criar reunião", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Título da reunião").fill("Preparação conjunta");
    await dialog.getByLabel(/^Data/).fill("2026-12-15");
    await dialog.getByLabel(/^Horário/).fill("17:45");
    await dialog.getByLabel(/^Grupo/).selectOption("DEPARTMENTS");
    await dialog.getByText("Selecionar departamentos", { exact: true }).click();
    await dialog.getByRole("checkbox", { name: "Selecionar todos" }).check();
    for (const name of ["SECRETARIA", "COZINHA", "RECREAÇÃO"])
      await expect(
        dialog.getByRole("checkbox", { name, exact: true }),
      ).toBeChecked();
    await expect(
      dialog.getByText("4 participantes disponíveis para a chamada."),
    ).toBeVisible();
    await dialog
      .getByRole("checkbox", { name: "RECREAÇÃO", exact: true })
      .uncheck();
    await expect(
      dialog.getByText("3 participantes disponíveis para a chamada."),
    ).toBeVisible();
    await capture("criar");
    await dialog
      .getByRole("button", { name: "Criar reunião", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Lista de presença", exact: true }),
    ).toBeVisible();
    assert.equal(new URL(page.url()).searchParams.get("evento"), event.slug);
    const legacyDetailUrl = new URL(page.url());
    legacyDetailUrl.searchParams.set("evento", eventId);
    legacyDetailUrl.hash = "chamada";
    await page.goto(legacyDetailUrl.href);
    await expect
      .poll(() => new URL(page.url()).searchParams.get("evento"))
      .toBe(event.slug);
    assert.equal(new URL(page.url()).hash, "#chamada");
    await expect(page.getByLabel(/^Horário/)).toHaveValue("17:45");
    const gallery = page.locator(".meeting-photo-gallery");
    await gallery.getByText("Fotos da reunião", { exact: true }).click();
    await expect(
      gallery.getByRole("button", { name: "Adicionar fotos" }),
    ).toBeEnabled();
    await gallery.locator("input[type=file]").setInputFiles(
      ["reuniao-01.png", "reuniao-02.png"].map((name) => ({
        name,
        mimeType: "image/png",
        buffer: photoImage,
      })),
    );
    await expect(
      gallery.getByRole("button", { name: /^Abrir foto/ }),
    ).toHaveCount(2);
    await capture("galeria");
    await gallery.getByRole("button", { name: /^Abrir foto 1,/ }).click();
    const galleryPreview = page.getByRole("dialog", {
      name: "Foto da reunião",
    });
    await expect(
      galleryPreview.getByRole("img", { name: "Foto da reunião" }),
    ).toBeVisible();
    await galleryPreview.getByRole("button", { name: "Remover foto" }).click();
    await page
      .getByRole("dialog", { name: "Remover foto?" })
      .getByRole("button", { name: "Remover foto" })
      .click();
    await expect(
      gallery.getByRole("button", { name: /^Abrir foto/ }),
    ).toHaveCount(1);
    await gallery.getByText("Fotos da reunião", { exact: true }).click();
    const secretary = page.getByRole("region", {
      name: "SECRETARIA",
      exact: true,
    });
    const kitchen = page.getByRole("region", { name: "COZINHA", exact: true });
    const secretaryToggle = secretary.getByRole("button", {
      name: "SECRETARIA",
      exact: true,
    });
    const kitchenToggle = kitchen.getByRole("button", {
      name: "COZINHA",
      exact: true,
    });
    await expect(secretaryToggle).toHaveAttribute("aria-expanded", "false");
    await expect(kitchenToggle).toHaveAttribute("aria-expanded", "false");
    await expect(
      kitchen.getByText("0 presentes", { exact: true }),
    ).toBeVisible();
    await expect(
      kitchen.getByRole("article", { name: "Marta de Teste" }),
    ).toBeHidden();
    await secretaryToggle.press("Enter");
    await expect(secretaryToggle).toHaveAttribute("aria-expanded", "true");
    await expect(kitchenToggle).toHaveAttribute("aria-expanded", "false");
    await kitchenToggle.click();
    await expect(
      kitchen.getByRole("article", { name: "Marta de Teste" }),
    ).toBeVisible();
    await expect(
      secretary.getByRole("article", { name: "Marta de Teste" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("article", { name: "Paulo de Teste" }),
    ).toHaveCount(0);
    const julia = page.getByRole("article", {
      name: candidates[0].name,
      exact: true,
    });
    const fabio = page.getByRole("article", {
      name: candidates[1].name,
      exact: true,
    });
    await julia.scrollIntoViewIfNeeded();
    await expect(
      julia.getByRole("img", { name: `Foto de ${candidates[0].name}` }),
    ).toBeVisible();
    await fabio
      .getByRole("button", { name: `Adicionar foto de ${candidates[1].name}` })
      .click();
    const photoDialog = page.getByRole("dialog", {
      name: `Foto de ${candidates[1].name}`,
    });
    await photoDialog
      .getByLabel("Arquivo da foto de identificação")
      .setInputFiles({
        name: "pessoa-ficticia.png",
        mimeType: "image/png",
        buffer: photoImage,
      });
    await expect(
      photoDialog.getByRole("button", { name: "Usar esta foto" }),
    ).toBeEnabled();
    await capture("foto-modal");
    await photoDialog.getByRole("button", { name: "Usar esta foto" }).click();
    await expect(photoDialog).toBeHidden();
    await fabio.scrollIntoViewIfNeeded();
    await expect(
      fabio.getByRole("img", { name: `Foto de ${candidates[1].name}` }),
    ).toBeVisible();
    await expect(
      fabio.getByRole("button", {
        name: `Trocar foto de ${candidates[1].name}`,
      }),
    ).toBeVisible();
    await capture("fotos-presenca");
    const departmentFilter = page.getByRole("combobox", {
      name: "Departamento",
      exact: true,
    });
    if (width <= 700) {
      await expect(departmentFilter).toBeVisible();
      await departmentFilter.selectOption(kitchenId);
      await expect(kitchen).toBeVisible();
      await expect(secretary).toBeHidden();
      await expect(julia).toBeHidden();
      const attendanceSearch = page.getByRole("searchbox", {
        name: "Pesquisar participante",
      });
      await attendanceSearch.fill("Fábio");
      await expect(
        page.getByText("Nenhum participante neste departamento", {
          exact: true,
        }),
      ).toBeVisible();
      await attendanceSearch.clear();
      for (const label of [
        "Editar reunião",
        "Imprimir lista de presença",
        "Atualizar participantes",
      ]) {
        const button = page.getByRole("button", { name: label, exact: true });
        await expect(button).toBeVisible();
        const bounds = await button.boundingBox();
        assert(
          bounds && bounds.width >= 44 && bounds.height >= 44,
          `${label}: área de toque menor que 44 × 44.`,
        );
      }

      await page.evaluate(() => {
        window.print = () => {};
      });
      await page
        .getByRole("button", {
          name: "Imprimir lista de presença",
          exact: true,
        })
        .click();
      await page.emulateMedia({ media: "print" });
      const sheet = page.locator(".meeting-attendance-print-sheet");
      await expect(sheet).toContainText(/Marta de Teste/);
      await expect(sheet).toContainText(/Fábio Importado/);
      await page.emulateMedia({ media: "screen" });
      await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
      await departmentFilter.selectOption("");
      await expect(secretary).toBeVisible();
      await expect(secretaryToggle).toHaveAttribute("aria-expanded", "false");
      await expect(kitchenToggle).toHaveAttribute("aria-expanded", "false");
      await secretaryToggle.click();
      await kitchenToggle.click();
    } else {
      await expect(departmentFilter).toHaveCount(0);
    }
    await julia.getByRole("button", { name: "Presente", exact: true }).click();
    await expect(
      julia.getByRole("button", { name: "Presente", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await fabio.getByRole("button", { name: "Ausente", exact: true }).click();
    await expect(
      fabio.getByRole("button", { name: "Ausente", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await julia.locator("summary").click();
    await julia
      .getByLabel(`Observação de ${candidates[0].name}`)
      .fill("Observação fictícia preservada.");
    await page
      .getByRole("link", { name: "Voltar às reuniões", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: "Alterações não salvas", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Continuar editando", exact: true })
      .click();
    await expect(
      julia.getByLabel(`Observação de ${candidates[0].name}`),
    ).toHaveValue("Observação fictícia preservada.");
    await julia
      .getByRole("button", { name: "Salvar observação", exact: true })
      .click();
    await expect(
      page.getByText(`Observação de ${candidates[0].name} salva.`, {
        exact: true,
      }),
    ).toBeVisible();
    const generalNoteToggle = page
      .locator("summary")
      .filter({ hasText: /^Observação geral/ });
    const generalNote = page.getByLabel("Observação geral", { exact: true });
    await expect(generalNote).toBeHidden();
    await generalNoteToggle.click();
    await expect(generalNote).toBeVisible();
    await expect(generalNote).not.toBeEditable();
    await page
      .getByRole("button", { name: "Editar reunião", exact: true })
      .click();
    await generalNote.fill("Trazer o roteiro de preparação.");
    await capture("editar");
    await page
      .getByRole("button", { name: "Salvar informações", exact: true })
      .click();
    await expect(
      page.getByText("Informações da reunião salvas.", { exact: true }),
    ).toBeVisible();
    await generalNoteToggle.click();
    await expect(generalNote).toBeHidden();
    await generalNoteToggle.click();
    await expect(generalNote).toHaveValue("Trazer o roteiro de preparação.");
    state.metadataAllowed = false;
    await page
      .getByRole("button", { name: "Atualizar reunião", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Editar reunião", exact: true }),
    ).toHaveCount(0);
    await expect(generalNote).not.toBeEditable();
    await expect(
      fabio.getByRole("button", { name: "Presente", exact: true }),
    ).toBeEnabled();
    await capture("chamada");
    const transferNote = "Observação registrada antes da troca.";
    const transferNoteLabel = `Observação de ${candidates[1].name}`;
    await fabio.locator("summary").click();
    await fabio.getByLabel(transferNoteLabel).fill(transferNote);
    await fabio
      .getByRole("button", { name: "Salvar observação", exact: true })
      .click();
    await expect(
      page.getByText(`Observação de ${candidates[1].name} salva.`, {
        exact: true,
      }),
    ).toBeVisible();
    // Move the fixture on the server while the meeting stays open in the browser.
    const livePerson = state.meetings[0].attendees.find(
      (person) => person.name === candidates[1].name,
    );
    const previousDepartment = livePerson.departmentId;
    const previousLabel = livePerson.groupLabel;
    livePerson.departmentId = kitchenId;
    livePerson.groupLabel = "COZINHA";
    state.meetings[0].meeting.revision += 1;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const movedAttendance = kitchen.getByRole("article", {
      name: candidates[1].name,
      exact: true,
    });
    await expect(movedAttendance).toBeVisible();
    await expect(fabio).toHaveCount(1);
    await expect(
      movedAttendance.getByRole("button", { name: "Ausente", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    const movedNote = movedAttendance.getByLabel(transferNoteLabel);
    if (!(await movedNote.isVisible())) {
      await movedAttendance.locator("summary").click();
    }
    await expect(movedNote).toHaveValue(transferNote);
    await expect(
      secretary.getByRole("article", { name: candidates[1].name, exact: true }),
    ).toHaveCount(0);
    livePerson.departmentId = previousDepartment;
    livePerson.groupLabel = previousLabel;
    state.meetings[0].meeting.revision += 1;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(
      secretary.getByRole("article", { name: candidates[1].name, exact: true }),
    ).toBeVisible();
    const refresh = () =>
      page
        .getByRole("button", { name: "Atualizar reunião", exact: true })
        .click();
    state.limitedDepartment = departmentId;
    await refresh();
    await expect(secretary).toBeVisible();
    await expect(departmentFilter).toHaveCount(0);
    await expect(kitchen).toHaveCount(0);
    await page.evaluate(() => {
      window.print = () => {};
    });
    await page
      .getByRole("button", { name: "Imprimir lista de presença" })
      .click();
    const printSheet = page.locator(".meeting-attendance-print-sheet");
    await expect(printSheet).toBeHidden();
    await page.emulateMedia({ media: "print" });
    await expect(printSheet).toBeVisible();
    await expect(page.locator("#root")).toBeHidden();
    await expect(printSheet).toContainText("Fábio Importado");
    await expect(printSheet).toContainText("Assinatura");
    await expect(printSheet).not.toContainText(/Marta de Teste|COZINHA/);
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(printSheet).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Concluir reunião", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: "Atualizar participantes",
        exact: true,
      }),
    ).toHaveCount(0);
    await fabio.getByRole("button", { name: "Presente", exact: true }).click();
    await expect(
      fabio.getByRole("button", { name: "Presente", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(kitchen).toHaveCount(0);
    await capture("chamada-coordenador");
    state.limitedDepartment = kitchenId;
    await refresh();
    await expect(kitchen).toBeVisible();
    await expect(secretary).toHaveCount(0);
    await page
      .getByRole("button", { name: "Imprimir lista de presença" })
      .click();
    await page.emulateMedia({ media: "print" });
    await expect(printSheet).toContainText("Marta de Teste");
    await expect(printSheet).not.toContainText(/Fábio Importado|SECRETARIA/);
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(printSheet).toHaveCount(0);
    state.limitedDepartment = null;
    await refresh();
    await expect(secretary).toBeVisible();
    await expect(kitchen).toBeVisible();
    const pendingInvite = attendee({
      identityKey: `invitation:${id(34)}`,
      name: "Ana Avulsa",
      protocol: null,
      groupLabel: "SECRETARIA",
      departmentId,
      invitationPending: true,
    });
    state.meetings[0].attendees.push(pendingInvite);
    await refresh();
    const pendingAttendee = secretary.getByRole("article", {
      name: "Ana Avulsa",
      exact: true,
    });
    await expect(
      pendingAttendee.getByText(/Avulsa · Aguardando preenchimento/),
    ).toBeVisible();
    await pendingAttendee
      .getByRole("button", { name: "Presente", exact: true })
      .click();
    await expect(
      pendingAttendee.getByRole("button", { name: "Presente", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    pendingInvite.invitationPending = false;
    pendingInvite.protocol = "INS-AVULSA-CONCLUIDA";
    await refresh();
    await expect(
      pendingAttendee.getByText(/INS-AVULSA-CONCLUIDA/),
    ).toBeVisible();
    await expect(
      pendingAttendee.getByRole("button", { name: "Presente", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(pendingAttendee).toHaveCount(1);
    state.displaced = true;
    await page
      .getByRole("button", { name: "Atualizar participantes", exact: true })
      .click();
    await expect(
      dialog.getByText("Registro preservado: possui chamada ou observação.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      dialog.getByLabel(candidates[0].name, { exact: false }),
    ).toBeDisabled();
    await capture("atualizar-participantes");
    await dialog
      .getByRole("button", { name: "Aplicar atualização", exact: true })
      .click();
    await expect(
      page.getByRole("article", { name: addition.name, exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Concluir reunião", exact: true })
      .click();
    await expect(
      dialog.getByText(/Há 2 participantes sem marcação/),
    ).toBeVisible();
    await dialog
      .getByRole("button", { name: "Concluir reunião", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Reabrir reunião", exact: true }),
    ).toBeVisible();
    await expect(
      julia.getByRole("button", { name: "Presente", exact: true }),
    ).toBeDisabled();
    await refresh();
    const closedAttendance = secretary.getByRole("article", {
      name: candidates[1].name,
      exact: true,
    });
    await expect(closedAttendance).toBeVisible();
    await expect(fabio).toHaveCount(1);
    const closedPresence = closedAttendance.getByRole("button", {
      name: "Presente",
      exact: true,
    });
    await expect(closedPresence).toHaveAttribute("aria-pressed", "true");
    await expect(closedPresence).toBeDisabled();
    const closedNote = closedAttendance.getByLabel(transferNoteLabel);
    if (!(await closedNote.isVisible())) {
      await closedAttendance.locator("summary").click();
    }
    await expect(closedNote).toHaveValue(transferNote);
    await expect(closedNote).not.toBeEditable();
    await capture("concluida");
    await page
      .getByRole("button", { name: "Reabrir reunião", exact: true })
      .click();
    await dialog
      .getByRole("button", { name: "Reabrir reunião", exact: true })
      .click();
    await expect(
      julia.getByRole("button", { name: "Presente", exact: true }),
    ).toBeEnabled();
    state.conflict = true;
    await julia.getByRole("button", { name: "Ausente", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(
      "alterada por outro gestor",
    );
    await expect(
      julia.getByRole("button", { name: "Presente", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await capture("conflito");
    await page
      .getByRole("button", { name: "Cancelar reunião", exact: true })
      .click();
    await dialog
      .getByRole("button", { name: "Cancelar reunião", exact: true })
      .click();
    await expect(
      page.getByText("Reunião cancelada. Os registros foram preservados.", {
        exact: true,
      }),
    ).toBeVisible();
    assert.equal(state.meetings[0].attendees.length, 5);
    assert(
      state.changes.includes("complete") &&
        state.changes.includes("reopen") &&
        state.changes.includes("cancel"),
    );
    const roster = state.meetings[0];
    roster.attendees.push(
      ...Array.from({ length: 55 }, (_, index) =>
        attendee({
          identityKey: `person:${id(500 + index)}`,
          name: `Participante Rolagem ${String(index + 1).padStart(2, "0")}`,
          protocol: null,
          groupLabel: "SECRETARIA",
          departmentId,
        }),
      ),
    );
    await expect(page.locator(".meeting-attendees")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    await page.waitForLoadState("networkidle");
    const beforePages = state.attendanceRequests.length;
    const beforeFullRoster = state.fullRosterRequests;
    // A atualização automática pode consultar novamente a página visível.
    const requestedPages = () => [
      ...new Set(
        state.attendanceRequests.slice(beforePages).map(({ page }) => page),
      ),
    ];
    await page.reload();
    const firstLoaded = page.getByRole("article", {
      name: "Participante Rolagem 01",
    });
    const later = page.getByRole("article", {
      name: "Participante Rolagem 55",
    });
    await expect(secretaryToggle).toHaveAttribute("aria-expanded", "false");
    await expect(kitchenToggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("load-more-sentinel")).toHaveCount(0);
    await secretaryToggle.click();
    await expect(firstLoaded).toBeVisible();
    await expect(later).toHaveCount(0);
    assert.deepEqual(requestedPages(), [1]);
    assert.equal(state.fullRosterRequests, beforeFullRoster);
    await page.getByTestId("load-more-sentinel").scrollIntoViewIfNeeded();
    await expect(later).toBeVisible();
    assert.deepEqual(requestedPages(), [1, 2]);
    assert.equal(state.fullRosterRequests, beforeFullRoster);
    await page
      .getByRole("searchbox", { name: "Pesquisar participante" })
      .fill("rolagem 55");
    await expect(firstLoaded).toHaveCount(0);
    await expect(later).toBeVisible();
    assert.equal(state.attendanceRequests.at(-1).page, 1);
    assert.equal(state.attendanceRequests.at(-1).name, "rolagem 55");
    assert.deepEqual(failures, []);
    console.log(
      `Reuniões ${width}px: galeria, criação, edição, troca de departamento com presença e observação, lista concluída, rolagem e filtros, atualização, conclusão, reabertura e conflito aprovados.`,
    );
    await context.close();
  }
} finally {
  await browser.close();
}
