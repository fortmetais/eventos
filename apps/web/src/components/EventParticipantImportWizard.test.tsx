import { UnsavedChangesProvider } from "../lib/unsaved-changes";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { EventParticipantImportWizard } from "./EventParticipantImportWizard";
import { ApiError, type ApiRequestOptions } from "../lib/api";
import { loadBrazilianCities, normalizeCitySearch } from "../lib/brazil-cities";
import type {
  EventImportBatch,
  EventImportRow,
  ImportMetadata,
} from "../lib/participant-imports";

const mocks = vi.hoisted(() => ({ api: vi.fn(), refresh: vi.fn() }));
vi.mock("../lib/brazil-cities", async (original) => ({
  ...(await original<typeof import("../lib/brazil-cities")>()),
  loadBrazilianCities: vi.fn(),
}));
vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  api: mocks.api,
}));
const base = "/organizations/org/participant-imports";
const metadata: ImportMetadata = {
  ready: true,
  eventReady: true,
  prefillEnabled: false,
  destinations: [
    {
      campaignId: "campaign",
      eventId: "event",
      eventName: "3º FAC",
      eventStatus: "PUBLISHED",
      forms: [{ id: "form", version: 2, publishedAt: "2026-10-01" }],
    },
  ],
  batches: [],
};
function makeRow(id = "row", number = 2): EventImportRow {
  return {
    id,
    rowNumber: number,
    revision: 0,
    executionState: "PENDING",
    decision: "KEEP",
    reviewed: false,
    overrides: {},
    original: {
      headers: ["Nome", "Nascimento", "Celular", "Sexo", "Instagram"],
      cells: ["Maria Teste", "2000-01-01", "44999999999", "feminino", "@teste"],
    },
    payload: {
      name: "Maria Teste",
      birthDate: "2000-01-01",
      phone: "44999999999",
      answers: { sexo: "Feminino" },
    },
    historical: {},
    errors: [],
    warnings: [],
    pending: ["Foto não informada"],
    duplicateRows: [],
    candidates: [],
    replaceId: null,
    registrationId: null,
  };
}
let batch: EventImportBatch;
let rejectSettings = false;
beforeEach(() => {
  vi.mocked(loadBrazilianCities)
    .mockReset()
    .mockResolvedValue([
      { label: "Loanda - PR", search: normalizeCitySearch("Loanda - PR") },
    ]);
  rejectSettings = false;
  batch = {
    id: "batch",
    mode: "EVENT",
    state: "MAPPING",
    step: 2,
    revision: 0,
    fileName: "respostas.csv",
    sheet: "CSV",
    campaign: {
      id: "campaign",
      event: {
        id: "event",
        slug: "3-fac-2027",
        name: "3º FAC",
        startsAt: "2027-02-05",
      },
    },
    formVersionId: "form",
    headers: ["Nome", "Nascimento", "Celular", "Sexo", "Instagram"],
    catalog: [
      { id: "name", label: "Nome completo", type: "text" },
      { id: "birthDate", label: "Nascimento", type: "date" },
      { id: "phone", label: "Celular", type: "text" },
      {
        id: "question:sexo",
        label: "Sexo",
        type: "single",
        options: [
          { value: "Feminino", label: "Feminino" },
          { value: "Masculino", label: "Masculino" },
        ],
      },
      {
        id: "metadata:instagram",
        label: "Instagram",
        type: "text",
        historical: true,
      },
      {
        id: "historical",
        label: "Guardar somente no histórico",
        type: "text",
        historical: true,
      },
    ],
    mapping: [
      "name",
      "birthDate",
      "phone",
      "question:sexo",
      "metadata:instagram",
    ].map((target, column) => ({ column, target, confirmed: false })),
    rules: [],
    summary: { total: 2, selected: 1, discarded: 0, pending: 1, imported: 0 },
    columns: [
      {
        column: 3,
        samples: ["feminino"],
        values: [{ value: "feminino", count: 2 }],
      },
    ],
    rows: [
      makeRow(),
      {
        ...makeRow("row2", 3),
        decision: "PENDING",
        errors: ["Confira o celular com DDD."],
      },
    ],
    page: 1,
    pageSize: 50,
  };
  mocks.refresh.mockReset().mockResolvedValue(undefined);
  mocks.api
    .mockReset()
    .mockImplementation(
      async (path: string, options?: ApiRequestOptions) => {
        if (path === `${base}/event`) return structuredClone(batch);
        if (path === `${base}/batch/rows/row/receipts` && options?.method === "POST")
          return { saved: 1, failed: 0 };
        if (path === "/organizations/org/registrations/native")
          return {
            id: "native",
            origin: "PUBLIC_FORM",
            snapshot: {
              name: "Maria Teste",
              birthDate: "2000-01-01",
              phone: "44999999999",
              answers: { sexo: "Feminino" },
            },
          };
        if (path.startsWith(`${base}/batch?`)) {
          const query = new URL(path, "http://test").searchParams;
          const value = structuredClone(batch);
          value.view =
            query.get("view") === "duplicates" ? "duplicates" : "all";
          value.duplicateCount = value.rows.filter(
            (r) => r.duplicateRows.length || r.candidates.length,
          ).length;
          if (value.view === "duplicates")
            value.rows = value.rows.filter(
              (r) => r.duplicateRows.length || r.candidates.length,
            );
          value.filteredTotal = value.rows.length;
          return value;
        }
        if (path === `${base}/batch/settings`) {
          const body = options?.body as Partial<
            Pick<EventImportBatch, "mapping" | "rules" | "step">
          >;
          if (rejectSettings)
            throw new ApiError(
              "O lote foi alterado por outro organizador.",
              409,
            );
          if (body.mapping) batch.mapping = body.mapping;
          if (body.rules) batch.rules = body.rules;
          if (body.step) batch.step = body.step;
          batch.revision++;
          if (batch.step >= 3) batch.state = "REVIEW";
          return structuredClone(batch);
        }
        if (
          path === `${base}/batch/rows/row2` ||
          path === `${base}/batch/rows/row`
        ) {
          const body = options?.body as Pick<
            EventImportRow,
            "overrides" | "decision"
          > & {
            overrides: EventImportRow["overrides"] & { phone?: string };
          };
          const row = batch.rows.find((item) =>
            path.endsWith(`/rows/${item.id}`),
          )!;
          row.overrides = body.overrides;
          row.decision = body.decision;
          row.reviewed = true;
          row.revision++;
          row.payload.phone =
            body.overrides.phone ?? row.payload.phone;
          if (body.overrides["question:cidade"])
            row.payload.answers!.cidade =
              body.overrides["question:cidade"];
          row.errors = [];
          batch.revision++;
          return structuredClone(batch);
        }
        if (path === `${base}/batch/review`) {
          const body = options?.body as { rowIds: string[] };
          for (const row of batch.rows)
            if (body.rowIds.includes(row.id)) {
              row.reviewed = true;
              row.decision = "KEEP";
              row.ready = true;
              row.revision++;
            }
          batch.revision++;
          return structuredClone(batch);
        }
        if (path === `${base}/batch/confirm`) {
          const body = options?.body as { rowIds: string[] };
          for (const row of batch.rows)
            if (body.rowIds.includes(row.id)) {
              row.executionState = "IMPORTED";
              row.registrationId = `registration-${row.id}`;
            }
          batch.summary.imported = batch.rows.filter(
            (row) => row.executionState === "IMPORTED",
          ).length;
          batch.state = "PARTIALLY_CONFIRMED";
          batch.step = 6;
          batch.revision++;
          return structuredClone(batch);
        }
        if (path === `${base}/batch/cancel`) {
          batch.state = "CANCELLED";
          batch.revision++;
          return structuredClone(batch);
        }
        throw new Error(`Consulta inesperada: ${path}`);
      },
    );
});
afterEach(cleanup);
function view(initialBatchId?: string, meta = metadata) {
  render(
    <MemoryRouter initialEntries={["/minha-organizacao/cadastros-anteriores"]}>
      <UnsavedChangesProvider><EventParticipantImportWizard
        organizationId="org"
        metadata={meta}
        initialBatchId={initialBatchId}
        onRefresh={mocks.refresh}
      /></UnsavedChangesProvider>
    </MemoryRouter>,
  );
}

