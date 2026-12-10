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
  authorName: string;
}

const maxBytes = 10 * 1024 * 1024;
const allowedTypes = ["application/pdf", "image/jpeg", "image/png"];
const numberFormat = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 1,
});
type Operation = "upload" | "download" | "remove";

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

function saveReceipt(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

function accessDenied(error: unknown) {
  return error instanceof ApiError && [401, 403].includes(error.status);
}

function messageFor(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback;
}

export function RegistrationPaymentReceipts({
  organizationId,
  registrationId,
  open,
}: {
  organizationId: string;
  registrationId: string;
  open: boolean;
}) {
  const path = `/organizations/${organizationId}/registrations/${registrationId}/payment-receipts`;
  return <PaymentReceiptPanel key={path} path={path} open={open} />;
}

function PaymentReceiptPanel({ path, open }: { path: string; open: boolean }) {
  const [items, setItems] = useState<ReceiptMetadata[]>([]);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadedAttempt, setLoadedAttempt] = useState<number | null>(null);
  const [listError, setListError] = useState("");
  const [denied, setDenied] = useState(false);
  const [fileError, setFileError] = useState("");
  const [selection, setSelection] = useState<{
    file: File;
    requestId: string;
  } | null>(null);
  const [removing, setRemoving] = useState<ReceiptMetadata | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [removeError, setRemoveError] = useState("");
  const [busy, setBusy] = useState<Operation | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const operation = useRef<AbortController | null>(null);
  const loading = loadedAttempt !== loadAttempt;
  const clearAccess = useCallback(() => {
    setItems([]);
    setDenied(true);
    setRemoving(null);
    setSelection(null);
    setFeedback(null);
    if (fileInput.current) fileInput.current.value = "";
  }, []);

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
        if (
          accessDenied(error) ||
          (error instanceof ApiError && error.status === 404)
        )
          clearAccess();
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

  useEffect(() => () => operation.current?.abort(), []);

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
    try {
      await execute(request.signal);
    } catch (error) {
      if (request.signal.aborted) return;
      if (accessDenied(error)) {
        clearAccess();
      } else if (kind === "remove") {
        setRemoveError(messageFor(error, fallback));
      } else {
        setFeedback({ kind: "error", text: messageFor(error, fallback) });
      }
    } finally {
      operation.current = null;
      if (!request.signal.aborted) setBusy(null);
    }
  }

  function selectFile(file: File | undefined) {
    setFeedback(null);
    const error = file ? validateFile(file) : "";
    setFileError(error);
    setSelection(
      file && !error ? { file, requestId: crypto.randomUUID() } : null,
    );
    if (error && fileInput.current) fileInput.current.value = "";
  }

  function attach(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection) return;
    const body = new FormData();
    body.append("requestId", selection.requestId);
    body.append("file", selection.file);
    void runOperation(
      "upload",
      "Não foi possível anexar o comprovante.",
      async (signal) => {
        const receipt = await api<ReceiptMetadata>(path, {
          method: "POST",
          body,
          signal,
        });
        if (signal.aborted) return;
        setItems((current) =>
          current.some((item) => item.id === receipt.id)
            ? current
            : [receipt, ...current],
        );
        setSelection(null);
        setFeedback({ kind: "success", text: "Comprovante anexado." });
        if (fileInput.current) fileInput.current.value = "";
      },
    );
  }

  function download(receipt: ReceiptMetadata) {
    void runOperation(
      "download",
      "Não foi possível baixar o comprovante.",
      async (signal) => {
        const blob = await apiBlob(`${path}/${receipt.id}/download`, {
          signal,
        });
        if (!signal.aborted) saveReceipt(blob, receipt.name);
      },
    );
  }

  function remove(receipt: ReceiptMetadata) {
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
      <form className="payment-receipts-upload" onSubmit={attach}>
        <Field
          label="Arquivo do comprovante"
          hint="PDF, JPG ou PNG de até 10 MB."
          error={fileError || undefined}
        >
          <input
            ref={fileInput}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            disabled={Boolean(busy)}
            onChange={(event) => selectFile(event.currentTarget.files?.[0])}
          />
        </Field>
        <button
          type="submit"
          className="button primary"
          disabled={!selection || Boolean(busy)}
        >
          {busy === "upload" ? "Anexando…" : "Anexar comprovante"}
        </button>
      </form>
      {feedback && <Notice kind={feedback.kind}>{feedback.text}</Notice>}
      {items.length ? (
        <ul
          className="payment-receipts-list"
          aria-label="Comprovantes anexados"
        >
          {items.map((receipt) => (
            <li key={receipt.id} className="payment-receipts-item">
              <div className="payment-receipts-description">
                <strong>{receipt.name}</strong>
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
                <button
                  type="button"
                  className="button outline"
                  aria-label={`Baixar ${receipt.name}`}
                  disabled={Boolean(busy)}
                  onClick={() => download(receipt)}
                >
                  Baixar
                </button>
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
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nenhum comprovante anexado.</p>
      )}
      {removing && (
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
