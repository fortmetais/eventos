import { useEffect, useState, type FormEvent } from "react";
import { Plus, Save } from "lucide-react";
import { api } from "../lib/api";
import { useRemote } from "../lib/hooks";
import { useUnsavedChanges } from "../lib/unsaved-changes";
import {
  adminDate,
  useAdminPages,
  type AdminSettings as Settings,
  type AdminTemplate,
  type AdminDiagnostics,
} from "../lib/platform-admin";
import { Field, Loading, Notice, PageHeading } from "../components/ui";
import {
  AdminBadge,
  AdminListState,
  AdminRefresh,
} from "../components/AdminUi";
import { Modal } from "../components/Modal";

export function AdminSettingsPage() {
  const [tab, setTab] = useState("identity");
  const { run } = useUnsavedChanges(false);
  return (
    <>
      <PageHeading title="Configurações gerais">
        Padrões compartilhados da plataforma. Modelos são opcionais e não
        alteram configurações já existentes.
      </PageHeading>
      <div
        className="button-row platform-admin-tabs"
        role="group"
        aria-label="Configurações gerais"
      >
        {[
          ["identity", "Plataforma"],
          ["eventTypes", "Tipos de eventos"],
          ["messages", "Modelos de mensagens"],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`button ${tab === key ? "subtle" : "outline"}`}
            aria-pressed={tab === key}
            onClick={() => void run(() => setTab(key))}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "identity" ? (
        <IdentitySettings />
      ) : (
        <TemplateDirectory key={tab} messages={tab === "messages"} />
      )}
    </>
  );
}
function IdentitySettings() {
  const remote = useRemote<Settings>("/admin/settings");
  const [draft, setDraft] = useState({
    name: "",
    supportEmail: "",
    supportPhone: "",
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const [initialized, setInitialized] = useState(false);
  useEffect(() => {
    if (remote.data) {
      setDraft({
        name: remote.data.name,
        supportEmail: remote.data.supportEmail,
        supportPhone: remote.data.supportPhone ?? "",
      });
      setInitialized(true);
    }
  }, [remote.data]);
  const dirty = Boolean(
    initialized &&
    remote.data &&
    (draft.name !== remote.data.name ||
      draft.supportEmail !== remote.data.supportEmail ||
      draft.supportPhone !== (remote.data.supportPhone ?? "")),
  );
  useUnsavedChanges(dirty, { busy });
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!remote.data || busy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const result = await api<Settings>("/admin/settings", {
        method: "PATCH",
        body: {
          ...draft,
          supportPhone: draft.supportPhone.trim() || null,
          revision: remote.data.revision,
        },
      });
      setDraft({
        name: result.name,
        supportEmail: result.supportEmail,
        supportPhone: result.supportPhone ?? "",
      });
      remote.setData(result);
      window.dispatchEvent(new Event("platform-info-updated"));
      setSaved(true);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Não foi possível salvar.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (remote.error) return <Notice>{remote.error}</Notice>;
  if (!initialized || (remote.loading && !remote.data)) return <Loading />;
  return (
    <form
      className="panel platform-admin-form"
      onSubmit={(event) => void save(event)}
    >
      <h2>Identidade e atendimento</h2>
      <p className="muted">
        Estas configurações não alteram o cartaz nem a página inicial pública.
      </p>
      {saved && <Notice kind="success">Configurações salvas.</Notice>}
      {error && <Notice>{error}</Notice>}
      <fieldset disabled={busy}>
        <Field label="Nome exibido da plataforma" required>
          <input
            required
            maxLength={120}
            value={draft.name}
            onChange={(event) => {
              setSaved(false);
              setDraft({ ...draft, name: event.target.value });
            }}
          />
        </Field>
        <Field label="E-mail de atendimento (opcional)">
          <input
            type="email"
            maxLength={254}
            value={draft.supportEmail}
            onChange={(event) => {
              setSaved(false);
              setDraft({ ...draft, supportEmail: event.target.value });
            }}
          />
        </Field>
        <Field label="Telefone de atendimento (opcional)">
          <input
            type="tel"
            maxLength={30}
            value={draft.supportPhone}
            onChange={(event) => {
              setSaved(false);
              setDraft({ ...draft, supportPhone: event.target.value });
            }}
          />
        </Field>
      </fieldset>
      <div className="button-row">
        <button className="button primary" disabled={busy || !dirty}>
          <Save size={16} aria-hidden="true" />
          {busy ? "Salvando…" : "Salvar configurações"}
        </button>
        {remote.data?.updatedAt && (
          <small className="muted">
            Atualizado em {adminDate(remote.data.updatedAt)}
          </small>
        )}
      </div>
    </form>
  );
}
function TemplateDirectory({ messages }: { messages: boolean }) {
  const path = messages
    ? "/admin/message-templates"
    : "/admin/event-type-templates";
  const state = useAdminPages<AdminTemplate>(path);
  const [editing, setEditing] = useState<AdminTemplate | "new" | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function toggle(item: AdminTemplate) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`${path}/${item.id}`, {
        method: "PATCH",
        body: { active: !item.active, revision: item.revision },
      });
      state.refresh();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Não foi possível atualizar o modelo.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="panel platform-admin-list-panel">
        <div className="platform-admin-list-heading">
          <div>
            <h2>{messages ? "Modelos de mensagens" : "Tipos de eventos"}</h2>
            <p className="muted">
              Disponibilizados para escolha da paróquia. Nenhuma aplicação ou
              mensagem é automática.
            </p>
          </div>
          <button
            type="button"
            className="button primary"
            onClick={() => setEditing("new")}
          >
            <Plus size={16} aria-hidden="true" />
            {messages ? "Novo modelo" : "Novo tipo de evento"}
          </button>
        </div>
        {error && <Notice>{error}</Notice>}
        <AdminListState
          {...state}
          count={state.items.length}
          onMore={state.loadMore}
        >
          {state.items.map((item) => (
            <article className="platform-admin-row" key={item.id}>
              <div className="platform-admin-row-main">
                <h3>{item.name}</h3>
                {item.kind && (
                  <small>
                    {item.kind === "VOLUNTEER" ? "Servos" : "Campistas"}
                  </small>
                )}
                <p className="platform-admin-template-excerpt">
                  {messages ? item.body : item.description || "Sem descrição"}
                </p>
                <div className="button-row">
                  <button
                    className="button text"
                    type="button"
                    disabled={busy}
                    onClick={() => setEditing(item)}
                  >
                    Editar
                  </button>
                  <button
                    className="button text"
                    type="button"
                    disabled={busy}
                    onClick={() => void toggle(item)}
                  >
                    {item.active ? "Arquivar" : "Reativar"}
                  </button>
                </div>
              </div>
              <AdminBadge tone={item.active ? "success" : "neutral"}>
                {item.active ? "Disponível" : "Arquivado"}
              </AdminBadge>
            </article>
          ))}
        </AdminListState>
      </section>
      {editing && (
        <TemplateEditor
          messages={messages}
          template={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            state.refresh();
          }}
        />
      )}
    </>
  );
}
function TemplateEditor({
  messages,
  template,
  onClose,
  onSaved,
}: {
  messages: boolean;
  template: AdminTemplate | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const baseline = {
    name: template?.name ?? "",
    description: template?.description ?? "",
    kind: template?.kind ?? "VOLUNTEER",
    body:
      template?.body ??
      "Olá, {{primeiro_nome}}! Informe se poderá participar pelo link: {{link}}",
  };
  const [draft, setDraft] = useState(baseline),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [closeRequested, setCloseRequested] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  useUnsavedChanges(dirty, { busy });
  const examples: Record<string, string> = {
    nome: "Maria de Oliveira",
    primeiro_nome: "Maria",
    evento: "Acampamento de demonstração",
    link: "[link pessoal do participante]",
    validade: "[prazo do convite]",
    departamento: "[equipe ou departamento]",
  };
  const preview = draft.body.replace(
    /\{\{\s*([\w]+)\s*\}\}/g,
    (original, key: string) => examples[key] ?? original,
  );
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const path = messages
        ? "/admin/message-templates"
        : "/admin/event-type-templates";
      await api(`${path}${template ? `/${template.id}` : ""}`, {
        method: template ? "PATCH" : "POST",
        body: {
          name: draft.name,
          ...(messages
            ? { kind: draft.kind, body: draft.body }
            : { description: draft.description || null }),
          ...(template ? { revision: template.revision } : {}),
        },
      });
      onSaved();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Não foi possível salvar o modelo.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={
        template
          ? "Editar modelo"
          : messages
            ? "Novo modelo de mensagem"
            : "Novo tipo de evento"
      }
      onClose={() => {
        if (!busy) onClose();
      }}
      dirty={dirty || busy}
      closeRequested={closeRequested}
      onKeepEditing={() => setCloseRequested(false)}
    >
      <form
        className="platform-admin-form"
        onSubmit={(event) => void save(event)}
      >
        {error && <Notice>{error}</Notice>}
        <fieldset disabled={busy}>
          <Field label="Nome" required>
            <input
              maxLength={120}
              required
              value={draft.name}
              onChange={(event) =>
                setDraft({ ...draft, name: event.target.value })
              }
            />
          </Field>
          {messages ? (
            <>
              <Field label="Público">
                <select
                  value={draft.kind}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      kind: event.target.value as "CAMPER" | "VOLUNTEER",
                    })
                  }
                >
                  <option value="VOLUNTEER">Servos</option>
                  <option value="CAMPER">Campistas</option>
                </select>
              </Field>
              <Field
                label="Texto da mensagem"
                required
                hint="Até 5.000 caracteres. Evento e validade são informações opcionais."
              >
                <textarea
                  required
                  minLength={20}
                  rows={8}
                  maxLength={5000}
                  value={draft.body}
                  onChange={(event) =>
                    setDraft({ ...draft, body: event.target.value })
                  }
                />
              </Field>
              <div className="button-row">
                {Object.keys(examples).map((key) => (
                  <button
                    key={key}
                    type="button"
                    className="button text"
                    onClick={() =>
                      setDraft({ ...draft, body: `${draft.body} {{${key}}}` })
                    }
                  >{`{{${key}}}`}</button>
                ))}
              </div>
              <section
                className="platform-admin-template-preview"
                aria-label="Prévia com dados fictícios"
              >
                <h3>Prévia com dados fictícios</h3>
                <p>{preview}</p>
              </section>
            </>
          ) : (
            <Field label="Descrição (opcional)">
              <textarea
                maxLength={1000}
                value={draft.description}
                onChange={(event) =>
                  setDraft({ ...draft, description: event.target.value })
                }
              />
            </Field>
          )}
        </fieldset>
        <div className="button-row">
          <button
            className="button primary"
            disabled={
              busy || !draft.name.trim() || (messages && !draft.body.trim())
            }
          >
            {busy ? "Salvando…" : "Salvar modelo"}
          </button>
          <button
            className="button outline"
            type="button"
            disabled={busy}
            onClick={() => setCloseRequested(true)}
          >
            Cancelar
          </button>
        </div>
      </form>
    </Modal>
  );
}