describe("Assistente de candidaturas importadas", () => {
  it("compara campos divergentes e copia comprovantes após incorporar campistas", async () => {
    batch.state = "CONFIRMED";
    batch.step = 6;
    batch.campaign.kind = "CAMPER";
    const row = batch.rows[0];
    row.executionState = "IMPORTED";
    row.registrationId = "campista";
    row.receiptCount = 1;
    row.duplicateRows = [3];
    row.comparisonOriginal = row.original;
    row.relatedRows = [{
      id: "row2",
      rowNumber: 3,
      payload: row.payload,
      executionState: "PENDING",
      original: { headers: row.original.headers, cells: [...row.original.cells.slice(0, 4), "@outra-resposta"] },
      receiptCount: 0,
    }];
    view("batch");
    fireEvent.click(await screen.findByRole("button", { name: "Importar comprovantes da linha 2" }));
    expect(await screen.findByText("1 comprovante(s) disponível(is) na ficha.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Continuar para etapa 7" }));
    const compare = await screen.findByText("Comparar linhas 2 e 3");
    fireEvent.click(compare);
    expect(screen.getByText("@outra-resposta")).toBeVisible();
    expect(mocks.api).toHaveBeenCalledWith(`${base}/batch/rows/row/receipts`, { method: "POST" });
  });
  it("mostra a linha correspondente e a candidatura mesmo ao escolher criar uma pessoa distinta", async () => {
    batch.step = 4;
    batch.state = "REVIEW";
    batch.rows[0].duplicateRows = [3];
    batch.rows[0].relatedRows = [
      {
        id: "row2",
        rowNumber: 3,
        payload: {
          name: "Maria Teste",
          birthDate: "2000-01-01",
          phone: "44988888888",
        },
        executionState: "IMPORTED",
        registrationId: "existing",
      },
    ];
    batch.rows[0].candidates = [
      {
        id: "existing",
        protocol: "INS-EXISTENTE",
        name: "Maria Teste",
        birthDate: "2000-01-01",
        phone: "44988888888",
        origin: "IMPORT",
        status: "APPROVED",
        same: false,
        sources: [
          {
            batchId: "batch",
            rowId: "row2",
            rowNumber: 3,
            fileName: "respostas.csv",
            sheet: "CSV",
          },
        ],
      },
    ];
    view("batch");
    fireEvent.click(
      await screen.findByRole("button", { name: "Revisar linha 2" }),
    );
    const comparison = screen.getByRole("region", {
      name: "Possíveis duplicidades da linha 2",
    });
    expect(within(comparison).getByText(/Linha 3 deste arquivo/)).toBeVisible();
    expect(
      within(comparison).getByRole("link", {
        name: "Abrir candidatura INS-EXISTENTE",
      }),
    ).toHaveAttribute(
      "href",
      "/organizacao/org/inscricoes?evento=3-fac-2027&inscricao=existing",
    );
    expect(
      screen.getByLabelText(/Justificativa para manter pessoa distinta/),
    ).toBeVisible();
    fireEvent.click(
      within(comparison).getByRole("button", { name: "Conferir linha 3" }),
    );
    expect(
      await screen.findByRole("region", {
        name: "Revisar candidatura da linha 3",
      }),
    ).toBeVisible();
    expect(mocks.api).toHaveBeenCalledWith(
      `${base}/batch?page=1&pageSize=50&rowId=row2`,
    );
  });
  it("consulta a etapa 7 depois da incorporação sem alterar ou confirmar o lote", async () => {
    batch.state = "CONFIRMED";
    batch.step = 6;
    batch.rows[0].executionState = "IMPORTED";
    batch.rows[0].registrationId = "imported";
    batch.rows[0].distinctReason = "Homônimos conferidos pela organização";
    batch.rows[0].duplicateRows = [3];
    view("batch");
    fireEvent.click(
      await screen.findByRole("button", { name: "Continuar para etapa 7" }),
    );
    expect(
      await screen.findByRole("heading", { name: "7. Possíveis duplicidades" }),
    ).toBeVisible();
    expect(
      screen.getByText(/Justificativa registrada: Homônimos/),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Abrir candidatura desta linha" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "6. Resultado da importação" }),
    ).not.toBeInTheDocument();
    expect(mocks.api.mock.calls.every(([, options]) => !options?.method)).toBe(
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao lote" }));
    expect(
      await screen.findByRole("heading", {
        name: "6. Resultado da importação",
      }),
    ).toBeVisible();
  });
  it("informa quando a etapa 7 não encontra duplicidades", async () => {
    view("batch");
    fireEvent.click(
      await screen.findByRole("button", {
        name: /7. Conferir possíveis duplicidades/,
      }),
    );
    expect(
      await screen.findByText(
        "Nenhuma possível duplicidade encontrada neste lote.",
      ),
    ).toBeVisible();
  });
  it("usa a lista de cidades na revisão e envia a escolha com UF sem alterar o original", async () => {
    batch.step = 4;
    batch.state = "REVIEW";
    batch.headers.push("Cidade");
    batch.catalog.push({
      id: "question:cidade",
      label: "Cidade onde mora",
      type: "text",
    });
    batch.mapping.push({
      column: 5,
      target: "question:cidade",
      confirmed: true,
    });
    batch.rows[0].payload.answers!.cidade = "Loanda";
    batch.rows[0].original.headers.push("Cidade");
    batch.rows[0].original.cells.push("Loanda");
    view("batch");
    fireEvent.click(
      await screen.findByRole("button", { name: "Revisar linha 2" }),
    );
    const city = screen.getByRole("combobox", { name: "Cidade onde mora" });
    expect(city).toHaveValue("Loanda");
    fireEvent.focus(city);
    fireEvent.click(await screen.findByRole("option", { name: "Loanda - PR" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar revisão da candidatura" }),
    );
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        `${base}/batch/rows/row`,
        expect.objectContaining({
          body: expect.objectContaining({
            overrides: { "question:cidade": "Loanda - PR" },
          }),
        }),
      ),
    );
    expect(batch.rows[0].original.cells[5]).toBe("Loanda");
  });
  it("salva CSV, exige conferir todas as colunas, normaliza e confirma só as linhas escolhidas", async () => {
    view();
    fireEvent.change(screen.getByLabelText(/Evento e campanha/), {
      target: { value: "campaign" },
    });
    fireEvent.change(screen.getByLabelText(/^Arquivo de candidaturas/), {
      target: {
        files: [
          new File(["Nome,Nascimento,Celular"], "respostas.csv", {
            type: "text/csv",
          }),
        ],
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar arquivo e associar colunas" }),
    );
    expect(
      await screen.findByRole("heading", { name: "2. Associar colunas" }),
    ).toBeVisible();
    const uploaded = mocks.api.mock.calls.find(
      ([path]) => path === `${base}/event`,
    )![1].body as FormData;
    expect(uploaded.get("campaignId")).toBe("campaign");
    expect(uploaded.get("formVersionId")).toBe("form");
    expect(
      screen.getByRole("button", { name: "Salvar associações e continuar" }),
    ).toBeDisabled();
    expect(screen.getByText(/0\/5 colunas conferidas/)).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar associações exibidas" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar associações e continuar" }),
    );
    expect(
      await screen.findByRole("heading", { name: "3. Normalizar respostas" }),
    ).toBeVisible();
    fireEvent.change(screen.getByLabelText("Campo para normalizar"), {
      target: { value: "question:sexo" },
    });
    const valueRow = screen.getByText("feminino").closest("tr")!;
    expect(within(valueRow).getByText("2")).toBeVisible();
    fireEvent.change(within(valueRow).getByLabelText("Sexo"), {
      target: { value: "Feminino" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Aplicar e conferir pessoas" }),
    );
    expect(
      await screen.findByRole("heading", { name: "4. Conferir pessoas" }),
    ).toBeVisible();
    expect(mocks.api).toHaveBeenCalledWith(
      `${base}/batch/settings`,
      expect.objectContaining({
        body: expect.objectContaining({
          rules: [
            { target: "question:sexo", from: "feminino", to: "Feminino" },
          ],
        }),
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Continuar para confirmação" }),
    );
    expect(await screen.findByLabelText("Importar linha 2")).toBeEnabled();
    expect(screen.getByLabelText("Importar linha 3")).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Importar linha 2"));
    fireEvent.click(
      screen.getByRole("button", {
        name: "Confirmar 1 candidatura(s) selecionada(s)",
      }),
    );
    expect(
      await screen.findByRole("heading", {
        name: "6. Resultado da importação",
      }),
    ).toBeVisible();
    expect(mocks.api).toHaveBeenCalledWith(
      `${base}/batch/confirm`,
      expect.objectContaining({
        body: expect.objectContaining({ rowIds: ["row"] }),
      }),
    );
    expect(
      screen.getByRole("link", { name: "Abrir gestão de inscrições" }),
    ).toHaveAttribute(
      "href",
      "/organizacao/org/inscricoes?evento=3-fac-2027&campaign=campaign",
    );
    expect(
      screen.getByRole("button", { name: "Revisar linhas restantes" }),
    ).toBeVisible();
  });
  it("retoma a revisão, corrige com versão da linha e preserva a origem consultável", async () => {
    batch.step = 4;
    batch.state = "REVIEW";
    batch.mapping.forEach((m) => (m.confirmed = true));
    batch.rows[1].revision = 7;
    view("batch");
    fireEvent.click(
      await screen.findByRole("button", { name: "Revisar linha 3" }),
    );
    const editor = screen.getByRole("region", {
      name: "Revisar candidatura da linha 3",
    });
    expect(within(editor).getByText("@teste")).toBeInTheDocument();
    fireEvent.change(within(editor).getByLabelText("Celular"), {
      target: { value: "44988888888" },
    });
    fireEvent.change(
      within(editor).getByLabelText("Decisão para a candidatura"),
      { target: { value: "KEEP" } },
    );
    fireEvent.click(
      within(editor).getByRole("button", {
        name: "Salvar revisão da candidatura",
      }),
    );
    expect(await screen.findByText(/Revisão salva/)).toBeVisible();
    expect(mocks.api).toHaveBeenCalledWith(
      `${base}/batch/rows/row2`,
      expect.objectContaining({
        body: expect.objectContaining({
          revision: 7,
          overrides: { phone: "44988888888" },
          decision: "KEEP",
        }),
      }),
    );
  });
  it("explica conflito de revisão e permite recarregar sem confirmar dados antigos", async () => {
    view("batch");
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Confirmar associações exibidas",
      }),
    );
    rejectSettings = true;
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar associações e continuar" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Recarregue o lote/,
    );
    expect(
      screen.getByRole("heading", { name: "2. Associar colunas" }),
    ).toBeVisible();
    rejectSettings = false;
    batch.revision = 9;
    fireEvent.click(screen.getByRole("button", { name: "Recarregar lote" }));
    fireEvent.click(await screen.findByRole("button", { name: "Descartar alterações" }));
    await waitFor(() =>
      expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
    );
    expect(mocks.api).not.toHaveBeenCalledWith(
      `${base}/batch/confirm`,
      expect.anything(),
    );
  });
  it("cancelamento exige ação explícita antes de incorporar qualquer candidatura", async () => {
    view("batch");
    fireEvent.click(
      await screen.findByRole("button", { name: "Cancelar lote" }),
    );
    expect(screen.getByText(/Deseja cancelar este lote/)).toBeVisible();
    expect(mocks.api).not.toHaveBeenCalledWith(
      `${base}/batch/cancel`,
      expect.anything(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar cancelamento do lote" }),
    );
    expect(
      await screen.findByText(/Lote cancelado\. As respostas/),
    ).toBeVisible();
    expect(batch.summary.imported).toBe(0);
  });
  it("confere em lote apenas as linhas sem conflitos e respeita a prontidão calculada pela API", async () => {
    batch.step = 4;
    batch.state = "REVIEW";
    batch.rows[0].decision = "PENDING";
    batch.rows[0].ready = false;
    view("batch");
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Conferir linhas sem conflitos desta página",
      }),
    );
    expect(
      await screen.findByText(/Linhas sem conflitos conferidas/),
    ).toBeVisible();
    expect(mocks.api).toHaveBeenCalledWith(
      `${base}/batch/review`,
      expect.objectContaining({ body: { revision: 0, rowIds: ["row"] } }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Continuar para confirmação" }),
    );
    expect(await screen.findByLabelText("Importar linha 2")).toBeEnabled();
    expect(screen.getByLabelText("Importar linha 3")).toBeDisabled();
  });
  it("mantém a seleção ao mudar de página sem selecionar linhas que a API marcou como não prontas", async () => {
    batch.step = 5;
    batch.state = "REVIEW";
    batch.summary.total = 51;
    batch.rows[0].ready = true;
    batch.rows[1].decision = "KEEP";
    batch.rows[1].errors = [];
    batch.rows[1].ready = false;
    view("batch");
    fireEvent.click(await screen.findByLabelText("Importar linha 2"));
    expect(screen.getByLabelText("Importar linha 3")).toBeDisabled();
    batch.rows = [{ ...makeRow("row51", 52), ready: true }];
    batch.page = 2;
    fireEvent.click(screen.getByRole("button", { name: "Próximas linhas" }));
    fireEvent.click(await screen.findByLabelText("Importar linha 52"));
    fireEvent.click(
      screen.getByRole("button", {
        name: "Confirmar 2 candidatura(s) selecionada(s)",
      }),
    );
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        `${base}/batch/confirm`,
        expect.objectContaining({
          body: expect.objectContaining({ rowIds: ["row", "row51"] }),
        }),
      ),
    );
  });
  it("compara a inscrição nativa e informa que a associação preservará suas respostas", async () => {
    batch.step = 4;
    batch.state = "REVIEW";
    batch.rows[1].candidates = [
      {
        id: "native",
        origin: "PUBLIC_FORM",
        name: "Maria Teste",
        birthDate: "2000-01-01",
        phone: "44999999999",
        status: "APPROVED",
        same: false,
      },
    ];
    view("batch");
    fireEvent.click(
      await screen.findByRole("button", { name: "Revisar linha 3" }),
    );
    const editor = screen.getByRole("region", {
      name: "Revisar candidatura da linha 3",
    });
    fireEvent.change(
      within(editor).getByLabelText("Decisão para a candidatura"),
      { target: { value: "REPLACE" } },
    );
    fireEvent.change(within(editor).getByLabelText("Candidatura existente"), {
      target: { value: "native" },
    });
    expect(
      await screen.findByText(/Esta inscrição foi enviada pela aplicação/),
    ).toBeVisible();
    const comparison = screen.getByRole("region", {
      name: "Comparar candidatura existente",
    });
    expect(
      await within(comparison).findAllByText(/Na candidatura:/),
    ).not.toHaveLength(0);
    expect(
      within(comparison).queryByRole("button", { name: /Manter valor atual/ }),
    ).not.toBeInTheDocument();
  });
});
