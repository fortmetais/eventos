import { useEffect, useRef, useState } from "react";
import { Camera, Images, Trash2 } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useRemote } from "../lib/hooks";
import { meetingDateTime } from "../lib/meetings";
import { Modal } from "./Modal";
import { SignedPhoto } from "./SignedPhoto";
import { Notice } from "./ui";
import "./MeetingPhotoGallery.css";

type MeetingPhoto = { id: string; createdAt: string };
type Gallery = { items: MeetingPhoto[]; canManage: boolean };

const pageSize = 8;
const maxPhotos = 50;
const maxBytes = 10 * 1024 * 1024;

function photoError(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback;
}

export function MeetingPhotoGallery({
  meetingPath,
  editable,
}: {
  meetingPath: string;
  editable: boolean;
}) {
  const [visibility, setVisibility] = useState<"initial" | "open" | "closed">(
    "initial",
  );
  const toggle = useRef<HTMLElement>(null);
  return (
    <details
      className="panel meeting-photo-gallery"
      onToggle={(event) =>
        setVisibility(event.currentTarget.open ? "open" : "closed")
      }
    >
      <summary ref={toggle}>
        <Images size={20} aria-hidden="true" />
        <span>Fotos da reunião</span>
      </summary>
      {visibility !== "initial" && (
        <MeetingPhotos
          visible={visibility === "open"}
          path={`${meetingPath}/photos`}
          editable={editable}
          restoreFocus={() => toggle.current?.focus()}
        />
      )}
    </details>
  );
}

