import { useState } from "react";
import { PhotoPicker } from "./PhotoPicker";
import { Modal } from "./Modal";
import { useUnsavedChanges } from "../lib/unsaved-changes";

export function ParticipantPhotoEditor({
  name,
  photo,
  endpoint,
  allowClipboardPaste,
  onClose,
  onSaved,
}: {
  name: string;
  photo?: { available: boolean; version: string };
  endpoint: string;
  allowClipboardPaste?: boolean;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  useUnsavedChanges(pending || uploading, { busy: uploading });
  return (
    <Modal
      title={`Foto de ${name}`}
      dirty={pending || uploading}
      onClose={() => {
        if (!uploading) onClose();
      }}
    >
      <p>
        A foto será atualizada na ficha do participante, nas inscrições e nas
        listas de presença.
      </p>
      <PhotoPicker
        allowClipboardPaste={allowClipboardPaste}
        endpoint={`${endpoint}?version=${encodeURIComponent(photo?.version ?? "none")}`}
        photoEndpoint={photo?.available ? endpoint : undefined}
        onPendingChange={setPending}
        onUploadingChange={setUploading}
        onUploaded={onSaved}
        uploadedMessage="Foto do participante salva."
      />
    </Modal>
  );
}
