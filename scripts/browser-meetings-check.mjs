import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, expect } from "@playwright/test";

// Somente serviços fictícios: nunca envia presença, cargos ou reuniões à produção.
const target = process.env.PREVIEW_URL ?? "http://127.0.0.1:5174";
const origin = new URL(target).origin;
assert(["127.0.0.1", "localhost"].includes(new URL(target).hostname));
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const orgId = id(1),
  eventId = id(2),
  departmentId = id(3),
  camperTeamId = id(4);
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
    key: `CAMPER_TEAM:${camperTeamId}`,
    groupKind: "CAMPER_TEAM",
    departmentId: null,
    camperTeamId,
    label: "Equipe Verde",
  },
];
const candidates = ["Júlia de Teste", "Fábio Importado", "Marta de Teste"].map(
  (name, i) => ({
    identityKey: `person:${id(20 + i)}`,
    name,
    protocol: `INS-FICTICIO-${i + 1}`,
    groupLabel: "SECRETARIA",
  }),
);
const addition = {
  identityKey: `person:${id(25)}`,
  name: "Novo participante fictício",
  protocol: "INS-FICTICIO-4",
  groupLabel: "SECRETARIA",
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
  for (const width of [1536, 390, 320]) {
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
        sequence: 100,
        conflict: false,
        displaced: false,
        changes: [],
      };
    const event = {
      id: eventId,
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
        reopen: detail.meeting.status === "COMPLETED",
      };
      return detail;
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
      if (url.pathname === `${base}/meeting-options/candidates`)
        return json(route, { items: candidates, total: candidates.length });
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
          .map((d) => counts(d).meeting);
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
        const group = groups.find(
          (g) =>
            g.groupKind === body.groupKind &&
            (!body.departmentId || g.departmentId === body.departmentId),
        );
        assert(group);
        const detail = {
          meeting: {
            id: id(++state.sequence),
            eventId,
            title: body.title,
            startsAt: body.startsAt,
            timeZone: body.timeZone,
            groupKind: group.groupKind,
            departmentId: group.departmentId,
            camperTeamId: group.camperTeamId,
            groupLabel: group.label,
            status: "OPEN",
            revision: 0,
            notes: body.notes ?? "",
            counts: {},
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          attendees: candidates
            .filter(
              (c) =>
                !body.participantKeys ||
                body.participantKeys.includes(c.identityKey),
            )
            .map(attendee),
          history: [],
          capabilities: { edit: true, reopen: false },
        };
        counts(detail);
        history(detail, "MEETING_CREATED");
        state.meetings.push(detail);
        state.changes.push("create");
        return json(route, detail, 201);
      }
      if (url.pathname.startsWith(`${base}/meetings/`)) {
        const [meetingId, operation, attendeeId] = url.pathname
          .slice(`${base}/meetings/`.length)
          .split("/");
        const detail = state.meetings.find((d) => d.meeting.id === meetingId);
        assert(detail, `Reunião fictícia reconhecida: ${meetingId}`);
        if (method === "GET") return json(route, counts(detail));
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
          return json(route, counts(detail));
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
        return json(route, counts(detail));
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
      `${target}/organizacao/${orgId}/reunioes?evento=${eventId}`,
    );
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
    await dialog
      .getByLabel("Título da reunião")
      .fill("Preparação da Secretaria");
    await dialog.getByLabel(/^Data/).fill("2026-12-15");
    await dialog.getByLabel(/^Horário/).fill("17:45");
    await dialog
      .getByLabel(/^Grupo/)
      .selectOption(`DEPARTMENT:${departmentId}`);
    await expect(
      dialog.getByText("3 participantes aceitos ou confirmados."),
    ).toBeVisible();
    await capture("criar");
    await dialog
      .getByRole("button", { name: "Criar reunião", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Lista de presença", exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel(/^Horário/)).toHaveValue("17:45");
    const julia = page.getByRole("article", {
      name: candidates[0].name,
      exact: true,
    });
    const fabio = page.getByRole("article", {
      name: candidates[1].name,
      exact: true,
    });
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
    await page
      .getByLabel("Observação geral", { exact: true })
      .fill("Trazer o roteiro de preparação.");
    await page
      .getByRole("button", { name: "Salvar informações", exact: true })
      .click();
    await expect(
      page.getByText("Informações da reunião salvas.", { exact: true }),
    ).toBeVisible();
    await capture("chamada");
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
    assert.equal(state.meetings[0].attendees.length, 4);
    assert(
      state.changes.includes("complete") &&
        state.changes.includes("reopen") &&
        state.changes.includes("cancel"),
    );
    assert.deepEqual(failures, []);
    console.log(
      `Reuniões ${width}px: criação, chamada, notas, proteção, atualização, conclusão, reabertura e conflito aprovados.`,
    );
    await context.close();
  }
} finally {
  await browser.close();
}
