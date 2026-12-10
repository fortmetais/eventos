import type { Access } from "./types";

export interface OrganizationAddress {
  id: string;
  slug?: string | null;
}

export function organizationReference(address: OrganizationAddress | string) {
  return typeof address === "string" ? address : address.slug || address.id;
}

export function organizationPath(
  address: OrganizationAddress | string,
  suffix = "",
  namespace: "/organizacao" | "/admin/organizacoes" = "/organizacao",
) {
  return `${namespace}/${encodeURIComponent(organizationReference(address))}${suffix}`;
}

export function organizationAddresses(access: Access | null | undefined) {
  const addresses = new Map<string, OrganizationAddress>();
  for (const entry of [
    ...(access?.organizations ?? []),
    ...(access?.scopeOrganizations ?? []),
  ]) {
    const previous = addresses.get(entry.organizationId);
    addresses.set(entry.organizationId, {
      id: entry.organizationId,
      slug:
        entry.organization?.slug === undefined
          ? previous?.slug
          : entry.organization.slug,
    });
  }
  return [...addresses.values()];
}
