import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Plus, RefreshCw, Search, UsersRound } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useRemote } from "../lib/hooks";
import {
  grantStatusLabels,
  type CoordinationCandidate,
  type CoordinationOptionsResponse,
  type ManagedGrant,
} from "../lib/access-management";
import { Modal } from "./Modal";
import { Field, Loading, Notice } from "./ui";
import "./EventCoordination.css";

type EditorRole = "GENERAL_COORDINATOR" | "TEAM_COORDINATOR";
type EventScope = { organizationId: string; eventId: string };
type TeamSelection = { id: string; name: string; scope: string };

function optionsPath(
  scope: EventScope,
  role: EditorRole,
  {
    teamId,
    q,
    page = 1,
    pageSize = 20,
  }: {
    teamId?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  } = {},
) {
  const params = new URLSearchParams({
    role,
    page: String(page),
    pageSize: String(pageSize),
  });
  if (teamId) params.set("camperTeamId", teamId);
  if (q) params.set("q", q);
  return `/organizations/${scope.organizationId}/events/${scope.eventId}/coordination-options?${params}`;
}

function candidateGrant(
  candidate: CoordinationCandidate,
  grants: ManagedGrant[],
) {
  const priority = (grant: ManagedGrant) =>
    grant.status === "ACTIVE" && grant.effective
      ? 0
      : grant.status === "PENDING_ACCOUNT"
        ? 1
        : grant.status === "ACTIVE"
          ? 2
          : grant.status === "SUSPENDED"
            ? 3
            : 4;
  return [...grants]
    .sort((a, b) => priority(a) - priority(b))
    .find((grant) => matchesGrant(candidate, grant));
}

function matchesGrant(candidate: CoordinationCandidate, grant: ManagedGrant) {
  return (
    (candidate.kind === "REGISTRATION" &&
      grant.sourceRegistrationId === candidate.id) ||
    Boolean(candidate.accountId && grant.accountId === candidate.accountId) ||
    (candidate.kind === "ACCOUNT" && grant.accountId === candidate.id)
  );
}

function grantLabel(grant: ManagedGrant) {
  if (grant.status === "ACTIVE" && !grant.effective)
    return "Acesso indisponível";
  return grantStatusLabels[grant.status];
}

/** The editor is mounted only while open. Participant searches are lazy and
 * grant mutations always reuse the server's scoped authorization and revisions. */
