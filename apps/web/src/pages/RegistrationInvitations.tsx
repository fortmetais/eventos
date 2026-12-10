import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Copy, Plus, RefreshCw, RotateCw, X } from "lucide-react";
import { useOrganization } from "./Organization";
import {
  organizationPath,
  type OrganizationAddress,
} from "../lib/organization-address";
import { useAuth } from "../lib/auth";
import { api, apiFieldErrorMessage } from "../lib/api";
import { useRemote } from "../lib/hooks";
import {
  eventReference,
  findEventByReference,
} from "../lib/event-presentation";
import { useCanonicalEventSearch } from "../lib/useCanonicalEventSearch";
import { canOrganizationAction } from "../lib/organization-permissions";
import { formatBrazilianPhone } from "../lib/phone";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import type { Campaign, EventEdition, Page, Team } from "../lib/types";
import { dateTime } from "../lib/types";
import {
  invitationStatusLabels,
  registrationInvitationBase,
  type RegistrationInvitation,
  type RegistrationInvitationShare,
} from "../lib/registration-invitations";
import { Empty, Field, Loading, Notice, PageHeading } from "../components/ui";
import { Modal } from "../components/Modal";
import { WhatsAppIcon } from "../components/NoticeActions";
import "./RegistrationInvitations.css";

export function RegistrationInvitations() {
  const context = useOrganization();
  const auth = useAuth();
  const [params] = useSearchParams();
  const eventRoute = params.get("evento");
  const campaignId = params.get("campaign") ?? params.get("campanha") ?? "";
  const allowed = canOrganizationAction(context, "organization.manage");
  const events = useRemote<EventEdition[]>(
    allowed && auth.registrationInvitationsReady
      ? `/organizations/${context.organizationId}/events`
      : null,
  );
  const event = findEventByReference(events.data, eventRoute);
  useCanonicalEventSearch(event);
  const campaign = event?.campaigns.find((item) => item.id === campaignId);
  if (!allowed)
    return (
      <Notice>
        Somente administradores e organizadores podem criar inscrições avulsas.
      </Notice>
    );
  if (!auth.registrationInvitationsReady)
    return (
      <Notice kind="info">
        As inscrições avulsas aguardam a atualização SQL 25 e a configuração do
        serviço. Solicite a ativação à administração.
      </Notice>
    );
  if (events.loading) return <Loading />;
  if (events.error) return <Notice>{events.error}</Notice>;
  if (!event || !campaign)
    return (
      <>
        <Notice>
          Escolha um evento e uma campanha pela página de inscrições.
        </Notice>
        <Link
          className="button outline"
          to={organizationPath(
            context.organization ?? context.organizationId,
            "/inscricoes",
          )}
        >
          Voltar às inscrições
        </Link>
      </>
    );
  return (
    <InvitationWorkspace
      key={`${context.organizationId}:${event.id}:${campaign.id}`}
      organizationId={context.organizationId}
      organizationAddress={context.organization}
      event={event}
      campaign={campaign}
    />
  );
}

function teamDescription(team: Team) {
  const availability =
    team.available == null
      ? "vagas não informadas"
      : team.available === 0
        ? "sem vagas no momento"
        : `${team.available} ${team.available === 1 ? "vaga" : "vagas"}`;
  return `${team.name} · ${availability}`;
}

