import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { participantImportSexOptions } from "@fac/form-layout";
import { api } from "../lib/api";
import { useOrganization } from "./Organization";
import { Field, Notice, PageHeading } from "../components/ui";
import { Modal } from "../components/Modal";
import { canOrganizationAction } from "../lib/organization-permissions";
import { EventParticipantImportWizard } from "../components/EventParticipantImportWizard";
import {
  importFields,
  importLabels,
  type ImportField,
  type ImportMapping,
  type ImportRow,
  type ImportBatch,
  type OriginalAnswers,
  type PreviousParticipant,
  type ImportMetadata,
} from "../lib/participant-imports";

type Sheet = {
  name: string;
  headers: string[];
  rowCount: number;
  mapping: ImportMapping;
};
type Metadata = ImportMetadata;
const decisions = {
  KEEP: "Manter cadastro",
  DISCARD: "Descartar linha",
  REPLACE: "Atualizar cadastro existente",
  PENDING: "Aguardando revisão",
};
function formatBirthDate(value: string) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const brazilian = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value.trim());
  return brazilian
    ? `${brazilian[1].padStart(2, "0")}/${brazilian[2].padStart(2, "0")}/${brazilian[3]}`
    : value;
}
function Original({ answers }: { answers: OriginalAnswers }) {
  return (
    <dl className="previous-answers">
      {answers.headers.map((header, i) => (
        <div key={i}>
          <dt>{header || `Coluna ${i + 1}`}</dt>
          <dd>{answers.cells[i] || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
export function ParticipantImports() {
  const org = useOrganization();
  if (!canOrganizationAction(org, "import.manage"))
    return <Notice>A importação é restrita ao organizador.</Notice>;
  return (
    <ImportPanel key={org.organizationId} organizationId={org.organizationId} />
  );
}
function ImportPanel({ organizationId }: { organizationId: string }) {
  const [params, setParams] = useSearchParams();
  const [mode, setMode] = useState<"HISTORY" | "EVENT">(
    params.get("modo") === "evento" ? "EVENT" : "HISTORY",
  );
  const [eventBatchId, setEventBatchId] = useState<string | null>(
    params.get("modo") === "evento" ? params.get("lote") : null,
  );
  const base = `/organizations/${organizationId}/participant-imports`;
  const profileBase = `/organizations/${organizationId}/previous-participants`;
  const [metadata, setMetadata] = useState<Metadata | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheetName, setSheetName] = useState("");
  const [mapping, setMapping] = useState<ImportMapping | null>(null);
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [editing, setEditing] = useState<ImportRow | null>(null);
  const reviewTrigger = useRef<HTMLButtonElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [search, setSearch] = useState("");
  const [profilePage, setProfilePage] = useState(1);
  const [profiles, setProfiles] = useState<{
    items: PreviousParticipant[];
    total: number;
  } | null>(null);
  const [detail, setDetail] = useState<PreviousParticipant | null>(null);
  const sheet = sheets.find((s) => s.name === sheetName);
  const savedRow = editing && batch?.rows.find((row) => row.id === editing.id);
  const reviewDirty = Boolean(
    editing &&
      savedRow &&
      (editing.decision !== savedRow.decision ||
        editing.replaceId !== savedRow.replaceId ||
        importFields.some(
          (field) => editing.values[field] !== savedRow.values[field],
        )),
  );
  const importedSex = editing?.values.sex?.trim() ?? "";
  const standardSex = participantImportSexOptions.find(
    (option) => option.toLowerCase() === importedSex.toLowerCase(),
  );
  function updateReviewValue(field: ImportField, value: string) {
    setEditing((current) =>
      current
        ? { ...current, values: { ...current.values, [field]: value } }
        : current,
    );
  }
  async function refresh() {
    setMetadata(await api<Metadata>(base));
  }
  async function openBatch(id: string, page = 1) {
    setBatch(await api<ImportBatch>(`${base}/${id}?page=${page}&pageSize=50`));
    setEditing(null);
    if (params.get("lote") !== id)
      setParams({ lote: id }, { replace: true, preventScrollReset: true });
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (editing || busy) return;
    const button = reviewTrigger.current;
    reviewTrigger.current = null;
    if (!button?.isConnected) return;
    // A tabela pode mudar de largura e posição depois de salvar a linha.
    button.focus({ preventScroll: true });
    button.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [editing, busy]);
  useEffect(() => {
    let active = true;
    void api<Metadata>(base)
      .then((value) => {
        if (active) setMetadata(value);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    const id = params.get("lote");
    if (id && params.get("modo") !== "evento")
      void api<ImportBatch & { mode?: string }>(`${base}/${id}?pageSize=50`)
        .then((value) => {
          if (active && value.mode === "EVENT") {
            setMode("EVENT");
            setEventBatchId(value.id);
          } else if (active) setBatch(value);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [base]);
  useEffect(() => {
    if (!metadata?.ready) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void api<{ items: PreviousParticipant[]; total: number }>(
        `${profileBase}?search=${encodeURIComponent(search)}&page=${profilePage}&pageSize=20`,
        { signal: controller.signal },
      )
        .then(setProfiles)
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [metadata, search, profilePage, profileBase]);
  const requiredMapped =
    mapping &&
    [mapping.name, mapping.birthDate, mapping.phone].every(
      (v) => v !== null && v >= 0,
    );
  return (
    <div className="previous-participants">
      <PageHeading title="Cadastros anteriores">
        Importe candidaturas de um evento ou confira dados anteriores para
        reutilizar em novas fichas.
      </PageHeading>
      <div
        className="previous-actions"
        role="group"
        aria-label="Modo de importação"
      >
        <button
          className={`button ${mode === "EVENT" ? "primary" : "outline"}`}
          aria-pressed={mode === "EVENT"}
          onClick={() => {
            setMode("EVENT");
            setEventBatchId(null);
            setParams({ modo: "evento" }, { replace: true });
          }}
        >
          Candidaturas de um evento
        </button>
        <button
          className={`button ${mode === "HISTORY" ? "primary" : "outline"}`}
          aria-pressed={mode === "HISTORY"}
          onClick={() => {
            setMode("HISTORY");
            setParams(batch ? { lote: batch.id } : {}, { replace: true });
          }}
        >
          Cadastros anteriores para autopreenchimento
        </button>
      </div>
      {error && (!editing || mode !== "HISTORY") && <Notice>{error}</Notice>}
      {mode === "EVENT" ? (
        metadata ? (
          <EventParticipantImportWizard
            organizationId={organizationId}
            metadata={metadata}
            initialBatchId={eventBatchId}
            onRefresh={refresh}
          />
        ) : (
          !error && <p>Carregando importação…</p>
        )
      ) : (
        <>
          {info && <Notice kind="success">{info}</Notice>}
          {metadata && !metadata.ready && (
            <Notice kind="info">
              A importação aguarda a configuração dos cadastros anteriores.
            </Notice>
          )}
          {metadata?.ready && !metadata.prefillEnabled && (
            <Notice kind="info">
              O autopreenchimento público está desativado. Importe e revise o
              primeiro lote antes de ativá-lo.
            </Notice>
          )}
          <section className="panel">
            <h2>Importar planilha</h2>
            <Field
              label="Arquivo Excel"
              hint="Formato XLSX, até 10 MB e 5.000 registros."
            >
              <input
                type="file"
                accept=".xlsx"
                disabled={busy || !metadata?.ready}
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setSheets([]);
                  setMapping(null);
                }}
              />
            </Field>
            <button
              className="button outline"
              disabled={!file || busy || !metadata?.ready}
              onClick={() =>
                void run(async () => {
                  if (!file) return;
                  if (file.size > 10 * 1024 * 1024)
                    throw new Error("Escolha uma planilha com até 10 MB.");
                  const body = new FormData();
                  body.append("file", file);
                  const result = await api<{ sheets: Sheet[] }>(
                    `${base}/inspect`,
                    {
                      method: "POST",
                      body,
                    },
                  );
                  setSheets(result.sheets);
                  setSheetName(result.sheets[0].name);
                  setMapping(result.sheets[0].mapping);
                })
              }
            >
              Ler planilha
            </button>
            {sheet && mapping && (
              <>
                <Field label="Aba da planilha">
                  <select
                    value={sheetName}
                    disabled={busy}
                    onChange={(e) => {
                      setSheetName(e.target.value);
                      setMapping(
                        sheets.find((s) => s.name === e.target.value)!.mapping,
                      );
                    }}
                  >
                    {sheets.map((s) => (
                      <option key={s.name} value={s.name}>
                        {s.name} ({s.rowCount} respostas)
                      </option>
                    ))}
                  </select>
                </Field>
                <p>
                  Confira qual coluna representa cada informação. As demais
                  respostas serão preservadas para consulta no painel.
                </p>
                <div className="form-grid">
                  {importFields.map((field) => (
                    <Field
                      key={field}
                      label={importLabels[field]}
                      required={["name", "birthDate", "phone"].includes(field)}
                    >
                      <select
                        value={mapping[field] ?? -1}
                        disabled={busy}
                        onChange={(e) =>
                          setMapping({
                            ...mapping,
                            [field]:
                              Number(e.target.value) < 0
                                ? null
                                : Number(e.target.value),
                          })
                        }
                      >
                        <option value={-1}>Não importar este campo</option>
                        {sheet.headers.map((header, i) => (
                          <option key={i} value={i}>
                            {i + 1}. {header || "Sem título"}
                          </option>
                        ))}
                      </select>
                    </Field>
                  ))}
                </div>
                <button
                  className="button primary"
                  disabled={busy || !requiredMapped}
                  onClick={() =>
                    void run(async () => {
                      const body = new FormData();
                      body.append("file", file!);
                      body.append("sheet", sheetName);
                      body.append("mapping", JSON.stringify(mapping));
                      const result = await api<ImportBatch>(`${base}/preview`, {
                        method: "POST",
                        body,
                      });
                      setBatch(result);
                      setEditing(null);
                      setParams({ lote: result.id }, { replace: true });
                      await refresh();
                      setInfo(
                        result.state === "CONFIRMED"
                          ? "Este arquivo já foi importado. Nenhum cadastro foi duplicado."
                          : "Prévia preparada. Confira as linhas antes de confirmar.",
                      );
                    })
                  }
                >
                  Preparar prévia
                </button>
              </>
            )}
          </section>
          {!!metadata?.batches.filter((b) => b.mode !== "EVENT").length && (
            <section className="panel">
              <h2>Importações</h2>
              <Field label="Consultar lote">
                <select
                  disabled={busy}
                  value={batch?.id ?? ""}
                  onChange={(e) => {
                    if (e.target.value)
                      void run(() => openBatch(e.target.value));
                  }}
                >
                  <option value="">Selecione uma importação</option>
                  {metadata.batches
                    .filter((b) => b.mode !== "EVENT")
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.fileName} · {b.sheet} ·{" "}
                        {b.state === "CONFIRMED" ? "Confirmado" : "Em revisão"}
                      </option>
                    ))}
                </select>
              </Field>
            </section>
          )}
          {batch && (
            <section className="panel">
              <h2>Revisão: {batch.sheet}</h2>
              <p>
                {batch.summary.total} linhas · {batch.summary.selected}{" "}
                selecionadas · {batch.summary.pending} pendentes ·{" "}
                {batch.summary.discarded} descartadas
              </p>
              {batch.state === "CONFIRMED" && (
                <Notice kind="success">
                  Lote confirmado. Os cadastros e suas origens foram
                  preservados.
                </Notice>
              )}
              <div className="previous-table">
                <table>
                  <thead>
                    <tr>
                      <th>Linha</th>
                      <th>Nome</th>
                      <th>Celular</th>
                      <th>Revisão</th>
                      <th>Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batch.rows.map((row) => (
                      <tr key={row.id}>
                        <td>{row.rowNumber}</td>
                        <td>{row.values.name}</td>
                        <td>{row.values.phone}</td>
                        <td>
                          {row.pending ? "Pendente" : decisions[row.decision]}
                          {!!row.errors.length && (
                            <small>{row.errors.join(" ")}</small>
                          )}
                          {!!row.duplicateRows.length && (
                            <small>
                              Mesmo nome e nascimento: linhas{" "}
                              {row.duplicateRows.join(", ")}.
                            </small>
                          )}
                          {!!row.candidates.length && (
                            <small>
                              Há cadastros anteriores correspondentes.
                            </small>
                          )}
                          {row.warnings.map((w, i) => (
                            <small key={i}>{w}</small>
                          ))}
                        </td>
                        <td>
                          <button
                            className="text-button"
                            aria-haspopup="dialog"
                            disabled={busy}
                            onClick={(event) => {
                              reviewTrigger.current = event.currentTarget;
                              setError("");
                              setEditing({ ...row, values: { ...row.values } });
                            }}
                          >
                            {batch.state === "CONFIRMED"
                              ? "Consultar"
                              : "Revisar"}{" "}
                            linha {row.rowNumber}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="previous-actions">
                <button
                  className="button outline"
                  disabled={busy || batch.page <= 1}
                  onClick={() =>
                    void run(() => openBatch(batch.id, batch.page - 1))
                  }
                >
                  Linhas anteriores
                </button>
                <span>
                  Página {batch.page} de{" "}
                  {Math.max(1, Math.ceil(batch.summary.total / batch.pageSize))}
                </span>
                <button
                  className="button outline"
                  disabled={
                    busy || batch.page * batch.pageSize >= batch.summary.total
                  }
                  onClick={() =>
                    void run(() => openBatch(batch.id, batch.page + 1))
                  }
                >
                  Próximas linhas
                </button>
              </div>
              {editing && (
                <Modal
                  title={`${batch.state === "CONFIRMED" ? "Consultar" : "Revisar"} linha ${editing.rowNumber}`}
                  dirty={reviewDirty && !busy}
                  onClose={() => {
                    if (busy) return;
                    setEditing(null);
                    setError("");
                  }}
                >
                  <div className="form-grid">
                    {importFields.map((field) => (
                      <Field
                        key={field}
                        label={importLabels[field]}
                        hint={field === "birthDate" ? "DD/MM/AAAA" : undefined}
                      >
                        {field === "sex" ? (
                          <select
                            value={standardSex ?? importedSex}
                            disabled={busy || batch.state === "CONFIRMED"}
                            onChange={(e) =>
                              updateReviewValue(field, e.target.value)
                            }
                          >
                            <option value="">Não informado</option>
                            {participantImportSexOptions.map((option) => (
                              <option key={option} value={option}>
                                {option}
                              </option>
                            ))}
                            {importedSex && !standardSex && (
                              <option value={importedSex} disabled>
                                Valor importado ({importedSex})
                              </option>
                            )}
                          </select>
                        ) : (
                          <input
                            value={
                              field === "birthDate"
                                ? formatBirthDate(editing.values[field])
                                : editing.values[field]
                            }
                            disabled={busy || batch.state === "CONFIRMED"}
                            onChange={(e) =>
                              updateReviewValue(field, e.target.value)
                            }
                          />
                        )}
                      </Field>
                    ))}
                  </div>
                  {batch.state !== "CONFIRMED" && (
                    <>
                      <Field label="Decisão para esta linha">
                        <select
                          disabled={busy}
                          value={editing.decision}
                          onChange={(e) =>
                            setEditing({
                              ...editing,
                              decision: e.target.value as ImportRow["decision"],
                              replaceId: null,
                            })
                          }
                        >
                          {Object.entries(decisions)
                            .filter(
                              ([key]) =>
                                key !== "REPLACE" || editing.candidates.length,
                            )
                            .map(([key, label]) => (
                              <option key={key} value={key}>
                                {label}
                              </option>
                            ))}
                        </select>
                      </Field>
                      {editing.decision === "REPLACE" && (
                        <Field label="Cadastro a atualizar">
                          <select
                            disabled={busy}
                            value={editing.replaceId ?? ""}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                replaceId: e.target.value || null,
                              })
                            }
                          >
                            <option value="">Selecione um cadastro</option>
                            {editing.candidates.map((p) => (
                              <option value={p.id} key={p.id}>
                                {p.name} · {formatBirthDate(p.birthDate)} ·{" "}
                                {p.phone}
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                    </>
                  )}
                  <details>
                    <summary>Respostas originais da linha</summary>
                    <Original answers={editing.original} />
                  </details>
                  {error && <Notice>{error}</Notice>}
                  {batch.state !== "CONFIRMED" && (
                    <div className="review-modal-footer">
                      <button
                        className="button primary"
                        disabled={
                          busy ||
                          (editing.decision === "REPLACE" && !editing.replaceId)
                        }
                        onClick={() =>
                          void run(async () => {
                            await api(
                              `${base}/${batch.id}/rows/${editing.id}`,
                              {
                                method: "PUT",
                                body: {
                                  values: editing.values,
                                  decision: editing.decision,
                                  replaceId: editing.replaceId,
                                },
                              },
                            );
                            await openBatch(batch.id, batch.page);
                            setInfo("Revisão salva.");
                          })
                        }
                      >
                        Salvar revisão
                      </button>
                    </div>
                  )}
                </Modal>
              )}
              {batch.state !== "CONFIRMED" && (
                <button
                  className="button primary"
                  disabled={
                    busy ||
                    batch.summary.pending > 0 ||
                    batch.summary.selected === 0
                  }
                  onClick={() =>
                    void run(async () => {
                      await api(`${base}/${batch.id}/confirm`, {
                        method: "POST",
                      });
                      await openBatch(batch.id, batch.page);
                      await refresh();
                      setInfo(
                        "Importação concluída. Nenhuma inscrição ou aceite foi criado.",
                      );
                    })
                  }
                >
                  Confirmar importação
                </button>
              )}
            </section>
          )}
          {metadata?.ready && (
            <section className="panel">
              <h2>Cadastros importados</h2>
              <Field label="Buscar cadastro pelo nome">
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setProfilePage(1);
                    setDetail(null);
                  }}
                />
              </Field>
              <p>{profiles?.total ?? 0} cadastros encontrados.</p>
              <div className="previous-table">
                <table>
                  <thead>
                    <tr>
                      <th>Nome</th>
                      <th>Nascimento</th>
                      <th>Celular</th>
                      <th>Cidade</th>
                      <th>Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profiles?.items.map((p) => (
                      <tr key={p.id}>
                        <td>{p.name}</td>
                        <td>{p.birthDate.slice(0, 10)}</td>
                        <td>{p.phone}</td>
                        <td>{p.city || "—"}</td>
                        <td>
                          <button
                            className="text-button"
                            disabled={busy}
                            onClick={() =>
                              void run(async () =>
                                setDetail(
                                  await api<PreviousParticipant>(
                                    `${profileBase}/${p.id}`,
                                  ),
                                ),
                              )
                            }
                          >
                            Consultar {p.name}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="previous-actions">
                <button
                  className="button outline"
                  disabled={busy || profilePage <= 1}
                  onClick={() => setProfilePage((p) => p - 1)}
                >
                  Cadastros anteriores
                </button>
                <span>Página {profilePage}</span>
                <button
                  className="button outline"
                  disabled={busy || profilePage * 20 >= (profiles?.total ?? 0)}
                  onClick={() => setProfilePage((p) => p + 1)}
                >
                  Próximos cadastros
                </button>
              </div>
              {detail && (
                <section className="previous-review">
                  <h3>{detail.name}</h3>
                  <p>Código do cadastro: {detail.id}</p>
                  <h4>Dados aprovados</h4>
                  <dl className="previous-answers">
                    {importFields.map((field) => (
                      <div key={field}>
                        <dt>{importLabels[field]}</dt>
                        <dd>
                          {field === "birthDate"
                            ? detail.birthDate.slice(0, 10)
                            : detail[field] || "—"}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <button
                    className="text-button"
                    onClick={() => setDetail(null)}
                  >
                    Fechar cadastro
                  </button>
                  {detail.sourceRows?.map((row, i) => (
                    <details key={i} open={i === detail.sourceRows!.length - 1}>
                      <summary>
                        {row.batch.fileName} · {row.batch.sheet} · linha{" "}
                        {row.rowNumber}
                      </summary>
                      <Original answers={row.original} />
                    </details>
                  ))}
                </section>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
