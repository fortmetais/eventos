import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpDown,
  CalendarDays,
  CircleAlert,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  ClipboardList,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Mail,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  UserRoundPlus,
  UserRound,
} from "lucide-react";
import { DepartmentCapacity } from "../components/DepartmentCapacity";
import { CopyRegistrationInvitationLink } from "../components/CopyRegistrationInvitationLink";
import {
  EventGeneralCoordination,
  CamperTeamCoordination,
  TeamCoordinators,
} from "../components/EventCoordination";
import { Modal } from "../components/Modal";
import { LoadMore } from "../components/LoadMore";
import { ParticipantPhoto } from "../components/ParticipantPhoto";
import { ParticipantPhotoEditor } from "../components/ParticipantPhotoEditor";
import { RegistrationAccountInvitation } from "../components/RegistrationAccountInvitation";
import {
  RegistrationCorrectionsHistory,
  type CorrectionHistoryFilters,
} from "../components/RegistrationCorrectionsHistory";
import { RegistrationDetail } from "../components/RegistrationDetail";
import { RegistrationInvite } from "../components/RegistrationInvite";
import { RegistrationPublicSignupShare } from "../components/RegistrationPublicSignupShare";
import { RegistrationShareActions } from "../components/RegistrationShareActions";
import { useOrganization } from "./Organization";
import { organizationPath } from "../lib/organization-address";
import { useAuth } from "../lib/auth";
import { EventCardArtwork } from "../components/EventCardArtwork";
import { useRemote } from "../lib/hooks";
import { useRemotePages } from "../lib/useRemotePages";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import { api } from "../lib/api";
import {
  eventReference,
  findEventByReference,
} from "../lib/event-presentation";
import type {
  EventEdition,
  Page,
  Registration,
  RegistrationStatus,
  Team,
} from "../lib/types";
import {
  date,
  dateTime,
  registrationDecisionLabel,
  statusLabels,
} from "../lib/types";
import {
  invitationStatusLabels,
  registrationInvitationBase,
} from "../lib/registration-invitations";
import { registrationPendingInformation } from "../lib/registration-pending";
import {
  effectiveRegistrationPresence,
  type PresenceRegistration,
} from "../lib/registration-presence";
import { Empty, Field, Loading, Notice, PageHeading } from "../components/ui";
import "../components/RegistrationCards.css";
import { canOrganizationAction } from "../lib/organization-permissions";
import { registrationHistoryType } from "../lib/registration-history";