function CoordinationEditor({
  organizationId,
  eventId,
  role,
  team,
  onClose,
  onChanged,
}: EventScope & {
  role: EditorRole;
  team?: { id: string; name: string };
  onClose: () => void;
  onChanged?: () => void;
}) {
  const general = role === "GENERAL_COORDINATOR";
  const scope = `${organizationId}:${eventId}:${role}:${team?.id ?? ""}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const mounted = useRef(true);
  const editorRoot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState({ q: "", page: 1 });
  useEffect(() => {
    if (query.trim() === search.q) return;
    const timer = window.setTimeout(
      () => setSearch({ q: query.trim(), page: 1 }),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [query, search.q]);
  const remote = useRemote<CoordinationOptionsResponse>(
    optionsPath({ organizationId, eventId }, role, {
      teamId: team?.id,
      ...search,
    }),
  );
  const [lastOptions, setLastOptions] =
    useState<CoordinationOptionsResponse | null>(null);
  useEffect(() => {
    if (remote.data) setLastOptions(remote.data);
  }, [remote.data]);
  const options = remote.data ?? lastOptions;
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [showRevoked, setShowRevoked] = useState(false);
  const [departmentDraft, setDepartmentDraft] = useState<{
    id: string;
    baseId: string | null;
    revision: number;
  } | null>(null);
  const base = `/organizations/${organizationId}/events/${eventId}`;
  const canManage = Boolean(
    options?.ready && options.canManage && !remote.error,
  );
  const canConfigure = Boolean(
    options?.ready && options.canConfigureAngelsDepartment && !remote.error,
  );
  const grants = (options?.grants ?? []).filter(
    (grant) => grant.role === role && (!team || grant.camperTeamId === team.id),
  );
  const visibleGrants = grants.filter(
    (grant) => showRevoked || grant.status !== "REVOKED",
  );

  async function mutate(
    path: string,
    method: string,
    body: unknown,
    message: string,
  ) {
    if (inFlight.current) return;
    const operationScope = scope;
    inFlight.current = true;
    // Adding/removing changes the triggering button. Keep keyboard focus on
    // a stable heading inside the dialog before that control disappears.
    editorRoot.current
      ?.closest("dialog")
      ?.querySelector("h2")
      ?.focus({ preventScroll: true });
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api(path, { method, body });
      // The owning provider must refresh even if this dialog was closed while
      // the server was saving. Its callback belongs to the original event scope.
      onChanged?.();
      if (!mounted.current || currentScope.current !== operationScope) return;
      setSuccess(message);
      if (path.endsWith("/access-settings")) setDepartmentDraft(null);
      remote.refreshInBackground();
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 409) onChanged?.();
      if (!mounted.current || currentScope.current !== operationScope) return;
      setError((reason as Error).message);
      if (reason instanceof ApiError && reason.status === 409) {
        if (path.endsWith("/access-settings")) setDepartmentDraft(null);
        remote.refreshInBackground();
      }
    } finally {
      inFlight.current = false;
      if (mounted.current && currentScope.current === operationScope)
        setBusy(false);
    }
  }
  function add(candidate: CoordinationCandidate) {
    if (!canManage || candidateGrant(candidate, grants)) return;
    void mutate(
      `${base}/access-grants`,
      "POST",
      {
        role,
        ...(candidate.kind === "REGISTRATION"
          ? { sourceRegistrationId: candidate.id }
          : { accountId: candidate.id }),
        ...(team ? { camperTeamId: team.id } : {}),
        status: candidate.accountLinked ? "ACTIVE" : "PENDING_ACCOUNT",
      },
      candidate.accountLinked
        ? "Coordenação atribuída. Histórico registrado."
        : "Cargo reservado. O acesso depende de conta vinculada e ativação explícita.",
    );
  }
  function changeGrant(grant: ManagedGrant, activate: boolean) {
    if (!canManage || !grant.canEdit) return;
    void mutate(
      `${base}/access-grants/${grant.id}${activate ? "/activate" : ""}`,
      activate ? "POST" : "DELETE",
      { revision: grant.revision },
      activate
        ? "Acesso ativado após conferência dos vínculos."
        : "Coordenação removida. Histórico preservado.",
    );
  }
  function saveDepartment() {
    if (general || !canConfigure || !departmentDraft?.id) return;
    void mutate(
      `${base}/access-settings`,
      "PUT",
      {
        angelsDepartmentId: departmentDraft.id,
        revision: departmentDraft.revision,
      },
      "Departamento de origem da coordenação salvo.",
    );
  }
  const candidatePage = remote.data?.candidatesPage;
  const awaitsAccount = (grant: ManagedGrant) =>
    !grant.accountId &&
    Boolean(
      candidatePage?.items.some(
        (candidate) =>
          matchesGrant(candidate, grant) && !candidate.accountLinked,
      ),
    );
  return (
    <Modal
      title={
        general
          ? "Coordenação geral do evento"
          : `Coordenadores — ${team?.name}`
      }
      onClose={onClose}
      dirty={Boolean(
        departmentDraft && departmentDraft.id !== departmentDraft.baseId,
      )}
    >
      <div
        ref={editorRoot}
        className="event-coordination-editor"
        aria-busy={busy || undefined}
      >
        <p className="event-coordination-description">
          {general
            ? "Os coordenadores gerais administram somente este evento. Você pode atribuir mais de uma pessoa."
            : "Selecione servos do departamento de origem (ANJOS) deste evento. A coordenação permite consultar apenas esta equipe."}
        </p>
        {error && <Notice>{error}</Notice>}
        {success && <Notice kind="success">{success}</Notice>}
        {remote.error && <Notice>{remote.error}</Notice>}
        {!options && remote.loading && <Loading />}
        {options && !options.ready && (
          <Notice kind="info">
            A Gestão de acessos ainda não está disponível.
          </Notice>
        )}
        {options?.ready && (
          <>
            {!general && (
              <div className="event-coordination-source">
                {!options.angelsDepartmentId && (
                  <Notice kind="info">
                    Defina explicitamente qual departamento representa ANJOS
                    para selecionar os coordenadores das equipes.
                  </Notice>
                )}
                {canConfigure ? (
                  <details open={!options.angelsDepartmentId}>
                    <summary>
                      Departamento de origem dos coordenadores (ANJOS)
                    </summary>
                    <div className="event-coordination-settings">
                      <Field label="Departamento que representa ANJOS">
                        <select
                          value={
                            departmentDraft?.id ??
                            options.angelsDepartmentId ??
                            ""
                          }
                          disabled={busy}
                          onChange={(event) =>
                            setDepartmentDraft((previous) => ({
                              id: event.target.value,
                              baseId:
                                previous?.baseId ?? options.angelsDepartmentId,
                              revision:
                                previous?.revision ??
                                options.accessSettingsRevision,
                            }))
                          }
                        >
                          <option value="">Selecione o departamento</option>
                          {options.departments.map((department) => (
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
                          !departmentDraft?.id ||
                          departmentDraft.id === departmentDraft.baseId
                        }
                        onClick={saveDepartment}
                      >
                        Salvar ANJOS
                      </button>
                      {departmentDraft?.baseId &&
                        departmentDraft.id !== departmentDraft.baseId && (
                          <p className="event-coordination-settings-warning">
                            Alterar ANJOS suspende os vínculos de coordenação
                            incompatíveis com o novo departamento de origem.
                          </p>
                        )}
                    </div>
                  </details>
                ) : !options.angelsDepartmentId ? (
                  <p className="muted">
                    Solicite essa configuração a um organizador.
                  </p>
                ) : (
                  <p className="muted">
                    Origem:{" "}
                    {options.departments.find(
                      (department) =>
                        department.id === options.angelsDepartmentId,
                    )?.name ?? "Departamento configurado"}
                    .
                  </p>
                )}
              </div>
            )}
            {!canManage && (
              <Notice kind="info">
                Você pode consultar os vínculos. A alteração desta coordenação
                depende de um organizador.
              </Notice>
            )}
            <section aria-label="Coordenações atribuídas">
              <div className="event-coordination-section-heading">
                <h3>Coordenadores</h3>
                <button
                  type="button"
                  className="button outline event-coordination-refresh"
                  aria-label="Atualizar coordenações"
                  disabled={busy || remote.loading}
                  onClick={() => remote.refreshInBackground()}
                >
                  <RefreshCw size={17} aria-hidden="true" />
                </button>
              </div>
              {visibleGrants.length ? (
                <ul className="event-coordination-people">
                  {visibleGrants.map((grant) => (
                    <li key={grant.id}>
                      <div className="event-coordination-person">
                        <strong>{grant.name}</strong>
                        <span
                          className={`event-coordination-status status-${grant.status.toLowerCase()}`}
                        >
                          {grantLabel(grant)}
                        </span>
                        {grant.status === "PENDING_ACCOUNT" && (
                          <small>
                            Cargo reservado. Vincular uma conta não ativa o
                            acesso automaticamente.
                          </small>
                        )}
                        {grant.ineligibilityReason && (
                          <small>{grant.ineligibilityReason}</small>
                        )}
                      </div>
                      {canManage && grant.canEdit && (
                        <div className="event-coordination-person-actions">
                          {(grant.status !== "ACTIVE" || !grant.effective) && (
                            <button
                              type="button"
                              className="button outline"
                              disabled={busy || awaitsAccount(grant)}
                              title={
                                awaitsAccount(grant)
                                  ? "Vincule uma conta antes de ativar o acesso."
                                  : undefined
                              }
                              aria-label={`Ativar acesso de ${grant.name}`}
                              onClick={() => changeGrant(grant, true)}
                            >
                              Ativar acesso
                            </button>
                          )}
                          {grant.status !== "REVOKED" && (
                            <button
                              type="button"
                              className="text-button danger"
                              disabled={busy}
                              aria-label={`Remover coordenação de ${grant.name}`}
                              onClick={() => changeGrant(grant, false)}
                            >
                              Remover
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Nenhum coordenador atribuído.</p>
              )}
              {grants.some((grant) => grant.status === "REVOKED") && (
                <button
                  type="button"
                  className="text-button"
                  aria-expanded={showRevoked}
                  onClick={() => setShowRevoked((shown) => !shown)}
                >
                  {showRevoked
                    ? "Ocultar vínculos revogados"
                    : "Ver vínculos revogados"}
                </button>
              )}
            </section>
            {canManage && (general || options.angelsDepartmentId) && (
              <section aria-label="Adicionar coordenador">
                <h3>
                  {general
                    ? "Adicionar à coordenação geral"
                    : "Adicionar coordenador da equipe"}
                </h3>
                <Field
                  label={
                    general ? "Pesquisar pessoa" : "Pesquisar servo de ANJOS"
                  }
                >
                  <div className="event-coordination-search">
                    <Search size={17} aria-hidden="true" />
                    <input
                      type="search"
                      maxLength={120}
                      value={query}
                      disabled={busy}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Nome ou número da inscrição"
                    />
                  </div>
                </Field>
                {remote.loading ? (
                  <Loading />
                ) : (
                  candidatePage && (
                    <>
                      {candidatePage.items.length ? (
                        <ul className="event-coordination-people event-coordination-candidates">
                          {candidatePage.items.map((candidate) => {
                            const existing = candidateGrant(candidate, grants);
                            return (
                              <li key={`${candidate.kind}:${candidate.id}`}>
                                <div className="event-coordination-person">
                                  <strong>{candidate.name}</strong>
                                  <small>
                                    {candidate.protocol ??
                                      "Membro da organização"}
                                    {!candidate.accountLinked
                                      ? " · sem conta vinculada"
                                      : ""}
                                  </small>
                                </div>
                                {existing ? (
                                  <div className="event-coordination-person-actions">
                                    <span className="event-coordination-candidate-status">
                                      {grantLabel(existing)}
                                    </span>
                                    {existing.canEdit &&
                                      (existing.status !== "ACTIVE" ||
                                        !existing.effective) && (
                                        <button
                                          type="button"
                                          className="button outline"
                                          disabled={
                                            busy || !candidate.accountLinked
                                          }
                                          title={
                                            !candidate.accountLinked
                                              ? "Vincule uma conta antes de ativar o acesso."
                                              : undefined
                                          }
                                          aria-label={`Ativar acesso de ${candidate.name} pela seleção`}
                                          onClick={() =>
                                            changeGrant(existing, true)
                                          }
                                        >
                                          Ativar acesso
                                        </button>
                                      )}
                                    {!candidate.accountLinked && (
                                      <small className="muted">
                                        Conta pendente
                                      </small>
                                    )}
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    className="button outline"
                                    disabled={busy}
                                    aria-label={`Adicionar ${candidate.name} à coordenação`}
                                    onClick={() => add(candidate)}
                                  >
                                    <Plus size={16} aria-hidden="true" />
                                    Adicionar
                                  </button>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <p className="muted">
                          Nenhuma pessoa encontrada para esta coordenação.
                        </p>
                      )}
                      <div className="event-coordination-pagination">
                        <button
                          type="button"
                          className="button outline"
                          disabled={busy || candidatePage.page <= 1}
                          onClick={() =>
                            setSearch((previous) => ({
                              ...previous,
                              page: previous.page - 1,
                            }))
                          }
                        >
                          Anterior
                        </button>
                        <span>
                          Página {candidatePage.page} de{" "}
                          {Math.max(
                            1,
                            Math.ceil(
                              candidatePage.total / candidatePage.pageSize,
                            ),
                          )}
                        </span>
                        <button
                          type="button"
                          className="button outline"
                          disabled={
                            busy ||
                            candidatePage.page * candidatePage.pageSize >=
                              candidatePage.total
                          }
                          onClick={() =>
                            setSearch((previous) => ({
                              ...previous,
                              page: previous.page + 1,
                            }))
                          }
                        >
                          Próxima
                        </button>
                      </div>
                    </>
                  )
                )}
              </section>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

export function EventGeneralCoordination(props: EventScope) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="button outline event-general-coordination"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <UsersRound size={17} aria-hidden="true" />
        Coordenação geral
      </button>
      {open && (
        <CoordinationEditor
          key={`${props.organizationId}:${props.eventId}`}
          {...props}
          role="GENERAL_COORDINATOR"
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

type TeamContext = {
  data: CoordinationOptionsResponse | null;
  loading: boolean;
  open: (team: { id: string; name: string }) => void;
};
const TeamCoordinationContext = createContext<TeamContext | null>(null);

export function CamperTeamCoordination({
  organizationId,
  eventId,
  campaignId,
  enabled = true,
  children,
}: EventScope & {
  campaignId: string;
  enabled?: boolean;
  children: ReactNode;
}) {
  const scope = `${organizationId}:${eventId}:${campaignId}`;
  const state = useRemote<CoordinationOptionsResponse>(
    enabled
      ? optionsPath({ organizationId, eventId }, "TEAM_COORDINATOR", {
          pageSize: 1,
        })
      : null,
  );
  const [editing, setEditing] = useState<TeamSelection | null>(null);
  if (!enabled) return <>{children}</>;
  return (
    <TeamCoordinationContext.Provider
      value={{
        data: state.data,
        loading: state.loading,
        open: (team) => setEditing({ ...team, scope }),
      }}
    >
      {state.error && (
        <Notice>
          {state.error}
          <button type="button" className="text-button" onClick={state.refresh}>
            Tentar carregar coordenações novamente
          </button>
        </Notice>
      )}
      {children}
      {editing?.scope === scope && (
        <CoordinationEditor
          key={`${scope}:${editing.id}`}
          organizationId={organizationId}
          eventId={eventId}
          role="TEAM_COORDINATOR"
          team={editing}
          onClose={() => setEditing(null)}
          onChanged={state.refreshInBackground}
        />
      )}
    </TeamCoordinationContext.Provider>
  );
}

export function TeamCoordinators({
  teamId,
  teamName,
}: {
  teamId: string;
  teamName: string;
}) {
  const context = useContext(TeamCoordinationContext);
  if (!context) return null;
  const grants =
    context.data?.grants.filter(
      (grant) =>
        grant.camperTeamId === teamId &&
        grant.role === "TEAM_COORDINATOR" &&
        grant.status !== "REVOKED",
    ) ?? [];
  return (
    <div
      className="event-team-coordinators"
      role="group"
      aria-label={`Coordenadores de ${teamName}`}
    >
      <span className="event-team-coordinators-label">Coordenadores</span>
      {context.loading && !context.data ? (
        <small role="status">Carregando coordenação…</small>
      ) : context.data?.ready ? (
        grants.length ? (
          <ul>
            {grants.map((grant) => (
              <li key={grant.id}>
                <span>{grant.name}</span>
                <small>{grantLabel(grant)}</small>
              </li>
            ))}
          </ul>
        ) : (
          <small className="muted">Nenhum coordenador atribuído</small>
        )
      ) : (
        <small className="muted">Coordenação indisponível</small>
      )}
      {context.data?.ready && context.data.canManage && (
        <button
          type="button"
          className="button outline"
          aria-label={`Gerenciar coordenadores da equipe ${teamName}`}
          aria-haspopup="dialog"
          onClick={() => context.open({ id: teamId, name: teamName })}
        >
          <UsersRound size={16} aria-hidden="true" />
          Coordenadores
        </button>
      )}
    </div>
  );
}
