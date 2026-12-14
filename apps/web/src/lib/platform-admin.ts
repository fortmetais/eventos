import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "./api";

import type { AdminPage } from "../../../api/src/modules/platform-admin/platform-admin.contracts";
export type {
  AdminPage,
  AdminAccount,
  AdminAccountDetail,
  AdminSummary,
  AdminEvent,
  AdminAuditItem as AdminAudit,
  AdminSettings,
  AdminDiagnostics,
  AdminRequest,
  AdminRequests,
  AdminEventTypeTemplate,
  AdminMessageTemplate,
} from "../../../api/src/modules/platform-admin/platform-admin.contracts";
export interface AdminOrganizationRef {
  id: string;
  name: string;
  slug?: string | null;
  role?: string;
}
export interface AdminTemplate {
  id: string;
  name: string;
  description?: string | null;
  kind?: "CAMPER" | "VOLUNTEER";
  body?: string;
  active: boolean;
  revision: number;
}
export const adminEventStatus: Record<string, string> = {
  DRAFT: "Rascunho",
  PUBLISHED: "Publicado",
  CANCELLED: "Cancelado",
  COMPLETED: "Concluído",
};
export const adminRegistrationStatus: Record<string, string> = {
  RECEIVED: "Recebida",
  REVIEW: "Em análise",
  APPROVED: "Aceita",
  CONFIRMED: "Confirmada",
  WAITLIST: "Em espera",
  REJECTED: "Recusada",
  CANCELLED: "Cancelada",
};
export const adminDate = (value?: string | null) =>
  value
    ? new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: "America/Sao_Paulo",
      }).format(new Date(value))
    : "Não informado";
const auditActionLabels: Record<string, string> = {
  ACCOUNT_BLOCKED: "Conta bloqueada",
  ACCOUNT_UNBLOCK_REQUESTED: "Desbloqueio da conta solicitado",
  ACCOUNT_UNBLOCKED: "Conta desbloqueada",
  ACCOUNT_SESSIONS_REVOKED: "Sessões encerradas",
  ACCOUNT_AUTH_SYNC_RETRIED: "Sincronização do acesso repetida",
  ACCOUNT_AUTH_SYNC_PENDING: "Sincronização do acesso pendente",
  ACCOUNT_AUTH_SYNCED: "Acesso sincronizado",
  PLATFORM_SETTINGS_UPDATED: "Configurações da plataforma atualizadas",
  PLATFORM_EVENT_TYPE_CREATED: "Tipo de evento criado",
  PLATFORM_EVENT_TYPE_UPDATED: "Tipo de evento atualizado",
  PLATFORM_EVENT_TYPE_COPIED: "Tipo de evento copiado para a organização",
  PLATFORM_MESSAGE_CREATED: "Modelo de mensagem criado",
  PLATFORM_MESSAGE_UPDATED: "Modelo de mensagem atualizado",
  GRANT_CREATED: "Cargo atribuído",
  GRANT_UPDATED: "Cargo atualizado",
  GRANT_ACTIVATED: "Cargo ativado",
  GRANT_SUSPENDED: "Cargo suspenso",
  GRANT_REVOKED: "Cargo revogado",
  PLATFORM_ACCESS_UPDATED: "Acesso administrativo atualizado",
  ORGANIZATION_ACCESS_UPDATED: "Acesso à organização atualizado",
  MEMBERSHIP_UPDATED: "Vínculo com a organização atualizado",
  ANGELS_DEPARTMENT_CONFIGURED: "Departamento ANJOS configurado",
  ORGANIZATION_UPDATED: "Organização atualizada",
  ORGANIZATION_SLUG_CHANGED: "Endereço da organização atualizado",
  FUNCTION_CREATED: "Função criada",
  FUNCTION_UPDATED: "Função atualizada",
  FUNCTION_DEACTIVATED: "Função desativada",
  INVITATION_ACCEPTED: "Convite aceito",
  INVITATION_LINK_ACCESSED: "Link do convite acessado",
  INVITATION_LINK_REGENERATED: "Link do convite renovado",
  EVENT_CREATED: "Evento criado",
  EVENT_UPDATED: "Evento atualizado",
  REGISTRATION_DATA_CORRECTED: "Dados da ficha corrigidos",
  REGISTRATION_LINKED_BY_REVIEW: "Inscrição vinculada após conferência",
  REGISTRATION_CONFIRMED_WITH_PENDING_INFORMATION:
    "Inscrição confirmada com informações pendentes",
  REGISTRATION_INVITATION_CREATED: "Inscrição avulsa criada",
  REGISTRATION_INVITATION_COMPLETED: "Inscrição avulsa preenchida",
  DEPARTMENT_CREATED: "Departamento criado",
  DEPARTMENT_RENAMED: "Nome do departamento atualizado",
  DEPARTMENT_DELETED: "Departamento excluído",
  DEPARTMENT_CAPACITY_UPDATED: "Vagas do departamento atualizadas",
  CAMPER_TEAM_CREATED: "Equipe criada",
  CAMPER_TEAM_DELETED: "Equipe excluída",
  CAMPER_TEAM_CAPACITY_UPDATED: "Vagas da equipe atualizadas",
  DECISION_LINK_RENEWED: "Link de participação renovado",
  DECISION_WHATSAPP_SENT_DECLARED: "Envio pelo WhatsApp registrado",
  PARTICIPANT_IMPORT_PREVIEW: "Importação conferida",
  PARTICIPANT_IMPORT_REVIEW: "Importação revisada",
  PARTICIPANT_IMPORT_CONFIRM: "Importação incorporada",
  HEALTH_VIEWED: "Área de saúde consultada",
  TEMPORARY_ACCESS: "Acesso temporário registrado",
};
const auditFieldLabels: Record<string, string> = {
  reason: "Motivo",
  blockedAt: "Data do bloqueio",
  blockedReason: "Motivo do bloqueio",
  sessionsValidAfter: "Encerramento das sessões",
  authSyncPending: "Sincronização do acesso",
  revision: "Versão",
  name: "Nome",
  description: "Descrição",
  supportEmail: "E-mail de atendimento",
  supportPhone: "Telefone de atendimento",
  active: "Situação",
  status: "Situação",
  role: "Cargo",
  kind: "Público",
  body: "Texto da mensagem",
  createdAt: "Data de criação",
  updatedAt: "Data de atualização",
  organizationId: "Organização",
  eventId: "Evento",
  departmentId: "Departamento",
  teamId: "Departamento ou equipe",
  camperTeamId: "Equipe",
  accountId: "Conta",
  sourceRegistrationId: "Inscrição de origem",
  capacity: "Vagas",
  startsAt: "Início",
  endsAt: "Término",
  scope: "Alcance",
  email: "E-mail",
  phone: "Telefone",
  city: "Cidade",
  state: "Estado",
  slug: "Endereço personalizado",
  profile: "Cadastro",
  details: "Dados da alteração",
};
export const adminAuditActionLabel = (action: string) =>
  auditActionLabels[action] ?? "Alteração registrada";
