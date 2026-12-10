import { DecisionNotice } from "./DecisionNotice";
import type { PresenceRegistration } from "../lib/registration-presence";

export function RegistrationInvite({
  organizationId,
  registrationId,
  registration,
  onChanged,
  initialWhatsApp = false,
}: {
  organizationId: string;
  registrationId: string;
  registration: PresenceRegistration;
  onChanged: () => void;
  onClose?: () => void;
  initialWhatsApp?: boolean;
}) {
  return (
    <div className="registration-invite">
      <p>
        O convite é pessoal. Abrir a conversa prepara a mensagem; depois de
        enviá-la, registre o envio aqui.
      </p>
      <DecisionNotice
        organizationId={organizationId}
        registrationId={registrationId}
        registration={registration}
        onChanged={onChanged}
        initialWhatsApp={initialWhatsApp}
      />
    </div>
  );
}