const diagnosticLabels: Readonly<Record<string, string>> = {
  "module-events": "Modo de eventos",
  "module-eventManagement": "Gestão de eventos",
};

const diagnosticStatusLabels = {
  ok: "Disponível",
  warning: "Atenção",
  unavailable: "Indisponível",
};

export function AdminDiagnosticsPage() {
  const state = useRemote<AdminDiagnostics>("/admin/diagnostics");
  return (
    <>
      <PageHeading
        title="Diagnóstico"
        action={<AdminRefresh onClick={state.refresh} busy={state.loading} />}
      >
        Consulta operacional. Configurações de infraestrutura e segredos
        permanecem fora do painel.
      </PageHeading>
      {state.loading && <Loading />}
      {state.error && <Notice>{state.error}</Notice>}
      {state.data && (
        <>
          <section className="panel platform-admin-list-panel">
            {state.data.checks.map((check) => {
              const eventMode = check.id === "module-events";
              const gradual = eventMode && check.status === "warning";
              const statusLabel = gradual
                ? "Gradual"
                : eventMode && check.status === "ok"
                  ? "Completo"
                  : diagnosticStatusLabels[check.status];
              return (
                <article className="platform-admin-row" key={check.id}>
                  <div className="platform-admin-row-main">
                    <h2>{diagnosticLabels[check.id] ?? check.label}</h2>
                    <p>
                      {gradual
                        ? "Os recursos de eventos são habilitados por módulo."
                        : check.message}
                    </p>
                  </div>
                  <AdminBadge
                    tone={
                      gradual
                        ? "neutral"
                        : check.status === "ok"
                          ? "success"
                          : "warning"
                    }
                  >
                    {statusLabel}
                  </AdminBadge>
                </article>
              );
            })}
          </section>
          <p className="muted platform-admin-updated">
            Verificado em {adminDate(state.data.updatedAt)}
          </p>
        </>
      )}
    </>
  );
}
