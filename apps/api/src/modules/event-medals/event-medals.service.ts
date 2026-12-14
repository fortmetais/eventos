import { Prisma, type CampaignKind, type PrismaClient } from "@prisma/client";
import type { z } from "zod";
import { eventMedalCatalogReady } from "../../core/event-medal-catalog.js";
import { assert } from "../../core/errors.js";
import type { PrivateStorage } from "../../core/supabase.js";
import {
  eventMedalProposalLimit,
  medalImageUrls,
  storeMedalArt,
} from "./event-medal-art.js";
import {
  adminMedalDecision,
  adminMedalQuery,
  medalSubmission,
  organizationMedalDecision,
} from "./event-medals.validation.js";

const eventFields = {
  id: true,
  name: true,
  slug: true,
  description: true,
  location: true,
  city: true,
  status: true,
  startsAt: true,
  endsAt: true,
} satisfies Prisma.EventSelect;
const designFields = {
  id: true,
  workflowId: true,
  round: true,
  source: true,
  label: true,
  storageKey: true,
  createdAt: true,
} satisfies Prisma.EventMedalDesignSelect;
const workflowFields = {
  id: true,
  eventId: true,
  kind: true,
  status: true,
  requestType: true,
  title: true,
  brief: true,
  feedback: true,
  round: true,
  revision: true,
  updatedAt: true,
  publishedDesign: { select: designFields },
  event: {
    select: {
      ...eventFields,
      organization: { select: { id: true, name: true, active: true } },
    },
  },
} satisfies Prisma.EventMedalWorkflowSelect;

type Tx = Prisma.TransactionClient;
type Design = Prisma.EventMedalDesignGetPayload<{
  select: typeof designFields;
}>;
type Workflow = Prisma.EventMedalWorkflowGetPayload<{
  select: typeof workflowFields;
}>;
type AdminDecision = z.infer<typeof adminMedalDecision>;
type Submission = z.infer<typeof medalSubmission>;

function eventSummary<T extends { startsAt: Date; endsAt: Date }>(event: T) {
  return {
    ...event,
    startsAt: event.startsAt.toISOString().slice(0, 10),
    endsAt: event.endsAt.toISOString().slice(0, 10),
  };
}

function expectRevision(
  expected: number | undefined,
  actual: number | undefined,
) {
  assert(
    expected === actual,
    409,
    "A solicitação mudou. Atualize a lista e tente novamente.",
    "MEDAL_REVISION_CONFLICT",
  );
}

function expectAvailableStatus(
  workflow: { status: string },
  allowed: string[],
) {
  assert(
    allowed.includes(workflow.status),
    409,
    "A solicitação não está nesta etapa de revisão.",
    "MEDAL_INVALID_STATUS",
  );
}

export class EventMedalsService {
  constructor(
    private readonly db: PrismaClient,
    private readonly storage: PrivateStorage,
  ) {}

  private async requireReady() {
    assert(
      await eventMedalCatalogReady(this.db),
      503,
      "O quadro de medalhas ainda está sendo preparado.",
      "MEDAL_CATALOG_NOT_READY",
    );
  }

  private async currentDesigns(tx: Tx, rows: Workflow[]) {
    if (!rows.length) return new Map<string, Design[]>();
    const designs = await tx.eventMedalDesign.findMany({
      where: { OR: rows.map(({ id, round }) => ({ workflowId: id, round })) },
      select: designFields,
      orderBy: [{ createdAt: "asc" }, { label: "asc" }, { id: "asc" }],
    });
    const grouped = new Map<string, Design[]>();
    for (const design of designs) {
      const group = grouped.get(design.workflowId) ?? [];
      group.push(design);
      grouped.set(design.workflowId, group);
    }
    return grouped;
  }

  private response(
    workflow: Workflow,
    designs: Design[],
    urls: ReadonlyMap<string, string | null>,
  ) {
    const {
      eventId: _eventId,
      event: { organization, ...event },
      publishedDesign,
      ...request
    } = workflow;
    const toDesign = ({
      id,
      label,
      source,
      round,
      createdAt,
      storageKey,
    }: Design) => ({
      id,
      label,
      source,
      round,
      createdAt,
      imageUrl: urls.get(storageKey) ?? null,
    });
    return {
      ...request,
      event: eventSummary(event),
      organization,
      designs: designs.map(toDesign),
      publishedDesign: publishedDesign ? toDesign(publishedDesign) : null,
    };
  }