const statusOptions: Record<RegistrationStatus, RegistrationStatus[]> = {
  RECEIVED: ["REVIEW", "APPROVED", "REJECTED", "CANCELLED"],
  REVIEW: ["RECEIVED", "APPROVED", "WAITLIST", "REJECTED", "CANCELLED"],
  APPROVED: [
    "RECEIVED",
    "REVIEW",
    "CONFIRMED",
    "WAITLIST",
    "REJECTED",
    "CANCELLED",
  ],
  CONFIRMED: ["RECEIVED", "REVIEW", "CANCELLED"],
  WAITLIST: ["RECEIVED", "REVIEW", "APPROVED", "CANCELLED", "REJECTED"],
  REJECTED: ["RECEIVED", "REVIEW"],
  CANCELLED: ["RECEIVED", "REVIEW"],
};
const initialCardActions = {
  openByDefault: false,
  toggledIds: new Set<string>(),
};
const eventLabels = {
  DRAFT: "Rascunho",
  PUBLISHED: "Publicado",
  CANCELLED: "Cancelado",
  COMPLETED: "Concluído",
};
const sorts = {
  NAME_ASC: "A–Z",
  NAME_DESC: "Z–A",
  RECEIVED_ASC: "Ordem de inscrição",
  ACCEPTED_FIRST: "Aceitos primeiro",
};
type Sort = keyof typeof sorts;
type RowFeedback = { busy?: boolean; error?: string; info?: string };
type PendingInvitation = {
  id: string;
  campaignId: string;
  canCopyLink: boolean;
  name: string;
  team: { id: string; name: string } | null;
  status: "PENDING" | "IN_PROGRESS" | "EXPIRED";
};
type ReviewPage = Page<Registration> & {
  pendingInvitations?: PendingInvitation[];
  order?: { kind: "registration" | "invitation"; id: string }[];
};
function useReviewMedia(media: string) {
  const [matches, setMatches] = useState(
    () => window.matchMedia?.(media).matches ?? false,
  );
  useEffect(() => {
    const query = window.matchMedia?.(media);
    if (!query) return;
    const update = () => setMatches(query.matches);
    update();
    if (query.addEventListener) {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    query.addListener(update);
    return () => query.removeListener(update);
  }, [media]);
  return matches;
}
const pendingStates = ["RECEIVED", "REVIEW", "WAITLIST"];
const allocatedStates = ["APPROVED", "CONFIRMED"];
const defaultReasons: Record<RegistrationStatus, string> = {
  RECEIVED:
    "Candidatura devolvida a Recebida pela paróquia para correção da decisão.",
  REVIEW: "Análise iniciada pela paróquia na lista de inscrições.",
  APPROVED: "Candidatura aceita pela paróquia na lista de inscrições.",
  CONFIRMED: "Participação confirmada pela paróquia na lista de inscrições.",
  WAITLIST:
    "Candidatura encaminhada à lista de espera pela paróquia na lista de inscrições.",
  REJECTED: "Candidatura recusada pela paróquia na lista de inscrições.",
  CANCELLED: "Participação cancelada pela paróquia na lista de inscrições.",
};

export function ReviewRegistrations() {
  const auth = useAuth();
  const organizationContext = useOrganization();
  const { organizationId } = organizationContext;
  const location = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const selectedQuery = search.get("inscricao");
  const [selected, setSelected] = useState(selectedQuery);
  const [navigationPending, setNavigationPending] = useState(false);
  const previousDetailSearch = useRef(search.toString());
  const explicitEvent = search.get("evento") ?? "";
  const explicitCampaign = search.get("campaign") ?? "";
  const openedRegistrationContext = useRef<{
    organizationId: string;
    registrationId: string;
    eventId: string;
    campaignId: string;
  } | null>(null);
  const openedContext =
    openedRegistrationContext.current?.registrationId === selectedQuery &&
    openedRegistrationContext.current.organizationId === organizationId
      ? openedRegistrationContext.current
      : null;
  const direct = useRemote<Registration>(
    selectedQuery
      ? `/organizations/${organizationId}/registrations/${selectedQuery}`
      : null,
  );
  const directRegistration =
    direct.data?.id === selectedQuery ? direct.data : null;
  const events = useRemote<EventEdition[]>(
    `/organizations/${organizationId}/events`,
  );
  const requestedEvent =
    directRegistration?.campaign.event.id ||
    openedContext?.eventId ||
    explicitEvent;
  const edition = findEventByReference(events.data, requestedEvent);
  const eventId = edition?.id ?? "";
  const shortEvent = edition ? eventReference(edition) : "";
  const canReadHistory = Boolean(
    eventId &&
    canOrganizationAction(
      organizationContext,
      "registration.correctionHistory.read",
      eventId,
    ),
  );
  const requestedTab = search.get("aba");
  const tab =
    requestedTab === "historico" && canReadHistory
      ? "historico"
      : requestedTab === "departamentos"
        ? "departamentos"
        : "inscricoes";
  const historyFilters: CorrectionHistoryFilters = {
    q: search.get("historicoBusca") ?? "",
    from: search.get("historicoDe") ?? "",
    to: search.get("historicoAte") ?? "",
    registrationId: search.get("historicoInscricao") ?? "",
    type: registrationHistoryType(search.get("historicoTipo")),
    responsible: search.get("historicoResponsavel") ?? "",
  };
  const campaignId = selectedQuery
    ? (directRegistration?.campaign.id ?? openedContext?.campaignId ?? "")
    : explicitCampaign;
  const teamId = search.get("team") ?? "";
  const status = search.get("status") ?? "";
  const origin = search.get("origin") ?? "";
  const completeness = search.get("completeness") ?? "";
  const presence = search.get("presence") ?? "";
  const spirituality = search.get("spirituality") ?? "";
  const includeClosed = search.get("includeClosed") === "true";
  const sort = Object.hasOwn(sorts, search.get("sort") ?? "")
    ? (search.get("sort") as Sort)
    : "NAME_ASC";
  const searchQ = search.get("q") ?? "";
  const [query, setQuery] = useState(searchQ);
  const [showFilters, setShowFilters] = useState(
    Boolean(
      teamId || status || origin || completeness || presence || spirituality,
    ),
  );
  const isMobile = useReviewMedia("(max-width: 800px)");
  const canChooseView = useReviewMedia(
    "(min-width: 1280px) and (orientation: landscape)",
  );
  const view = search.get("exibicao") === "cards" ? "cards" : "lista";
  const desktopCards = canChooseView && view === "cards";
  const cardLayout = isMobile || desktopCards;
  const [cardActions, setCardActions] = useState(initialCardActions);
  const filterCount = [
    teamId,
    status,
    origin,
    completeness,
    presence,
    spirituality,
  ].filter(Boolean).length;
  const [rows, setRows] = useState<Record<string, RowFeedback>>({});
  const inFlight = useRef(new Set<string>());
  const [invite, setInvite] = useState<
    (PresenceRegistration & Pick<Registration, "id">) | null
  >(null);
  const [accountInvite, setAccountInvite] = useState<{
    registration: Registration;
    context: string;
  } | null>(null);
  const [pendingRegistration, setPendingRegistration] =
    useState<Registration | null>(null);
  useEffect(() => {
    setPendingRegistration(null);
  }, [selectedQuery, eventId, campaignId, tab]);
  const [dirty, setDirty] = useState(false);
  const [createTeamOpen, setCreateTeamOpen] = useState(false);
  const [teamName, setTeamName] = useState("");
  const [teamCapacity, setTeamCapacity] = useState("");
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamError, setTeamError] = useState("");
  const creatingTeam = useRef<string | null>(null);
  const teamEdits = useUnsavedChanges(Boolean(teamName || teamCapacity), {
    busy: teamBusy,
  });
  const campaign = edition?.campaigns.find((item) => item.id === campaignId);
  const camper = campaign?.kind === "CAMPER";
  const teamLabel = camper ? "Equipe" : "Departamento";
  const teamsLabel = camper ? "Equipes" : "Departamentos";
  const tabs = [
    { value: "inscricoes", id: "review-registrations", label: "Inscrições" },
    {
      value: "departamentos",
      id: "review-departments",
      label: `${teamsLabel} e vagas`,
    },
  ];
  if (canReadHistory) {
    tabs.push({
      value: "historico",
      id: "review-history",
      label: "Histórico de edições",
    });
  }
  const workspace = Boolean(edition && campaign);
  const cardEvents = requestedEvent ? (edition ? [edition] : []) : events.data;
  const teams = useRemote<Team[]>(
    workspace
      ? `/organizations/${organizationId}/campaigns/${campaignId}/teams`
      : null,
  );
  const context = `${organizationId}:${eventId}:${campaignId}`;
  useEffect(() => {
    setCardActions(initialCardActions);
  }, [context]);
  const [photoEditor, setPhotoEditor] = useState<{
    registration: Registration;
    context: string;
  } | null>(null);
  const currentContext = useRef(context);
  currentContext.current = context;
  const [copyLinkError, setCopyLinkError] = useState<{
    context: string;
    message: string;
  } | null>(null);
  const editable = canOrganizationAction(
    organizationContext,
    "team.manage",
    eventId,
  );
  const canInviteAccount = canOrganizationAction(
    organizationContext,
    "organization.manage",
    eventId,
  );
  const canPrepareCampaign = canOrganizationAction(
    organizationContext,
    "event.configure",
  );
  const canDecide = canOrganizationAction(
    organizationContext,
    "registration.decide",
    eventId,
    auth,
  );
  const eventClosed =
    edition?.status === "CANCELLED" || edition?.status === "COMPLETED";
  const canManageEventAccess = Boolean(
    (auth.scopedAccessEnabled || auth.access?.scopedAccessEnabled) &&
    canOrganizationAction(organizationContext, "access.manage", eventId),
  );
  const showGeneralCoordination = Boolean(edition && canManageEventAccess);
  const showRegistrationInvitation =
    Boolean(campaign) &&
    auth.registrationInvitationsReady === true &&
    canOrganizationAction(organizationContext, "organization.manage");
  const showPublicSignup = tab === "inscricoes" && canInviteAccount;
  const showMissingEmails =
    tab === "inscricoes" &&
    campaign?.kind === "VOLUNTEER" &&
    canOrganizationAction(
      organizationContext,
      "registration.contactEmail.edit",
      eventId,
    );
  const changeSearch = useCallback(
    (values: Record<string, string | null>, replace = false) => {
      const next = new URLSearchParams(search);
      for (const [key, value] of Object.entries(values)) {
        if (value === null || value === "") next.delete(key);
        else next.set(key, value);
      }
      void navigate(
        {
          pathname: location.pathname,
          search: next.toString(),
          hash: location.hash,
        },
        { replace, state: location.state },
      );
    },
    [search, navigate, location.pathname, location.hash, location.state],
  );
  useEffect(() => {
    if (selectedQuery === selected) {
      if (selected) previousDetailSearch.current = search.toString();
      return;
    }
    if (selected && dirty) setNavigationPending(true);
    else {
      setSelected(selectedQuery);
      setDirty(false);
    }
  }, [selectedQuery, selected, dirty, search]);
  useEffect(() => {
    setQuery(searchQ);
  }, [searchQ]);
  useEffect(() => {
    if (query === searchQ) return;
    const timer = window.setTimeout(
      () => changeSearch({ q: query.trim() }, true),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [query, searchQ, changeSearch]);
  useEffect(() => {
    const nextCampaign = directRegistration?.campaign.id;
    const campaignChanged = Boolean(
      nextCampaign && explicitCampaign !== nextCampaign,
    );
    const updates: Record<string, string | null> = {};
    if (search.has("page")) updates.page = null;
    if (shortEvent && explicitEvent !== shortEvent) updates.evento = shortEvent;
    if (campaignChanged && nextCampaign) updates.campaign = nextCampaign;
    if (campaignChanged && explicitCampaign) updates.team = null;
    if ((campaignChanged && explicitCampaign) || (camper && spirituality))
      updates.spirituality = null;
    if (Object.keys(updates).length) changeSearch(updates, true);
  }, [
    shortEvent,
    explicitEvent,
    explicitCampaign,
    directRegistration,
    camper,
    spirituality,
    search,
    changeSearch,
  ]);
  const params = new URLSearchParams({
    eventId,
    sort,
    includeClosed: String(includeClosed),
    includePendingInvitations: "true",
    ...(searchQ ? { q: searchQ } : {}),
    ...(campaignId ? { campaignId } : {}),
    ...(teamId ? { teamId } : {}),
    ...(status ? { status } : {}),
    ...(origin ? { origin } : {}),
    ...(completeness ? { completeness } : {}),
    ...(presence ? { presence } : {}),
    ...(!camper && spirituality ? { spirituality } : {}),
  });
  const list = useRemotePages<ReviewPage>(
    workspace && tab === "inscricoes"
      ? `/organizations/${organizationId}/registrations?${params}`
      : null,
  );
  const registrationRows = useMemo(
    () =>
      new Map(
        list.pages.flatMap(({ items }) =>
          items.map((registration) => [registration.id, registration] as const),
        ),
      ),
    [list.pages],
  );
  function cardActionsOpen(id: string) {
    return cardActions.openByDefault !== cardActions.toggledIds.has(id);
  }
  function toggleCardActions(id: string) {
    setCardActions((current) => {
      const toggledIds = new Set(current.toggledIds);
      if (toggledIds.has(id)) toggledIds.delete(id);
      else toggledIds.add(id);
      return { ...current, toggledIds };
    });
  }
  const allCardActionsOpen =
    registrationRows.size > 0 &&
    Array.from(registrationRows.keys()).every(cardActionsOpen);
  useEffect(() => {
    if (!photoEditor) return;
    if (
      photoEditor.context !== context ||
      tab !== "inscricoes" ||
      (!list.loading &&
        !registrationRows.get(photoEditor.registration.id)?.photo?.editable)
    )
      setPhotoEditor(null);
  }, [photoEditor, context, tab, list.loading, registrationRows]);
  useEffect(() => {
    if (!pendingRegistration || list.loading) return;
    const current = registrationRows.get(pendingRegistration.id);
    if (!current || registrationPendingInformation(current).length === 0)
      setPendingRegistration(null);
    else if (current !== pendingRegistration) setPendingRegistration(current);
  }, [pendingRegistration, registrationRows, list.loading]);
  const refresh = () => {
    list.refreshInBackground();
    events.refreshInBackground();
    teams.refreshInBackground();
    if (selectedQuery) direct.refreshInBackground();
  };
  useEffect(() => {
    if (!workspace || tab !== "inscricoes") return;
    const refreshVisible = () => {
      if (document.visibilityState !== "visible") return;
      list.refreshInBackground();
      teams.refreshInBackground();
      if (selectedQuery) direct.refreshInBackground();
    };
    const timer = window.setInterval(refreshVisible, 30000);
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [
    workspace,
    context,
    tab,
    selectedQuery,
    list.refreshInBackground,
    teams.refreshInBackground,
    direct.refreshInBackground,
  ]);
  useEffect(() => {
    setRows({});
    setInvite(null);
    setAccountInvite(null);
  }, [context]);
  useEffect(() => {
    setCreateTeamOpen(false);
    setTeamError("");
    setTeamName("");
    setTeamCapacity("");
    setTeamBusy(false);
    creatingTeam.current = null;
  }, [context, tab]);

  async function mutateRow(
    registration: Registration,
    operation: "team" | "status",
    value: string,
  ) {
    if (inFlight.current.has(registration.id)) return;
    const operationContext = context;
    inFlight.current.add(registration.id);
    setRows((previous) => ({ ...previous, [registration.id]: { busy: true } }));
    try {
      const changed = await api<Registration>(
        `/organizations/${organizationId}/registrations/${registration.id}/${operation}`,
        {
          method: operation === "team" ? "PUT" : "PATCH",
          body:
            operation === "team"
              ? { teamId: value || null }
              : {
                  status: value,
                  reason: defaultReasons[value as RegistrationStatus],
                },
        },
      );
      const waiting =
        operation === "status" &&
        value === "CONFIRMED" &&
        changed.status === "WAITLIST";
      const confirmed =
        registration.status !== "CONFIRMED" && changed.status === "CONFIRMED";
      if (currentContext.current !== operationContext) return;
      setRows((previous) => ({
        ...previous,
        [registration.id]: waiting
          ? {
              error:
                "Capacidade atingida. A inscrição foi encaminhada para a lista de espera.",
            }
          : {
              info:
                confirmed &&
                (operation === "team" || registration.origin === "IMPORT")
                  ? "Vaga confirmada."
                  : changed.noticeWarning ||
                    (operation === "team"
                      ? `${teamLabel} ${camper ? "salva" : "salvo"}.`
                      : "Decisão salva."),
            },
      }));
    } catch (error) {
      if (currentContext.current !== operationContext) return;
      setRows((previous) => ({
        ...previous,
        [registration.id]: { error: (error as Error).message },
      }));
    } finally {
      inFlight.current.delete(registration.id);
      if (currentContext.current === operationContext) refresh();
    }
  }
  async function changeDepartmentCoordination(
    registration: Registration,
    enabled: boolean,
  ) {
    const coordination = registration.departmentCoordination;
    if (
      inFlight.current.has(registration.id) ||
      !coordination?.ready ||
      !coordination.canManage ||
      !registration.team ||
      registration.campaign.kind !== "VOLUNTEER" ||
      (enabled &&
        !pendingStates.includes(registration.status) &&
        !allocatedStates.includes(registration.status))
    )
      return;
    const operationContext = context;
    inFlight.current.add(registration.id);
    setRows((previous) => ({ ...previous, [registration.id]: { busy: true } }));
    try {
      const changed = await api<
        NonNullable<Registration["departmentCoordination"]>
      >(
        `/organizations/${organizationId}/registrations/${registration.id}/department-coordination`,
        {
          method: "PUT",
          body: {
            enabled,
            departmentId: registration.team.id,
            grantId: coordination.grantId,
            revision: coordination.revision,
          },
        },
      );
      if (currentContext.current !== operationContext) return;
      list.setPages((previous) =>
        previous.map((page) => ({
          ...page,
          items: page.items.map((item) =>
            item.id === registration.id
              ? { ...item, departmentCoordination: changed }
              : item,
          ),
        })),
      );
      direct.setData((previous) =>
        previous?.id === registration.id
          ? { ...previous, departmentCoordination: changed }
          : previous,
      );
      setRows((previous) => ({
        ...previous,
        [registration.id]: {
          info: !changed.checked
            ? "Coordenação removida."
            : changed.status === "PENDING_ACCOUNT"
              ? "Cargo reservado. Acesso depende de conta vinculada e ativação."
              : "Coordenação do departamento concedida.",
        },
      }));
    } catch (error) {
      if (currentContext.current === operationContext)
        setRows((previous) => ({
          ...previous,
          [registration.id]: { error: (error as Error).message },
        }));
    } finally {
      inFlight.current.delete(registration.id);
      if (currentContext.current === operationContext) refresh();
    }
  }
  function closeTeamCreation() {
    teamEdits.markSaved();
    setCreateTeamOpen(false);
    setTeamName("");
    setTeamCapacity("");
    setTeamError("");
  }
  async function createTeam(event: FormEvent) {
    event.preventDefault();
    if (creatingTeam.current === context) return;
    const operationContext = context;
    creatingTeam.current = operationContext;
    setTeamBusy(true);
    setTeamError("");
    try {
      await api(
        `/organizations/${organizationId}/campaigns/${campaignId}/teams`,
        {
          method: "POST",
          body: { name: teamName, capacity: Number(teamCapacity) },
        },
      );
      if (currentContext.current !== operationContext) return;
      closeTeamCreation();
      teams.refreshInBackground();
    } catch (error) {
      if (currentContext.current === operationContext)
        setTeamError((error as Error).message);
    } finally {
      if (creatingTeam.current === operationContext)
        creatingTeam.current = null;
      if (currentContext.current === operationContext) setTeamBusy(false);
    }
  }
  function openCampaign(event: EventEdition, selectedCampaign: string) {
    setInvite(null);
    setPendingRegistration(null);
    const startInHistory =
      requestedTab === "historico" &&
      canOrganizationAction(
        organizationContext,
        "registration.correctionHistory.read",
        event.id,
      );
    setSearch({
      evento: eventReference(event),
      campaign: selectedCampaign,
      aba: startInHistory ? "historico" : "inscricoes",
      ...(startInHistory && historyFilters.q
        ? { historicoBusca: historyFilters.q }
        : {}),
      ...(startInHistory && historyFilters.from
        ? { historicoDe: historyFilters.from }
        : {}),
      ...(startInHistory && historyFilters.to
        ? { historicoAte: historyFilters.to }
        : {}),
      ...(startInHistory && historyFilters.type
        ? { historicoTipo: historyFilters.type }
        : {}),
      ...(startInHistory && historyFilters.responsible
        ? { historicoResponsavel: historyFilters.responsible }
        : {}),
      ...(search.has("exibicao") ? { exibicao: view } : {}),
    });
  }
  function openRegistration(
    registrationId: string,
    registrationEventId: string,
    registrationCampaignId: string,
  ) {
    openedRegistrationContext.current = {
      organizationId,
      registrationId,
      eventId: registrationEventId,
      campaignId: registrationCampaignId,
    };
    setPendingRegistration(null);
    setDirty(false);
    changeSearch({ inscricao: registrationId });
  }
  function openDetail(registration: Registration) {
    openRegistration(
      registration.id,
      registration.campaign.event.id,
      registration.campaign.id,
    );
  }
  function filter(key: string, value: string) {
    changeSearch({
      [key]: value,
      ...(key === "status" && ["REJECTED", "CANCELLED"].includes(value)
        ? { includeClosed: "true" }
        : {}),
    });
  }
  function invitation(registration: Registration) {
    if (!allocatedStates.includes(registration.status))
      return <span className="muted">—</span>;
    const summary = registration.decisionSummary;
    const notice = summary?.notice;
    const response = effectiveRegistrationPresence(
      registration,
      summary?.ready || registration.origin === "ADMIN_INVITE" ? notice : null,
    );
    let label = "Convite indisponível",
      color = "unavailable";
    if (response?.answer === "NAO_IREI") {
      label = "Não irei — revisar vaga";
      color = "declined";
    } else if (response?.answer === "VOU") {
      label = "Vou participar";
      color = "confirmed";
    } else if (summary?.ready && notice?.active) {
      if (notice.expired) {
        label = "Link expirado";
        color = "pending";
      } else if (notice.emailSentAt || notice.whatsappSentAt) {
        label = "Aguardando resposta";
        color = "waiting";
      } else {
        label =
          notice.emailStatus === "FALHA"
            ? "Falha no envio"
            : "Convite não enviado";
        color = "pending";
      }
    }
    return (
      <button
        type="button"
        className={`review-invite ${color}`}
        disabled={!editable}
        onClick={() => setInvite(registration)}
        aria-label={`${label}: ${registration.person.name}`}
      >
        {label}
      </button>
    );
  }
  function row(registration: Registration) {
    const cellRole = cardLayout ? "presentation" : undefined;
    const actionsOpen = cardActionsOpen(registration.id);
    const hideActions = cardLayout && !actionsOpen;
    const actionsId = `review-actions-${registration.id}`;
    const feedback = rows[registration.id];
    const pending = pendingStates.includes(registration.status);
    const coordination = registration.departmentCoordination;
    const showCoordination =
      !camper &&
      registration.campaign.kind === "VOLUNTEER" &&
      coordination?.ready;
    const coordinatorAllowed = Boolean(
      coordination?.canManage &&
      registration.team &&
      (coordination.checked ||
        pending ||
        allocatedStates.includes(registration.status)),
    );
    const coordinationHint = !registration.team
      ? "Selecione um departamento para atribuir coordenação."
      : !coordination?.canManage
        ? "Seu vínculo não permite gerenciar esta coordenação."
        : !coordinatorAllowed
          ? "A candidatura precisa estar ativa para receber coordenação."
          : "Coordenação somente do departamento atribuído.";
    const coordinationHintId = `department-coordination-${registration.id}`;
    const reservedCoordinationHint = registration.accountId
      ? "Cargo reservado — ativação pendente"
      : "Cargo reservado — conta pendente";
    const teamAllowed =
      editable &&
      !teams.loading &&
      !teams.error &&
      !eventClosed &&
      (pending || allocatedStates.includes(registration.status));
    const notice = registration.decisionSummary?.notice;
    const pendingInformation = registrationPendingInformation(registration);
    const canShare = Boolean(
      editable &&
      allocatedStates.includes(registration.status) &&
      registration.decisionSummary?.ready &&
      notice?.active,
    );
    const canWhatsApp =
      canShare &&
      /^\d{10,13}$/.test(registration.person.phone?.replace(/\D/g, "") ?? "");
    const whatsappBlockedMessage =
      editable && !allocatedStates.includes(registration.status)
        ? "Disponível após o aceite"
        : undefined;
    const choices = statusOptions[registration.status].filter(
      (choice) => choice !== "WAITLIST" || registration.campaign.allowWaitlist,
    );
    const detailCell = (
      <td role={cellRole} className="review-cell-detail" data-label="Ficha">
        <button
          type="button"
          className="review-icon-button"
          aria-label={`Abrir ficha de ${registration.person.name}`}
          title="Abrir ficha completa"
          onClick={() => openDetail(registration)}
        >
          <UserRound size={19} />
          <span className="review-action-label">Ver ficha</span>
        </button>
      </td>
    );
    return (
      <tr
        key={registration.id}
        role={cardLayout ? "listitem" : undefined}
        aria-busy={feedback?.busy || undefined}
      >
        <td role={cellRole} className="review-person" data-label="Participante">
          <div className="review-person-heading">
            <ParticipantPhoto
              name={registration.person.name}
              endpoint={
                registration.photo?.available
                  ? `/organizations/${organizationId}/registrations/${registration.id}/photo`
                  : undefined
              }
              version={registration.photo?.version}
              onEdit={
                registration.photo?.editable
                  ? () => setPhotoEditor({ registration, context })
                  : undefined
              }
              disabled={Boolean(feedback?.busy)}
            />
            <strong>{registration.person.name}</strong>
            {pendingInformation.length > 0 && (
              <button
                type="button"
                className="review-pending-trigger"
                aria-label={`Ver pendências de ${registration.person.name}`}
                title="Complementação pendente"
                onClick={() => setPendingRegistration(registration)}
              >
                <CircleAlert size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <small className="review-person-protocol">
            {registration.protocol}
          </small>
          <small className="review-person-campaign">
            {registration.campaign.kind === "VOLUNTEER" ? "Servo" : "Campista"}
            {registration.origin === "IMPORT" ? " · Importada" : ""}
            {registration.origin === "ADMIN_INVITE" ? " · Avulsa" : ""}
          </small>
          {feedback?.busy && <small role="status">Salvando…</small>}
          {feedback?.error && (
            <small className="field-error" role="alert">
              {feedback.error}
            </small>
          )}
          {feedback?.info && (
            <small className="review-row-success" role="status">
              {feedback.info}
            </small>
          )}
        </td>
        {canInviteAccount && (
          <td role={cellRole} className="review-cell-account-invitation">
            {!registration.accountId && (
              <button
                type="button"
                className="review-icon-button"
                aria-label={`Convidar ${registration.person.name} para acessar a inscrição`}
                title="Convidar para acessar a inscrição"
                onClick={() => setAccountInvite({ registration, context })}
              >
                <UserRoundPlus size={18} aria-hidden="true" />
              </button>
            )}
          </td>
        )}
        {cardLayout && detailCell}
        {cardLayout && (
          <td role={cellRole} className="review-card-actions-cell">
            <button
              type="button"
              className="review-card-actions-toggle"
              aria-label={`${actionsOpen ? "Recolher" : "Expandir"} ações de ${registration.person.name}`}
              aria-expanded={actionsOpen}
              aria-controls={`${actionsId}-assignment ${actionsId}-decision ${actionsId}-presence ${actionsId}-share`}
              onClick={() => toggleCardActions(registration.id)}
            >
              {actionsOpen ? "Recolher ações" : "Expandir ações"}
              {actionsOpen ? (
                <ChevronUp size={16} aria-hidden="true" />
              ) : (
                <ChevronDown size={16} aria-hidden="true" />
              )}
            </button>
          </td>
        )}
        <td
          role={cellRole}
          className="review-cell-department"
          data-label={teamLabel}
          id={`${actionsId}-assignment`}
          hidden={hideActions}
        >
          {
            <>
              <select
                aria-label={`${teamLabel} de ${registration.person.name}`}
                value={registration.team?.id ?? ""}
                disabled={!teamAllowed || feedback?.busy}
                onChange={(event) =>
                  void mutateRow(registration, "team", event.target.value)
                }
              >
                <option
                  value=""
                  disabled={!camper && registration.status === "CONFIRMED"}
                >
                  {camper ? "Sem equipe" : "Sem departamento"}
                </option>
                {teams.data?.map((team) => (
                  <option
                    key={team.id}
                    value={team.id}
                    disabled={
                      !pending &&
                      team.id !== registration.team?.id &&
                      (team.capacity == null || team.available === 0)
                    }
                  >
                    {team.name}
                    {team.available == null
                      ? " · vagas a definir"
                      : ` · ${team.available} vagas`}
                  </option>
                ))}
                {registration.team &&
                  !teams.data?.some(
                    (team) => team.id === registration.team!.id,
                  ) && (
                    <option value={registration.team.id}>
                      {registration.team.name}
                    </option>
                  )}
              </select>
              {registration.team && (
                <small className="review-current-department">
                  {registration.team.name}
                </small>
              )}
              {pending && registration.team && (
                <small className="muted">Indicado — sem reserva</small>
              )}
              {showCoordination && (
                <div className="review-department-coordination">
                  <label
                    className={`review-coordinator-checkbox${!coordinatorAllowed ? " is-disabled" : ""}`}
                    title={coordinationHint}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Coordenador do departamento de ${registration.person.name}`}
                      aria-describedby={
                        coordination.status === "PENDING_ACCOUNT" &&
                        coordination.checked
                          ? coordinationHintId
                          : undefined
                      }
                      checked={coordination.checked}
                      disabled={!coordinatorAllowed || feedback?.busy}
                      onChange={(event) =>
                        void changeDepartmentCoordination(
                          registration,
                          event.target.checked,
                        )
                      }
                    />
                    <span>Coordenador?</span>
                  </label>
                  {coordination.checked &&
                    coordination.status === "PENDING_ACCOUNT" && (
                      <small
                        id={coordinationHintId}
                        className="review-coordination-pending"
                      >
                        {reservedCoordinationHint}
                      </small>
                    )}
                </div>
              )}
            </>
          }
        </td>
        {!cardLayout && detailCell}
        <td
          role={cellRole}
          className="review-cell-decision"
          data-label="Decisão"
          id={`${actionsId}-decision`}
          hidden={hideActions}
        >
          <div className="review-decision-control">
            <select
              aria-label={`Decisão de ${registration.person.name}`}
              value={registration.status}
              disabled={!canDecide || !choices.length || feedback?.busy}
              onChange={(event) =>
                void mutateRow(registration, "status", event.target.value)
              }
            >
              <option value={registration.status}>
                {registrationDecisionLabel(
                  registration.status,
                  registration.campaign.kind,
                )}
              </option>
              {choices.map((choice) => (
                <option
                  key={choice}
                  value={choice}
                  disabled={eventClosed && choice !== "CANCELLED"}
                >
                  {registrationDecisionLabel(
                    choice,
                    registration.campaign.kind,
                  )}
                </option>
              ))}
            </select>
            <span className="review-decision-value" aria-hidden="true">
              <span>
                {registrationDecisionLabel(
                  registration.status,
                  registration.campaign.kind,
                )}
              </span>
              <ChevronDown size={12} />
            </span>
          </div>
        </td>
        <td
          role={cellRole}
          className="review-cell-invite"
          data-label="Convite / presença"
          id={`${actionsId}-presence`}
          hidden={hideActions}
        >
          {invitation(registration)}
        </td>
        <td
          role={cellRole}
          className="review-cell-whatsapp"
          data-label="Compartilhar"
          id={`${actionsId}-share`}
          hidden={hideActions}
        >
          <RegistrationShareActions
            organizationId={organizationId}
            registration={registration}
            disabled={Boolean(feedback?.busy)}
            canWhatsApp={canWhatsApp}
            canCopy={canShare}
            whatsappBlockedMessage={whatsappBlockedMessage}
            onChanged={refresh}
          />
          {!canWhatsApp && !whatsappBlockedMessage && (
            <small className="review-whatsapp-hint">
              {!editable
                ? "Sem permissão de envio"
                : !allocatedStates.includes(registration.status)
                  ? "Disponível após o aceite"
                  : canShare
                    ? "Telefone inválido. Use Copiar link."
                    : notice?.expired
                      ? "Renove o link do convite"
                      : "Convite indisponível"}
            </small>
          )}
        </td>
      </tr>
    );
  }
  function pendingInvitationRow(invitation: PendingInvitation) {
    const cellRole = cardLayout ? "presentation" : undefined;
    const canCopy =
      !camper &&
      invitation.campaignId === campaignId &&
      invitation.canCopyLink &&
      invitation.status !== "EXPIRED";
    const expired = !camper && invitation.status === "EXPIRED";
    return (
      <tr
        key={`invitation-${invitation.id}`}
        role={cardLayout ? "listitem" : undefined}
        className="review-pending-invitation-row"
      >
        <td role={cellRole} className="review-person" data-label="Participante">
          <div className="review-person-heading">
            <ParticipantPhoto name={invitation.name} />
            <strong>{invitation.name}</strong>
          </div>
          <small className="review-person-campaign">
            Avulsa · {invitationStatusLabels[invitation.status]}
          </small>
        </td>
        {canInviteAccount && (
          <td role={cellRole} className="review-pending-invitation-empty">
            —
          </td>
        )}
        <td
          role={cellRole}
          className="review-cell-department"
          data-label={teamLabel}
        >
          {invitation.team?.name ??
            (camper ? "Sem equipe" : "Sem departamento")}
        </td>
        {canCopy ? (
          <td role={cellRole} className="review-cell-detail" data-label="Ficha">
            <CopyRegistrationInvitationLink
              name={invitation.name}
              path={`${registrationInvitationBase(organizationId, invitation.campaignId)}/${invitation.id}/copy-link`}
              onStart={() => setCopyLinkError(null)}
              onUnavailable={(message, refresh) => {
                setCopyLinkError({ context, message });
                if (refresh) list.refreshInBackground();
              }}
            />
          </td>
        ) : (
          <td
            role={cellRole}
            className={
              expired
                ? "review-invitation-link-unavailable"
                : "review-pending-invitation-empty"
            }
            data-label="Ficha"
          >
            {expired ? "Link indisponível" : "—"}
          </td>
        )}
        {["Decisão", "Convite / presença", "Compartilhar"].map(
          (label) => (
            <td
              key={label}
              role={cellRole}
              className="review-pending-invitation-empty"
            >
              —
            </td>
          ),
        )}
      </tr>
    );
  }
  const invitationRows = new Map(
    list.pages.flatMap(({ pendingInvitations }) =>
      (pendingInvitations ?? []).map(
        (invitation) => [invitation.id, invitation] as const,
      ),
    ),
  );
  const rowOrder = new Map(
    list.pages.flatMap(({ order, items }) =>
      (
        order ?? items.map(({ id }) => ({ kind: "registration" as const, id }))
      ).map((entry) => [`${entry.kind}:${entry.id}`, entry] as const),
    ),
  );
  const reviewRows = Array.from(rowOrder.values(), ({ kind, id }) => {
    if (kind === "invitation") {
      const invitation = invitationRows.get(id);
      return invitation ? pendingInvitationRow(invitation) : null;
    }
    const registration = registrationRows.get(id);
    return registration ? row(registration) : null;
  });

  const filterOptions = (
    <>
      <Field label="Ordenar">
        <div className="review-sort">
          <ArrowUpDown size={17} />
          <select
            value={sort}
            onChange={(event) => filter("sort", event.target.value)}
          >
            {Object.entries(sorts).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </Field>
      <button
        type="button"
        className={`button outline review-closed-toggle ${includeClosed ? "is-active" : ""}`}
        aria-pressed={includeClosed}
        aria-label={
          includeClosed
            ? "Recusadas e canceladas visíveis"
            : "Recusadas e canceladas ocultas"
        }
        title={
          includeClosed
            ? "Ocultar recusadas e canceladas"
            : "Mostrar recusadas e canceladas"
        }
        onClick={() =>
          changeSearch({
            includeClosed: String(!includeClosed),
            ...(!includeClosed
              ? {}
              : ["REJECTED", "CANCELLED"].includes(status)
                ? { status: null }
                : {}),
          })
        }
      >
        {includeClosed ? (
          <Eye size={18} aria-hidden="true" />
        ) : (
          <EyeOff size={18} aria-hidden="true" />
        )}
        <span>Recusadas e canceladas</span>
      </button>
      <button
        type="button"
        className="review-icon-button"
        aria-label="Atualizar inscrições"
        title="Atualizar inscrições"
        onClick={refresh}
      >
        <RefreshCw size={18} />
        <span className="review-action-label">Atualizar</span>
      </button>
    </>
  );
  const moreFiltersToggle = (
    <button
      type="button"
      className="button outline review-more-filters-toggle"
      aria-label={
        isMobile && filterCount ? `Filtros, ${filterCount} ativos` : undefined
      }
      aria-expanded={showFilters}
      aria-controls="review-more-filters"
      onClick={() => setShowFilters((value) => !value)}
    >
      <SlidersHorizontal size={17} />
      Filtros
      {isMobile && filterCount > 0 && (
        <span className="review-filter-count" aria-hidden="true">
          {filterCount}
        </span>
      )}
    </button>
  );
  const advancedOptions = (
    <div id="review-more-filters" className="review-more-filters">
      <Field label={camper ? "Equipe" : "Equipe/departamento"}>
        <select
          value={teamId}
          onChange={(event) => filter("team", event.target.value)}
        >
          <option value="">Todos</option>
          <option value="NONE">
            {camper ? "Sem equipe" : "Sem departamento"}
          </option>
          {teams.data?.map((team) => (
            <option value={team.id} key={team.id}>
              {team.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Estado">
        <select
          value={status}
          onChange={(event) => filter("status", event.target.value)}
        >
          <option value="">Todos</option>
          {Object.entries(statusLabels).map(([value, label]) => (
            <option value={value} key={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Origem">
        <select
          value={origin}
          onChange={(event) => filter("origin", event.target.value)}
        >
          <option value="">Todas</option>
          <option value="PUBLIC_FORM">Ficha da aplicação</option>
          <option value="IMPORT">Importada</option>
          <option value="ADMIN_INVITE">Avulsa</option>
        </select>
      </Field>
      <Field label="Complementação">
        <select
          value={completeness}
          onChange={(event) => filter("completeness", event.target.value)}
        >
          <option value="">Todas</option>
          <option value="PENDING">Com pendências</option>
          <option value="COMPLETE">Completa</option>
        </select>
      </Field>
      <Field label="Participação no acampamento">
        <select
          value={presence}
          onChange={(event) => filter("presence", event.target.value)}
        >
          <option value="">Todos</option>
          <option value="SEM_RESPOSTA">Não respondeu</option>
          <option value="VOU">Sim</option>
          <option value="NAO_IREI">Não</option>
        </select>
      </Field>
      {!camper && (
        <Field label="Espiritualidade">
          <select
            value={spirituality}
            onChange={(event) => filter("spirituality", event.target.value)}
          >
            <option value="">Todos</option>
            <option value="SEM_RESPOSTA">Não respondeu</option>
            <option value="SIM">Sim</option>
            <option value="NAO">Não</option>
          </select>
        </Field>
      )}
    </div>
  );

  return (
    <div
      className={`registrations-workspace${desktopCards && eventId && tab === "inscricoes" ? " is-card-view" : ""}`}
    >
      {!workspace ? (
        <>
          {requestedEvent && !selectedQuery && (
            <button
              className="text-button review-back"
              type="button"
              onClick={() =>
                setSearch(search.has("exibicao") ? { exibicao: view } : {})
              }
            >
              <ArrowLeft size={17} /> Voltar aos eventos
            </button>
          )}
          <PageHeading title="Inscrições por campanha">
            Escolha Servos ou Campistas para organizar as equipes, analisar
            inscrições e acompanhar as confirmações.
          </PageHeading>
          {!direct.loading &&
            !selectedQuery &&
            explicitCampaign &&
            edition &&
            !campaign && (
              <Notice>
                Campanha indisponível neste evento. Selecione uma das campanhas
                abaixo.
              </Notice>
            )}
          {selected && direct.loading ? (
            <Loading />
          ) : selected && direct.error ? (
            <Notice>{direct.error}</Notice>
          ) : events.loading ? (
            <Loading />
          ) : events.error ? (
            <Notice>{events.error}</Notice>
          ) : cardEvents?.length ? (
            <div className="review-event-grid">
              {cardEvents.flatMap((event) =>
                (["VOLUNTEER", "CAMPER"] as const).map((kind) => {
                  const item = event.campaigns.find(
                    (value) => value.kind === kind,
                  );
                  const audience = kind === "CAMPER" ? "Campistas" : "Servos";
                  const enabled =
                    auth.eventsEnabled ||
                    (kind === "CAMPER"
                      ? auth.camperRegistrationsEnabled !== false
                      : auth.volunteerRegistrationsEnabled !== false);
                  const now = Date.now();
                  const state = !enabled
                    ? "Indisponível"
                    : event.status === "CANCELLED" ||
                        event.status === "COMPLETED"
                      ? eventLabels[event.status]
                      : !item ||
                          event.status === "DRAFT" ||
                          (item.forms &&
                            !item.forms.some((form) => form.publishedAt))
                        ? "Em preparação"
                        : item.paused
                          ? "Pausada"
                          : new Date(item.opensAt).getTime() > now
                            ? "Não iniciada"
                            : new Date(item.closesAt).getTime() < now
                              ? "Encerrada"
                              : "Inscrições abertas";
                  const body = (
                    <>
                      <EventCardArtwork event={event}>
                        <span
                          className={`review-event-status event-${event.status.toLowerCase()}`}
                        >
                          {state}
                        </span>
                      </EventCardArtwork>
                      <div className="review-event-card-body">
                        <small>
                          {event.type?.name} · <strong>{audience}</strong>
                        </small>
                        <h2>{event.name}</h2>
                        <p>
                          <CalendarDays size={15} />
                          {date(event.startsAt)}
                          {event.endsAt !== event.startsAt
                            ? ` a ${date(event.endsAt)}`
                            : ""}
                        </p>
                        <p>{event.city}</p>
                        {item?.opensAt && item.closesAt && (
                          <p>
                            Inscrições: {dateTime(item.opensAt)} até{" "}
                            {dateTime(item.closesAt)}
                          </p>
                        )}
                        <div className="review-event-card-footer">
                          <span>
                            <ClipboardList size={16} />{" "}
                            {item?._count?.registrations ?? 0} inscrições
                            {!item &&
                              canPrepareCampaign &&
                              " · Preparar campanha"}
                          </span>
                          <ChevronRight size={19} />
                        </div>
                      </div>
                    </>
                  );
                  return item || !canPrepareCampaign || !enabled ? (
                    <button
                      type="button"
                      className="review-event-card"
                      key={`${event.id}:${kind}`}
                      disabled={!item || !enabled}
                      aria-label={`${audience} — ${event.name} — ${item?._count?.registrations ?? 0} inscrições`}
                      onClick={() => item && openCampaign(event, item.id)}
                    >
                      {body}
                    </button>
                  ) : (
                    <Link
                      key={`${event.id}:${kind}`}
                      className="review-event-card"
                      to={organizationPath(
                        organizationContext.organization ?? organizationId,
                        `/eventos/${encodeURIComponent(eventReference(event))}/ficha-${kind === "CAMPER" ? "campistas" : "servos"}`,
                      )}
                      aria-label={`Preparar ${audience.toLowerCase()} — ${event.name}`}
                    >
                      {body}
                    </Link>
                  );
                }),
              )}
            </div>
          ) : (
            <Empty title="Nenhum evento disponível">
              Os eventos desta paróquia aparecerão aqui.
            </Empty>
          )}
        </>
      ) : (
        <>
          <header className="review-event-header">
            <button
              type="button"
              className="text-button review-back"
              onClick={() =>
                void teamEdits.run(() => {
                  setSearch({
                    ...(search.has("exibicao") ? { exibicao: view } : {}),
                    ...(tab === "historico" ? { aba: "historico" } : {}),
                  });
                  setInvite(null);
                })
              }
            >
              <ArrowLeft size={17} />
              Voltar aos eventos
            </button>
            <div className="review-event-heading">
              <h1>
                {edition?.name ??
                  direct.data?.campaign.event.name ??
                  "Inscrições do evento"}
              </h1>
              <p>
                {edition
                  ? `${camper ? "Campistas" : "Servos"} · ${date(edition.startsAt)} · ${edition.city} · ${eventLabels[edition.status]}`
                  : "Organize as candidaturas e acompanhe cada participação."}
              </p>
            </div>
          </header>
          {events.error && <Notice>{events.error}</Notice>}
          {!events.loading && events.data && !edition && (
            <Notice>Evento indisponível ou sem acesso nesta paróquia.</Notice>
          )}
          <div className="review-section-navigation">
            <div
              className={`review-tabs${canReadHistory ? " review-tabs-with-history" : ""}`}
              role="tablist"
              aria-label="Gestão do evento"
              onKeyDown={(event) => {
                if (
                  !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                    event.key,
                  )
                )
                  return;
                event.preventDefault();
                const current = tabs.findIndex((item) => item.value === tab);
                const nextIndex =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? tabs.length - 1
                      : (current +
                          (event.key === "ArrowRight" ? 1 : tabs.length - 1)) %
                        tabs.length;
                const next = tabs[nextIndex];
                void teamEdits.run(() => {
                  changeSearch({ aba: next.value, inscricao: null });
                  document.getElementById(`${next.id}-tab`)?.focus();
                });
              }}
            >
              {tabs.map((item) => (
                <button
                  key={item.id}
                  id={`${item.id}-tab`}
                  type="button"
                  role="tab"
                  aria-controls={`${item.id}-panel`}
                  aria-selected={tab === item.value}
                  tabIndex={tab === item.value ? 0 : -1}
                  onClick={() =>
                    void teamEdits.run(() =>
                      changeSearch({ aba: item.value, inscricao: null }),
                    )
                  }
                >
                  {item.label}
                </button>
              ))}
            </div>
            {canChooseView && tab === "inscricoes" && (
              <div
                role="group"
                aria-label="Modo de exibição"
                className="review-view-switch"
              >
                <button
                  type="button"
                  aria-pressed={view === "lista"}
                  onClick={() => changeSearch({ exibicao: "lista" })}
                >
                  <List size={17} aria-hidden="true" /> Lista
                </button>
                <button
                  type="button"
                  aria-pressed={view === "cards"}
                  onClick={() => changeSearch({ exibicao: "cards" })}
                >
                  <LayoutGrid size={17} aria-hidden="true" /> Cards
                </button>
              </div>
            )}
          </div>
          {(showGeneralCoordination ||
            showRegistrationInvitation ||
            showPublicSignup ||
            showMissingEmails) && (
            <div
              className="review-event-actions"
              role="group"
              aria-label="Ações do evento"
            >
              {showGeneralCoordination && (
                <EventGeneralCoordination
                  key={`${organizationId}:${eventId}`}
                  organizationId={organizationId}
                  eventId={eventId}
                />
              )}
              {showRegistrationInvitation && (
                <Link
                  className="button outline"
                  to={organizationPath(
                    organizationContext.organization ?? organizationId,
                    `/inscricoes-avulsas?evento=${encodeURIComponent(shortEvent)}&campaign=${campaignId}`,
                  )}
                >
                  <Plus size={16} aria-hidden="true" />
                  Inscrição avulsa
                </Link>
              )}
              {showPublicSignup && <RegistrationPublicSignupShare />}
              {showMissingEmails && (
                <Link
                  className="button outline"
                  to={organizationPath(
                    organizationContext.organization ?? organizationId,
                    `/inscricoes/sem-email?evento=${encodeURIComponent(shortEvent)}&campaign=${campaignId}`,
                  )}
                >
                  <Mail size={16} aria-hidden="true" />
                  Servos sem e-mail
                </Link>
              )}
            </div>
          )}
          {tab === "historico" ? (
            <section
              id="review-history-panel"
              role="tabpanel"
              aria-labelledby="review-history-tab"
            >
              <RegistrationCorrectionsHistory
                key={JSON.stringify([context, historyFilters])}
                organizationId={organizationId}
                eventId={eventId}
                campaignId={campaignId}
                campaignKind={campaign?.kind}
                filters={historyFilters}
                onFilter={(filters) =>
                  changeSearch({
                    historicoBusca: filters.q,
                    historicoDe: filters.from,
                    historicoAte: filters.to,
                    historicoInscricao: filters.registrationId,
                    historicoTipo: filters.type ?? null,
                    historicoResponsavel: filters.responsible ?? null,
                  })
                }
                onOpenRegistration={(id) =>
                  openRegistration(id, eventId, campaignId)
                }
              />
            </section>
          ) : tab === "departamentos" ? (
            <section
              id="review-departments-panel"
              role="tabpanel"
              aria-labelledby="review-departments-tab"
            >
              <div className="panel review-department-settings">
                <div className="review-department-settings-header">
                  <h2>{teamsLabel} e vagas</h2>
                  {editable && !eventClosed && (
                    <button
                      type="button"
                      className="button outline"
                      aria-haspopup="dialog"
                      disabled={
                        teamBusy || teams.loading || Boolean(teams.error)
                      }
                      onClick={() => setCreateTeamOpen(true)}
                    >
                      <Plus size={17} aria-hidden="true" />
                      {camper ? "Nova equipe" : "Novo departamento"}
                    </button>
                  )}
                </div>
                <p>
                  {camper
                    ? "Organize os campistas em equipes próprias desta campanha. A equipe é opcional para confirmar a vaga. Indicar antes da aprovação não reserva vaga; aprovados ou confirmados alocados ocupam as vagas da equipe."
                    : "Indicar um departamento antes do aceite não reserva vaga. Servos aceitos e alocados ocupam vagas; recusar ou cancelar libera a vaga."}
                </p>
                {editable && !camper && (
                  <p className="muted">
                    Após criar um departamento, publique uma nova versão da
                    ficha para incluí-lo nas preferências de novas candidaturas.
                  </p>
                )}
                {teams.loading ? (
                  <Loading />
                ) : teams.error ? (
                  <Notice>{teams.error}</Notice>
                ) : teams.data?.length ? (
                  <CamperTeamCoordination
                    key={context}
                    organizationId={organizationId}
                    eventId={eventId}
                    campaignId={campaignId}
                    enabled={Boolean(camper && canManageEventAccess)}
                  >
                    <div className="department-capacity-list">
                      {teams.data.map((team) => (
                        <DepartmentCapacity
                          key={team.id}
                          team={team}
                          organizationId={organizationId}
                          campaignId={campaignId}
                          kind={campaign!.kind}
                          editable={editable && !eventClosed}
                          renameable={
                            !camper &&
                            canOrganizationAction(
                              organizationContext,
                              "organization.manage",
                              eventId,
                            ) &&
                            !eventClosed
                          }
                          refresh={refresh}
                        >
                          {camper && canManageEventAccess && (
                            <TeamCoordinators
                              teamId={team.id}
                              teamName={team.name}
                            />
                          )}
                        </DepartmentCapacity>
                      ))}
                    </div>
                  </CamperTeamCoordination>
                ) : (
                  <Empty
                    title={
                      camper
                        ? "Nenhuma equipe cadastrada"
                        : "Nenhum departamento cadastrado"
                    }
                  />
                )}
              </div>
              {editable && !eventClosed && createTeamOpen && (
                <Modal
                  title={camper ? "Nova equipe" : "Novo departamento"}
                  dirty={!teamBusy && Boolean(teamName || teamCapacity)}
                  onClose={() => {
                    if (!creatingTeam.current) closeTeamCreation();
                  }}
                >
                  <form
                    className="review-create-team"
                    onSubmit={createTeam}
                    aria-busy={teamBusy}
                  >
                    {teamError && <Notice>{teamError}</Notice>}
                    <Field
                      label={camper ? "Nome da equipe" : "Nome do departamento"}
                      required
                    >
                      <input
                        required
                        minLength={2}
                        maxLength={100}
                        value={teamName}
                        disabled={teamBusy}
                        onChange={(event) => setTeamName(event.target.value)}
                        placeholder={
                          camper ? "Ex.: EQUIPE AZUL" : "Ex.: SECRETARIA"
                        }
                      />
                    </Field>
                    <Field label="Vagas" required>
                      <input
                        type="number"
                        min={0}
                        max={100000}
                        step={1}
                        required
                        value={teamCapacity}
                        disabled={teamBusy}
                        onChange={(event) =>
                          setTeamCapacity(event.target.value)
                        }
                      />
                    </Field>
                    <button
                      type="submit"
                      className="button primary"
                      disabled={
                        teamBusy || teams.loading || Boolean(teams.error)
                      }
                    >
                      {teamBusy
                        ? "Criando…"
                        : camper
                          ? "Criar equipe"
                          : "Criar departamento"}
                    </button>
                  </form>
                </Modal>
              )}
            </section>
          ) : (
            <section
              id="review-registrations-panel"
              role="tabpanel"
              aria-labelledby="review-registrations-tab"
            >
              <div className="panel review-controls">
                <div
                  className={`review-toolbar${isMobile ? " review-mobile-controls" : ""}`}
                >
                  <Field label="Pesquisar participante">
                    <div className="review-search">
                      <Search size={18} />
                      <input
                        type="search"
                        aria-label="Pesquisar participante"
                        value={query}
                        maxLength={120}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Nome do participante"
                      />
                    </div>
                  </Field>
                  {filterOptions}
                  {moreFiltersToggle}
                  {cardLayout && (
                    <button
                      type="button"
                      className="button outline review-all-actions-toggle"
                      aria-expanded={allCardActionsOpen}
                      aria-controls="review-registration-cards"
                      disabled={!registrationRows.size}
                      onClick={() =>
                        setCardActions({
                          openByDefault: !allCardActionsOpen,
                          toggledIds: new Set(),
                        })
                      }
                    >
                      {allCardActionsOpen ? (
                        <ChevronsUp size={17} aria-hidden="true" />
                      ) : (
                        <ChevronsDown size={17} aria-hidden="true" />
                      )}
                      {allCardActionsOpen ? "Recolher todas" : "Expandir todas"}
                    </button>
                  )}
                </div>
                {showFilters && advancedOptions}
                {isMobile &&
                  (filterCount > 0 || includeClosed || sort !== "NAME_ASC") && (
                    <button
                      type="button"
                      className="text-button review-clear-filters"
                      onClick={() =>
                        changeSearch({
                          team: null,
                          status: null,
                          origin: null,
                          completeness: null,
                          presence: null,
                          spirituality: null,
                          includeClosed: null,
                          sort: null,
                        })
                      }
                    >
                      Limpar filtros
                    </button>
                  )}
              </div>
              {list.error && <Notice>{list.error}</Notice>}
              {copyLinkError?.context === context && (
                <Notice>{copyLinkError.message}</Notice>
              )}
              {teams.error && <Notice>{teams.error}</Notice>}
              <div className="panel review-list-panel">
                {list.loading ? (
                  <Loading />
                ) : reviewRows.length ? (
                  <>
                    <div className="review-list-caption">
                      <strong>
                        {list.total}{" "}
                        {list.total === 1
                          ? "inscrição encontrada"
                          : "inscrições encontradas"}
                      </strong>
                      <small>
                        Ao responder “Vou participar”, o sistema confirma a vaga
                        se os requisitos forem atendidos.
                      </small>
                    </div>
                    <table
                      role={cardLayout ? "presentation" : undefined}
                      className={`review-registration-table${cardLayout ? " review-card-list" : ""}${canInviteAccount ? " review-table-account-invitation" : ""}`}
                    >
                      <thead>
                        <tr>
                          <th>Participante</th>
                          {canInviteAccount && <th>Acesso</th>}
                          <th>{teamLabel}</th>
                          <th>Ficha</th>
                          <th>Decisão</th>
                          <th>Convite / presença</th>
                          <th>Compartilhar</th>
                        </tr>
                      </thead>
                      <tbody
                        id={
                          cardLayout ? "review-registration-cards" : undefined
                        }
                        role={cardLayout ? "list" : undefined}
                        aria-label={
                          cardLayout ? "Inscrições em cards" : undefined
                        }
                      >
                        {reviewRows}
                      </tbody>
                    </table>
                    <LoadMore
                      hasMore={list.hasMore}
                      busy={list.loadingMore || list.refreshing}
                      error={list.moreError}
                      onLoad={list.loadMore}
                      label="inscrições"
                    />
                  </>
                ) : (
                  !list.error && (
                    <Empty title="Nenhuma inscrição neste filtro">
                      Ajuste a pesquisa ou os filtros para encontrar outras
                      candidaturas.
                    </Empty>
                  )
                )}
              </div>
            </section>
          )}
        </>
      )}
      {selected && (
        <Modal
          title="Ficha do participante"
          dirty={dirty}
          closeRequested={navigationPending}
          onKeepEditing={() => {
            setSearch(previousDetailSearch.current, { replace: true });
            setNavigationPending(false);
          }}
          onClose={() => {
            setDirty(false);
            if (navigationPending) {
              setSelected(selectedQuery);
              setNavigationPending(false);
            } else {
              setSelected(null);
              changeSearch({ inscricao: null });
            }
          }}
        >
          <RegistrationDetail
            key={selected}
            mobileActions={isMobile}
            organizationId={organizationId}
            registrationId={selected}
            onChanged={refresh}
            onDirtyChange={setDirty}
            onOpenCorrectionHistory={
              canReadHistory && selected === selectedQuery
                ? () =>
                    changeSearch({
                      aba: "historico",
                      historicoBusca: null,
                      historicoDe: null,
                      historicoAte: null,
                      historicoTipo: null,
                      historicoResponsavel: null,
                      historicoInscricao: selected,
                      inscricao: null,
                    })
                : undefined
            }
            detailContext={selected === selectedQuery ? direct : undefined}
            teamContext={{
              campaignId,
              teams: teams.data,
              loading: teams.loading,
              error: teams.error,
            }}
          />
        </Modal>
      )}
      {photoEditor?.context === context && tab === "inscricoes" && (
        <ParticipantPhotoEditor
          allowClipboardPaste
          name={photoEditor.registration.person.name}
          photo={photoEditor.registration.photo}
          endpoint={`/organizations/${organizationId}/registrations/${photoEditor.registration.id}/photo`}
          onClose={() => setPhotoEditor(null)}
          onSaved={(id) => {
            const registration = photoEditor.registration;
            setPhotoEditor(null);
            setRows((previous) => ({
              ...previous,
              [registration.id]: { info: "Foto salva." },
            }));
            list.setPages((pages) =>
              pages.map((page) => ({
                ...page,
                items: page.items.map((item) =>
                  item.id === registration.id
                    ? {
                        ...item,
                        photo: { available: true, editable: true, version: id },
                      }
                    : item,
                ),
              })),
            );
            list.refreshInBackground();
          }}
        />
      )}
      {pendingRegistration && (
        <Modal
          title="Informações pendentes"
          onClose={() => setPendingRegistration(null)}
        >
          <h3>{pendingRegistration.person.name}</h3>
          <p>
            {pendingRegistration.status === "CONFIRMED"
              ? "A vaga está confirmada. "
              : "A vaga pode ser confirmada antes da complementação. "}
            As informações abaixo continuam pendentes e serão coletadas
            posteriormente.
          </p>
          <ul className="review-pending-information">
            {registrationPendingInformation(pendingRegistration).map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="muted">
            A confirmação da vaga não registra aceites nem autorizações. Quando
            exigida, a autorização do responsável deve ser obtida antes do
            evento.
          </p>
          <button
            type="button"
            className="button outline"
            onClick={() => openDetail(pendingRegistration)}
          >
            Abrir ficha
          </button>
        </Modal>
      )}
      {invite && (
        <Modal
          title="Convite e confirmação de presença"
          onClose={() => setInvite(null)}
        >
          <RegistrationInvite
            key={invite.id}
            organizationId={organizationId}
            registrationId={invite.id}
            registration={invite}
            onChanged={refresh}
            onClose={() => setInvite(null)}
          />
        </Modal>
      )}
      {accountInvite?.context === context &&
        canInviteAccount &&
        tab === "inscricoes" && (
          <RegistrationAccountInvitation
            organizationId={organizationId}
            registration={accountInvite.registration}
            onClose={() => setAccountInvite(null)}
          />
        )}
    </div>
  );
}