function InvitationWorkspace({
  organizationId,
  organizationAddress,
  event,
  campaign,
}: {
  organizationId: string;
  organizationAddress?: OrganizationAddress;
  event: EventEdition;
  campaign: Campaign;
}) {
  const [params, setParams] = useSearchParams();
  const registrationPath = organizationPath(
    organizationAddress ?? organizationId,
    `/inscricoes?evento=${encodeURIComponent(eventReference(event))}&campaign=${campaign.id}`,
  );
  const base = registrationInvitationBase(organizationId, campaign.id);
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const teams = useRemote<Team[]>(
    `/organizations/${organizationId}/campaigns/${campaign.id}/teams`,
  );
  const list = useRemote<Page<RegistrationInvitation>>(
    `${base}?page=${page}&pageSize=20`,
  );
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [teamId, setTeamId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [returnToFirstPage, setReturnToFirstPage] = useState(false);
  const request = useRef<AbortController | null>(null);
  const running = useRef(false);
  const closed = event.status !== "PUBLISHED";
  const teamLabel = campaign.kind === "CAMPER" ? "Equipe" : "Departamento";
  useUnsavedChanges(Boolean(name || phone || teamId), { busy });
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!returnToFirstPage || busy || name || phone || teamId) return;
    const next = new URLSearchParams(params);
    next.delete("page");
    setReturnToFirstPage(false);
    setParams(next, { replace: true });
  }, [returnToFirstPage, busy, name, phone, teamId, params, setParams]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") list.refreshInBackground();
    };
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [list.refreshInBackground]);
  function changed() {
    list.refreshInBackground();
    teams.refreshInBackground();
  }
  async function create(submitEvent: FormEvent) {
    submitEvent.preventDefault();
    if (running.current || closed) return;
    running.current = true;
    setBusy(true);
    setError("");
    setInfo("");
    const controller = new AbortController();
    request.current = controller;
    try {
      await api<RegistrationInvitation>(base, {
        method: "POST",
        body: { name: name.trim(), teamId, ...(phone ? { phone } : {}) },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setName("");
      setPhone("");
      setTeamId("");
      setInfo(
        "Pré-inscrição criada. Use WhatsApp ou Copiar link para compartilhar o preenchimento.",
      );
      if (page !== 1) setReturnToFirstPage(true);
      changed();
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(apiFieldErrorMessage(failure) || (failure as Error).message);
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        running.current = false;
      }
    }
  }
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 20));
  function changePage(nextPage: number) {
    const next = new URLSearchParams(params);
    next.set("page", String(nextPage));
    setParams(next);
  }
  return (
    <div className="registration-invitations-page">
      <Link
        className="text-button registration-invitations-back"
        to={registrationPath}
      >
        <ArrowLeft size={16} aria-hidden="true" /> Voltar às inscrições
      </Link>
      <PageHeading title="Inscrição avulsa">
        {event.name} · {campaign.kind === "CAMPER" ? "Campistas" : "Servos"}
      </PageHeading>
      {closed && (
        <Notice>
          Este evento não está publicado. Não é possível gerar ou concluir novas
          inscrições avulsas.
        </Notice>
      )}
      <form
        className="panel registration-invitations-create"
        aria-label="Dados da inscrição avulsa"
        onSubmit={(submitEvent) => void create(submitEvent)}
      >
        <h2>Gerar link de preenchimento</h2>
        <p>
          O participante completa a ficha pelo link, sem precisar criar conta. A
          vaga será ocupada somente ao concluir, conforme a disponibilidade.
        </p>
        <div className="registration-invitations-fields">
          <Field label="Nome completo" required>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
              maxLength={180}
              autoComplete="off"
              disabled={busy || closed}
            />
          </Field>
          <Field label={teamLabel} required>
            <select
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
              required
              disabled={busy || closed || teams.loading}
            >
              <option value="">Selecione</option>
              {teams.data?.map((team) => (
                <option key={team.id} value={team.id}>
                  {teamDescription(team)}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="WhatsApp (opcional)"
            hint="Com DDD. Sem telefone, você poderá compartilhar ou copiar o link."
          >
            <input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              value={phone}
              onChange={(e) => setPhone(formatBrazilianPhone(e.target.value))}
              disabled={busy || closed}
            />
          </Field>
        </div>
        <div className="registration-invitations-create-footer">
          <small>
            Validade de 15 dias, com opção de renovar. Não reserva vaga
            antecipadamente.
          </small>
          <button
            className="button primary"
            type="submit"
            disabled={busy || closed || !teams.data?.length}
          >
            <Plus size={17} aria-hidden="true" />{" "}
            {busy ? "Gerando…" : "Gerar link"}
          </button>
        </div>
        {teams.error && <Notice>{teams.error}</Notice>}
        {teams.data?.length === 0 && (
          <Notice kind="info">
            Cadastre um {teamLabel.toLowerCase()} em{" "}
            {campaign.kind === "CAMPER" ? "Equipes" : "Departamentos"} e vagas
            antes de gerar o link.
          </Notice>
        )}
        {error && <Notice>{error}</Notice>}
        {info && <Notice kind="success">{info}</Notice>}
      </form>
      <section
        className="panel registration-invitations-list"
        aria-label="Pré-inscrições avulsas"
      >
        <div className="registration-invitations-list-heading">
          <h2>Pré-inscrições {list.data ? `(${list.data.total})` : ""}</h2>
          <button
            type="button"
            className="button outline icon-button"
            aria-label="Atualizar pré-inscrições"
            onClick={changed}
          >
            <RefreshCw size={18} aria-hidden="true" />
          </button>
        </div>
        {list.error && <Notice>{list.error}</Notice>}
        {list.loading ? (
          <Loading />
        ) : list.data?.items.length ? (
          list.data.items.map((invitation) => (
            <InvitationRow
              key={invitation.id}
              invitation={invitation}
              teams={teams.data ?? []}
              teamLabel={teamLabel}
              base={base}
              closed={closed}
              registrationPath={registrationPath}
              onChanged={changed}
            />
          ))
        ) : (
          !list.error && (
            <Empty title="Nenhuma pré-inscrição avulsa">
              Preencha os dados acima para gerar o primeiro link.
            </Empty>
          )
        )}
        {pages > 1 && (
          <nav
            className="button-row registration-invitations-pagination"
            aria-label="Páginas de pré-inscrições"
          >
            <button
              type="button"
              className="button outline"
              disabled={page <= 1}
              onClick={() => changePage(page - 1)}
            >
              Anterior
            </button>
            <span>
              Página {page} de {pages}
            </span>
            <button
              type="button"
              className="button outline"
              disabled={page >= pages}
              onClick={() => changePage(page + 1)}
            >
              Próxima
            </button>
          </nav>
        )}
      </section>
    </div>
  );
}

function InvitationRow({
  invitation,
  teams,
  teamLabel,
  base,
  closed,
  registrationPath,
  onChanged,
}: {
  invitation: RegistrationInvitation;
  teams: Team[];
  teamLabel: string;
  base: string;
  closed: boolean;
  registrationPath: string;
  onChanged: () => void;
}) {
  const path = `${base}/${invitation.id}`;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [confirmation, setConfirmation] = useState<"renew" | "revoke" | null>(
    null,
  );
  const [prepared, setPrepared] = useState<{
    url: string;
    until: number;
  } | null>(null);
  const [manualLink, setManualLink] = useState("");
  const running = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const complete = invitation.status === "COMPLETED";
  const revoked = invitation.status === "REVOKED";
  const expired =
    invitation.status === "EXPIRED" ||
    new Date(invitation.expiresAt).getTime() <= Date.now();
  const editable = !closed && !complete && !revoked;
  const shareable = editable && !expired;
  useEffect(() => {
    controller.current?.abort();
    running.current = false;
    setBusy(false);
    setPrepared(null);
    setManualLink("");
  }, [invitation.revision, invitation.status]);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!prepared) return;
    const timer = window.setTimeout(
      () => setPrepared(null),
      Math.max(0, prepared.until - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [prepared]);
  async function mutate(action: "renew" | "revoke" | "team", teamId?: string) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    setInfo("");
    setPrepared(null);
    setManualLink("");
    const operation = new AbortController();
    controller.current = operation;
    try {
      await api<RegistrationInvitation>(
        action === "team" ? path : `${path}/${action}`,
        {
          method: action === "team" ? "PATCH" : "POST",
          body: {
            revision: invitation.revision,
            ...(action === "team" ? { teamId } : {}),
          },
          signal: operation.signal,
        },
      );
      if (operation.signal.aborted) return;
      setConfirmation(null);
      setInfo(
        action === "renew"
          ? "Link renovado. O endereço anterior não funciona mais; compartilhe o novo link."
          : action === "revoke"
            ? "Link revogado."
            : `${teamLabel} atualizado. O preenchimento salvo foi preservado.`,
      );
      onChanged();
    } catch (failure) {
      if (!operation.signal.aborted) {
        setError(apiFieldErrorMessage(failure) || (failure as Error).message);
        onChanged();
      }
    } finally {
      if (!operation.signal.aborted) {
        setBusy(false);
        running.current = false;
      }
    }
  }
  async function share(action: "whatsapp" | "copy") {
    if (running.current || !shareable) return;
    running.current = true;
    setBusy(true);
    setError("");
    setInfo("");
    setManualLink("");
    const operation = new AbortController();
    controller.current = operation;
    try {
      const dataPromise = api<RegistrationInvitationShare>(`${path}/share`, {
        method: "POST",
        signal: operation.signal,
      });
      let copied: Promise<boolean> | undefined;
      if (action === "copy") {
        const linkPromise = dataPromise.then((data) => data.link);
        let writing: Promise<void>;
        if (
          navigator.clipboard?.write &&
          typeof ClipboardItem !== "undefined"
        ) {
          const text = linkPromise.then(
            (link) => new Blob([link], { type: "text/plain" }),
          );
          void text.catch(() => {});
          try {
            writing = navigator.clipboard.write([
              new ClipboardItem({ "text/plain": text }),
            ]);
          } catch (failure) {
            writing = Promise.reject(failure);
          }
        } else {
          writing = linkPromise.then((link) =>
            navigator.clipboard.writeText(link),
          );
        }
        copied = writing.then(
          () => true,
          () => false,
        );
      }
      const data = await dataPromise;
      if (operation.signal.aborted) return;
      if (action === "copy") {
        const succeeded = await copied;
        if (operation.signal.aborted) return;
        if (succeeded) setInfo("Link copiado.");
        else {
          setManualLink(data.link);
          setError(
            "Não foi possível copiar automaticamente. Selecione e copie o link abaixo.",
          );
        }
      } else {
        const url =
          data.whatsappLink ??
          `https://wa.me/?text=${encodeURIComponent(data.message)}`;
        if (new URL(url).origin !== "https://wa.me")
          throw new Error(
            "Não foi possível preparar a conversa. Copie o link para compartilhar.",
          );
        const until = Math.min(
          new Date(data.expiresAt).getTime(),
          Date.now() + 60000,
        );
        if (!Number.isFinite(until) || until <= Date.now())
          throw new Error("O link expirou. Renove-o antes de compartilhar.");
        setPrepared({ url, until });
        setInfo("Mensagem pronta. Toque em Abrir WhatsApp para continuar.");
      }
    } catch (failure) {
      if (!operation.signal.aborted) setError((failure as Error).message);
    } finally {
      if (!operation.signal.aborted) {
        setBusy(false);
        running.current = false;
      }
    }
  }
  return (
    <article
      className="registration-invitation-row"
      aria-label={`Pré-inscrição de ${invitation.name}`}
      aria-busy={busy}
    >
      <div className="registration-invitation-identity">
        <h3>{invitation.name}</h3>
        <span
          className={`registration-invitation-status registration-invitation-status--${invitation.status.toLowerCase()}`}
        >
          {invitationStatusLabels[invitation.status]}
        </span>
        <small>
          {complete
            ? invitation.registration?.protocol
            : `Link válido até ${dateTime(invitation.expiresAt)}`}
        </small>
        {invitation.phone && (
          <small>{formatBrazilianPhone(invitation.phone)}</small>
        )}
      </div>
      <div className="registration-invitation-destination">
        <Field label={`${teamLabel} de ${invitation.name}`}>
          <select
            value={invitation.teamId}
            disabled={!editable || busy || !teams.length}
            onChange={(e) => void mutate("team", e.target.value)}
          >
            {!teams.some((team) => team.id === invitation.teamId) && (
              <option value={invitation.teamId}>{invitation.team.name}</option>
            )}
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {teamDescription(team)}
              </option>
            ))}
          </select>
        </Field>
        {!complete && <small>Sem reserva antecipada de vaga.</small>}
      </div>
      <div className="button-row registration-invitation-actions">
        {complete && invitation.registration ? (
          <Link
            className="button outline"
            to={`${registrationPath}&inscricao=${invitation.registration.id}`}
          >
            Abrir inscrição
          </Link>
        ) : (
          <>
            {prepared && shareable ? (
              <a
                className="button registration-invitation-whatsapp"
                href={prepared.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  setInfo(
                    "O WhatsApp prepara a mensagem. Confira o destinatário e envie por lá.",
                  )
                }
              >
                <WhatsAppIcon /> Abrir WhatsApp
              </a>
            ) : (
              <button
                type="button"
                className="button registration-invitation-whatsapp"
                disabled={busy || !shareable}
                onClick={() => void share("whatsapp")}
              >
                <WhatsAppIcon /> WhatsApp
              </button>
            )}
            <button
              type="button"
              className="button outline"
              disabled={busy || !shareable}
              onClick={() => void share("copy")}
            >
              <Copy size={16} aria-hidden="true" /> Copiar link
            </button>
            {editable && (
              <button
                type="button"
                className="button outline"
                disabled={busy}
                onClick={() => setConfirmation("renew")}
              >
                <RotateCw size={16} aria-hidden="true" /> Renovar link
              </button>
            )}
            {!revoked && (
              <button
                type="button"
                className="button outline"
                disabled={busy}
                onClick={() => setConfirmation("revoke")}
              >
                <X size={16} aria-hidden="true" /> Revogar
              </button>
            )}
          </>
        )}
      </div>
      {(error || info || manualLink) && (
        <div className="registration-invitation-feedback">
          {error && <Notice>{error}</Notice>}
          {info && <Notice kind="success">{info}</Notice>}
          {manualLink && (
            <Field label={`Link pessoal de ${invitation.name}`}>
              <input
                readOnly
                value={manualLink}
                onFocus={(e) => e.target.select()}
              />
            </Field>
          )}
        </div>
      )}
      {confirmation && (
        <Modal
          title={
            confirmation === "renew"
              ? "Renovar link de preenchimento"
              : "Revogar link de preenchimento"
          }
          onClose={() => {
            if (!busy) setConfirmation(null);
          }}
        >
          <p>
            {confirmation === "renew"
              ? "O link anterior deixará de funcionar. O novo link valerá por 15 dias e preservará as respostas e arquivos já salvos."
              : "O participante perderá o acesso pelo link, inclusive se estiver preenchendo a ficha. Esta ação não cancela inscrições já concluídas."}
          </p>
          <div className="button-row">
            <button
              className="button outline"
              type="button"
              disabled={busy}
              onClick={() => setConfirmation(null)}
            >
              Voltar
            </button>
            <button
              className="button primary"
              type="button"
              disabled={busy}
              onClick={() => void mutate(confirmation)}
            >
              {busy
                ? "Salvando…"
                : confirmation === "renew"
                  ? "Renovar link"
                  : "Revogar link"}
            </button>
          </div>
        </Modal>
      )}
    </article>
  );
}
