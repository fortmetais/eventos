import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Church,
  History,
  LockKeyhole,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserRound,
  UsersRound,
  BriefcaseBusiness,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { api, ApiError } from "../lib/api";
import { useRemote } from "../lib/hooks";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import {
  organizationPath,
  organizationReference,
  type OrganizationAddress,
} from "../lib/organization-address";
import {
  eventReference,
  findEventByReference,
} from "../lib/event-presentation";
import { useCanonicalEventSearch } from "../lib/useCanonicalEventSearch";
import {
  accessBranches,
  accessTree,
  coordinationRoleLabels,
  grantStatusLabels,
  parseSubject,
  subjectKey,
  type AccessManagementResponse,
  type AccessSubject,
  type AccessSubjectResponse,
  type AccessTreeNode,
  type CoordinationRole,
  type ManagedGrant,
} from "../lib/access-management";
import { dateTime } from "../lib/types";
import { Empty, Field, Loading, Notice, PageHeading } from "../components/ui";
import { Modal } from "../components/Modal";
import {
  useOrganizationReference,
  useOrganizationRoute,
} from "../components/OrganizationRoute";
import "./AccessManagement.css";

const nodeIcons = {
  platform: ShieldCheck,
  organization: Church,
  event: CalendarDays,
  department: BriefcaseBusiness,
  team: UsersRound,
  person: UserRound,
};
const emptyDraft = {
  eventId: "",
  role: "GENERAL_COORDINATOR" as CoordinationRole,
  sourceRegistrationId: "",
  accountId: "",
  departmentId: "",
  camperTeamId: "",
};
type GrantDraft = typeof emptyDraft;

function participantListPath(filters: Record<string, string>) {
  const params = new URLSearchParams({
    ...filters,
    includeRegistrations: "true",
    pageSize: "50",
  });
  return `/access-management?${params}`;
}

async function loadParticipants(
  path: string,
  { signal }: { signal: AbortSignal },
) {
  const first = await api<AccessManagementResponse>(path, { signal });
  const participants = new Map(
    first.participants.map((person) => [person.id, person]),
  );
  const pages = Math.ceil(first.pagination.total / first.pagination.pageSize);
  for (let page = 2; page <= pages; page++) {
    const next = await api<AccessManagementResponse>(`${path}&page=${page}`, {
      signal,
    });
    for (const person of next.participants) participants.set(person.id, person);
  }
  return [...participants.values()];
}

