import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { RegistrationAccountInvitationsService } from "../src/modules/registrations/registration-account-invitations.service.js";

const path = "/api/v1/public/registration-account-signup/request";

afterEach(() => vi.restoreAllMocks());

describe("pedido público de cadastro", () => {
  it("reconhece o pedido sem esperar a consulta ou entregar dados da ficha", async () => {
    const send = vi.fn(async () => true);
    const lookup = vi
      .spyOn(
        RegistrationAccountInvitationsService.prototype,
        "requestPublicSignup",
      )
      .mockImplementationOnce(() => new Promise<void>(() => {}))
      .mockResolvedValueOnce(undefined);
    const app = createApp({
      invitationLinkSecret: "test-invitation-secret",
      registrationSignupMailer: send,
      rateLimits: false,
    });

    const first = await request(app)
      .post(path)
      .send({ email: " Maria@Example.Test " })
      .expect(202);
    const second = await request(app)
      .post(path)
      .send({ email: "sem-ficha@example.test" })
      .expect(202);
    expect(first.text).toBe("");
    expect(second.text).toBe(first.text);
    expect(lookup.mock.calls).toEqual([
      ["maria@example.test", send],
      ["sem-ficha@example.test", send],
    ]);
  });

  it("rejeita campos extras antes de procurar uma inscrição", async () => {
    const lookup = vi.spyOn(
      RegistrationAccountInvitationsService.prototype,
      "requestPublicSignup",
    );
    const app = createApp({
      invitationLinkSecret: "test-invitation-secret",
      registrationSignupMailer: async () => true,
      rateLimits: false,
    });
    await request(app)
      .post(path)
      .send({ email: "maria@example.test", organizationId: "outra" })
      .expect(422);
    expect(lookup).not.toHaveBeenCalled();
  });
});