export function adminAuditFieldLabels(fields: string[]) {
  return [
    ...new Set(
      fields.map(
        (field) =>
          auditFieldLabels[field] ??
          (/\s|[áéíóúãõâêôç]/i.test(field) ? field : "Outros campos"),
      ),
    ),
  ];
}
export function useAdminFilters() {
  const [params, setParams] = useSearchParams();
  const setFilter = (key: string, value: string) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  return { params, setFilter };
}
export function adminQuery(params: URLSearchParams, allowed: string[]) {
  const result = new URLSearchParams();
  for (const key of allowed) {
    const value = params.get(key);
    if (value) result.set(key, value);
  }
  return result.toString();
}
export function useVisibleAdminRefresh(refresh: () => void) {
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== "hidden") refresh();
    };
    const timer = window.setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [refresh]);
}
export function useAdminPages<T extends { id: string }>(path: string) {
  const [epoch, setEpoch] = useState(0);
  const key = `${path}:${epoch}`;
  const currentKey = useRef(key);
  currentKey.current = key;
  const request = useRef<AbortController | null>(null);
  const [state, setState] = useState<{
    key: string;
    items: T[];
    total: number;
    page: number;
    loading: boolean;
    error: string;
    exhausted: boolean;
  }>({
    key,
    items: [],
    total: 0,
    page: 0,
    loading: true,
    error: "",
    exhausted: false,
  });
  const load = useCallback(
    async (page: number) => {
      if (request.current) return;
      const controller = new AbortController();
      request.current = controller;
      setState((previous) => ({
        ...(previous.key === key
          ? previous
          : { key, items: [], total: 0, page: 0, exhausted: false }),
        loading: true,
        error: "",
      }));
      try {
        const result = await api<AdminPage<T>>(
          `${path}${path.includes("?") ? "&" : "?"}page=${page}&pageSize=50`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted || currentKey.current !== key) return;
        if (
          !result ||
          !Array.isArray(result.items) ||
          !Number.isFinite(result.total)
        )
          throw new Error("A consulta não retornou uma lista válida.");
        setState((previous) => {
          const seen = new Map(
            (page === 1 || previous.key !== key ? [] : previous.items).map(
              (item) => [item.id, item],
            ),
          );
          for (const item of result.items) seen.set(item.id, item);
          return {
            key,
            items: [...seen.values()],
            total: result.total,
            page,
            loading: false,
            error: "",
            exhausted: result.items.length === 0 || page * 50 >= result.total,
          };
        });
      } catch (error) {
        if (!controller.signal.aborted && currentKey.current === key)
          setState((previous) => ({
            ...previous,
            key,
            loading: false,
            error:
              error instanceof Error
                ? error.message
                : "Não foi possível carregar a lista.",
          }));
      } finally {
        if (request.current === controller) request.current = null;
      }
    },
    [key, path],
  );
  useEffect(() => {
    request.current?.abort();
    request.current = null;
    void load(1);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [load]);
  const refresh = useCallback(() => setEpoch((value) => value + 1), []);
  const value =
    state.key === key
      ? state
      : {
          key,
          items: [],
          total: 0,
          page: 0,
          loading: true,
          error: "",
          exhausted: false,
        };
  const loadMore = useCallback(() => {
    if (!value.loading) void load(value.page + 1);
  }, [load, value.loading, value.page]);
  const sentinel = useRef<HTMLDivElement>(null);
  const hasMore = !value.exhausted && value.items.length < value.total;
  useEffect(() => {
    if (
      !hasMore ||
      value.loading ||
      value.error ||
      !sentinel.current ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { rootMargin: "200px" },
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [hasMore, value.loading, value.error, loadMore]);
  return { ...value, hasMore, loadMore, refresh, sentinel };
}
