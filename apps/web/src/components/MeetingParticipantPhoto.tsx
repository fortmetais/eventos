import { Camera } from "lucide-react";
import type { MeetingAttendee } from "../lib/meetings";
import { ParticipantPhoto } from "./ParticipantPhoto";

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