function useCompactAccess() {
  const [compact, setCompact] = useState(
    () => window.matchMedia?.("(max-width: 760px)").matches ?? false,
  );
  useEffect(() => {
    const media = window.matchMedia?.("(max-width: 760px)");
    if (!media) return;
    const update = () => setCompact(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return compact;
}

export function AccessManagement() {
  const route = useOrganizationRoute();
  const { organizationId: routeReference } = useParams();
  const { pathname, hash, state } = useLocation();
  const [params] = useSearchParams();
  const reference = routeReference ?? params.get("organizacao");
  const resolved = useOrganizationReference(route ? null : reference);
  const organization = route ?? resolved.address;
  if (resolved.loading) return <Loading />;
  if (reference && !organization)
    return (
      <div className="narrow-shell">
        <Notice>
          {resolved.error || "Organização indisponível para o seu acesso."}
        </Notice>
        <Link to={pathname}>Ver organizações autorizadas</Link>
      </div>
    );
  if (
    !routeReference &&
    reference &&
    organization &&
    reference !== organizationReference(organization)
  ) {
    const canonical = new URLSearchParams(params);
    canonical.set("organizacao", organizationReference(organization));
    return (
      <Navigate
        replace
        to={{ pathname, search: `?${canonical}`, hash }}
        state={state}
      />
    );
  }
  return (
    <AccessManagementWorkspace
      organization={organization}
      routeOrganization={Boolean(routeReference)}
    />
  );
}

function AccessManagementWorkspace({
  organization,
  routeOrganization,
}: {
  organization: OrganizationAddress | null;
  routeOrganization: boolean;
}) {
  const auth = useAuth();
  const [search, setSearch] = useSearchParams();
  const organizationId = organization?.id ?? "";
  const requestedEvent = search.get("evento") ?? "";
  const searchQuery = search.get("q") ?? "";
  const selected = parseSubject(search.get("pessoa"));
  const selectedKey = selected ? subjectKey(selected) : "";
  const currentSubject = useRef(selectedKey);
  currentSubject.current = selectedKey;
  const [query, setQuery] = useState(searchQuery);
  const filters = {
    ...(organizationId ? { organizationId } : {}),
    ...(requestedEvent ? { eventReference: requestedEvent } : {}),
    ...(searchQuery ? { q: searchQuery } : {}),
  };
  const path = `/access-management?${new URLSearchParams({ ...filters, includeRegistrations: "false" })}`;
  const registrationScope = `${organizationId}:${requestedEvent}`;
  const [registrationVisibility, setRegistrationVisibility] = useState<{
    scope: string;
    visible: boolean;
  } | null>(null);
  const showRegistrations =
    registrationVisibility?.scope === registrationScope
      ? registrationVisibility.visible
      : Boolean(searchQuery.trim());
  const registrations = useRemote(
    showRegistrations ? participantListPath(filters) : null,
    loadParticipants,
  );
  const state = useRemote<AccessManagementResponse>(path);
  const data = state.data;
  const merged = useMemo(
    () => (data ? { ...data, participants: registrations.data ?? [] } : null),
    [data, registrations.data],
  );
  const tree = useMemo(
    () => (merged ? accessTree(merged, searchQuery) : []),
    [merged, searchQuery],
  );
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [treeContext, setTreeContext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [editor, setEditor] = useState<{
    grant: ManagedGrant | null;
    initial: GrantDraft;
  } | null>(null);
  const [draft, setDraft] = useState(emptyDraft);
  const editorEvent = data?.events.find((item) => item.id === draft.eventId);
  const editorRegistrations = useRemote(
    editor && !editor.grant && editorEvent
      ? participantListPath({
          organizationId: editorEvent.organizationId,
          eventId: editorEvent.id,
        })
      : null,
    loadParticipants,
  );
  const candidates =
    editorRegistrations.data?.filter(
      (person) =>
        person.kind === "VOLUNTEER" &&
        !["REJECTED", "CANCELLED"].includes(person.status),
    ) ?? [];
  const saving = useRef(false);
  const previousContext = useRef(path);
  previousContext.current = path;
  const compact = useCompactAccess();
  const detailQuery = new URLSearchParams();
  if (organizationId) detailQuery.set("organizationId", organizationId);
  if (requestedEvent) detailQuery.set("eventReference", requestedEvent);
  const detail = useRemote<AccessSubjectResponse>(
    selected
      ? `/access-management/subjects/${selected.kind}/${encodeURIComponent(selected.id)}?${detailQuery}`
      : null,
  );
  const dirty = Boolean(
    editor && JSON.stringify(draft) !== JSON.stringify(editor.initial),
  );
  const { run, markSaved } = useUnsavedChanges(dirty, { busy });
  const [mutation, setMutation] = useState<{
    grant: ManagedGrant;
    action: "activate" | "suspend" | "revoke";
  } | null>(null);
  const [platformConfirmation, setPlatformConfirmation] = useState(false);
  const [angelsDraft, setAngelsDraft] = useState({
    eventId: "",
    departmentId: "",
    baseId: "",
    revision: null as number | null,
  });
  const angelsSelection = angelsDraft.departmentId;

  function change(values: Record<string, string | null>, replace = false) {
    setSearch(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(values))
          value ? next.set(key, value) : next.delete(key);
        return next;
      },
      { replace },
    );
  }
  useEffect(() => {
    setQuery(searchQuery);
  }, [searchQuery]);
  useEffect(() => {
    if (query === searchQuery) return;
    const timer = window.setTimeout(
      () =>
        void run(() => change({ q: query.trim() || null, pessoa: null }, true)),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [query, searchQuery]);
  useEffect(() => {
    setError("");
    setSuccess("");
    setMutation(null);
    setPlatformConfirmation(false);
  }, [path]);
  useEffect(() => {
    setRegistrationVisibility(null);
  }, [registrationScope]);
  useEffect(() => {
    if (
      !merged ||
      treeContext === path ||
      (searchQuery.trim() && registrations.loading)
    )
      return;
    const defaults = accessBranches(tree).filter(
      (id) =>
        Boolean(searchQuery.trim()) ||
        id.startsWith("organization:") ||
        id.startsWith("organization-members:") ||
        id.startsWith("event:") ||
        id.startsWith("departments:") ||
        id.startsWith("camper-teams:"),
    );
    setOpen(new Set(defaults));
    setTreeContext(path);
  }, [merged, tree, path, treeContext, searchQuery, registrations.loading]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible" && !editor && !busy) {
        state.refreshInBackground();
        detail.refreshInBackground();
      }
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(timer);
    };
  }, [state.refreshInBackground, detail.refreshInBackground, editor, busy]);
  const visibleEvents =
    data?.events.filter(
      (item) => !organizationId || item.organizationId === organizationId,
    ) ?? [];
  const currentEvent = findEventByReference(visibleEvents, requestedEvent);
  useCanonicalEventSearch(currentEvent);
  useEffect(() => {
    setAngelsDraft((previous) => {
      if (
        previous.eventId === currentEvent?.id &&
        previous.departmentId !== previous.baseId
      )
        return previous;
      return {
        eventId: currentEvent?.id ?? "",
        departmentId: currentEvent?.angelsDepartmentId ?? "",
        baseId: currentEvent?.angelsDepartmentId ?? "",
        revision: currentEvent?.accessSettingsRevision ?? null,
      };
    });
  }, [
    currentEvent?.id,
    currentEvent?.angelsDepartmentId,
    currentEvent?.accessSettingsRevision,
  ]);
  const selectedGrants =
    data?.grants.filter(
      (grant) =>
        selected &&
        (selected.kind === "ACCOUNT"
          ? grant.accountId === selected.id ||
            detail.data?.bindings.some(
              (binding) => binding.grantId === grant.id,
            )
          : grant.sourceRegistrationId === selected.id),
    ) ?? [];

  function select(subject: AccessSubject) {
    void run(() => {
      setError("");
      change({ pessoa: subjectKey(subject) });
    });
  }
  function refresh() {
    state.refresh();
    if (showRegistrations) registrations.refreshInBackground();
    detail.refresh();
    void auth.refresh();
  }
  function begin(grant: ManagedGrant | null = null) {
    if (!data) return;
    const initial: GrantDraft = grant
      ? {
          eventId: grant.eventId,
          role: grant.role,
          sourceRegistrationId: grant.sourceRegistrationId ?? "",
          accountId: grant.accountId ?? "",
          departmentId: grant.departmentId ?? "",
          camperTeamId: grant.camperTeamId ?? "",
        }
      : {
          ...emptyDraft,
          eventId: currentEvent?.canManage
            ? currentEvent.id
            : visibleEvents.filter((item) => item.canManage).length === 1
              ? visibleEvents.find((item) => item.canManage)!.id
              : "",
          role: data.capabilities.grantableRoles[0] ?? "DEPARTMENT_COORDINATOR",
        };
    void run(() => {
      setError("");
      setDraft(initial);
      setEditor({ grant, initial });
    });
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editor || !data || saving.current) return;
    const edition = data.events.find((item) => item.id === draft.eventId);
    if (!edition) {
      setError("Selecione um evento autorizado.");
      return;
    }
    const participant = candidates.find(
      (item) => item.id === draft.sourceRegistrationId,
    );
    if (!editor.grant && draft.sourceRegistrationId && !participant) {
      setError("Selecione uma inscrição disponível.");
      return;
    }
    const context = path;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const base = `/organizations/${edition.organizationId}/events/${edition.id}/access-grants`;
      const body = editor.grant
        ? {
            revision: editor.grant.revision,
            role: draft.role,
            departmentId:
              draft.role === "DEPARTMENT_COORDINATOR"
                ? draft.departmentId
                : undefined,
            camperTeamId:
              draft.role === "TEAM_COORDINATOR"
                ? draft.camperTeamId
                : undefined,
          }
        : {
            role: draft.role,
            ...(draft.sourceRegistrationId
              ? { sourceRegistrationId: draft.sourceRegistrationId }
              : { accountId: draft.accountId }),
            departmentId:
              draft.role === "DEPARTMENT_COORDINATOR"
                ? draft.departmentId
                : undefined,
            camperTeamId:
              draft.role === "TEAM_COORDINATOR"
                ? draft.camperTeamId
                : undefined,
            status:
              draft.sourceRegistrationId && !participant?.accountId
                ? "PENDING_ACCOUNT"
                : "ACTIVE",
          };
      await api(`${base}${editor.grant ? `/${editor.grant.id}` : ""}`, {
        method: editor.grant ? "PATCH" : "POST",
        body,
      });
      if (previousContext.current !== context) return;
      markSaved();
      setEditor(null);
      setSuccess(
        editor.grant
          ? "Vínculo atualizado. Histórico registrado."
          : "status" in body && body.status === "PENDING_ACCOUNT"
            ? "Cargo reservado. Nenhum acesso foi liberado; aguarde conta vinculada e ativação explícita."
            : "Acesso concedido no escopo selecionado.",
      );
      refresh();
    } catch (reason) {
      if (previousContext.current === context) {
        setError((reason as Error).message);
        if (reason instanceof ApiError && reason.status === 409) {
          state.refreshInBackground();
          detail.refreshInBackground();
        }
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function changeGrant() {
    if (!mutation || saving.current) return;
    const { grant, action } = mutation;
    const context = path;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const base = `/organizations/${grant.organizationId}/events/${grant.eventId}/access-grants/${grant.id}`;
      await api(`${base}${action === "revoke" ? "" : `/${action}`}`, {
        method: action === "revoke" ? "DELETE" : "POST",
        body: { revision: grant.revision },
      });
      if (previousContext.current !== context) return;
      setMutation(null);
      setSuccess(
        action === "activate"
          ? "Acesso ativado após validação dos vínculos."
          : action === "suspend"
            ? "Acesso suspenso."
            : "Acesso revogado. O histórico foi preservado.",
      );
      refresh();
    } catch (reason) {
      if (previousContext.current === context) {
        setError((reason as Error).message);
        state.refreshInBackground();
        detail.refreshInBackground();
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function saveAngels() {
    if (
      !currentEvent ||
      !angelsSelection ||
      angelsDraft.revision === null ||
      saving.current
    )
      return;
    const context = path;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await api(
        `/organizations/${currentEvent.organizationId}/events/${currentEvent.id}/access-settings`,
        {
          method: "PUT",
          body: {
            angelsDepartmentId: angelsSelection,
            revision: angelsDraft.revision,
          },
        },
      );
      if (previousContext.current !== context) return;
      setSuccess("Departamento de origem da coordenação de equipes salvo.");
      setAngelsDraft((previous) => ({
        ...previous,
        baseId: previous.departmentId,
      }));
      state.refresh();
    } catch (reason) {
      if (previousContext.current === context) {
        setError((reason as Error).message);
        if (reason instanceof ApiError && reason.status === 409) {
          setAngelsDraft((previous) => ({
            ...previous,
            departmentId: previous.baseId,
          }));
          state.refreshInBackground();
        }
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function changePlatform() {
    const access = detail.data?.platformAccess;
    if (!access || !detail.data?.subject.accountId || saving.current) return;
    const context = path;
    const subject = selectedKey;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await api(
        `/admin/accounts/${detail.data.subject.accountId}/platform-access`,
        {
          method: "PATCH",
          body: {
            platformAdmin: !access.platformAdmin,
            revision: access.revision,
            confirmed: true,
          },
        },
      );
      if (
        previousContext.current !== context ||
        currentSubject.current !== subject
      )
        return;
      setPlatformConfirmation(false);
      setSuccess("Acesso administrativo atualizado. Histórico registrado.");
      refresh();
    } catch (reason) {
      if (
        previousContext.current === context &&
        currentSubject.current === subject
      ) {
        setError((reason as Error).message);
        detail.refreshInBackground();
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  function nodeView(nodes: AccessTreeNode[]) {
    return (
      <ul className="access-tree-list">
        {nodes.map((node) => {
          const Icon = nodeIcons[node.icon];
          const expanded = open.has(node.id);
          const nodeSelected =
            node.subject && subjectKey(node.subject) === selectedKey;
          return (
            <li key={node.id}>
              <div className={`access-node${nodeSelected ? " selected" : ""}`}>
                {node.children?.length ? (
                  <button
                    type="button"
                    className="access-branch-toggle"
                    aria-expanded={expanded}
                    aria-controls={`access-branch-${node.id}`}
                    aria-label={`${expanded ? "Recolher" : "Expandir"} ${node.label}`}
                    onClick={() =>
                      setOpen((previous) => {
                        const next = new Set(previous);
                        next.has(node.id)
                          ? next.delete(node.id)
                          : next.add(node.id);
                        return next;
                      })
                    }
                  >
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                ) : (
                  <span className="access-branch-spacer" />
                )}
                {node.subject ? (
                  <button
                    type="button"
                    className="access-person"
                    aria-pressed={Boolean(nodeSelected)}
                    aria-label={`Ver permissões de ${node.label}${node.description ? ` · ${node.description}` : ""}`}
                    onClick={() => select(node.subject!)}
                  >
                    <Icon size={17} aria-hidden="true" />
                    <span>
                      <strong>{node.label}</strong>
                      {node.description && <small>{node.description}</small>}
                      {node.status && (
                        <small
                          className={`access-status access-status-${node.status.toLowerCase()}`}
                        >
                          {grantStatusLabels[node.status]}
                        </small>
                      )}
                    </span>
                  </button>
                ) : (
                  <div className="access-group">
                    <Icon size={17} aria-hidden="true" />
                    <span>
                      <strong>{node.label}</strong>
                      {node.description && <small>{node.description}</small>}
                    </span>
                  </div>
                )}
              </div>
              {node.children?.length ? (
                <div id={`access-branch-${node.id}`} hidden={!expanded}>
                  {nodeView(node.children)}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    );
  }
  function subjectDetail() {
    return detail.loading ? (
      <Loading />
    ) : detail.error ? (
      <Notice>{detail.error}</Notice>
    ) : detail.data ? (
      <>
        <div className="access-person-heading">
          <span className="access-avatar" aria-hidden="true">
            {detail.data.subject.name
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0])
              .join("")}
          </span>
          <div>
            <h2>{detail.data.subject.name}</h2>
            {detail.data.subject.email ? (
              <small>{detail.data.subject.email}</small>
            ) : (
              <small>Sem conta vinculada · nenhum acesso efetivo</small>
            )}
          </div>
        </div>
        <h3>Vínculos e alcance</h3>
        <div className="access-bindings">
          {detail.data.bindings.map((binding) => (
            <div
              className="access-binding"
              key={`${binding.kind}:${binding.id}`}
            >
              <strong>{binding.label}</strong>
              <span>{binding.scope}</span>
              <small>
                {grantStatusLabels[
                  binding.status as keyof typeof grantStatusLabels
                ] ?? binding.status}
              </small>
            </div>
          ))}
        </div>
        <h3>Permissões efetivas</h3>
        <ul className="access-permissions">
          {detail.data.permissions.map((permission, index) => (
            <li key={`${permission.label}:${index}`}>
              <span
                className={
                  permission.allowed ? "access-allowed" : "access-denied"
                }
              >
                {permission.allowed ? (
                  <CheckCircle2 size={16} aria-hidden="true" />
                ) : (
                  <LockKeyhole size={16} aria-hidden="true" />
                )}
              </span>
              <div>
                <strong>{permission.label}</strong>
                <small>{permission.scope}</small>
                <small>Origem: {permission.source}</small>
              </div>
              <span className="access-permission-label">
                {permission.allowed ? "Permitido" : "Sem acesso"}
              </span>
            </li>
          ))}
        </ul>
        {selectedGrants.length > 0 && (
          <>
            <h3>Gerenciar coordenação</h3>
            {selectedGrants.map((grant) => (
              <div key={grant.id} className="access-grant">
                <strong>{coordinationRoleLabels[grant.role]}</strong>
                <span
                  className={`access-status access-status-${grant.status.toLowerCase()}`}
                >
                  {grantStatusLabels[grant.status]}
                </span>
                {grant.ineligibilityReason && (
                  <p className="muted">{grant.ineligibilityReason}</p>
                )}
                {grant.canEdit && (
                  <div className="button-row">
                    <button
                      className="button outline"
                      disabled={busy}
                      onClick={() => begin(grant)}
                    >
                      Editar vínculo
                    </button>
                    {grant.status !== "ACTIVE" && (
                      <button
                        className="button outline"
                        disabled={busy || !detail.data?.subject.accountId}
                        title={
                          !detail.data?.subject.accountId
                            ? "Vincule a conta antes de ativar o acesso"
                            : undefined
                        }
                        onClick={() =>
                          setMutation({ grant, action: "activate" })
                        }
                      >
                        Ativar acesso
                      </button>
                    )}
                    {grant.status === "ACTIVE" && (
                      <button
                        className="button outline"
                        disabled={busy}
                        onClick={() =>
                          setMutation({ grant, action: "suspend" })
                        }
                      >
                        Suspender
                      </button>
                    )}
                    {grant.status !== "REVOKED" && (
                      <button
                        className="text-button access-revoke"
                        disabled={busy}
                        onClick={() => setMutation({ grant, action: "revoke" })}
                      >
                        Revogar
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </>
        )}
        {data?.members
          .filter(
            (member) =>
              member.canEdit &&
              member.accountId === detail.data?.subject.accountId,
          )
          .map((member) => {
            const memberOrganization = data.organizations.find(
              (org) => org.id === member.organizationId,
            );
            return (
              <Link
                key={member.id}
                className="button outline"
                to={organizationPath(
                  memberOrganization ?? member.organizationId,
                  "/membros",
                  auth.access?.account.platformAdmin
                    ? "/admin/organizacoes"
                    : "/organizacao",
                )}
              >
                Gerenciar vínculo organizacional ·{" "}
                {memberOrganization?.name ?? "Organização"}
              </Link>
            );
          })}
        {detail.data.platformAccess?.canEdit && (
          <div className="access-platform">
            <h3>Administração da plataforma</h3>
            <p>
              {detail.data.platformAccess.platformAdmin
                ? "Esta conta tem acesso total à plataforma."
                : "Esta conta não possui administração da plataforma."}
            </p>
            <button
              className="button outline"
              disabled={busy}
              onClick={() => setPlatformConfirmation(true)}
            >
              {detail.data.platformAccess.platformAdmin
                ? "Remover administração global"
                : "Conceder administração global"}
            </button>
          </div>
        )}
        <details className="access-history">
          <summary>
            <History size={16} aria-hidden="true" />
            Histórico de alterações ({detail.data.history.length})
          </summary>
          {detail.data.history.length ? (
            <ol>
              {detail.data.history.map((entry) => (
                <li key={entry.id}>
                  <strong>{entry.action}</strong>
                  <small>
                    {entry.actor} · {dateTime(entry.createdAt)} · {entry.origin}
                  </small>
                  {entry.before && (
                    <dl>
                      <dt>Anterior</dt>
                      <dd>{historyText(entry.before)}</dd>
                    </dl>
                  )}
                  {entry.after && (
                    <dl>
                      <dt>Atual</dt>
                      <dd>{historyText(entry.after)}</dd>
                    </dl>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">Nenhuma alteração de acesso registrada.</p>
          )}
        </details>
      </>
    ) : (
      <Empty title="Selecione uma pessoa">
        Confira seus vínculos e o alcance das permissões.
      </Empty>
    );
  }

  const eligibleCandidates = candidates.filter(
    (person) =>
      draft.role === "GENERAL_COORDINATOR" ||
      (draft.role === "TEAM_COORDINATOR"
        ? Boolean(
            editorEvent?.angelsDepartmentId &&
            person.departmentId === editorEvent.angelsDepartmentId,
          )
        : Boolean(
            person.departmentId &&
            (!draft.departmentId || person.departmentId === draft.departmentId),
          )),
  );
  const accountOptions = [
    ...new Map(
      [
        ...(data?.members
          .filter(
            (member) =>
              !editorEvent ||
              member.organizationId === editorEvent.organizationId,
          )
          .map((member) => ({
            id: member.accountId,
            name: member.name,
            email: member.email,
          })) ?? []),
        ...(data?.administrators ?? []),
        ...candidates
          .filter((person) => person.accountId)
          .map((person) => ({
            id: person.accountId!,
            name: person.name,
            email: "",
          })),
      ].map((account) => [account.id, account]),
    ).values(),
  ];
  const chosenParticipant = candidates.find(
    (person) => person.id === draft.sourceRegistrationId,
  );

  return (
    <div className="access-management wide-shell">
      <Link
        className="back-link"
        to={
          auth.access?.account.platformAdmin
            ? "/admin"
            : organization
              ? organizationPath(organization)
              : "/meu-perfil"
        }
      >
        <ArrowLeft size={16} />
        Voltar
      </Link>
      <PageHeading
        title="Gestão de acessos"
        action={
          <div className="button-row">
            <button
              type="button"
              className="button outline"
              disabled={busy || state.loading}
              onClick={refresh}
            >
              <RefreshCw size={17} />
              Atualizar
            </button>
            <button
              type="button"
              className="button primary"
              disabled={
                busy ||
                state.loading ||
                !data?.capabilities.grantableRoles.length
              }
              onClick={() => begin()}
            >
              <Plus size={17} />
              Novo vínculo
            </button>
          </div>
        }
      >
        Consulte quem pode acessar cada galho e gerencie somente os vínculos da
        sua competência.
      </PageHeading>
      {error && <Notice>{error}</Notice>}
      {success && <Notice kind="success">{success}</Notice>}
      {state.loading ? (
        <Loading />
      ) : state.error ? (
        <Notice>{state.error}</Notice>
      ) : (
        data && (
          <>
            <section
              className="panel access-filters"
              aria-label="Contexto dos acessos"
            >
              {!routeOrganization && (
                <Field label="Organização">
                  <select
                    value={organizationId}
                    disabled={busy}
                    onChange={(event) => {
                      const id = event.currentTarget.value;
                      const selectedOrganization = data.organizations.find(
                        (org) => org.id === id,
                      );
                      void run(() =>
                        change({
                          organizacao:
                            organizationReference(selectedOrganization ?? id) ||
                            null,
                          evento: null,
                          pessoa: null,
                          q: null,
                        }),
                      );
                    }}
                  >
                    <option value="">Todas as organizações autorizadas</option>
                    {data.organizations.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Evento">
                <select
                  value={currentEvent ? eventReference(currentEvent) : ""}
                  disabled={busy}
                  onChange={(event) =>
                    void run(() =>
                      change({
                        evento: event.target.value || null,
                        pessoa: null,
                        q: null,
                      }),
                    )
                  }
                >
                  <option value="">Todos os eventos autorizados</option>
                  {visibleEvents.map((event) => (
                    <option key={event.id} value={eventReference(event)}>
                      {event.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Pesquisar pessoa">
                <span className="access-search">
                  <Search size={17} aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Nome ou e-mail"
                  />
                </span>
              </Field>
            </section>
            {currentEvent?.canConfigure && (
              <details className="panel access-source-settings">
                <summary>
                  Departamento de origem dos coordenadores de equipe
                </summary>
                <p>
                  Coordenadores de equipes de campistas precisam ser servos de
                  ANJOS deste evento. A identificação é pelo departamento, sem
                  confundir ANJOS GUARDIÕES.
                </p>
                <div className="button-row">
                  <Field label="Departamento ANJOS">
                    <select
                      value={angelsSelection}
                      disabled={busy}
                      onChange={(event) =>
                        setAngelsDraft((previous) => ({
                          ...previous,
                          departmentId: event.target.value,
                        }))
                      }
                    >
                      <option value="">Selecione o departamento</option>
                      {data.departments
                        .filter(
                          (department) =>
                            department.eventId === currentEvent.id,
                        )
                        .map((department) => (
                          <option key={department.id} value={department.id}>
                            {department.name}
                          </option>
                        ))}
                    </select>
                  </Field>
                  <button
                    type="button"
                    className="button outline"
                    disabled={
                      busy ||
                      !angelsSelection ||
                      angelsDraft.revision === null ||
                      angelsSelection === currentEvent.angelsDepartmentId
                    }
                    onClick={() => void saveAngels()}
                  >
                    Salvar departamento
                  </button>
                </div>
              </details>
            )}
            <div className="access-workspace">
              <section
                className="panel access-tree-panel"
                aria-labelledby="access-tree-heading"
              >
                <div className="access-section-heading">
                  <h2 id="access-tree-heading">Hierarquia de acessos</h2>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() =>
                      setOpen(
                        open.size ? new Set() : new Set(accessBranches(tree)),
                      )
                    }
                  >
                    {open.size ? "Recolher todos" : "Expandir todos"}
                  </button>
                </div>
                <div className="access-tree-actions">
                  <button
                    type="button"
                    className="button outline"
                    disabled={busy || registrations.loading}
                    onClick={() => {
                      if (registrations.error) registrations.refresh();
                      else
                        setRegistrationVisibility({
                          scope: registrationScope,
                          visible: !showRegistrations,
                        });
                    }}
                  >
                    <UsersRound size={16} aria-hidden="true" />
                    {registrations.loading
                      ? "Carregando inscritos…"
                      : registrations.error
                        ? "Tentar carregar inscritos novamente"
                        : showRegistrations
                          ? "Ocultar demais inscritos"
                          : "Carregar todos os inscritos"}
                  </button>
                  <span className="sr-only" role="status">
                    {registrations.loading
                      ? "Carregando inscritos…"
                      : registrations.data?.length === 0
                        ? "Nenhum inscrito encontrado."
                        : registrations.data
                          ? `${registrations.data.length} ${registrations.data.length === 1 ? "inscrito carregado" : "inscritos carregados"}.`
                          : ""}
                  </span>
                </div>
                {registrations.error && <Notice>{registrations.error}</Notice>}
                {tree.length ? (
                  nodeView(tree)
                ) : (
                  <Empty title="Nenhum vínculo encontrado">
                    A pesquisa considera somente os dados do seu alcance.
                  </Empty>
                )}
                <p className="access-tree-note">
                  A mesma conta pode aparecer em mais de um galho, com vínculos
                  diferentes.
                </p>
              </section>
              {!compact && (
                <section
                  className="panel access-detail-panel"
                  aria-label="Permissões da pessoa selecionada"
                >
                  {subjectDetail()}
                </section>
              )}
            </div>
          </>
        )
      )}
      {compact && selected && (
        <Modal
          title="Permissões da pessoa"
          onClose={() => void run(() => change({ pessoa: null }))}
        >
          {subjectDetail()}
        </Modal>
      )}
      {editor && data && (
        <Modal
          title={
            editor.grant
              ? "Editar vínculo de coordenação"
              : "Novo vínculo de coordenação"
          }
          dirty={dirty}
          onClose={() => {
            if (!busy) setEditor(null);
          }}
        >
          <form onSubmit={save} className="access-editor">
            <fieldset disabled={busy}>
              <div className="form-grid">
                <Field label="Evento" required>
                  <select
                    value={draft.eventId}
                    disabled={Boolean(editor.grant)}
                    required
                    onChange={(event) =>
                      setDraft((value) => ({
                        ...value,
                        eventId: event.target.value,
                        sourceRegistrationId: "",
                        accountId: "",
                        departmentId: "",
                        camperTeamId: "",
                      }))
                    }
                  >
                    <option value="">Selecione</option>
                    {data.events
                      .filter((event) => event.canManage)
                      .map((event) => (
                        <option key={event.id} value={event.id}>
                          {event.name}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="Cargo" required>
                  <select
                    value={draft.role}
                    required
                    disabled={Boolean(
                      editor.grant && !editor.grant.sourceRegistrationId,
                    )}
                    onChange={(event) =>
                      setDraft((value) => ({
                        ...value,
                        role: event.target.value as CoordinationRole,
                        sourceRegistrationId: editor.grant
                          ? value.sourceRegistrationId
                          : "",
                        accountId: editor.grant ? value.accountId : "",
                        departmentId: "",
                        camperTeamId: "",
                      }))
                    }
                  >
                    {data.capabilities.grantableRoles.map((role) => (
                      <option key={role} value={role}>
                        {coordinationRoleLabels[role]}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {!editor.grant && (
                <>
                  <Field
                    label="Inscrição de servo"
                    required={
                      draft.role !== "GENERAL_COORDINATOR" || !draft.accountId
                    }
                    hint="Sem conta vinculada, o cargo ficará reservado e não concederá acesso."
                  >
                    <select
                      value={draft.sourceRegistrationId}
                      disabled={editorRegistrations.loading}
                      required={
                        draft.role !== "GENERAL_COORDINATOR" || !draft.accountId
                      }
                      onChange={(event) =>
                        setDraft((value) => ({
                          ...value,
                          sourceRegistrationId: event.target.value,
                          accountId: "",
                        }))
                      }
                    >
                      <option value="">
                        {editorRegistrations.loading
                          ? "Carregando inscrições…"
                          : "Selecione uma inscrição"}
                      </option>
                      {eligibleCandidates.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.name} · {person.protocol}
                          {person.accountId ? "" : " · sem conta vinculada"}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {editorRegistrations.error && (
                    <>
                      <Notice>{editorRegistrations.error}</Notice>
                      <button
                        type="button"
                        className="text-button"
                        onClick={editorRegistrations.refresh}
                      >
                        Tentar carregar inscrições novamente
                      </button>
                    </>
                  )}
                  {draft.role === "GENERAL_COORDINATOR" && (
                    <Field label="Ou conta já vinculada à organização">
                      <select
                        value={draft.accountId}
                        onChange={(event) =>
                          setDraft((value) => ({
                            ...value,
                            accountId: event.target.value,
                            sourceRegistrationId: "",
                          }))
                        }
                      >
                        <option value="">Selecione uma conta existente</option>
                        {accountOptions.map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name}
                            {account.email ? ` · ${account.email}` : ""}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                </>
              )}
              {draft.role === "DEPARTMENT_COORDINATOR" && (
                <Field label="Departamento atribuído" required>
                  <select
                    value={draft.departmentId}
                    required
                    onChange={(event) =>
                      setDraft((value) => ({
                        ...value,
                        departmentId: event.target.value,
                        sourceRegistrationId:
                          editor.grant ||
                          candidates.find(
                            (person) =>
                              person.id === value.sourceRegistrationId,
                          )?.departmentId === event.target.value
                            ? value.sourceRegistrationId
                            : "",
                      }))
                    }
                  >
                    <option value="">Selecione</option>
                    {data.departments
                      .filter(
                        (department) => department.eventId === draft.eventId,
                      )
                      .map((department) => (
                        <option key={department.id} value={department.id}>
                          {department.name}
                        </option>
                      ))}
                  </select>
                </Field>
              )}
              {draft.role === "TEAM_COORDINATOR" && (
                <>
                  <Field label="Equipe de campistas" required>
                    <select
                      value={draft.camperTeamId}
                      required
                      onChange={(event) =>
                        setDraft((value) => ({
                          ...value,
                          camperTeamId: event.target.value,
                        }))
                      }
                    >
                      <option value="">Selecione</option>
                      {data.camperTeams
                        .filter((team) => team.eventId === draft.eventId)
                        .map((team) => (
                          <option key={team.id} value={team.id}>
                            {team.name}
                          </option>
                        ))}
                    </select>
                  </Field>
                  <Notice kind="info">
                    A coordenação da equipe é um segundo vínculo da mesma
                    pessoa, que deve estar inscrita como servo no departamento
                    ANJOS deste evento.
                  </Notice>
                </>
              )}
              {chosenParticipant && !chosenParticipant.accountId && (
                <Notice kind="info">
                  Cargo aguardando conta: após a vinculação comprovada, um
                  gestor autorizado precisará ativar o acesso explicitamente.
                </Notice>
              )}
              {error && <Notice>{error}</Notice>}
              <div className="button-row">
                <button
                  className="button primary"
                  disabled={
                    !editor.grant &&
                    !draft.accountId &&
                    editorRegistrations.loading
                  }
                >
                  {busy
                    ? "Salvando…"
                    : editor.grant
                      ? "Salvar vínculo"
                      : chosenParticipant && !chosenParticipant.accountId
                        ? "Reservar cargo"
                        : "Conceder acesso"}
                </button>
                <button
                  type="button"
                  className="button outline"
                  onClick={() => void run(() => setEditor(null))}
                >
                  Cancelar
                </button>
              </div>
            </fieldset>
          </form>
        </Modal>
      )}
      {mutation && (
        <Modal
          title={
            mutation.action === "activate"
              ? "Ativar acesso"
              : mutation.action === "suspend"
                ? "Suspender acesso"
                : "Revogar acesso"
          }
          onClose={() => {
            if (!busy) setMutation(null);
          }}
        >
          <p>
            {mutation.grant.name} ·{" "}
            {coordinationRoleLabels[mutation.grant.role]}
          </p>
          <Notice kind="info">
            {mutation.action === "activate"
              ? "O servidor verificará a conta vinculada, a inscrição de origem e o escopo antes de ativar. Esta ação não cria conta nem envia mensagens."
              : mutation.action === "suspend"
                ? "A concessão deixará de autorizar novas operações. Outros vínculos independentes da pessoa serão preservados."
                : "Esta concessão deixará de autorizar novas operações. O histórico será mantido."}
          </Notice>
          {error && <Notice>{error}</Notice>}
          <div className="button-row">
            <button
              className="button primary"
              disabled={busy}
              onClick={() => void changeGrant()}
            >
              {busy ? "Salvando…" : "Confirmar"}
            </button>
            <button
              className="button outline"
              disabled={busy}
              onClick={() => setMutation(null)}
            >
              Cancelar
            </button>
          </div>
        </Modal>
      )}
      {platformConfirmation && detail.data?.platformAccess && (
        <Modal
          title="Alterar administração da plataforma"
          onClose={() => {
            if (!busy) setPlatformConfirmation(false);
          }}
        >
          <p>
            {detail.data.subject.name} · {detail.data.subject.email}
          </p>
          <Notice kind="info">
            {detail.data.platformAccess.platformAdmin
              ? "A conta perderá o acesso total à plataforma. Outros vínculos explícitos serão preservados; o último administrador não pode ser removido."
              : "A conta receberá acesso total a todas as organizações e informações da plataforma."}
          </Notice>
          {error && <Notice>{error}</Notice>}
          <div className="button-row">
            <button
              className="button primary"
              disabled={busy}
              onClick={() => void changePlatform()}
            >
              {busy ? "Salvando…" : "Confirmar alteração global"}
            </button>
            <button
              className="button outline"
              disabled={busy}
              onClick={() => setPlatformConfirmation(false)}
            >
              Cancelar
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function historyText(values: Record<string, unknown>) {
  return Object.entries(values)
    .map(
      ([key, value]) =>
        `${key}: ${value === null ? "—" : typeof value === "boolean" ? (value ? "sim" : "não") : Array.isArray(value) ? value.join(", ") : typeof value === "object" ? JSON.stringify(value) : String(value)}`,
    )
    .join(" · ");
}
