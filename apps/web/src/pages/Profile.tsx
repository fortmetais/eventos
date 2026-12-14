import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Heart, CalendarDays, Pencil, UserRound } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useRemote } from "../lib/hooks";
import { api } from "../lib/api";
import type { OwnRegistration, Profile as ProfileData } from "../lib/types";
import { date } from "../lib/types";
import { Badge, Empty, Field, Loading, Notice } from "../components/ui";
import { Modal } from "../components/Modal";
import { ProfileMedals } from "../components/ProfileMedals";
import { PhotoPicker, type PhotoPickerHandle } from "../components/PhotoPicker";
import { CityAutocomplete } from "../components/CityAutocomplete";
import { formatBrazilianPhone } from "../lib/phone";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import { profileMeetingDestination } from "../lib/profile-meetings";
import "./ParticipantPages.css";

const profileMonth = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
});

function formatProfileMonth(value?: string) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = profileMonth.formatToParts(date);
  const month = parts.find((part) => part.type === "month")?.value;
  const year = parts.find((part) => part.type === "year")?.value;
  return month && year
    ? `${month[0].toUpperCase()}${month.slice(1)} ${year}`
    : null;
}

export function Profile() {
  const auth = useAuth();
  const profile = useRemote<{
    id: string;
    email: string;
    createdAt?: string;
    profile: ProfileData;
  }>("/me/profile");
  const registrations = useRemote<OwnRegistration[]>("/me/registrations");
  const [values, setValues] = useState<ProfileData>({ name: "" });
  const [editing, setEditing] = useState(false);
  const [photo, setPhoto] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoPending, setPhotoPending] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const photoRequest = useRef(0);
  const photoPicker = useRef<PhotoPickerHandle>(null);
  const saving = useRef(false);
  const baseline = useRef<ProfileData>({ name: "" });
  const dirty =
    editing &&
    (photoPending ||
      ["name", "phone", "birthDate", "city"].some(
        (key) =>
          (values[key as keyof ProfileData] ?? "") !==
          (baseline.current[key as keyof ProfileData] ?? ""),
      ));
  const { run, markSaved } = useUnsavedChanges(dirty, {
    busy: busy || photoUploading,
  });
  function cancelEditing() {
    if (busy || photoUploading) return;
    void run(() => {
      setValues({ ...baseline.current });
      setPhotoPending(false);
      setEditing(false);
      setError("");
      setInfo("");
    });
  }
  useEffect(() => {
    let active = true;
    const request = ++photoRequest.current;
    if (profile.data) {
      baseline.current = { ...profile.data.profile };
      setValues(profile.data.profile);
      setPhotoError("");
      if (profile.data.profile.photoAssetId)
        void api<{ url: string }>(
          `/me/photos/${profile.data.profile.photoAssetId}`,
        )
          .then((r) => {
            if (active && request === photoRequest.current) setPhoto(r.url);
          })
          .catch(() => {
            if (active && request === photoRequest.current)
              setPhotoError(
                "Não foi possível carregar sua foto de perfil. Atualize a página para tentar novamente.",
              );
          });
      else setPhoto("");
    }
    return () => {
      active = false;
    };
  }, [profile.data]);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (saving.current || photoUploading) return;
    saving.current = true;
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const fields = { ...values };
      delete fields.photoAssetId;
      if ((await photoPicker.current?.uploadPendingPhoto()) === false) return;
      await api("/me/profile", { method: "PUT", body: fields });
      baseline.current = {
        ...fields,
        ...(baseline.current.photoAssetId
          ? { photoAssetId: baseline.current.photoAssetId }
          : {}),
      };
      markSaved();
      profile.refresh();
      await auth.refresh();
      setEditing(false);
      setInfo("Perfil atualizado. As fichas anteriores foram preservadas.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const joined = formatProfileMonth(profile.data?.createdAt);
  const name = values.name?.trim().split(/\s+/)[0];
  return (
    <div className="narrow-shell participant-page participant-profile">
      <header className="profile-header">
        <div className="profile-heading">
          <h1>{name ? `Olá, ${name}.` : "Olá!"}</h1>
          {joined && (
            <time className="profile-joined" dateTime={profile.data?.createdAt}>
              {joined}
            </time>
          )}
          {auth.access && (
            <ProfileMedals
              key={auth.access.account.id}
              platformAdmin={auth.access.account.platformAdmin}
            />
          )}
        </div>
        <div className="profile-portrait">
          {photo ? (
            <img src={photo} alt="Sua foto de perfil" />
          ) : (
            <div className="profile-portrait-placeholder" aria-hidden="true">
              <UserRound />
            </div>
          )}
          <button
            className="profile-edit-trigger"
            type="button"
            aria-label="Editar meu perfil"
            aria-haspopup="dialog"
            title="Editar meu perfil"
            disabled={busy || photoUploading || photoPending || profile.loading}
            onClick={() => setEditing(true)}
          >
            <Pencil size={16} aria-hidden="true" />
          </button>
        </div>
      </header>
      {info && <Notice kind="success">{info}</Notice>}
      {profile.error && <Notice>{profile.error}</Notice>}
      {photoError && <Notice>{photoError}</Notice>}
      {editing && (
        <Modal title="Editar meu perfil" onClose={cancelEditing}>
          <form onSubmit={save}>
            {error && <Notice>{error}</Notice>}
            {(auth.eventsEnabled || auth.volunteerRegistrationsReady) && (
              <PhotoPicker
                ref={photoPicker}
                endpoint="/me/photo"
                currentUrl={photo}
                disabled={busy || profile.loading}
                onUploadingChange={setPhotoUploading}
                onPendingChange={setPhotoPending}
                uploadedMessage="Foto do perfil salva. Os demais campos são salvos em Salvar perfil."
                onUploaded={(id, url) => {
                  photoRequest.current += 1;
                  baseline.current = { ...baseline.current, photoAssetId: id };
                  setValues((v) => ({ ...v, photoAssetId: id }));
                  setPhoto(url);
                  setPhotoError("");
                }}
              />
            )}
            <div className="form-grid">
              <Field label="Nome completo" required>
                <input
                  id="profile-name"
                  name="name"
                  autoComplete="name"
                  required
                  disabled={busy}
                  minLength={2}
                  value={values.name ?? ""}
                  onChange={(e) =>
                    setValues((v) => ({ ...v, name: e.target.value }))
                  }
                />
              </Field>
              <Field label="Telefone">
                <input
                  id="profile-phone"
                  name="phone"
                  autoComplete="tel"
                  type="tel"
                  disabled={busy}
                  placeholder="(00) 00000-0000"
                  value={formatBrazilianPhone(values.phone ?? "")}
                  onChange={(e) =>
                    setValues((v) => ({
                      ...v,
                      phone: formatBrazilianPhone(e.target.value),
                    }))
                  }
                />
              </Field>
              <Field label="Nascimento">
                <input
                  id="profile-birth-date"
                  name="birthDate"
                  autoComplete="bday"
                  type="date"
                  disabled={busy}
                  value={values.birthDate ?? ""}
                  onChange={(e) =>
                    setValues((v) => ({ ...v, birthDate: e.target.value }))
                  }
                />
              </Field>
              <Field label="Cidade">
                <CityAutocomplete
                  name="city"
                  label="Cidade"
                  disabled={busy}
                  value={values.city ?? ""}
                  onChange={(city) => setValues((v) => ({ ...v, city }))}
                />
              </Field>
            </div>
            <p className="muted">E-mail verificado: {profile.data?.email}</p>
            {photoPending && !photoUploading && (
              <Notice kind="info">
                A foto escolhida será salva ao clicar em “Salvar perfil”. Você
                também pode confirmar em “Usar esta foto” ou descartá-la.
              </Notice>
            )}
            <div className="button-row">
              <button
                className="button primary"
                aria-label="Salvar perfil"
                aria-busy={busy || photoUploading}
                disabled={busy || photoUploading || profile.loading}
              >
                {busy ? "Salvando…" : "Salvar perfil"}
              </button>
              <button
                type="button"
                className="button outline"
                disabled={busy || photoUploading}
                onClick={cancelEditing}
              >
                Cancelar edição
              </button>
            </div>
            <Link className="text-button" to="/nova-senha?next=%2Fmeu-perfil">
              Definir ou alterar senha
            </Link>
          </form>
        </Modal>
      )}
      <div className="section-heading">
        <h2>
          Meus encontros <Heart size={19} />
        </h2>
      </div>
      {registrations.loading ? (
        <Loading />
      ) : registrations.error ? (
        <Notice>{registrations.error}</Notice>
      ) : registrations.data?.length ? (
        <div className="history-list">
          {registrations.data.map((r) => {
            const destination = profileMeetingDestination(r, auth.access, auth);
            const action =
              destination.kind === "overview"
                ? "Abrir visão geral"
                : "Ver evento";
            return (
              <Link
                className="panel history-card history-card-link"
                key={r.id}
                to={destination.to}
                aria-label={`${action}: ${r.campaign.event.name}`}
              >
                <div className="history-icon">
                  <CalendarDays size={25} />
                </div>
                <div>
                  <span className="eyebrow">
                    {r.campaign.kind === "CAMPER" ? "CAMPISTA" : "SERVO"}
                    {r.team ? ` · ${r.team.name}` : ""}
                  </span>
                  <h3>{r.campaign.event.name}</h3>
                  <p>{r.campaign.event.organization.name}</p>
                  <p>
                    {date(r.campaign.event.startsAt)} até{" "}
                    {date(r.campaign.event.endsAt)}
                  </p>
                  <small>{r.protocol}</small>
                  <span className="history-card-action">
                    {action} <span aria-hidden="true">→</span>
                  </span>
                </div>
                <Badge status={r.status} />
              </Link>
            );
          })}
        </div>
      ) : (
        <Empty title="Sua história está começando">
          Depois de enviar uma inscrição, use “Vincular ao meu perfil” na
          confirmação. <Link to="/">Encontrar um evento →</Link>
        </Empty>
      )}
      <p className="muted">
        Participações antigas são vinculadas individualmente por comprovação ou
        revisão da organização.
      </p>
    </div>
  );
}
