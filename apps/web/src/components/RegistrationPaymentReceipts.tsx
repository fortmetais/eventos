import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { api, apiBlob, ApiError } from "../lib/api";
import { dateTime } from "../lib/types";
import { Modal } from "./Modal";
import { Field, Loading, Notice } from "./ui";
import "./RegistrationPaymentReceipts.css";

interface ReceiptMetadata {
  id: string;
  name: string;
  contentType: string;
  size: number;
  createdAt: string;
  authorName?: string | null;
  description?: string | null;
}

interface PendingReceipt {
  file: File;
  requestId: string;
  description: string;
  attempted: boolean;
}

const maxBytes = 10 * 1024 * 1024;
const allowedTypes = ["application/pdf", "image/jpeg", "image/png"];
const numberFormat = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 1,
});
type Operation = "upload" | "preview" | "download" | "remove";

class ReceiptFileUnavailableError extends Error {
  constructor() {
    super(
      "Não foi possível ler o arquivo selecionado. Salve-o no celular em Arquivos ou Downloads e selecione-o novamente.",
    );
  }
}

class ReceiptUploadTransportError extends Error {
  constructor() {
    super(
      "O navegador não conseguiu concluir o envio. Confira a conexão e tente novamente. Se persistir, salve o arquivo em Downloads e selecione-o novamente.",
    );
  }
}

class ReceiptUploadResponseError extends Error {
  constructor() {
    super(
      "O envio não foi confirmado. Tente anexar novamente para verificar o mesmo comprovante.",
    );
  }
}

function isReceiptMetadata(value: unknown): value is ReceiptMetadata {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    Boolean(item.id.trim()) &&
    typeof item.name === "string" &&
    Boolean(item.name.trim()) &&
    typeof item.contentType === "string" &&
    allowedTypes.includes(item.contentType) &&
    typeof item.size === "number" &&
    Number.isInteger(item.size) &&
    item.size > 0 &&
    item.size <= maxBytes &&
    typeof item.createdAt === "string" &&
    Number.isFinite(Date.parse(item.createdAt)) &&
    (item.authorName == null || typeof item.authorName === "string") &&
    (item.description == null || typeof item.description === "string")
  );
}

function readReceiptFile(file: File, signal: AbortSignal): Promise<File> {
  const expectedSize = file.size;
  const validation = validateFile(file);
  if (validation) return Promise.reject(new ReceiptFileUnavailableError());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const cleanup = () => {
      signal.removeEventListener("abort", abort);
      reader.onload = null;
      reader.onerror = null;
      reader.onabort = null;
    };
    const fail = () => {
      cleanup();
      reject(new ReceiptFileUnavailableError());
    };
    const abort = () => {
      cleanup();
      reader.abort();
      reject(new DOMException("Leitura cancelada.", "AbortError"));
    };
    reader.onerror = fail;
    reader.onabort = fail;
    reader.onload = () => {
      const bytes = reader.result;
      cleanup();
      if (
        !bytes ||
        typeof bytes === "string" ||
        bytes.byteLength !== expectedSize ||
        bytes.byteLength > maxBytes ||
        bytes.byteLength === 0
      ) {
        reject(new ReceiptFileUnavailableError());
        return;
      }
      try {
        resolve(new File([bytes], file.name, { type: file.type }));
      } catch {
        reject(new ReceiptFileUnavailableError());
      }
    };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      abort();
      return;
    }
    try {
      reader.readAsArrayBuffer(file);
    } catch {
      fail();
    }
  });
}

function validateFile(file: File) {
  if (!file.size) return "Selecione um arquivo com conteúdo.";
  if (file.size > maxBytes) return "O comprovante deve ter até 10 MB.";
  const genericType = !file.type || file.type === "application/octet-stream";
  if (
    !allowedTypes.includes(file.type) &&
    !(genericType && /\.(?:pdf|jpe?g|png)$/i.test(file.name))
  )
    return "Selecione um arquivo PDF, JPG ou PNG.";
  return "";
}