function MeetingPhotos({
  visible,
  path,
  editable,
  restoreFocus,
}: {
  visible: boolean;
  path: string;
  editable: boolean;
  restoreFocus: () => void;
}) {
  const gallery = useRemote<Gallery>(path);
  const [shown, setShown] = useState(pageSize);
  const [preview, setPreview] = useState<MeetingPhoto | null>(null);
  const [removing, setRemoving] = useState(false);
  const [progress, setProgress] = useState("");
  const [feedback, setFeedback] = useState({ success: "", error: "" });
  const input = useRef<HTMLInputElement>(null);
  const upload = useRef<AbortController | null>(null);
  useEffect(() => () => upload.current?.abort(), []);
  const photos = gallery.data?.items ?? [];
  const canManage = editable && gallery.data?.canManage === true;
  const busy = Boolean(progress) || gallery.loading;

  async function uploadPhotos(files: File[]) {
    if (!files.length || busy || !canManage || upload.current) return;
    if (photos.length + files.length > maxPhotos) {
      setFeedback({ success: "", error: "A reunião pode ter até 50 fotos." });
      return;
    }
    setFeedback({ success: "", error: "" });
    const controller = new AbortController();
    upload.current = controller;
    const failures: string[] = [];
    let sent = 0;
    for (const [index, file] of files.entries()) {
      setProgress(`Enviando foto ${index + 1} de ${files.length}…`);
      if (!file.size || file.size > maxBytes) {
        failures.push(`${file.name}: escolha uma imagem de até 10 MB.`);
        continue;
      }
      const form = new FormData();
      form.append("photo", file);
      try {
        await api<MeetingPhoto>(path, {
          method: "POST",
          body: form,
          signal: controller.signal,
        });
        sent++;
      } catch (error) {
        if (controller.signal.aborted) return;
        failures.push(
          `${file.name}: ${photoError(error, "Não foi possível enviar a foto.")}`,
        );
        if (
          error instanceof ApiError &&
          [401, 403, 409, 503].includes(error.status)
        ) {
          if (index + 1 < files.length)
            failures.push("O restante do envio foi interrompido.");
          break;
        }
      }
    }
    upload.current = null;
    setFeedback({
      success: sent
        ? sent === 1
          ? "Uma foto enviada."
          : `${sent} fotos enviadas.`
        : "",
      error: failures.join(" "),
    });
    gallery.refresh();
    setProgress("");
  }

  async function removePhoto() {
    if (!preview || !canManage || busy) return;
    setProgress("Removendo foto…");
    setFeedback({ success: "", error: "" });
    try {
      await api(`${path}/${preview.id}`, { method: "DELETE" });
      setPreview(null);
      setRemoving(false);
      setFeedback({ success: "Foto removida.", error: "" });
      requestAnimationFrame(restoreFocus);
      gallery.refresh();
    } catch (error) {
      setFeedback({
        success: "",
        error: photoError(error, "Não foi possível remover a foto."),
      });
    } finally {
      setProgress("");
    }
  }

  function closePreview() {
    if (progress) return;
    if (removing) setFeedback({ success: "", error: "" });
    setPreview(null);
    setRemoving(false);
  }

  return (
    <div className="meeting-photo-gallery-content">
      {gallery.error ? (
        <>
          <Notice>{gallery.error}</Notice>
          <button
            type="button"
            className="button outline"
            onClick={gallery.refresh}
          >
            Tentar novamente
          </button>
        </>
      ) : (
        <>
          {canManage && (
            <div className="meeting-photo-upload">
              <input
                ref={input}
                type="file"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                multiple
                hidden
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  void uploadPhotos(files);
                }}
              />
              <button
                type="button"
                className="button outline"
                disabled={busy || photos.length >= maxPhotos}
                onClick={() => input.current?.click()}
              >
                <Camera size={18} aria-hidden="true" />
                Adicionar fotos
              </button>
              <small className="muted">
                {photos.length >= maxPhotos
                  ? "Limite de 50 fotos atingido."
                  : "JPG, PNG ou WebP de até 10 MB por foto."}
              </small>
            </div>
          )}
          {progress && !removing && <p role="status">{progress}</p>}
          {feedback.success && (
            <Notice kind="success">{feedback.success}</Notice>
          )}
          {feedback.error && !removing && <Notice>{feedback.error}</Notice>}
          {gallery.loading && !gallery.data && (
            <p role="status">Carregando fotos…</p>
          )}
          {!gallery.loading && photos.length === 0 && (
            <p className="muted">Nenhuma foto adicionada à reunião.</p>
          )}
          {photos.length > 0 && (
            <ul className="meeting-photo-grid">
              {photos.slice(0, shown).map((photo, index) => (
                <li key={photo.id}>
                  <button
                    className="meeting-photo-thumb"
                    type="button"
                    aria-label={`Abrir foto ${index + 1}, adicionada em ${meetingDateTime(photo.createdAt)}`}
                    onClick={() => setPreview(photo)}
                  >
                    {visible && (
                      <SignedPhoto
                        endpoint={`${path}/${photo.id}`}
                        alt=""
                        compact
                      />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {photos.length > shown && (
            <button
              type="button"
              className="button outline"
              onClick={() => setShown(shown + pageSize)}
            >
              Ver mais fotos
            </button>
          )}
        </>
      )}
      {visible && preview && !gallery.error && (
        <Modal
          title={removing ? "Remover foto?" : "Foto da reunião"}
          onClose={closePreview}
        >
          {removing ? (
            <>
              <p>A foto será retirada da galeria desta reunião.</p>
              {feedback.error && <Notice>{feedback.error}</Notice>}
              <div className="button-row">
                <button
                  type="button"
                  className="button outline meeting-photo-remove"
                  onClick={() => void removePhoto()}
                  disabled={busy || !canManage}
                >
                  {progress || "Remover foto"}
                </button>
                <button
                  type="button"
                  className="button outline"
                  disabled={Boolean(progress)}
                  onClick={() => {
                    setRemoving(false);
                    setFeedback({ success: "", error: "" });
                  }}
                >
                  Voltar
                </button>
              </div>
            </>
          ) : (
            <div className="meeting-photo-preview">
              <SignedPhoto
                endpoint={`${path}/${preview.id}`}
                alt="Foto da reunião"
              />
              <p className="muted">
                Adicionada em {meetingDateTime(preview.createdAt)}
              </p>
              {canManage && (
                <button
                  type="button"
                  className="button outline"
                  onClick={() => {
                    setFeedback({ success: "", error: "" });
                    setRemoving(true);
                  }}
                  disabled={busy}
                >
                  <Trash2 size={16} aria-hidden="true" />
                  Remover foto
                </button>
              )}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
