import { useState } from "react";
import { Camera } from "lucide-react";
import type { MeetingAttendee } from "../lib/meetings";
import { ParticipantPhoto } from "./ParticipantPhoto";
import { PhotoPicker } from "./PhotoPicker";
import { Modal } from "./Modal";

export function MeetingParticipantPhoto({
  person,
  endpoint,
  disabled,
  onEdit,
}: {
  person: MeetingAttendee;
  endpoint: string;
  disabled: boolean;
  onEdit: () => void;
}) {
  const content = (
    <ParticipantPhoto
      name={person.name}
      endpoint={person.photo?.available ? endpoint : undefined}
      version={person.photo?.version}
    />
  );
  if (!person.photo?.editable)
    return <span className="meeting-participant-photo">{content}</span>;
  const label = `${person.photo.available ? "Trocar" : "Adicionar"} foto de ${person.name}`;
  return (
    <button
      type="button"
      className="meeting-participant-photo meeting-participant-photo--editable"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onEdit}
    >
      {content}
      <span className="meeting-participant-photo-edit">
        <Camera size={12} aria-hidden="true" />
      </span>
    </button>
  );
}

export function MeetingPhotoEditor({
  person,
  endpoint,
  onClose,
  onSaved,
}: {
  person: MeetingAttendee;
  endpoint: string;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  return (
    <Modal
      title={`Foto de ${person.name}`}
      dirty={pending || uploading}
      onClose={() => {
        if (!uploading) onClose();
      }}
    >
      <p>
        A foto será atualizada na ficha do participante e nas listas de
        presença.
      </p>
      <PhotoPicker
        endpoint={`${endpoint}?version=${encodeURIComponent(person.photo?.version ?? "none")}`}
        photoEndpoint={person.photo?.available ? endpoint : undefined}
        onPendingChange={setPending}
        onUploadingChange={setUploading}
        onUploaded={onSaved}
        uploadedMessage="Foto do participante salva."
      />
    </Modal>
  );
}
