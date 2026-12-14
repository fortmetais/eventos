import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Medal, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { ApiError, api, apiFieldErrorMessage } from "../lib/api";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import { date } from "../lib/types";
import {
  medalKindLabels,
  medalRequestLabels,
  medalWorkflowLabels,
  type MedalDesign,
  type MedalEvent,
  type MedalKind,
  type MedalRequestType,
  type MedalWorkflow,
  type OrganizationMedalsData,
} from "../lib/medal-workflows";
import { Modal } from "./Modal";
import { MedalTemplateDesigner } from "./MedalTemplateDesigner";
import { Field, Notice } from "./ui";

const allowedImages = "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp";
const maxImageSize = 10 * 1024 * 1024;
const maxProposals = 4;

function multipart(data: object) {
  const body = new FormData();
  body.set("data", JSON.stringify(data));
  return body;
}

function errorMessage(error: unknown) {
  return (
    apiFieldErrorMessage(error) ||
    (error instanceof Error
      ? error.message
      : "Não foi possível salvar. Tente novamente.")
  );
}

function useMedalSave(
  onConflict: () => void,
  onSaved: (message: string) => void,
) {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(path: string, body: unknown, message: string) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await api(path, { method: "POST", body });
      onSaved(message);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) onConflict();
      setError(errorMessage(error));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { save, busy, error, setError, running };
}

function ImagePlaceholder({ children }: { children: ReactNode }) {
  return (
    <span className="medal-image-placeholder">
      <Medal size={27} aria-hidden="true" />
      {children}
    </span>
  );
}

export function MedalDesignImage({
  design,
  onRefresh,
}: {
  design: MedalDesign;
  onRefresh?: () => void;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!design.imageUrl || failedUrl === design.imageUrl) {
    return (
      <div className="medal-design-image">
        <ImagePlaceholder>
          Prévia indisponível
          {onRefresh && (
            <button
              type="button"
              className="text-button medal-reload-preview"
              onClick={onRefresh}
            >
              Recarregar prévia
            </button>
          )}
        </ImagePlaceholder>
      </div>
    );
  }
  return (
    <a
      className="medal-design-image"
      href={design.imageUrl}
      target="_blank"
      rel="noreferrer"
      aria-label={`Abrir prévia de ${design.label} em nova aba`}
    >
      <img
        alt={design.label}
        loading="lazy"
        decoding="async"
        src={design.imageUrl}
        onError={() => setFailedUrl(design.imageUrl)}
      />
    </a>
  );
}

function LocalMedalImage({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [file]);
  return (
    <div className="medal-design-image">
      {url && <img src={url} alt={`Prévia de ${file.name}`} />}
    </div>
  );
}

function EventContext({ event }: { event: MedalEvent }) {
  const location = [event.location, event.city].filter(Boolean).join(" · ");
  const start = date(event.startsAt);
  const end = date(event.endsAt);
  return (
    <dl className="medal-event-context">
      <div>
        <dt>Data do evento</dt>
        <dd>
          {start}
          {start !== end && ` a ${end}`}
        </dd>
      </div>
      {location && (
        <div>
          <dt>Local</dt>
          <dd>{location}</dd>
        </div>
      )}
      {event.description && (
        <div className="medal-full-row">
          <dt>Descrição do evento</dt>
          <dd>{event.description}</dd>
        </div>
      )}
    </dl>
  );
}

type DialogControls = {
  base: string;
  onClose: () => void;
  onSaved: (message: string) => void;
  onConflict: () => void;
};