function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${numberFormat.format(bytes / 1024)} KB`;
  return `${numberFormat.format(bytes / (1024 * 1024))} MB`;
}

function saveReceipt(url: string, name: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
  }
}

function accessDenied(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}

function messageFor(error: unknown, fallback: string) {
  return error instanceof ApiError ||
    error instanceof ReceiptFileUnavailableError ||
    error instanceof ReceiptUploadTransportError ||
    error instanceof ReceiptUploadResponseError
    ? error.message
    : fallback;
}

export function RegistrationPaymentReceipts({
  organizationId,
  registrationId,
  open,
  canUpload = true,
  canRemove = true,
  inlinePdf = true,
  onChanged,
}: {
  organizationId: string;
  registrationId: string;
  open: boolean;
  canUpload?: boolean;
  canRemove?: boolean;
  inlinePdf?: boolean;
  onChanged?: () => void;
}) {
  const path = `/organizations/${organizationId}/registrations/${registrationId}/payment-receipts`;
  return (
    <PaymentReceiptPanel
      key={path}
      path={path}
      open={open}
      canUpload={canUpload}
      canRemove={canRemove}
      inlinePdf={inlinePdf}
      onChanged={onChanged}
    />
  );
}

function PaymentReceiptPanel({
  path,
  open,
  canUpload,
  canRemove,
  inlinePdf,
  onChanged,
}: {
  path: string;
  open: boolean;
  canUpload: boolean;
  canRemove: boolean;
  inlinePdf: boolean;
  onChanged?: () => void;
}) {
  const [items, setItems] = useState<ReceiptMetadata[]>([]);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadedAttempt, setLoadedAttempt] = useState<number | null>(null);
  const [listError, setListError] = useState("");
  const [denied, setDenied] = useState(false);
  const [fileError, setFileError] = useState("");
  const [selection, setSelection] = useState<PendingReceipt[]>([]);
  const [preview, setPreview] = useState<{
    receipt: ReceiptMetadata;
    url: string | null;
  } | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [removing, setRemoving] = useState<ReceiptMetadata | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [removeError, setRemoveError] = useState("");
  const [busy, setBusy] = useState<Operation | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const operation = useRef<AbortController | null>(null);
  const stableFiles = useRef(new WeakSet<File>());
  const blobUrls = useRef(new Set<string>());
  const previewUrl = useRef<string | null>(null);
  const clearPreview = useCallback(() => {
    if (previewUrl.current) {
      URL.revokeObjectURL(previewUrl.current);
      blobUrls.current.delete(previewUrl.current);
      previewUrl.current = null;
    }
    setPreview(null);
    setPreviewError("");
  }, []);
  const revokeUrls = useCallback(() => {
    for (const url of blobUrls.current) URL.revokeObjectURL(url);
    blobUrls.current.clear();
    previewUrl.current = null;
  }, []);
  const loading = loadedAttempt !== loadAttempt;
  const clearAccess = useCallback(() => {
    setItems([]);
    setDenied(true);
    setRemoving(null);
    setSelection([]);
    setFeedback(null);
    clearPreview();
    revokeUrls();
    if (fileInput.current) fileInput.current.value = "";
  }, [clearPreview, revokeUrls]);

  useEffect(() => {
    if (!open || !loading || denied) return;
    const request = new AbortController();
    void api<{ items: ReceiptMetadata[] }>(path, { signal: request.signal })
      .then(({ items }) => {
        if (request.signal.aborted) return;
        setItems(items);
        setListError("");
      })
      .catch((error: unknown) => {
        if (request.signal.aborted) return;
        if (accessDenied(error)) clearAccess();
        else
          setListError(
            messageFor(error, "Não foi possível carregar os comprovantes."),
          );
      })
      .finally(() => {
        if (!request.signal.aborted) setLoadedAttempt(loadAttempt);
      });
    return () => request.abort();
  }, [path, open, loading, loadAttempt, denied, clearAccess]);

  useEffect(
    () => () => {
      operation.current?.abort();
      revokeUrls();
    },
    [revokeUrls],
  );
  useEffect(() => {
    if (open) return;
    operation.current?.abort();
    operation.current = null;
    setBusy(null);
    clearPreview();
    revokeUrls();
  }, [open, clearPreview, revokeUrls]);
  useEffect(() => {
    if (!canUpload) {
      setSelection([]);
      if (busy === "upload") {
        operation.current?.abort();
        operation.current = null;
        setBusy(null);
      }
    }
    if (!canRemove) setRemoving(null);
  }, [canUpload, canRemove, busy]);

  async function runOperation(
    kind: Operation,
    fallback: string,
    execute: (signal: AbortSignal) => Promise<void>,
  ) {
    if (operation.current) return;
    const request = new AbortController();
    operation.current = request;
    setBusy(kind);
    setFeedback(null);
    setRemoveError("");
    if (kind === "preview" || kind === "download") setPreviewError("");
    try {
      await execute(request.signal);
    } catch (error) {
      if (request.signal.aborted) return;
      if (accessDenied(error)) {
        clearAccess();
      } else if (kind === "preview" || kind === "download") {
        setPreviewError(messageFor(error, fallback));
      } else if (kind === "remove") {
        setRemoveError(messageFor(error, fallback));
      } else {
        if (
          kind === "upload" &&
          error instanceof ReceiptFileUnavailableError &&
          fileInput.current
        )
          fileInput.current.value = "";
        setFeedback({ kind: "error", text: messageFor(error, fallback) });
      }
    } finally {
      if (operation.current === request) operation.current = null;
      if (!request.signal.aborted) setBusy(null);
    }
  }

  function selectFiles(files: FileList | null) {
    setFeedback(null);
    const chosen = Array.from(files ?? []);
    const errors = chosen.flatMap((file) => {
      const error = validateFile(file);
      return error
        ? [chosen.length === 1 ? error : `${file.name}: ${error}`]
        : [];
    });
    setFileError(errors.join(" "));
    setSelection((current) => {
      const reused = new Set<string>();
      return chosen
        .filter((file) => !validateFile(file))
        .map((file) => {
          const previous = current.find(
            (item) =>
              !reused.has(item.requestId) &&
              item.file.name === file.name &&
              item.file.size === file.size,
          );
          if (previous) {
            reused.add(previous.requestId);
            return {
              ...previous,
              file,
            };
          }
          return {
            file,
            requestId: crypto.randomUUID(),
            description: "",
            attempted: false,
          };
        });
    });
  }

  function attach(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canUpload || !selection.length) return;
    void runOperation(
      "upload",
      "Não foi possível anexar o comprovante.",
      async (signal) => {
        let changed = false;
        try {
          for (const pending of selection) {
            const file = stableFiles.current.has(pending.file)
              ? pending.file
              : await readReceiptFile(pending.file, signal);
            if (signal.aborted) return;
            stableFiles.current.add(file);
            setSelection((current) =>
              current.map((item) =>
                item.requestId === pending.requestId
                  ? { ...item, file, attempted: true }
                  : item,
              ),
            );
            const body = new FormData();
            body.append("requestId", pending.requestId);
            body.append("file", file);
            body.append("description", pending.description.trim());
            const receipt = await api<unknown>(path, {
              method: "POST",
              body,
              signal,
            }).catch((error: unknown) => {
              if (
                error instanceof TypeError ||
                (error instanceof DOMException && error.name === "NetworkError")
              )
                throw new ReceiptUploadTransportError();
              throw error;
            });
            if (signal.aborted) return;
            if (!isReceiptMetadata(receipt))
              throw new ReceiptUploadResponseError();
            changed = true;
            setItems((current) =>
              current.some((item) => item.id === receipt.id)
                ? current
                : [receipt, ...current],
            );
            setSelection((current) =>
              current.filter((item) => item.requestId !== pending.requestId),
            );
          }
        } finally {
          if (changed && !signal.aborted) onChanged?.();
        }
        setFeedback({
          kind: "success",
          text:
            selection.length > 1
              ? "Comprovantes anexados."
              : "Comprovante anexado.",
        });
        if (fileInput.current) fileInput.current.value = "";
      },
    );
  }

  function showPreview(receipt: ReceiptMetadata) {
    clearPreview();
    setPreview({ receipt, url: null });
    void runOperation(
      "preview",
      "Não foi possível abrir a prévia do comprovante.",
      async (signal) => {
        const blob = await apiBlob(`${path}/${receipt.id}/preview`, { signal });
        if (signal.aborted) return;
        if (
          !allowedTypes.includes(receipt.contentType) ||
          blob.type.split(";", 1)[0] !== receipt.contentType
        )
          throw new Error("Formato da prévia incompatível com o comprovante.");
        const url = URL.createObjectURL(blob);
        blobUrls.current.add(url);
        previewUrl.current = url;
        setPreview({ receipt, url });
      },
    );
  }

  function closePreview() {
    operation.current?.abort();
    operation.current = null;
    setBusy(null);
    clearPreview();
  }

  function download(receipt: ReceiptMetadata) {
    void runOperation(
      "download",
      "Não foi possível baixar o comprovante.",
      async (signal) => {
        const blob = await apiBlob(`${path}/${receipt.id}/download`, {
          signal,
        });
        if (!signal.aborted) {
          const url = URL.createObjectURL(blob);
          blobUrls.current.add(url);
          saveReceipt(url, receipt.name);
          window.setTimeout(() => {
            if (blobUrls.current.delete(url)) URL.revokeObjectURL(url);
          }, 60_000);
        }
      },
    );
  }

  function remove(receipt: ReceiptMetadata) {
    if (!canRemove) return;
    void runOperation(
      "remove",
      "Não foi possível remover o comprovante.",
      async (signal) => {
        const result = await api<{ removed: true; cleanupPending: boolean }>(
          `${path}/${receipt.id}`,
          { method: "DELETE", signal },
        );
        if (signal.aborted) return;
        setItems((current) => current.filter((item) => item.id !== receipt.id));
        onChanged?.();
        setRemoving(null);
        setFeedback({
          kind: "success",
          text: result.cleanupPending
            ? "Comprovante removido. A limpeza do arquivo está pendente."
            : "Comprovante removido.",
        });
        requestAnimationFrame(() => fileInput.current?.focus());
      },
    );
  }

  if (denied)
    return <Notice>Você não tem acesso aos comprovantes desta ficha.</Notice>;
  if (loading) return open ? <Loading /> : null;
  if (listError)
    return (
      <div className="payment-receipts">
        <Notice>{listError}</Notice>
        <button
          type="button"
          className="button outline"
          onClick={() => setLoadAttempt(loadAttempt + 1)}
        >
          Tentar novamente
        </button>
      </div>
    );

  return (
    <div className="payment-receipts">
      {canUpload && (
        <form className="payment-receipts-upload" onSubmit={attach}>
          <Field
            label="Arquivo do comprovante"
            hint="Selecione um ou mais arquivos PDF, JPG ou PNG de até 10 MB cada."
            error={fileError || undefined}
          >
            <input
              ref={fileInput}
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              disabled={Boolean(busy)}
              onChange={(event) => selectFiles(event.currentTarget.files)}
            />
          </Field>
          {selection.length > 0 && (
            <ul
              className="payment-receipts-pending"
              aria-label="Arquivos selecionados"
            >
              {selection.map((pending) => (
                <li key={pending.requestId}>
                  <strong>{pending.file.name}</strong>
                  <Field label={`Descrição de ${pending.file.name} (opcional)`}>
                    <textarea
                      value={pending.description}
                      maxLength={500}
                      rows={2}
                      disabled={Boolean(busy) || pending.attempted}
                      onChange={(event) => {
                        const description = event.target.value;
                        setSelection((current) =>
                          current.map((item) =>
                            item.requestId === pending.requestId
                              ? { ...item, description }
                              : item,
                          ),
                        );
                      }}
                    />
                  </Field>
                  {pending.attempted && (
                    <p className="payment-receipt-preview-hint">
                      Descrição preservada para repetir este envio com
                      segurança.
                    </p>
                  )}
                  <button
                    type="button"
                    className="button text"
                    disabled={Boolean(busy)}
                    aria-label={`Retirar ${pending.file.name} da seleção`}
                    onClick={() => {
                      if (selection.length === 1 && fileInput.current)
                        fileInput.current.value = "";
                      setFeedback(null);
                      setSelection((current) =>
                        current.filter(
                          (item) => item.requestId !== pending.requestId,
                        ),
                      );
                    }}
                  >
                    Retirar da seleção
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="submit"
            className="button primary"
            disabled={!selection.length || Boolean(busy)}
          >
            {busy === "upload"
              ? "Anexando…"
              : selection.length > 1
                ? "Anexar comprovantes"
                : "Anexar comprovante"}
          </button>
        </form>
      )}
      {feedback && <Notice kind={feedback.kind}>{feedback.text}</Notice>}
      {items.length ? (
        <ul
          className="payment-receipts-list"
          aria-label="Comprovantes anexados"
        >
          {items.map((receipt) => (
            <li key={receipt.id} className="payment-receipts-item">
              <div className="payment-receipts-description">
                <button
                  type="button"
                  className="payment-receipt-name"
                  aria-label={`Visualizar ${receipt.name}`}
                  disabled={Boolean(busy)}
                  onClick={() => showPreview(receipt)}
                >
                  {receipt.name}
                </button>
                {receipt.description && (
                  <p className="payment-receipt-caption">
                    {receipt.description}
                  </p>
                )}
                <p>
                  {fileSize(receipt.size)} ·{" "}
                  {receipt.authorName || "Conta da organização"}
                  {" · "}
                  <time dateTime={receipt.createdAt}>
                    {dateTime(receipt.createdAt)}
                  </time>
                </p>
              </div>
              <div className="payment-receipts-actions">
                {canRemove && (
                  <button
                    type="button"
                    className="button outline"
                    aria-label={`Remover ${receipt.name}`}
                    disabled={Boolean(busy)}
                    onClick={() => {
                      setRemoveError("");
                      setRemoving(receipt);
                    }}
                  >
                    Remover
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nenhum comprovante anexado.</p>
      )}
      {preview && (
        <Modal title="Prévia do comprovante" onClose={closePreview}>
          <div className="payment-receipt-preview">
            <h3>{preview.receipt.name}</h3>
            {preview.receipt.description && (
              <p className="payment-receipt-caption">
                {preview.receipt.description}
              </p>
            )}
            {busy === "preview" && <Loading />}
            {previewError && <Notice>{previewError}</Notice>}
            {preview.url &&
              (preview.receipt.contentType === "application/pdf" ? (
                <>
                  {/* O leitor nativo de PDF é bloqueado em iframes com sandbox.
                      A prévia recebe somente o blob autenticado e com MIME conferido. */}
                  {inlinePdf && navigator.pdfViewerEnabled !== false && (
                    <iframe
                      title={`Prévia de ${preview.receipt.name}`}
                      src={preview.url}
                      referrerPolicy="no-referrer"
                      className="payment-receipt-pdf"
                    />
                  )}
                  <p className="payment-receipt-preview-hint">
                    {inlinePdf
                      ? "Se o PDF não aparecer, abra a prévia em outra aba ou baixe o arquivo."
                      : "Abra o PDF em outra aba para visualizar no tamanho da tela."}
                  </p>
                  <a
                    href={preview.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="button outline"
                  >
                    Abrir prévia em outra aba
                  </a>
                </>
              ) : (
                <img
                  src={preview.url}
                  alt={`Comprovante ${preview.receipt.name}`}
                />
              ))}
            <div className="payment-receipts-actions">
              <button
                type="button"
                className="button primary"
                aria-label={`Baixar ${preview.receipt.name}`}
                disabled={Boolean(busy)}
                onClick={() => download(preview.receipt)}
              >
                {busy === "download" ? "Baixando…" : "Baixar"}
              </button>
              <button
                type="button"
                className="button outline"
                onClick={closePreview}
              >
                Fechar prévia
              </button>
            </div>
          </div>
        </Modal>
      )}
      {canRemove && removing && (
        <Modal
          title="Remover comprovante"
          onClose={() => {
            if (!busy) setRemoving(null);
          }}
        >
          <p>Remover “{removing.name}” desta ficha?</p>
          {removeError && <Notice>{removeError}</Notice>}
          <div className="payment-receipts-actions">
            <button
              type="button"
              className="button outline"
              disabled={Boolean(busy)}
              onClick={() => setRemoving(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="button outline danger"
              disabled={Boolean(busy)}
              onClick={() => remove(removing)}
            >
              {busy === "remove" ? "Removendo…" : "Remover comprovante"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
