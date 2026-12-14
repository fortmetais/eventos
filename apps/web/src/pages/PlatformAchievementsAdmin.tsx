import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Medal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Modal } from "../components/Modal";
import { PlatformAchievementArt } from "../components/PlatformAchievementArt";
import { Empty, Field, Loading, Notice, PageHeading } from "../components/ui";
import { api, ApiError, apiFieldErrorMessage } from "../lib/api";
import { useRemote } from "../lib/hooks";
import { date } from "../lib/types";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import "./PlatformAchievementsAdmin.css";

const endpoint = "/admin/platform-achievements";
const defaultMilestones = "1, 3, 5, 10, 25";
const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const rules = {
  ACCOUNT_CREATED: "Data de criação da conta",
  VOLUNTEER_EVENTS: "Eventos como servo",
  CAMPER_EVENTS: "Eventos como campista",
} as const;

type Rule = keyof typeof rules;
type Achievement = {
  id: string;
  key: string;
  title: string;
  description: string;
  kind: Rule;
  startsOn: string | null;
  endsOn: string | null;
  milestones: number[];
  active: boolean;
  imageUrl: string | null;
  hasImage?: boolean;
  revision: number;
};

type Draft = {
  title: string;
  description: string;
  kind: Rule;
  startsOn: string;
  endsOn: string;
  milestones: string;
  active: boolean;
};

function initialDraft(item?: Achievement): Draft {
  return {
    title: item?.title ?? "",
    description: item?.description ?? "",
    kind: item?.kind ?? "ACCOUNT_CREATED",
    startsOn: item?.startsOn ?? "",
    endsOn: item?.endsOn ?? "",
    milestones: item?.milestones.length
      ? item.milestones.join(", ")
      : defaultMilestones,
    active: item?.active ?? true,
  };
}

function readMilestones(raw: string) {
  const parts = raw.trim().split(/[,;\s]+/);
  if (parts.length > 10 || parts.some((part) => !/^\d+$/.test(part)))
    return null;
  const numbers = parts.map(Number);
  return numbers.every(
    (value, index) =>
      value >= 1 &&
      value <= 10_000 &&
      (index === 0 || value > numbers[index - 1]),
  )
    ? numbers
    : null;
}

function summarizeRule(item: Achievement) {
  if (item.kind !== "ACCOUNT_CREATED") return item.milestones.join(" · ");
  if (item.startsOn && item.endsOn)
    return `${date(item.startsOn)} a ${date(item.endsOn)}`;
  return item.startsOn
    ? `Desde ${date(item.startsOn)}`
    : item.endsOn
      ? `Até ${date(item.endsOn)}`
      : "";
}

