import { useState } from "react";
import { Link } from "react-router-dom";
import { Award, Medal, Plus, Users, ShieldCheck } from "lucide-react";
import { useAuth } from "../lib/auth";

import {
  adminQuery,
  useAdminFilters,
  useAdminPages,
} from "../lib/platform-admin";
import { AdminListState, AdminSearch } from "../components/AdminUi";

import { OrganizationForm } from "../components/OrganizationForm";
import { OrganizationAddressForm } from "../components/OrganizationAddressForm";
import { organizationPath } from "../lib/organization-address";
import { fac2027AttendanceOrganizationId } from "../lib/event-attendance";
import { useUnsavedChanges } from "../lib/unsaved-changes";

import type { Organization } from "../lib/types";

import { Notice, OrganizationAvatar, PageHeading } from "../components/ui";

export function PlatformAdmin() {
  const auth = useAuth();
  const { params, setFilter } = useAdminFilters();
  const state = useAdminPages<Organization>(
    `/admin/organization-directory?${adminQuery(params, ["q", "status"])}`,
  );
  const [editing, setEditing] = useState<"profile" | "address" | null>(null);
  const [editingOrganization, setEditingOrganization] =
    useState<Organization | null>(null);
  const [busy, setBusy] = useState(false);
  const [addressSaved, setAddressSaved] = useState(false);
  const { run } = useUnsavedChanges(false);
  function openEditor(
    mode: "profile" | "address",
    organization: Organization | null,
  ) {
    void run(() => {
      setEditingOrganization(organization);
      setEditing(mode);
      setAddressSaved(false);
      if (organization) window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
  return (
    <div className="wide-shell">
      <PageHeading
        eyebrow="ADMINISTRAÇÃO DA PLATAFORMA"
        title="Organizações e paróquias"
        action={
          <div className="button-row">
            <Link className="button outline" to="/admin/conquistas">
              <Award size={17} aria-hidden="true" />
              Conquistas e medalhas
            </Link>
            <Link className="button outline" to="/admin/medalhas">
              <Medal size={17} aria-hidden="true" />
              Medalhas dos eventos
            </Link>
            {auth.access?.accessManagement?.available && (
              <Link className="button outline" to="/admin/acessos">
                <ShieldCheck size={17} />
                Gestão de acessos
              </Link>
            )}
            <button
              className="button primary"
              disabled={busy}
              onClick={() => openEditor("profile", null)}
            >
              <Plus size={17} />
              Nova organização
            </button>
          </div>
        }
      >
        Cadastre uma comunidade e convide seu primeiro organizador.
      </PageHeading>
      <div className="panel platform-admin-filters">
        <AdminSearch
          label="Pesquisar organização"
          placeholder="Nome ou cidade"
          value={params.get("q") ?? ""}
          onChange={(value) => setFilter("q", value)}
        />
        <label>
          Situação
          <select
            aria-label="Situação da organização"
            value={params.get("status") ?? ""}
            onChange={(event) => setFilter("status", event.target.value)}
          >
            <option value="">Todas</option>
            <option value="active">Ativas</option>
            <option value="suspended">Suspensas</option>
          </select>
        </label>
      </div>
      {addressSaved && <Notice kind="success">Endereço salvo.</Notice>}
      {editing === "address" && editingOrganization && (
        <OrganizationAddressForm
          key={editingOrganization.id}
          organization={editingOrganization}
          onBusyChange={setBusy}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setEditingOrganization(null);
            setAddressSaved(true);
            state.refresh();
            void auth.refresh();
          }}
        />
      )}
      {editing === "profile" && (
        <OrganizationForm
          key={editingOrganization?.id ?? "new"}
          organization={editingOrganization}
          onBusyChange={setBusy}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setEditingOrganization(null);
            state.refresh();
          }}
        />
      )}
      <p className="muted">{state.total} organizações encontradas</p>
      <AdminListState
        {...state}
        count={state.items.length}
        onMore={state.loadMore}
        empty="A primeira comunidade começa aqui"
      >
        {state.items.length > 0 && (
          <div className="org-admin-grid">
            {state.items.map((o) => (
              <section className="panel" key={o.id}>
                <div className="card-top">
                  <OrganizationAvatar organization={o} />
                  <div>
                    <h3>{o.name}</h3>
                    <p>
                      {o.city} · {o.state}
                    </p>
                  </div>
                </div>
                {o.tradeName && <p>Nome fantasia: {o.tradeName}</p>}
                {o.legalName && <p>Razão social: {o.legalName}</p>}
                {o.cnpj && (
                  <p>
                    CNPJ:{" "}
                    {o.cnpj.replace(
                      /^(.{2})(.{3})(.{3})(.{4})(.{2})$/,
                      "$1.$2.$3/$4-$5",
                    )}
                  </p>
                )}
                {o.street && (
                  <p>
                    {[
                      o.street,
                      o.number,
                      o.complement,
                      o.neighborhood,
                      o.postalCode,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
                <p>
                  {o._count?.events ?? 0} eventos · {o._count?.memberships ?? 0}{" "}
                  membros · {o.active ? "Ativa" : "Suspensa"}
                </p>
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => openEditor("profile", o)}
                >
                  Editar organização
                </button>
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => openEditor("address", o)}
                >
                  Editar endereço personalizado
                </button>
                <Link
                  className="button outline full"
                  to={organizationPath(o, "/membros", "/admin/organizacoes")}
                >
                  Gerir membros e enviar convite <Users size={17} />
                </Link>
                {o.active && (
                  <Link
                    className="button outline full"
                    to={organizationPath(o, "/medalhas")}
                  >
                    Gerenciar medalhas dos eventos
                  </Link>
                )}
                {o.active && (
                  <Link
                    className="button outline full"
                    to={organizationPath(o, "/inscricoes?aba=historico")}
                  >
                    Ver histórico de fichas
                  </Link>
                )}
                {o.active && o.id === fac2027AttendanceOrganizationId && (
                  <Link
                    className="button outline full"
                    to={organizationPath(o, "/presencas")}
                  >
                    Presença e medalhas
                  </Link>
                )}
              </section>
            ))}
          </div>
        )}
      </AdminListState>
    </div>
  );
}
