import { createHmac, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { assert } from "../../core/errors.js";
import type { OrganizationAuthorization } from "../../core/access-policy.js";
import {
  requireRegistrationAction,
  scopedRegistrationMutation,
} from "./scoped-registration-access.js";
import { hashToken } from "../../core/security.js";
import type { DecisionEmailSender } from "../../core/decision-mail.js";
import {
  defaultMessageTemplate,
  defaultCamperMessageTemplate,
  EventMessagesService,
  renderMessageTemplate,
} from "./event-messages.service.js";
import {
  basicCamperTeam,
  normalizeRegistrationTeam,
} from "./registration-team.js";
import type { GuardianService } from "./guardian.service.js";
import { confirmFromPresence } from "./registration-confirmation.js";

const noticeInclude = {
  registration: {
    include: {
      person: true,
      team: true,
      camperTeam: { select: basicCamperTeam },
      campaign: { include: { event: { include: { organization: true } } } },
    },
  },
} satisfies Prisma.DecisionNoticeInclude;
type Notice = Prisma.DecisionNoticeGetPayload<{
  include: typeof noticeInclude;
}>;
export class DecisionNoticesService {
  constructor(
    private db: PrismaClient,
    private sender: DecisionEmailSender,
    private secret: string | undefined,
    private webUrl: string,
    private guardians?: GuardianService,
  ) {}
  async ready() {
    return Boolean(this.secret) && (await this.storageReady());
  }
  private async storageReady() {
    const [result] = await this.db.$queryRaw<
      { ready: boolean }[]
    >`SELECT to_regclass('inscricoes.avisos_decisao') IS NOT NULL AS ready`;
    return result?.ready === true;
  }
  private token(id: string, expiresAt: Date) {
    assert(this.secret, 503, "Os avisos aos candidatos aguardam configuração.");
    return createHmac("sha256", this.secret)
      .update(`decision:${id}:${expiresAt.toISOString()}`)
      .digest("base64url");
  }
  private expiry(eventDate: Date, kind: string) {
    const week = Date.now() + 7 * 86400000;
    const start = new Date(
      `${eventDate.toISOString().slice(0, 10)}T00:00:00-03:00`,
    ).getTime();
    const expiry = new Date(kind === "ACEITE" ? Math.min(week, start) : week);
    assert(
      expiry > new Date(),
      409,
      "O evento já começou e não aceita confirmação de presença.",
    );
    return expiry;
  }
  async prepare(
    tx: Prisma.TransactionClient,
    registrationId: string,
    historyId: string,
    actorId: string,
    status: string,
    eventDate: Date,
  ) {
    await tx.decisionNotice.updateMany({
      where: { registrationId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const id = randomUUID(),
      kind = status === "APPROVED" ? "ACEITE" : "RECUSA",
      expiresAt = this.expiry(eventDate, kind);
    await tx.decisionNotice.create({
      data: {
        id,
        registrationId,
        historyId,
        createdById: actorId,
        kind,
        expiresAt,
        tokenHash: hashToken(this.token(id, expiresAt)),
      },
    });
    return id;
  }
  async invalidate(tx: Prisma.TransactionClient, registrationId: string) {
    await tx.decisionNotice.updateMany({
      // Reopening an analysis must end refusal notices too: otherwise their
      // personal links would become active again after a later refusal.
      where: { registrationId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  async requirePresence(
    tx: Prisma.TransactionClient,
    registration: { id: string; origin: string },
  ) {
    const latest = await tx.decisionNotice.findFirst({
      where: {
        registrationId: registration.id,
        kind: "ACEITE",
        revokedAt: null,
      },
      orderBy: { createdAt: "desc" },
      select: { confirmedAt: true, declinedAt: true },
    });
    // Inscrições antigas sem aviso preservam o fluxo de confirmação manual.
    if (latest)
      assert(
        !latest.declinedAt &&
          (latest.confirmedAt || registration.origin === "ADMIN_INVITE"),
        409,
        "Aguarde o candidato confirmar presença pelo link enviado.",
        "CANDIDATE_CONFIRMATION_REQUIRED",
      );
  }
  private active(notice: Notice) {
    const registration = notice.registration;
    const event = registration.campaign.event;
    return (
      !notice.revokedAt &&
      event.organization.active &&
      event.status === "PUBLISHED" &&
      (notice.kind === "ACEITE"
        ? ["APPROVED", "CONFIRMED"].includes(registration.status)
        : registration.status === "REJECTED")
    );
  }
  private spiritualitySummary(
    notice: {
      kind: string;
      expiresAt: Date;
      registration: {
        spiritualityResponse: boolean | null;
        spiritualityRespondedAt: Date | null;
        spiritualityAt: Date | null;
        campaign: {
          kind: string;
          event: { spiritualityStartsAt: Date | null };
        };
      };
    },
    active = true,
  ) {
    const registration = notice.registration;
    const startsAt = registration.campaign.event.spiritualityStartsAt;
    if (
      notice.kind !== "ACEITE" ||
      registration.campaign.kind !== "VOLUNTEER" ||
      !startsAt
    )
      return null;
    const sameMeeting =
      registration.spiritualityAt?.getTime() === startsAt.getTime();
    return {
      startsAt: startsAt.toISOString(),
      answer: sameMeeting ? registration.spiritualityResponse : null,
      respondedAt: sameMeeting ? registration.spiritualityRespondedAt : null,
      canRespond: active && notice.expiresAt > new Date(),
    };
  }
  private async messages(notice: Notice) {
    const registration = notice.registration,
      event = registration.campaign.event;
    const token = this.token(notice.id, notice.expiresAt);
    assert(
      hashToken(token) === notice.tokenHash,
      503,
      "A configuração dos links foi alterada. Renove o link antes de enviar novamente.",
    );
    const link = new URL(`/resposta/${notice.id}`, this.webUrl);
    link.hash = `token=${token}`;
    // Pack the UUID and full 256-bit credential; no truncation, lookup table or external shortener.
    const shortLink = new URL("/r", this.webUrl);
    shortLink.hash = Buffer.concat([
      Buffer.from(notice.id.replaceAll("-", ""), "hex"),
      Buffer.from(token, "base64url"),
    ]).toString("base64url");
    const eventDate = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "UTC",
    }).format(event.startsAt);
    const expiry = new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "America/Sao_Paulo",
    }).format(notice.expiresAt);
    const name = registration.person.name;
    const camper = registration.campaign.kind === "CAMPER";
    const department = normalizeRegistrationTeam(registration).team?.name;
    let text = camper
      ? notice.kind === "ACEITE"
        ? ""
        : `Olá, ${name}. Agradecemos seu interesse em participar do ${event.name}. Sua inscrição como campista não foi selecionada para esta edição. Esperamos receber você em uma próxima oportunidade!\n\nConfira o resultado: ${shortLink}\n\n${event.organization.name}`
      : notice.kind === "ACEITE"
        ? ""
        : `Olá, ${name}. Não foi dessa vez!\n\nAgradecemos sua disponibilidade para servir no ${event.name}. Sua candidatura não foi selecionada para esta edição. Esperamos poder contar com você em uma próxima oportunidade!\n\nConfira o resultado: ${shortLink}\n\n${event.organization.name}`;
    if (notice.kind === "ACEITE") {
      const custom = await new EventMessagesService(this.db).campaignTemplate(
        registration.campaignId,
        registration.campaign.kind,
        event.id,
      );
      text = renderMessageTemplate(
        custom ??
          (camper ? defaultCamperMessageTemplate : defaultMessageTemplate),
        {
          nome: name,
          evento: event.name,
          organizacao: event.organization.name,
          data_evento: eventDate,
          departamento: department ?? "A definir pela organização",
          ...(camper
            ? { equipe: department ?? "A definir pela organização" }
            : {}),
          link: shortLink.toString(),
          validade: expiry,
        },
      );
    }
    const snapshot = registration.snapshot as {
      email?: string;
      contactEmail?: string;
      phone?: string;
    };
    const email = (snapshot.contactEmail ?? snapshot.email)?.trim() || null;
    let phone = (snapshot.phone ?? "").replace(/\D/g, "");
    if (phone.length === 10 || phone.length === 11) phone = `55${phone}`;
    return {
      text,
      link: link.toString(),
      shortLink: shortLink.toString(),
      email,
      whatsappLink: /^\d{12,13}$/.test(phone)
        ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
        : null,
      subject:
        notice.kind === "ACEITE"
          ? `Confirme sua presença — ${event.name.replace(/[\r\n]/g, " ")}`
          : `Resultado ${camper ? "da inscrição" : "da candidatura"} — ${event.name.replace(/[\r\n]/g, " ")}`,
    };
  }
  private async latest(organizationId: string, registrationId: string) {
    const registration = await this.db.registration.findFirst({
      where: {
        id: registrationId,
        campaign: { event: { organizationId } },
      },
      select: { id: true },
    });
    assert(registration, 404, "Candidatura não encontrada.");
    return (
      (await this.db.decisionNotice.findFirst({
        where: { registrationId, revokedAt: null },
        orderBy: { createdAt: "desc" },
        include: noticeInclude,
      })) ??
      this.db.decisionNotice.findFirst({
        where: { registrationId },
        orderBy: { createdAt: "desc" },
        include: noticeInclude,
      })
    );
  }
  async state(
    organizationId: string,
    registrationId: string,
    authorization?: OrganizationAuthorization,
  ) {
    await requireRegistrationAction(
      this.db,
      authorization,
      registrationId,
      "notice.manage",
    );
    if (!(await this.ready())) return { ready: false, notice: null };
    const notice = await this.latest(organizationId, registrationId);
    if (!notice) return { ready: true, notice: null };
    const expired = notice.expiresAt <= new Date() && !notice.confirmedAt;
    const active = this.active(notice);
    const messages = active && !expired ? await this.messages(notice) : null;
    return {
      ready: true,
      notice: {
        id: notice.id,
        kind: notice.kind,
        emailStatus: notice.emailStatus,
        emailSentAt: notice.emailSentAt,
        whatsappSentAt: notice.whatsappSentAt,
        confirmedAt: notice.confirmedAt,
        declinedAt: notice.declinedAt,
        revokedAt: notice.revokedAt,
        expiresAt: notice.expiresAt,
        active,
        expired,
        email: messages?.email ?? null,
        message: messages?.text ?? null,
        link: messages?.link ?? null,
        shortLink: messages?.shortLink ?? null,
        whatsappLink: messages?.whatsappLink ?? null,
        spirituality: this.spiritualitySummary(notice, active),
      },
    };
  }
  async summaries(organizationId: string, registrationIds: string[]) {
    type Summary = {
      ready: boolean;
      notice: null | {
        id: string;
        kind: string;
        emailStatus: string;
        emailSentAt: Date | null;
        whatsappSentAt: Date | null;
        confirmedAt: Date | null;
        declinedAt: Date | null;
        revokedAt: Date | null;
        expiresAt: Date;
        active: boolean;
        expired: boolean;
        spirituality: ReturnType<DecisionNoticesService["spiritualitySummary"]>;
      };
    };
    const storageReady = await this.storageReady();
    const ready = Boolean(this.secret) && storageReady;
    const result = new Map<string, Summary>(
      registrationIds.map((id) => [id, { ready, notice: null }]),
    );
    if (!storageReady || !registrationIds.length) return result;
    // Pick at most one authorization-free summary per registration in SQL.
    // Prisma's distinct can deduplicate in memory; selecting ids here prevents
    // loading an unbounded history of revoked notices for a single page.
    const latest = await this.db.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT ON (a.inscricao_id) a.aviso_id AS id
      FROM inscricoes.avisos_decisao a
      JOIN inscricoes.inscricoes r ON r.inscricao_id = a.inscricao_id
      JOIN eventos.campanhas c ON c.campanha_id = r.campanha_id
      JOIN eventos.eventos e ON e.evento_id = c.evento_id
      WHERE a.inscricao_id = ANY(${registrationIds}::uuid[])
        AND e.organizacao_id = ${organizationId}::uuid
        AND (${ready} OR r.origem = 'ADMIN_INVITE')
      ORDER BY a.inscricao_id, (a.revogado_em IS NULL) DESC,
        a.criado_em DESC, a.aviso_id ASC`;
    if (!latest.length) return result;
    const notices = await this.db.decisionNotice.findMany({
      where: {
        id: { in: latest.map((notice) => notice.id) },
        registration: { campaign: { event: { organizationId } } },
      },
      select: {
        id: true,
        registrationId: true,
        kind: true,
        emailStatus: true,
        emailSentAt: true,
        whatsappSentAt: true,
        confirmedAt: true,
        declinedAt: true,
        expiresAt: true,
        revokedAt: true,
        registration: {
          select: {
            status: true,
            spiritualityResponse: true,
            spiritualityRespondedAt: true,
            spiritualityAt: true,
            campaign: {
              select: {
                kind: true,
                event: {
                  select: {
                    status: true,
                    spiritualityStartsAt: true,
                    organization: { select: { active: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    for (const notice of notices) {
      const event = notice.registration.campaign.event;
      const active =
        !notice.revokedAt &&
        event.organization.active &&
        event.status === "PUBLISHED" &&
        (notice.kind === "ACEITE"
          ? ["APPROVED", "CONFIRMED"].includes(notice.registration.status)
          : notice.registration.status === "REJECTED");
      result.set(notice.registrationId, {
        ready,
        notice: {
          id: notice.id,
          kind: notice.kind,
          emailStatus: notice.emailStatus,
          emailSentAt: notice.emailSentAt,
          whatsappSentAt: notice.whatsappSentAt,
          confirmedAt: notice.confirmedAt,
          declinedAt: notice.declinedAt,
          revokedAt: notice.revokedAt,
          expiresAt: notice.expiresAt,
          active,
          expired: !notice.confirmedAt && notice.expiresAt <= new Date(),
          spirituality: this.spiritualitySummary(notice, active),
        },
      });
    }
    return result;
  }
  async deliver(
    noticeId: string,
    retry = false,
    authorization?: OrganizationAuthorization,
  ) {
    let notice = await this.db.decisionNotice.findUnique({
      where: { id: noticeId },
      include: noticeInclude,
    });
    if (!notice || !this.active(notice) || notice.expiresAt <= new Date())
      return;
    const tokenHash = notice.tokenHash;
    let message = await this.messages(notice);
    if (!message.email) {
      await scopedRegistrationMutation(
        this.db,
        authorization,
        notice.registrationId,
        "notice.manage",
        (tx) =>
          tx.decisionNotice.updateMany({
            where: { id: noticeId, emailStatus: { not: "ENVIADA" } },
            data: { emailStatus: "SEM_EMAIL" },
          }),
      );
      return;
    }
    if (retry)
      await scopedRegistrationMutation(
        this.db,
        authorization,
        notice.registrationId,
        "notice.manage",
        (tx) =>
          tx.decisionNotice.updateMany({
            where: {
              id: noticeId,
              emailStatus: "EM_ENVIO",
              emailStartedAt: { lt: new Date(Date.now() - 120000) },
            },
            data: { emailStatus: "INCERTO" },
          }),
      );
    const startedAt = new Date();
    const claim = await scopedRegistrationMutation(
      this.db,
      authorization,
      notice.registrationId,
      "notice.manage",
      (tx) =>
        tx.decisionNotice.updateMany({
          where: {
            id: noticeId,
            revokedAt: null,
            tokenHash,
            emailStatus: {
              in: ["PENDENTE", "FALHA", "SEM_CONFIGURACAO", "INCERTO"],
            },
          },
          data: {
            emailStatus: "EM_ENVIO",
            emailStartedAt: startedAt,
            emailAttempts: { increment: 1 },
          },
        }),
    );
    if (!claim.count) return;
    // Confere novamente depois de obter a exclusividade do envio.
    notice = await this.db.decisionNotice.findUniqueOrThrow({
      where: { id: noticeId },
      include: noticeInclude,
    });
    if (!this.active(notice)) {
      await this.db.decisionNotice.updateMany({
        where: { id: noticeId, emailStartedAt: startedAt },
        data: { emailStatus: "FALHA" },
      });
      return;
    }
    message = await this.messages(notice);
    if (!message.email) {
      await this.db.decisionNotice.updateMany({
        where: { id: noticeId, emailStartedAt: startedAt },
        data: { emailStatus: "SEM_EMAIL" },
      });
      return;
    }
    let status: "ENVIADA" | "FALHA" | "SEM_CONFIGURACAO";
    try {
      status = await this.sender.send({
        to: message.email,
        subject: message.subject,
        text: message.text,
        messageId: `<decision-${noticeId}@${new URL(this.webUrl).hostname}>`,
      });
    } catch {
      status = "FALHA";
    }
    await this.db.decisionNotice.updateMany({
      where: {
        id: noticeId,
        emailStatus: "EM_ENVIO",
        emailStartedAt: startedAt,
      },
      data: {
        emailStatus: status,
        ...(status === "ENVIADA" ? { emailSentAt: new Date() } : {}),
      },
    });
  }
  async sendEmail(
    organizationId: string,
    registrationId: string,
    authorization?: OrganizationAuthorization,
  ) {
    await requireRegistrationAction(
      this.db,
      authorization,
      registrationId,
      "notice.manage",
    );
    assert(
      await this.ready(),
      503,
      "Os avisos aos candidatos aguardam configuração.",
    );
    const notice = await this.latest(organizationId, registrationId);
    assert(
      notice && this.active(notice),
      409,
      "Não há aviso válido para enviar.",
    );
    assert(
      notice.expiresAt > new Date(),
      409,
      "Renove o link expirado antes de enviar.",
    );
    await this.deliver(notice.id, true, authorization);
    return this.state(organizationId, registrationId, authorization);
  }
  async whatsappSent(
    organizationId: string,
    registrationId: string,
    actorId: string,
    authorization?: OrganizationAuthorization,
  ) {
    assert(
      await this.ready(),
      503,
      "Os avisos aos candidatos aguardam configuração.",
    );
    const notice = await this.latest(organizationId, registrationId);
    assert(
      notice && this.active(notice) && notice.expiresAt > new Date(),
      409,
      "Não há aviso válido para registrar.",
    );
    await this.db.$transaction(async (tx) => {
      await requireRegistrationAction(
        tx,
        authorization,
        registrationId,
        "notice.manage",
        true,
      );
      const updated = await tx.decisionNotice.updateMany({
        where: { id: notice.id, revokedAt: null, whatsappSentAt: null },
        data: { whatsappSentAt: new Date() },
      });
      if (updated.count)
        await tx.auditLog.create({
          data: {
            organizationId,
            actorId,
            action: "DECISION_WHATSAPP_SENT_DECLARED",
            entityId: notice.id,
          },
        });
    });
    return this.state(organizationId, registrationId, authorization);
  }
  async renew(
    organizationId: string,
    registrationId: string,
    actorId: string,
    authorization?: OrganizationAuthorization,
  ) {
    await requireRegistrationAction(
      this.db,
      authorization,
      registrationId,
      "notice.manage",
    );
    assert(
      await this.ready(),
      503,
      "Os avisos aos candidatos aguardam configuração.",
    );
    const notice = await this.latest(organizationId, registrationId);
    assert(
      notice && this.active(notice) && !notice.confirmedAt,
      409,
      "Este aviso não permite renovar o link.",
    );
    const expiresAt = this.expiry(
      notice.registration.campaign.event.startsAt,
      notice.kind,
    );
    await this.db.$transaction(async (tx) => {
      await requireRegistrationAction(
        tx,
        authorization,
        registrationId,
        "notice.manage",
        true,
      );
      await tx.$queryRaw`SELECT inscricao_id FROM inscricoes.inscricoes WHERE inscricao_id=${registrationId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT aviso_id FROM inscricoes.avisos_decisao WHERE aviso_id=${notice.id}::uuid FOR UPDATE`;
      const current = await tx.decisionNotice.findUniqueOrThrow({
        where: { id: notice.id },
        include: noticeInclude,
      });
      assert(
        this.active(current) &&
          !current.confirmedAt &&
          current.emailStatus !== "EM_ENVIO",
        409,
        "Aguarde a conclusão do envio ou confira a decisão atual.",
      );
      await tx.decisionNotice.update({
        where: { id: notice.id },
        data: {
          expiresAt,
          tokenHash: hashToken(this.token(notice.id, expiresAt)),
          emailStatus: "PENDENTE",
          emailSentAt: null,
          whatsappSentAt: null,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "DECISION_LINK_RENEWED",
          entityId: notice.id,
        },
      });
    });
    return this.state(organizationId, registrationId, authorization);
  }
  private async authorized(
    noticeId: string,
    token: string,
    tx: Prisma.TransactionClient | PrismaClient = this.db,
  ) {
    assert(
      await this.ready(),
      503,
      "O retorno aos candidatos aguarda configuração.",
    );
    const notice = await tx.decisionNotice.findFirst({
      where: { id: noticeId, tokenHash: hashToken(token) },
      include: noticeInclude,
    });
    assert(notice, 404, "Este link é inválido ou foi substituído.");
    assert(
      this.active(notice),
      410,
      "Este aviso não está mais disponível. Procure a organização.",
    );
    assert(
      notice.confirmedAt || notice.expiresAt > new Date(),
      410,
      "Este link expirou. Solicite um novo link à organização.",
    );
    return notice;
  }
  private publicSummary(notice: Notice) {
    const event = notice.registration.campaign.event;
    return {
      kind: notice.kind,
      participation: notice.registration.campaign.kind,
      candidateName: notice.registration.person.name.split(" ")[0],
      registrationStatus: notice.registration.status,
      confirmedAt: notice.confirmedAt,
      declinedAt: notice.declinedAt,
      canRespond: notice.expiresAt > new Date(),
      expiresAt: notice.expiresAt,
      spirituality: this.spiritualitySummary(notice),
      event: {
        name: event.name,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        organization: event.organization.name,
      },
    };
  }
  async view(noticeId: string, token: string) {
    return this.publicSummary(await this.authorized(noticeId, token));
  }
  async confirm(
    noticeId: string,
    token: string,
    response: "VOU" | "NAO_IREI" = "VOU",
  ) {
    const candidate = await this.authorized(noticeId, token);
    return this.db.$transaction(async (tx) => {
      // Ordem igual à confirmação administrativa: campanha → inscrição → aviso.
      await tx.$queryRaw`SELECT campanha_id FROM eventos.campanhas WHERE campanha_id=${candidate.registration.campaignId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT inscricao_id FROM inscricoes.inscricoes WHERE inscricao_id=${candidate.registrationId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT aviso_id FROM inscricoes.avisos_decisao WHERE aviso_id=${noticeId}::uuid FOR UPDATE`;
      const current = await this.authorized(noticeId, token, tx);
      assert(
        current.kind === "ACEITE",
        409,
        "Uma candidatura recusada não permite confirmar presença.",
      );
      assert(
        current.expiresAt > new Date(),
        410,
        "Este link expirou. Procure a organização para alterar sua resposta.",
      );
      const previous = current.confirmedAt
        ? "VOU"
        : current.declinedAt
          ? "NAO_IREI"
          : null;
      if (previous !== response) {
        if (current.confirmedAt) {
          const oldId = randomUUID();
          await tx.$executeRaw`INSERT INTO inscricoes.respostas_presenca_historico (resposta_id, aviso_id, resposta, respondido_em)
            SELECT ${oldId}::uuid, ${noticeId}::uuid, 'VOU', (${current.confirmedAt}::timestamptz AT TIME ZONE 'UTC')
            WHERE NOT EXISTS (SELECT 1 FROM inscricoes.respostas_presenca_historico WHERE aviso_id = ${noticeId}::uuid)`;
        }
        const now = new Date();
        await tx.decisionNotice.update({
          where: { id: noticeId },
          data: {
            confirmedAt: response === "VOU" ? now : null,
            declinedAt: response === "NAO_IREI" ? now : null,
          },
        });
        const responseId = randomUUID();
        await tx.$executeRaw`INSERT INTO inscricoes.respostas_presenca_historico (resposta_id, aviso_id, resposta, respondido_em)
          VALUES (${responseId}::uuid, ${noticeId}::uuid, ${response}, (${now}::timestamptz AT TIME ZONE 'UTC'))`;
      }
      if (response === "VOU" && current.registration.status === "APPROVED")
        await confirmFromPresence(
          this.db,
          tx,
          current.registrationId,
          this.guardians,
          noticeId,
        );
      const updated = await tx.decisionNotice.findUniqueOrThrow({
        where: { id: noticeId },
        include: noticeInclude,
      });
      return this.publicSummary(updated);
    });
  }
  async respondSpirituality(
    noticeId: string,
    token: string,
    response: boolean,
  ) {
    const candidate = await this.authorized(noticeId, token);
    return this.db.$transaction(async (tx) => {
      // Follow the same lock order as presence and administrative confirmation.
      await tx.$queryRaw`SELECT campanha_id FROM eventos.campanhas WHERE campanha_id=${candidate.registration.campaignId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT inscricao_id FROM inscricoes.inscricoes WHERE inscricao_id=${candidate.registrationId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT aviso_id FROM inscricoes.avisos_decisao WHERE aviso_id=${noticeId}::uuid FOR UPDATE`;
      const current = await this.authorized(noticeId, token, tx);
      assert(
        current.expiresAt > new Date(),
        410,
        "Este link expirou. Procure a organização para alterar sua resposta.",
      );
      const registration = current.registration;
      const startsAt = registration.campaign.event.spiritualityStartsAt;
      assert(
        current.kind === "ACEITE" &&
          registration.campaign.kind === "VOLUNTEER" &&
          startsAt,
        409,
        "Esta candidatura não possui encontro de espiritualidade para responder.",
      );
      const changed =
        registration.spiritualityAt?.getTime() !== startsAt.getTime() ||
        registration.spiritualityResponse !== response ||
        !registration.spiritualityRespondedAt;
      if (changed) {
        const now = new Date();
        await tx.registration.update({
          where: { id: registration.id },
          data: {
            spiritualityResponse: response,
            spiritualityRespondedAt: now,
            spiritualityAt: startsAt,
          },
        });
        const responseId = randomUUID();
        await tx.$executeRaw`INSERT INTO inscricoes.respostas_espiritualidade_historico
          (resposta_id, inscricao_id, espiritualidade_em, participara, respondido_em)
          VALUES (${responseId}::uuid, ${registration.id}::uuid,
            (${startsAt}::timestamptz AT TIME ZONE 'UTC'), ${response},
            (${now}::timestamptz AT TIME ZONE 'UTC'))`;
      }
      // This answer is independent of presence, placement and legal acceptances.
      const updated = await tx.decisionNotice.findUniqueOrThrow({
        where: { id: noticeId },
        include: noticeInclude,
      });
      return this.publicSummary(updated);
    });
  }
}