function AchievementPicture({
  imageUrl,
  kind,
  achievementKey,
  tier,
}: {
  imageUrl?: string | null;
  kind: Rule;
  achievementKey?: string;
  tier?: number;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (imageUrl && imageUrl !== failedUrl)
    return <img src={imageUrl} alt="" onError={() => setFailedUrl(imageUrl)} />;
  if (kind === "VOLUNTEER_EVENTS")
    return (
      <PlatformAchievementArt
        kind="volunteer"
        tier={tier}
        milestoneArtwork={achievementKey === "volunteer"}
      />
    );
  if (kind === "CAMPER_EVENTS")
    return (
      <PlatformAchievementArt
        kind="camper"
        tier={tier}
        milestoneArtwork={achievementKey === "camper"}
      />
    );
  if (achievementKey === "pioneer")
    return <PlatformAchievementArt kind="pioneer" />;
  return <Medal size={28} aria-hidden="true" />;
}

function AchievementDialog({
  item,
  onClose,
  onSaved,
  onConflict,
}: {
  item?: Achievement;
  onClose: () => void;
  onSaved: (item: Achievement) => void;
  onConflict: () => void;
}) {
  const [baseline] = useState(() => initialDraft(item));
  const [draft, setDraft] = useState(baseline);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [working, setWorking] = useState(false);
  const [conflicted, setConflicted] = useState(false);
  const [closeRequested, setCloseRequested] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const dateRule = draft.kind === "ACCOUNT_CREATED";
  const dirty = Boolean(
    file || removeImage || JSON.stringify(draft) !== JSON.stringify(baseline),
  );
  useUnsavedChanges(dirty, { busy: working });

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function update<Key extends keyof Draft>(key: Key, value: Draft[Key]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setError("");
  }

  function selectImage(selected?: File) {
    setFileError("");
    if (!selected) {
      setFile(null);
      return;
    }
    if (
      !imageTypes.includes(selected.type) ||
      selected.size > 10 * 1024 * 1024
    ) {
      setFile(null);
      setFileError("Selecione um arquivo JPEG, PNG ou WebP de até 10 MB.");
      return;
    }
    setFile(selected);
    setRemoveImage(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || conflicted || fileError) return;
    const title = draft.title.trim();
    const description = draft.description.trim();
    const milestones = dateRule ? [] : readMilestones(draft.milestones);
    if (title.length < 3 || description.length < 3) {
      setError("Informe um nome e uma descrição com pelo menos 3 caracteres.");
      return;
    }
    if (dateRule && !draft.startsOn && !draft.endsOn) {
      setError("Informe pelo menos uma data para a regra de criação da conta.");
      return;
    }
    if (
      dateRule &&
      draft.startsOn &&
      draft.endsOn &&
      draft.startsOn > draft.endsOn
    ) {
      setError("A data inicial precisa ser igual ou anterior à data final.");
      return;
    }
    if (!milestones) {
      setError(
        "Informe de 1 a 10 metas diferentes, de 1 a 10.000 eventos, em ordem crescente.",
      );
      return;
    }
    const form = new FormData();
    form.set(
      "data",
      JSON.stringify({
        title,
        description,
        kind: draft.kind,
        startsOn: dateRule ? draft.startsOn || null : null,
        endsOn: dateRule ? draft.endsOn || null : null,
        milestones,
        active: draft.active,
        ...(item ? { revision: item.revision, removeImage } : {}),
      }),
    );
    if (file) form.set("image", file);
    saving.current = true;
    setWorking(true);
    setError("");
    try {
      const saved = await api<Achievement>(
        item ? `${endpoint}/${item.id}` : endpoint,
        { method: item ? "PUT" : "POST", body: form },
      );
      onSaved(saved);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        setConflicted(true);
        onConflict();
        setError(
          "Outra pessoa alterou esta conquista. Feche a janela e abra a versão atualizada antes de editar novamente.",
        );
      } else {
        setError(
          apiFieldErrorMessage(failure) ||
            (failure instanceof Error
              ? failure.message
              : "Não foi possível salvar a conquista."),
        );
      }
    } finally {
      saving.current = false;
      setWorking(false);
    }
  }

  const currentImage = removeImage ? null : item?.imageUrl;
  const shownImage = file ? previewUrl : currentImage;
  const configuredMilestones = dateRule
    ? null
    : readMilestones(draft.milestones);
  const hasUpload = item?.hasImage ?? Boolean(item?.imageUrl);
  const usesMilestoneArtwork =
    (item?.key === "volunteer" && draft.kind === "VOLUNTEER_EVENTS") ||
    (item?.key === "camper" && draft.kind === "CAMPER_EVENTS");
  const showMilestoneArtwork =
    usesMilestoneArtwork && !file && (!hasUpload || removeImage);

  return (
    <Modal
      title={item ? "Editar conquista" : "Nova conquista"}
      dirty={dirty && !working}
      closeRequested={closeRequested}
      onKeepEditing={() => setCloseRequested(false)}
      onClose={() => {
        if (!saving.current) onClose();
      }}
    >
      <form className="platform-achievement-form" onSubmit={save}>
        {error && <Notice>{error}</Notice>}
        <fieldset disabled={working} className="platform-achievement-fields">
          <Field label="Nome da conquista" required>
            <input
              value={draft.title}
              onChange={(event) => update("title", event.target.value)}
              required
              minLength={3}
              maxLength={100}
            />
          </Field>
          <Field
            label="Descrição no perfil"
            hint="Aparece ao abrir a medalha na Minha área."
            required
          >
            <textarea
              rows={3}
              value={draft.description}
              onChange={(event) => update("description", event.target.value)}
              required
              minLength={3}
              maxLength={1000}
            />
          </Field>
          <Field label="Critério para conquistar" required>
            <select
              value={draft.kind}
              onChange={(event) => update("kind", event.target.value as Rule)}
            >
              {Object.entries(rules).map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </select>
          </Field>
          {dateRule ? (
            <div className="platform-achievement-date-rule">
              <div className="platform-achievement-date-fields">
                <Field label="Data inicial">
                  <input
                    type="date"
                    value={draft.startsOn}
                    onChange={(event) => update("startsOn", event.target.value)}
                  />
                </Field>
                <Field label="Data final">
                  <input
                    type="date"
                    value={draft.endsOn}
                    onChange={(event) => update("endsOn", event.target.value)}
                  />
                </Field>
              </div>
              <p>
                Informe uma ou duas datas. Os limites incluem o dia escolhido,
                no horário de Brasília.
              </p>
            </div>
          ) : (
            <Field
              label="Metas em número de eventos"
              hint="Separe por vírgulas e use a ordem crescente. Exemplo 1, 3, 5, 10, 25. Contam as participações oficiais validadas."
              required
            >
              <input
                value={draft.milestones}
                onChange={(event) => update("milestones", event.target.value)}
                maxLength={75}
                required
              />
            </Field>
          )}
          <div className="platform-achievement-image-field">
            <div
              className="platform-achievement-art"
              aria-label="Prévia da medalha"
            >
              <AchievementPicture
                imageUrl={shownImage}
                kind={draft.kind}
                achievementKey={item?.key}
                tier={configuredMilestones?.[0]}
              />
            </div>
            <div>
              <Field
                label="Imagem da medalha"
                hint="Opcional. JPEG, PNG ou WebP de até 10 MB."
                error={fileError}
              >
                <input
                  ref={imageInput}
                  type="file"
                  accept={imageTypes.join(",")}
                  onChange={(event) =>
                    selectImage(event.currentTarget.files?.[0])
                  }
                />
              </Field>
              {(file || fileError) && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    if (imageInput.current) imageInput.current.value = "";
                    selectImage();
                  }}
                >
                  Limpar seleção
                </button>
              )}
              {hasUpload && !file && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setRemoveImage((value) => !value)}
                >
                  {removeImage
                    ? "Manter imagem cadastrada"
                    : "Usar arte padrão"}
                </button>
              )}
            </div>
          </div>
          {showMilestoneArtwork && configuredMilestones && (
            <div className="platform-achievement-level-previews">
              <strong>Prévia por meta</strong>
              <ul>
                {configuredMilestones.map((tier) => (
                  <li key={tier}>
                    <PlatformAchievementArt
                      kind={
                        draft.kind === "VOLUNTEER_EVENTS"
                          ? "volunteer"
                          : "camper"
                      }
                      tier={tier}
                      milestoneArtwork
                    />
                    <span>{tier === 1 ? "1 evento" : `${tier} eventos`}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <label className="platform-achievement-active">
            <input
              type="checkbox"
              checked={draft.active}
              onChange={(event) => update("active", event.target.checked)}
            />
            Exibir conquista na Minha área
          </label>
        </fieldset>
        <div className="button-row platform-achievement-form-actions">
          <button
            className="button primary"
            type="submit"
            disabled={working || conflicted || Boolean(fileError)}
          >
            {working ? "Salvando…" : "Salvar conquista"}
          </button>
          <button
            className="button outline"
            type="button"
            disabled={working}
            onClick={() => setCloseRequested(true)}
          >
            Cancelar
          </button>
        </div>
      </form>
    </Modal>
  );
}

function searchText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export function PlatformAchievementsAdmin() {
  const remote = useRemote<{ items: Achievement[] }>(endpoint);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [editing, setEditing] = useState<{ item?: Achievement } | null>(null);
  const [feedback, setFeedback] = useState("");
  const items = remote.data?.items ?? [];
  const search = searchText(query);
  const visible = items.filter(
    (item) =>
      (status === "all" || item.active === (status === "active")) &&
      searchText(
        `${item.title} ${item.description} ${rules[item.kind]}`,
      ).includes(search),
  );

  function open(item?: Achievement) {
    setFeedback("");
    setEditing({ item });
  }

  return (
    <div className="wide-shell platform-achievements-admin">
      <Link className="text-button platform-achievements-back" to="/admin">
        <ArrowLeft size={16} aria-hidden="true" /> Voltar para Administração
      </Link>
      <PageHeading
        title="Conquistas e medalhas"
        action={
          <button
            type="button"
            className="button primary"
            onClick={() => open()}
            disabled={remote.loading || Boolean(remote.error)}
          >
            <Plus size={18} aria-hidden="true" /> Nova conquista
          </button>
        }
      >
        Cadastre as medalhas da plataforma e defina como aparecem na Minha área.
      </PageHeading>
      {feedback && <Notice kind="success">{feedback}</Notice>}
      <div className="panel platform-achievements-filters">
        <Field label="Buscar conquista">
          <div className="platform-achievements-search">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </Field>
        <Field label="Situação">
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="all">Todas</option>
            <option value="active">Ativas</option>
            <option value="inactive">Inativas</option>
          </select>
        </Field>
        <button
          className="button outline"
          type="button"
          onClick={remote.refresh}
          disabled={remote.loading}
        >
          <RefreshCw size={16} aria-hidden="true" /> Atualizar
        </button>
      </div>
      {remote.loading ? (
        <Loading />
      ) : remote.error ? (
        <Notice>{remote.error}</Notice>
      ) : visible.length ? (
        <ul className="platform-achievements-list">
          {visible.map((item) => (
            <li className="panel platform-achievement-card" key={item.id}>
              <div className="platform-achievement-art">
                <AchievementPicture
                  imageUrl={item.imageUrl}
                  kind={item.kind}
                  achievementKey={item.key}
                  tier={item.milestones[0]}
                />
              </div>
              <div className="platform-achievement-card-details">
                <span
                  className={`platform-achievement-status${item.active ? " is-active" : ""}`}
                >
                  {item.active ? "Ativa" : "Inativa"}
                </span>
                <h2>{item.title}</h2>
                <p>{item.description}</p>
                <div className="platform-achievement-rule">
                  <span>{rules[item.kind]}</span>
                  <strong>{summarizeRule(item)}</strong>
                </div>
              </div>
              <button
                className="button outline"
                type="button"
                onClick={() => open(item)}
                aria-label={`Editar ${item.title}`}
              >
                <Pencil size={15} aria-hidden="true" /> Editar
              </button>
            </li>
          ))}
        </ul>
      ) : items.length ? (
        <Empty title="Nenhuma conquista corresponde aos filtros" />
      ) : (
        <Empty title="Nenhuma conquista cadastrada">
          Use Nova conquista para cadastrar a primeira medalha da plataforma.
        </Empty>
      )}
      {editing && (
        <AchievementDialog
          item={editing.item}
          onClose={() => setEditing(null)}
          onConflict={remote.refreshInBackground}
          onSaved={(saved) => {
            setFeedback(
              editing.item ? "Conquista atualizada." : "Conquista cadastrada.",
            );
            setEditing(null);
            remote.setData((current) => ({
              items: current?.items.some((item) => item.id === saved.id)
                ? current.items.map((item) =>
                    item.id === saved.id ? saved : item,
                  )
                : [saved, ...(current?.items ?? [])],
            }));
            remote.refreshInBackground();
          }}
        />
      )}
    </div>
  );
}
