import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrganizationAddressForm } from "./OrganizationAddressForm";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("../lib/api", async (original) => ({
  ...(await original<object>()),
  api,
}));

const organization = {
  id: "org-id",
  name: "Paróquia São José",
  slug: "jose-loanda",
};

beforeEach(() => {
  api.mockReset();
});
afterEach(cleanup);

describe("Endereço personalizado da organização", () => {
  it("propõe o endereço sem acentos, exibe a prévia e envia a revisão inicial", async () => {
    const address = { id: organization.id, slug: "paroquia-sao-jose" };
    api.mockResolvedValue(address);
    const onSaved = vi.fn();
    render(
      <OrganizationAddressForm
        organization={organization}
        onSaved={onSaved}
        onClose={vi.fn()}
        onBusyChange={vi.fn()}
      />,
    );
    const input = screen.getByRole("textbox", {
      name: /^Endereço personalizado/,
    });
    expect(input).toHaveValue(organization.slug);
    expect(
      screen.getByRole("button", { name: "Salvar endereço" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Usar sugestão" }));
    expect(input).toHaveValue(address.slug);
    expect(
      screen.getByText(/\/organizacao\/paroquia-sao-jose/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salvar endereço" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(address));
    expect(api).toHaveBeenCalledWith("/organizations/org-id/url", {
      method: "PUT",
      body: { slug: address.slug, expectedSlug: organization.slug },
    });
  });

  it("mantém a edição quando o servidor informa que o endereço já está ocupado", async () => {
    api.mockRejectedValue(new Error("Este endereço já está em uso."));
    const onSaved = vi.fn();
    render(
      <OrganizationAddressForm
        organization={organization}
        onSaved={onSaved}
        onClose={vi.fn()}
        onBusyChange={vi.fn()}
      />,
    );
    const input = screen.getByRole("textbox", {
      name: /^Endereço personalizado/,
    });
    const save = screen.getByRole("button", { name: "Salvar endereço" });
    fireEvent.change(input, { target: { value: "sao/jose" } });
    expect(save).toBeDisabled();
    fireEvent.change(input, { target: { value: "outra-paroquia" } });
    fireEvent.click(save);
    expect(
      await screen.findByText("Este endereço já está em uso."),
    ).toBeInTheDocument();
    expect(input).toHaveValue("outra-paroquia");
    expect(onSaved).not.toHaveBeenCalled();
  });
});