  private async responses(
    rows: Workflow[],
    currentDesigns: Map<string, Design[]>,
  ) {
    const keys = rows.flatMap((row) => [
      ...(currentDesigns.get(row.id) ?? []).map(({ storageKey }) => storageKey),
      ...(row.publishedDesign ? [row.publishedDesign.storageKey] : []),
    ]);
    const urls = await medalImageUrls(this.storage, keys);
    return rows.map((row) =>
      this.response(row, currentDesigns.get(row.id) ?? [], urls),
    );
  }

  private async singleResponse(row: Workflow, designs: Design[]) {
    const [response] = await this.responses(
      [row],
      new Map([[row.id, designs]]),
    );
    return response;
  }

  async organizationList(organizationId: string) {
    await this.requireReady();
    const { events, rows, designs } = await this.db.$transaction(
      async (tx) => {
        const events = await tx.event.findMany({
          where: {
            organizationId,
            status: { not: "CANCELLED" },
            campaigns: { some: {} },
          },
          select: {
            ...eventFields,
            campaigns: { select: { kind: true }, orderBy: { kind: "asc" } },
          },
          orderBy: [{ startsAt: "desc" }, { name: "asc" }],
        });
        const rows = await tx.eventMedalWorkflow.findMany({
          where: { event: { organizationId } },
          select: workflowFields,
          orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        });
        return { events, rows, designs: await this.currentDesigns(tx, rows) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      events: events.map(({ campaigns, ...event }) => ({
        ...eventSummary(event),
        kinds: campaigns.map(({ kind }) => kind),
      })),
      items: await this.responses(rows, designs),
    };
  }

  async adminList(rawQuery: unknown) {
    const { organizationId, kind, status, page, pageSize } =
      adminMedalQuery.parse(rawQuery);
    await this.requireReady();
    const where: Prisma.EventMedalWorkflowWhereInput = {
      event: { organizationId },
      kind,
      status,
    };
    const result = await this.db.$transaction(
      async (tx) => {
        const [organizations, total, rows] = await Promise.all([
          tx.organization.findMany({
            where: { events: { some: { medalWorkflows: { some: {} } } } },
            select: { id: true, name: true },
            orderBy: [{ name: "asc" }, { id: "asc" }],
          }),
          tx.eventMedalWorkflow.count({ where }),
          tx.eventMedalWorkflow.findMany({
            where,
            select: workflowFields,
            orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
            skip: (page - 1) * pageSize,
            take: pageSize,
          }),
        ]);
        return {
          organizations,
          total,
          rows,
          designs: await this.currentDesigns(tx, rows),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      organizations: result.organizations,
      total: result.total,
      page,
      pageSize,
      items: await this.responses(result.rows, result.designs),
    };
  }

  private async event(
    tx: Tx,
    organizationId: string,
    eventId: string,
    kind: CampaignKind,
    lock = false,
  ) {
    if (lock) {
      await tx.$queryRaw`SELECT evento_id FROM eventos.eventos
        WHERE evento_id = ${eventId}::uuid AND organizacao_id = ${organizationId}::uuid FOR UPDATE`;
    }
    const event = await tx.event.findFirst({
      where: { id: eventId, organizationId, organization: { active: true } },
      select: {
        status: true,
        campaigns: { where: { kind }, select: { id: true } },
      },
    });
    assert(event, 404, "Evento não encontrado nesta organização.");
    assert(
      event.status !== "CANCELLED",
      409,
      "O evento foi cancelado e o quadro de medalhas está fechado.",
    );
    assert(
      event.campaigns.length,
      422,
      "A categoria de inscrição não está configurada para este evento.",
    );
  }

  private async workflow(
    tx: Tx,
    workflowId: string,
    organizationId: string | undefined,
  ) {
    const row = await tx.eventMedalWorkflow.findFirst({
      where: { id: workflowId, event: { organizationId } },
      select: workflowFields,
    });
    assert(row, 404, "Solicitação de medalha não encontrada.");
    return row;
  }

  private async checkSubmission(tx: Tx, input: Submission) {
    const existing = await tx.eventMedalWorkflow.findUnique({
      where: { eventId_kind: { eventId: input.eventId, kind: input.kind } },
      select: { id: true, status: true, revision: true, round: true },
    });
    expectRevision(input.revision, existing?.revision);
    if (existing) expectAvailableStatus(existing, ["ORG_CHANGES", "APPROVED"]);
    return existing;
  }

  private async assertOrganizer(
    tx: Tx,
    organizationId: string,
    actorId: string,
  ) {
    const organizer = await tx.membership.findFirst({
      where: {
        organizationId,
        accountId: actorId,
        active: true,
        role: "ORGANIZER",
      },
      select: { id: true },
    });
    assert(
      organizer,
      403,
      "Seu acesso não permite gerenciar medalhas nesta organização.",
    );
  }

  private async assertAdmin(tx: Tx, actorId: string) {
    const admin = await tx.account.findFirst({
      where: { id: actorId, platformAdmin: true },
      select: { id: true },
    });
    assert(admin, 403, "Acesso restrito ao administrador da plataforma.");
  }

  private async audit(
    tx: Tx,
    workflow: Workflow,
    actorId: string,
    action: string,
    details: Prisma.InputJsonObject = {},
  ) {
    await tx.auditLog.create({
      data: {
        organizationId: workflow.event.organization.id,
        actorId,
        action,
        entityId: workflow.id,
        details: {
          eventId: workflow.eventId,
          kind: workflow.kind,
          round: workflow.round,
          revision: workflow.revision,
          ...details,
        },
      },
    });
  }

  private async submitInTransaction(
    tx: Tx,
    organizationId: string,
    actorId: string,
    input: Submission,
    storageKey?: string,
  ) {
    await this.event(tx, organizationId, input.eventId, input.kind, true);
    await this.assertOrganizer(tx, organizationId, actorId);
    const previous = await this.checkSubmission(tx, input);
    const data = {
      requestType: input.requestType,
      title: input.title,
      brief: input.brief,
      status: "ADMIN_REVIEW",
    };
    const row = previous
      ? await tx.eventMedalWorkflow.update({
          where: { id: previous.id },
          data: {
            ...data,
            feedback: null,
            round: { increment: 1 },
            revision: { increment: 1 },
          },
          select: workflowFields,
        })
      : await tx.eventMedalWorkflow.create({
          data: {
            ...data,
            eventId: input.eventId,
            kind: input.kind,
            createdBy: actorId,
          },
          select: workflowFields,
        });
    const designs = storageKey
      ? [
          await tx.eventMedalDesign.create({
            data: {
              workflowId: row.id,
              round: row.round,
              source: "ORGANIZATION",
              label:
                input.requestType === "CREATE"
                  ? "Referência visual"
                  : input.title,
              storageKey,
              createdBy: actorId,
            },
            select: designFields,
          }),
        ]
      : [];
    await this.audit(tx, row, actorId, "EVENT_MEDAL_SUBMITTED", {
      requestType: row.requestType,
      designIds: designs.map(({ id }) => id),
    });
    return { row, designs };
  }

  async submit(
    organizationId: string,
    actorId: string,
    rawBody: unknown,
    file?: Express.Multer.File,
  ) {
    const input = medalSubmission.parse(rawBody);
    assert(
      input.requestType !== "SUBMIT" || file,
      422,
      "Anexe a imagem do modelo para enviar a medalha.",
    );
    await this.requireReady();
    await this.event(this.db, organizationId, input.eventId, input.kind);
    await this.checkSubmission(this.db, input);
    const { row, designs } = await storeMedalArt(
      this.storage,
      organizationId,
      input.eventId,
      file ? [file] : [],
      ([storageKey]) =>
        this.db.$transaction((tx) =>
          this.submitInTransaction(
            tx,
            organizationId,
            actorId,
            input,
            storageKey,
          ),
        ),
    );
    return this.singleResponse(row, designs);
  }

  private async decide(
    tx: Tx,
    previous: Workflow,
    actorId: string,
    input: z.infer<typeof organizationMedalDecision> | AdminDecision,
    actor: "ADMIN" | "ORGANIZATION",
    keys: string[] = [],
  ) {
    const {
      event: { organization },
      eventId,
      kind,
      id,
    } = previous;
    await this.event(tx, organization.id, eventId, kind, true);
    if (actor === "ADMIN") await this.assertAdmin(tx, actorId);
    else await this.assertOrganizer(tx, organization.id, actorId);
    const current = await this.workflow(tx, id, organization.id);
    expectRevision(input.revision, current.revision);
    this.allowDecision(current, actor, input.action);

    const feedback = input.note || null;
    const update: Prisma.EventMedalWorkflowUncheckedUpdateInput = {
      revision: { increment: 1 },
      feedback,
    };
    if (input.action === "APPROVE") {
      const design = await tx.eventMedalDesign.findFirst({
        where: {
          id: input.designId,
          workflowId: id,
          round: current.round,
          source: actor === "ADMIN" ? "ORGANIZATION" : "ADMIN",
        },
        select: { id: true },
      });
      assert(design, 422, "Escolha um modelo disponível nesta rodada.");
      update.status = "APPROVED";
      update.publishedDesignId = design.id;
    } else if (input.action === "REQUEST_CHANGES") {
      update.status = actor === "ADMIN" ? "ORG_CHANGES" : "ADMIN_CHANGES";
    } else {
      const round =
        current.status === "ADMIN_CHANGES" ? current.round + 1 : current.round;
      update.status = "ORG_REVIEW";
      update.round = round;
      await tx.eventMedalDesign.createMany({
        data: keys.map((storageKey, index) => ({
          workflowId: id,
          round,
          source: "ADMIN",
          label: input.labels?.[index] ?? `Modelo ${index + 1}`,
          storageKey,
          createdBy: actorId,
        })),
      });
    }
    const row = await tx.eventMedalWorkflow.update({
      where: { id },
      data: update,
      select: workflowFields,
    });
    const designs = (await this.currentDesigns(tx, [row])).get(id) ?? [];
    await this.audit(tx, row, actorId, `EVENT_MEDAL_${input.action}`, {
      actor,
      status: row.status,
      note: feedback,
      ...(input.action === "APPROVE" && { designId: input.designId }),
      ...(input.action === "PROPOSE" && {
        designIds: designs
          .filter(({ source }) => source === "ADMIN")
          .map(({ id }) => id),
      }),
    });
    return { row, designs };
  }

  private allowDecision(
    workflow: Workflow,
    actor: "ADMIN" | "ORGANIZATION",
    action: AdminDecision["action"],
  ) {
    if (actor === "ORGANIZATION")
      expectAvailableStatus(workflow, ["ORG_REVIEW"]);
    else if (action === "APPROVE") {
      expectAvailableStatus(workflow, ["ADMIN_REVIEW"]);
      assert(
        workflow.requestType === "SUBMIT",
        422,
        "Envie os modelos solicitados para a organização revisar.",
      );
    } else expectAvailableStatus(workflow, ["ADMIN_REVIEW", "ADMIN_CHANGES"]);
  }

  async organizationDecision(
    organizationId: string,
    workflowId: string,
    actorId: string,
    rawBody: unknown,
  ) {
    const input = organizationMedalDecision.parse(rawBody);
    await this.requireReady();
    const previous = await this.workflow(this.db, workflowId, organizationId);
    const { row, designs } = await this.db.$transaction((tx) =>
      this.decide(tx, previous, actorId, input, "ORGANIZATION"),
    );
    return this.singleResponse(row, designs);
  }

  async adminDecision(
    workflowId: string,
    actorId: string,
    rawBody: unknown,
    files: Express.Multer.File[] = [],
  ) {
    const input = adminMedalDecision.parse(rawBody);
    assert(
      input.action === "PROPOSE"
        ? files.length >= 1 && files.length <= eventMedalProposalLimit
        : files.length === 0,
      422,
      input.action === "PROPOSE"
        ? "Anexe de um a quatro modelos para a organização avaliar."
        : "Retire as imagens e envie a decisão.",
    );
    if (input.action === "PROPOSE" && input.labels)
      assert(
        input.labels.length === files.length,
        422,
        "Informe um nome para cada modelo enviado.",
      );
    await this.requireReady();
    const previous = await this.workflow(this.db, workflowId, undefined);
    const organizationId = previous.event.organization.id;
    await this.event(this.db, organizationId, previous.eventId, previous.kind);
    expectRevision(input.revision, previous.revision);
    this.allowDecision(previous, "ADMIN", input.action);
    const { row, designs } = await storeMedalArt(
      this.storage,
      organizationId,
      previous.eventId,
      files,
      (keys) =>
        this.db.$transaction((tx) =>
          this.decide(tx, previous, actorId, input, "ADMIN", keys),
        ),
    );
    return this.singleResponse(row, designs);
  }
}
