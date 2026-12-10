import { createContext, useContext, type ReactNode } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useRemote } from "../lib/hooks";
import {
  organizationAddresses,
  organizationReference,
  type OrganizationAddress,
} from "../lib/organization-address";
import { Loading, Notice } from "./ui";

const OrganizationAddressContext = createContext<OrganizationAddress | null>(
  null,
);

export function useOrganizationRoute() {
  return useContext(OrganizationAddressContext);
}

export function useOrganizationReference(reference?: string | null) {
  const { access } = useAuth();
  const known = reference
    ? organizationAddresses(access).find(
        (item) => item.id === reference || item.slug === reference,
      )
    : undefined;
  const remote = useRemote<OrganizationAddress>(
    reference && !known
      ? `/organizations/resolve/${encodeURIComponent(reference)}`
      : null,
  );
  return {
    address: known ?? remote.data,
    error: remote.error,
    loading: remote.loading,
  };
}

export function OrganizationRoute({ children }: { children: ReactNode }) {
  const { organizationId: reference } = useParams();
  const { pathname, search, hash, state } = useLocation();
  const { address, loading, error } = useOrganizationReference(reference);
  if (loading) return <Loading />;
  if (!address)
    return (
      <div className="narrow-shell">
        <Notice>
          {error || "Organização indisponível para o seu acesso."}
        </Notice>
        <Link to="/organizacao">Selecionar outra organização</Link>
      </div>
    );
  const canonical = pathname.replace(
    /^(\/(?:organizacao|admin\/organizacoes)\/)[^/]+/,
    (_, prefix: string) =>
      prefix + encodeURIComponent(organizationReference(address)),
  );
  if (canonical !== pathname)
    return (
      <Navigate
        replace
        to={{ pathname: canonical, search, hash }}
        state={state}
      />
    );
  return (
    <OrganizationAddressContext.Provider value={address}>
      {children}
    </OrganizationAddressContext.Provider>
  );
}
