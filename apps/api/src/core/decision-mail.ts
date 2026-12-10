import { config } from "../config.js";
import { createSmtpTransport } from "./smtp-transport.js";
import { logOperationalEvent } from "./operational-log.js";

export type DeliveryResult = "ENVIADA" | "FALHA" | "SEM_CONFIGURACAO";
export interface DecisionEmailSender {
  send(message: {
    to: string;
    subject: string;
    text: string;
    messageId: string;
  }): Promise<DeliveryResult>;
}

export const smtpMailConfigured = () =>
  Boolean(config.SMTP_HOST && config.SMTP_FROM);

async function sendSmtpMail(
  message: { to: string; subject: string; text: string; messageId?: string },
  failureEvent: string,
): Promise<DeliveryResult> {
  if (!smtpMailConfigured()) return "SEM_CONFIGURACAO";
  const transport = createSmtpTransport({
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  try {
    const result = await transport.sendMail({
      from: config.SMTP_FROM,
      ...message,
    });
    return result.accepted?.length ? "ENVIADA" : "FALHA";
  } catch {
    logOperationalEvent({ level: "error", event: failureEvent });
    return "FALHA";
  } finally {
    transport.close();
  }
}

export const decisionEmailSender: DecisionEmailSender = {
  send: (message) => sendSmtpMail(message, "decision_email_failed"),
};

export type RegistrationSignupMailer = (
  email: string,
  link: string,
) => Promise<boolean>;

export const registrationSignupMailer: RegistrationSignupMailer = async (
  email,
  link,
) =>
  (await sendSmtpMail(
    {
      to: email,
      subject: "FAC — Acesse sua inscrição",
      text: [
        "Use este link pessoal para conferir sua ficha e criar ou vincular sua conta no FAC.",
        link,
        "O link vale por 30 minutos. Se você não pediu o cadastro, ignore este e-mail.",
      ].join("\n\n"),
    },
    "registration_signup_email_failed",
  )) === "ENVIADA";