export function MedalRequestDialog({
  base,
  events,
  eventId: initialEventId,
  kind: initialKind,
  items,
  workflow,
  onClose,
  onSaved,
  onConflict,
}: DialogControls & {
  events: OrganizationMedalsData["events"];
  eventId: string;
  kind?: MedalKind;
  items: MedalWorkflow[];
  workflow?: MedalWorkflow;
}) {
  const choices = events.filter(
    (event) => event.status !== "CANCELLED" && event.kinds.length > 0,
  );
  const [eventId, setEventId] = useState(
    workflow?.event.id ??
      (choices.some((event) => event.id === initialEventId)
        ? initialEventId
        : ""),
  );
  const [kind, setKind] = useState<MedalKind | "">(
    workflow?.kind ??
      choices
        .find((event) => event.id === eventId)
        ?.kinds.find((kind) => kind === initialKind) ??
      "",
  );
  const [requestType, setRequestType] = useState<MedalRequestType>(
    workflow?.requestType ?? "SUBMIT",
  );
  const [title, setTitle] = useState(workflow?.title ?? "");
  const [brief, setBrief] = useState(workflow?.brief ?? "");
  const [file, setFile] = useState<File>();
  const { busy, error, save, setError, running } = useMedalSave(
    onConflict,
    onSaved,
  );
  const event = choices.find((item) => item.id === eventId);
  const matching = items.find(
    (item) => item.event.id === eventId && item.kind === kind,
  );
  const stale = Boolean(workflow && matching?.revision !== workflow.revision);
  const existing = Boolean(!workflow && matching);
  const dirty = Boolean(
    file ||
    title !== (workflow?.title ?? "") ||
    brief !== (workflow?.brief ?? ""),
  );
  useUnsavedChanges(dirty, { busy });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (existing || stale || !kind || !eventId) return;
    if (requestType === "SUBMIT" && !file) {
      setError("Selecione a arte da medalha para enviar.");
      return;
    }
    const data = multipart({
      eventId,
      kind,
      requestType,
      title: title.trim(),
      brief: brief.trim(),
      revision: workflow?.revision,
    });
    if (file) data.set("image", file);
    void save(
      base,
      data,
      workflow
        ? "Solicitação reenviada à Administração."
        : "Solicitação enviada à Administração.",
    );
  }

  return (
    <Modal
      title={
        workflow?.status === "APPROVED"
          ? "Propor novo modelo"
          : workflow
            ? "Reenviar solicitação"
            : "Nova solicitação de medalha"
      }
      onClose={() => {
        if (!running.current) onClose();
      }}
      dirty={dirty && !busy}
    >
      <form className="medal-dialog-flow" onSubmit={submit}>
        {error && <Notice>{error}</Notice>}
        {stale && (
          <Notice>
            A solicitação mudou. Feche esta janela e abra a versão atualizada.
          </Notice>
        )}
        {existing && (
          <Notice kind="info">
            Já existe uma solicitação para esta ficha. Abra o pedido na lista de
            solicitações.
          </Notice>
        )}
        <fieldset disabled={busy || stale} className="medal-dialog-flow">
          <div className="medal-form-grid">
            <Field label="Evento" required>
              <select
                value={eventId}
                disabled={Boolean(workflow)}
                required
                onChange={(event) => {
                  const choice = choices.find(
                    (item) => item.id === event.target.value,
                  );
                  setEventId(event.target.value);
                  setKind(choice?.kinds.length === 1 ? choice.kinds[0] : "");
                }}
              >
                <option value="">Selecione o evento</option>
                {choices.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Ficha" required>
              <select
                value={kind}
                disabled={Boolean(workflow) || !eventId}
                required
                onChange={(event) =>
                  setKind(event.target.value as MedalKind | "")
                }
              >
                <option value="">Selecione a ficha</option>
                {event?.kinds.map((value) => (
                  <option key={value} value={value}>
                    {medalKindLabels[value]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {event && <EventContext event={event} />}
          <Field label="Tipo de pedido" required>
            <select
              value={requestType}
              onChange={(event) =>
                setRequestType(event.target.value as MedalRequestType)
              }
            >
              <option value="SUBMIT">Enviar arte pronta</option>
              <option value="CREATE">Solicitar criação</option>
            </select>
          </Field>
          <Field label="Nome da medalha" required>
            <input
              value={title}
              required
              minLength={3}
              maxLength={100}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
          <Field
            label="Informações para o modelo"
            required
            hint="Informe tema, texto, símbolos ou cores do evento e orientações para a arte."
          >
            <textarea
              value={brief}
              required
              rows={4}
              minLength={10}
              maxLength={2500}
              onChange={(event) => setBrief(event.target.value)}
            />
          </Field>
          <Field
            label={
              requestType === "SUBMIT"
                ? "Arte da medalha"
                : "Imagem de referência (opcional)"
            }
            required={requestType === "SUBMIT"}
            hint="JPEG, PNG ou WebP, até 10 MB."
          >
            <input
              type="file"
              required={requestType === "SUBMIT" && !file}
              accept={allowedImages}
              onChange={(event) => {
                const next = event.target.files?.[0];
                if (next && next.size > maxImageSize) {
                  event.target.value = "";
                  setFile(undefined);
                  setError("Escolha uma imagem de até 10 MB.");
                  return;
                }
                setError("");
                setFile(next);
              }}
            />
          </Field>
          {file && <LocalMedalImage file={file} />}
          {workflow?.publishedDesign && (
            <Notice kind="info">
              O modelo aprovado continuará disponível no quadro até a aprovação
              de outro.
            </Notice>
          )}
          <button
            type="submit"
            className="button primary medal-action"
            disabled={
              existing ||
              !event ||
              !kind ||
              title.trim().length < 3 ||
              brief.trim().length < 10 ||
              (requestType === "SUBMIT" && !file)
            }
          >
            {busy
              ? "Enviando…"
              : workflow
                ? "Reenviar solicitação"
                : "Enviar solicitação"}
          </button>
        </fieldset>
      </form>
    </Modal>
  );
}

type Decision = "APPROVE" | "REQUEST_CHANGES" | "PROPOSE";
type ProposalFile = { id: string; file: File; label: string };

function MedalDecisionForm({
  base,
  workflow,
  admin,
  onSaved,
  onConflict,
  onDraftChange,
}: Omit<DialogControls, "onClose"> & {
  workflow: MedalWorkflow;
  admin: boolean;
  onDraftChange: (value: { dirty: boolean; busy: boolean }) => void;
}) {
  const incoming = workflow.designs.find(
    (design) =>
      design.source === "ORGANIZATION" && design.round === workflow.round,
  );
  const candidates = workflow.designs.filter(
    (design) => design.source === "ADMIN" && design.round === workflow.round,
  );
  const approveIncoming = Boolean(
    admin &&
    incoming &&
    workflow.requestType === "SUBMIT" &&
    workflow.status === "ADMIN_REVIEW",
  );
  const initialAction = admin && !approveIncoming ? "PROPOSE" : "APPROVE";
  const [action, setAction] = useState<Decision>(initialAction);
  const [note, setNote] = useState("");
  const [selection, setSelection] = useState(
    candidates.length === 1 ? candidates[0].id : "",
  );
  const [files, setFiles] = useState<ProposalFile[]>([]);
  const [designing, setDesigning] = useState(false);
  const [revision] = useState(workflow.revision);
  const stale = workflow.revision !== revision;
  const { busy, error, save, setError } = useMedalSave(onConflict, onSaved);
  const fileSequence = useRef(0);
  const dirtied = Boolean(
    note ||
    files.length ||
    designing ||
    action !== initialAction ||
    (selection && candidates.length > 1),
  );
  useUnsavedChanges(dirtied, { busy });
  useEffect(() => {
    onDraftChange({ dirty: dirtied, busy });
  }, [dirtied, busy, onDraftChange]);
  useEffect(
    () => () => onDraftChange({ dirty: false, busy: false }),
    [onDraftChange],
  );

  function addProposals(proposals: File[]) {
    if (!proposals.length) return;
    if (files.length + proposals.length > maxProposals) {
      setError("Envie até quatro modelos de cada vez.");
      return;
    }
    if (proposals.some((file) => file.size > maxImageSize)) {
      setError("Escolha imagens de até 10 MB cada.");
      return;
    }
    setError("");
    const next = proposals.map((file, index) => ({
      id: String(++fileSequence.current),
      file,
      label: `Modelo ${files.length + index + 1}`,
    }));
    setFiles((current) => [...current, ...next]);
  }

  const selectedDesign = admin
    ? approveIncoming
      ? incoming
      : undefined
    : candidates.find((design) => design.id === selection);
  const designId = selectedDesign?.imageUrl ? selectedDesign.id : undefined;
  const cannotSubmit =
    (action === "APPROVE" && !designId) ||
    (action === "REQUEST_CHANGES" && note.trim().length < 3) ||
    (action === "PROPOSE" &&
      (!files.length || files.some((file) => !file.label.trim()))) ||
    (note.trim().length > 0 && note.trim().length < 3);
  const buttonLabel =
    action === "APPROVE"
      ? "Aprovar e incluir no quadro"
      : action === "PROPOSE"
        ? "Enviar modelos para a organização"
        : "Solicitar ajustes";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (stale || cannotSubmit) return;
    const data = {
      revision,
      action,
      designId: action === "APPROVE" ? designId : undefined,
      note: note.trim() || undefined,
      labels:
        action === "PROPOSE"
          ? files.map((file) => file.label.trim())
          : undefined,
    };
    const body = admin ? multipart(data) : data;
    if (action === "PROPOSE" && body instanceof FormData) {
      files.forEach(({ file }) => body.append("images", file));
    }
    const message =
      action === "APPROVE"
        ? "Modelo aprovado e incluído no quadro do evento."
        : action === "PROPOSE"
          ? "Modelos enviados para aprovação da organização."
          : "Pedido de ajustes enviado.";
    void save(`${base}/${workflow.id}/decision`, body, message);
  }

  return (
    <form className="medal-dialog-flow medal-decision-form" onSubmit={submit}>
      {error && <Notice>{error}</Notice>}
      {stale && (
        <Notice>
          A solicitação mudou. Feche esta janela e abra a versão atualizada.
        </Notice>
      )}
      <fieldset disabled={busy || stale} className="medal-dialog-flow">
        <Field label="Decisão">
          <select
            value={action}
            onChange={(event) => setAction(event.target.value as Decision)}
          >
            {(!admin || approveIncoming) && (
              <option value="APPROVE">Aprovar modelo</option>
            )}
            {admin && <option value="PROPOSE">Enviar modelos</option>}
            <option value="REQUEST_CHANGES">Pedir ajustes</option>
          </select>
        </Field>
        {!admin && action === "APPROVE" && (
          <fieldset className="medal-candidates">
            <legend>Escolha um modelo para o quadro</legend>
            <div className="medal-design-grid">
              {candidates.map((design) => (
                <div key={design.id} className="medal-design-option">
                  <MedalDesignImage design={design} onRefresh={onConflict} />
                  <label className="medal-design-select">
                    <input
                      name="chosen-medal"
                      type="radio"
                      checked={selection === design.id}
                      onChange={() => setSelection(design.id)}
                    />
                    {design.label}
                  </label>
                </div>
              ))}
            </div>
          </fieldset>
        )}
        {action === "PROPOSE" && (
          <>
            <Field
              label="Anexar modelos"
              hint="JPEG, PNG ou WebP, até quatro arquivos de 10 MB cada."
            >
              <input
                type="file"
                multiple
                accept={allowedImages}
                disabled={files.length >= maxProposals}
                onChange={(event) => {
                  addProposals(Array.from(event.target.files ?? []));
                  event.target.value = "";
                }}
              />
            </Field>
            <button
              type="button"
              className="button outline medal-action"
              disabled={files.length >= maxProposals}
              aria-expanded={designing}
              onClick={() => setDesigning(!designing)}
            >
              {designing
                ? "Fechar editor de medalha"
                : "Criar modelo no painel"}
            </button>
            {designing && (
              <MedalTemplateDesigner
                workflow={workflow}
                disabled={busy || stale || files.length >= maxProposals}
                onAdd={(file) => {
                  addProposals([file]);
                  setDesigning(false);
                }}
              />
            )}
            <div className="medal-design-grid">
              {files.map(({ id, file, label }) => (
                <div key={id} className="medal-design-option">
                  <LocalMedalImage file={file} />
                  <Field label="Nome do modelo" required>
                    <input
                      value={label}
                      required
                      maxLength={80}
                      onChange={(event) =>
                        setFiles((current) =>
                          current.map((entry) =>
                            entry.id === id
                              ? { ...entry, label: event.target.value }
                              : entry,
                          ),
                        )
                      }
                    />
                  </Field>
                  <button
                    type="button"
                    className="text-button medal-remove"
                    aria-label={`Remover ${label || file.name}`}
                    onClick={() =>
                      setFiles((current) =>
                        current.filter((entry) => entry.id !== id),
                      )
                    }
                  >
                    <Trash2 size={16} aria-hidden="true" /> Remover
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
        <Field
          label={
            action === "REQUEST_CHANGES"
              ? "O que precisa mudar?"
              : "Mensagem à outra equipe"
          }
          required={action === "REQUEST_CHANGES"}
          hint={action === "REQUEST_CHANGES" ? undefined : "Opcional."}
        >
          <textarea
            rows={3}
            maxLength={1000}
            required={action === "REQUEST_CHANGES"}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
        {action === "APPROVE" && (
          <Notice kind="info">
            Esta decisão inclui o modelo no quadro. A distribuição das medalhas
            é uma etapa separada.
          </Notice>
        )}
        <button
          type="submit"
          className="button primary medal-action"
          disabled={cannotSubmit}
        >
          {busy ? "Salvando…" : buttonLabel}
        </button>
      </fieldset>
    </form>
  );
}

export function MedalReviewDialog({
  base,
  workflow,
  admin = false,
  onClose,
  onSaved,
  onConflict,
  onResubmit,
  attendanceLink,
}: DialogControls & {
  workflow: MedalWorkflow;
  admin?: boolean;
  onResubmit?: () => void;
  attendanceLink?: string;
}) {
  const adminTurn =
    workflow.status === "ADMIN_REVIEW" || workflow.status === "ADMIN_CHANGES";
  const organizerTurn = workflow.status === "ORG_REVIEW";
  const allowsChanges =
    workflow.organization.active !== false &&
    workflow.event.status !== "CANCELLED";
  const mayAct = allowsChanges && (admin ? adminTurn : organizerTurn);
  const mayResubmit =
    allowsChanges &&
    !admin &&
    (workflow.status === "APPROVED" || workflow.status === "ORG_CHANGES");
  const displayDesigns = workflow.designs.filter(
    (design) => !(organizerTurn && mayAct && design.source === "ADMIN"),
  );
  const [draft, setDraft] = useState({ dirty: false, busy: false });

  return (
    <Modal
      title={workflow.title}
      onClose={() => {
        if (!draft.busy) onClose();
      }}
      dirty={draft.dirty && !draft.busy}
    >
      <div className="medal-dialog-flow">
        <div className="medal-dialog-identity">
          <strong>
            {workflow.event.name} · {medalKindLabels[workflow.kind]}
          </strong>
          {admin && <span>{workflow.organization.name}</span>}
          <span>{medalRequestLabels[workflow.requestType]}</span>
          <span
            className={`medal-workflow-status medal-workflow-status--${workflow.status.toLowerCase()}`}
          >
            {medalWorkflowLabels[workflow.status]}
          </span>
        </div>
        <EventContext event={workflow.event} />
        {!allowsChanges && (
          <Notice kind="info">
            O histórico está disponível para consulta. Os ajustes estão
            encerrados para este evento.
          </Notice>
        )}
        <section className="medal-brief">
          <h3>Informações para o modelo</h3>
          <p>{workflow.brief}</p>
        </section>
        {workflow.feedback && (
          <section className="medal-brief">
            <h3>Último retorno</h3>
            <p>{workflow.feedback}</p>
          </section>
        )}
        {workflow.publishedDesign && (
          <section className="medal-approved-detail">
            <MedalDesignImage
              design={workflow.publishedDesign}
              onRefresh={onConflict}
            />
            <div>
              <h3>Modelo no quadro</h3>
              <p>{workflow.publishedDesign.label}</p>
              {attendanceLink && (
                <Link className="text-button" to={attendanceLink}>
                  Abrir conferência de presença
                </Link>
              )}
            </div>
          </section>
        )}
        {displayDesigns.length > 0 && workflow.status !== "APPROVED" && (
          <section className="medal-dialog-flow">
            <h3>Artes desta rodada</h3>
            <div className="medal-design-grid">
              {displayDesigns.map((design) => (
                <div key={design.id} className="medal-design-option">
                  <MedalDesignImage design={design} onRefresh={onConflict} />
                  <strong>{design.label}</strong>
                  <small>
                    {design.source === "ORGANIZATION"
                      ? "Enviada pela organização"
                      : "Proposta pela Administração"}
                  </small>
                </div>
              ))}
            </div>
          </section>
        )}
        {mayAct && (
          <MedalDecisionForm
            base={base}
            workflow={workflow}
            admin={admin}
            onSaved={onSaved}
            onConflict={onConflict}
            onDraftChange={setDraft}
          />
        )}
        {mayResubmit && (
          <button
            type="button"
            className="button primary medal-action"
            onClick={onResubmit}
          >
            {workflow.status === "APPROVED"
              ? "Propor novo modelo"
              : "Editar e reenviar"}
          </button>
        )}
      </div>
    </Modal>
  );
}
