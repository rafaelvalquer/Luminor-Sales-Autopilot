import { and, desc, eq, type SQL } from "drizzle-orm";
import { NotFoundError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import { isPaymentModality, PAYMENT_MODALITIES, PRODUCT } from "../domain/business-rules.js";
import { formatBRL } from "../domain/money.js";
import { conversations, deals, domains, handoffs, leads, messages, payments, sites } from "../db/schema.js";
import { recordAudit, recordEvent } from "./audit.js";
import type { ServiceContext } from "./context.js";
import type { ConversationService } from "./conversations.js";

export type HandoffRow = typeof handoffs.$inferSelect;
export type HandoffKind = "payment_report" | "manual_request" | "escalation";

export interface HandoffSummary {
  generatedAt: string;
  companyName: string;
  contactName: string | null;
  phone: string | null;
  segment: string | null;
  city: string | null;
  demoUrl: string | null;
  negotiationSummary: string[];
  contractedValueCents: number | null;
  contractedValue: string | null;
  modality: string | null;
  reportedAmountCents: number;
  reportedAmount: string;
  proofReceived: boolean;
  requestedChanges: string[];
  pendingItems: string[];
  nextActions: string[];
}

export interface SummaryInput {
  leadId?: string;
  dealId?: string;
  conversationId?: string;
  reportedPaymentId?: string;
  requestedChanges?: string[];
  reason?: string;
}

export interface RecordHandoffInput {
  conversationId: string;
  dealId?: string | null;
  leadId: string;
  kind: HandoffKind;
  reason: string;
  requestedChanges?: string[];
  reportedPaymentId?: string;
}

function truncate(value: string, max = 240): string {
  const single = value.replace(/\s+/g, " ").trim();
  return single.length > max ? `${single.slice(0, max)}…` : single;
}

export function createHandoffService(ctx: ServiceContext, deps: { conversations: ConversationService }) {
  function buildSummary(input: SummaryInput): HandoffSummary {
    let conversation = input.conversationId
      ? ctx.db.select().from(conversations).where(eq(conversations.id, input.conversationId)).get()
      : undefined;
    let deal = input.dealId ? ctx.db.select().from(deals).where(eq(deals.id, input.dealId)).get() : undefined;

    const leadId = input.leadId ?? deal?.leadId ?? conversation?.leadId;
    if (!leadId) throw new NotFoundError("lead", input.leadId ?? input.dealId ?? input.conversationId ?? "?");

    if (!conversation) {
      conversation = ctx.db
        .select()
        .from(conversations)
        .where(eq(conversations.leadId, leadId))
        .orderBy(desc(conversations.lastMessageAt))
        .limit(1)
        .get();
    }
    if (!deal) {
      deal = ctx.db
        .select()
        .from(deals)
        .where(eq(deals.leadId, leadId))
        .orderBy(desc(deals.updatedAt))
        .limit(1)
        .get();
    }

    const lead = ctx.db.select().from(leads).where(eq(leads.id, leadId)).get();
    if (!lead) throw new NotFoundError("lead", leadId);

    const site = ctx.db
      .select()
      .from(sites)
      .where(eq(sites.leadId, leadId))
      .orderBy(desc(sites.updatedAt))
      .limit(1)
      .get();

    const paymentRows = deal
      ? ctx.db.select().from(payments).where(eq(payments.dealId, deal.id)).all()
      : [];

    const confirmedCents = paymentRows
      .filter((row) => row.status === "confirmed")
      .reduce((total, row) => total + (row.confirmedAmountCents ?? row.amountCents), 0);
    const reportedRows = paymentRows.filter((row) => row.status === "reported");
    const reportedAmountCents = reportedRows.reduce(
      (total, row) => total + (row.reportedAmountCents ?? row.amountCents),
      0,
    );
    const proofReceived = paymentRows.some((row) => Boolean(row.proofPath));

    const history = conversation
      ? ctx.db
          .select()
          .from(messages)
          .where(eq(messages.conversationId, conversation.id))
          .orderBy(desc(messages.createdAt))
          .limit(8)
          .all()
          .reverse()
      : [];

    const negotiationSummary: string[] = [];
    if (input.reason) negotiationSummary.push(`Motivo da transferência: ${input.reason}`);
    if (conversation?.summary) negotiationSummary.push(`Resumo da conversa: ${conversation.summary}`);
    for (const message of history) {
      const who = message.direction === "inbound" ? "Cliente" : "Codex";
      negotiationSummary.push(`${who}: ${truncate(message.body)}`);
    }
    if (negotiationSummary.length === 0) negotiationSummary.push("Sem histórico de conversa registrado.");

    const domain = ctx.db.select().from(domains).where(eq(domains.leadId, leadId)).get();
    const balanceDueCents = deal ? Math.max(deal.totalCents - confirmedCents, 0) : 0;

    const pendingItems: string[] = [];
    if (reportedRows.length > 0) pendingItems.push(`Confirmar manualmente ${reportedRows.length} pagamento(s) informado(s).`);
    if (reportedRows.length > 0 && !proofReceived) pendingItems.push("Comprovante ainda não recebido.");
    if (balanceDueCents > 0) pendingItems.push(`Saldo não confirmado: ${formatBRL(balanceDueCents)}.`);
    if (!site) pendingItems.push("Demonstração do site ainda não registrada.");
    if (deal?.modality === "deposit_balance" && !deal.clientApprovedAt) pendingItems.push("Aprovação do cliente pendente.");
    if (!domain) pendingItems.push("Domínio ainda não registrado.");

    const nextActions = [
      "Validar comprovante e extrato bancário antes de confirmar qualquer valor.",
      "Responder ao cliente como atendimento humano (Rafael).",
      "Após confirmação, registrar o pagamento e decidir entre continuar humano ou devolver ao Codex.",
    ];

    const modality = deal?.modality && isPaymentModality(deal.modality) ? PAYMENT_MODALITIES[deal.modality].label : null;

    return {
      generatedAt: new Date(ctx.clock()).toISOString(),
      companyName: lead.companyName,
      contactName: lead.contactName,
      phone: lead.phoneE164 ?? lead.whatsappId,
      segment: lead.segment,
      city: lead.city,
      demoUrl: site?.previewUrl ?? site?.productionUrl ?? null,
      negotiationSummary,
      contractedValueCents: deal?.totalCents ?? PRODUCT.firstYearCents,
      contractedValue: formatBRL(deal?.totalCents ?? PRODUCT.firstYearCents),
      modality,
      reportedAmountCents,
      reportedAmount: formatBRL(reportedAmountCents),
      proofReceived,
      requestedChanges: input.requestedChanges ?? [],
      pendingItems,
      nextActions,
    };
  }

  /**
   * Registra a transferência e pausa o atendimento automático.
   * NÃO abre transação própria: pode ser chamado dentro de uma transação maior.
   */
  function record(input: RecordHandoffInput): HandoffRow {
    const conversation = ctx.db
      .select()
      .from(conversations)
      .where(eq(conversations.id, input.conversationId))
      .get();
    if (!conversation) throw new NotFoundError("conversa", input.conversationId);

    const summary = buildSummary({
      leadId: input.leadId,
      dealId: input.dealId ?? undefined,
      conversationId: input.conversationId,
      reportedPaymentId: input.reportedPaymentId,
      requestedChanges: input.requestedChanges,
      reason: input.reason,
    });

    const now = ctx.clock();
    const id = newId(ID_PREFIX.handoff);
    ctx.db
      .insert(handoffs)
      .values({
        id,
        conversationId: input.conversationId,
        dealId: input.dealId ?? null,
        leadId: input.leadId,
        kind: input.kind,
        status: "pending",
        reason: input.reason,
        summaryJson: JSON.stringify(summary),
        createdAt: now,
        acceptedAt: null,
        resolvedAt: null,
        resolvedBy: null,
      })
      .run();

    deps.conversations.handoffToHuman(input.conversationId, input.reason, "codex");

    recordAudit(ctx, {
      actor: "codex",
      action: "handoff.created",
      entityType: "handoff",
      entityId: id,
      detail: { conversationId: input.conversationId, dealId: input.dealId ?? null, kind: input.kind },
    });
    recordEvent(ctx, {
      type: "handoff.created",
      entityType: "handoff",
      entityId: id,
      payload: { conversationId: input.conversationId, kind: input.kind },
    });
    return get(id);
  }

  function get(handoffId: string): HandoffRow {
    const row = ctx.db.select().from(handoffs).where(eq(handoffs.id, handoffId)).get();
    if (!row) throw new NotFoundError("transferência", handoffId);
    return row;
  }

  return {
    record,
    get,

    create(input: RecordHandoffInput): HandoffRow {
      return ctx.db.transaction(() => record(input));
    },

    generateSummary(input: SummaryInput): HandoffSummary {
      return buildSummary(input);
    },

    accept(handoffId: string, actor: string): HandoffRow {
      const row = get(handoffId);
      if (row.status !== "pending") return row;
      ctx.db
        .update(handoffs)
        .set({ status: "accepted", acceptedAt: ctx.clock() })
        .where(eq(handoffs.id, handoffId))
        .run();
      recordAudit(ctx, { actor, action: "handoff.accepted", entityType: "handoff", entityId: handoffId });
      return get(handoffId);
    },

    /** Atualiza o resumo de uma transferência já aberta (ex.: novo comprovante). */
    refreshSummary(handoffId: string, input: SummaryInput): HandoffRow {
      const row = get(handoffId);
      const summary = buildSummary({
        ...input,
        leadId: input.leadId ?? row.leadId,
        dealId: input.dealId ?? row.dealId ?? undefined,
        conversationId: input.conversationId ?? row.conversationId,
      });
      ctx.db
        .update(handoffs)
        .set({ summaryJson: JSON.stringify(summary), reason: input.reason ?? row.reason })
        .where(eq(handoffs.id, handoffId))
        .run();
      recordAudit(ctx, {
        actor: "codex",
        action: "handoff.summary_refreshed",
        entityType: "handoff",
        entityId: handoffId,
      });
      return get(handoffId);
    },

    returnToCodex(handoffId: string, actor: string): HandoffRow {
      const row = get(handoffId);
      deps.conversations.returnToCodex(row.conversationId, actor);
      ctx.db
        .update(handoffs)
        .set({ status: "returned", resolvedAt: ctx.clock(), resolvedBy: actor })
        .where(eq(handoffs.id, handoffId))
        .run();
      recordAudit(ctx, { actor, action: "handoff.returned_to_codex", entityType: "handoff", entityId: handoffId });
      return get(handoffId);
    },

    resolve(handoffId: string, actor: string): HandoffRow {
      get(handoffId);
      ctx.db
        .update(handoffs)
        .set({ status: "resolved", resolvedAt: ctx.clock(), resolvedBy: actor })
        .where(eq(handoffs.id, handoffId))
        .run();
      recordAudit(ctx, { actor, action: "handoff.resolved", entityType: "handoff", entityId: handoffId });
      return get(handoffId);
    },

    list(filter: { status?: string; conversationId?: string; dealId?: string; limit?: number } = {}) {
      const conditions: SQL[] = [];
      if (filter.status) conditions.push(eq(handoffs.status, filter.status));
      if (filter.conversationId) conditions.push(eq(handoffs.conversationId, filter.conversationId));
      if (filter.dealId) conditions.push(eq(handoffs.dealId, filter.dealId));
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
      const base = ctx.db
        .select({
          id: handoffs.id,
          conversationId: handoffs.conversationId,
          dealId: handoffs.dealId,
          leadId: handoffs.leadId,
          companyName: leads.companyName,
          kind: handoffs.kind,
          status: handoffs.status,
          reason: handoffs.reason,
          summaryJson: handoffs.summaryJson,
          createdAt: handoffs.createdAt,
          acceptedAt: handoffs.acceptedAt,
          resolvedAt: handoffs.resolvedAt,
        })
        .from(handoffs)
        .innerJoin(leads, eq(handoffs.leadId, leads.id));
      const withWhere = conditions.length > 0 ? base.where(and(...conditions)) : base;
      return withWhere
        .orderBy(desc(handoffs.createdAt))
        .limit(limit)
        .all()
        .map((row) => ({
          ...row,
          summary: JSON.parse(row.summaryJson) as HandoffSummary,
        }));
    },

    pendingForDeal(dealId: string): HandoffRow | undefined {
      return ctx.db
        .select()
        .from(handoffs)
        .where(and(eq(handoffs.dealId, dealId), eq(handoffs.status, "pending")))
        .orderBy(desc(handoffs.createdAt))
        .limit(1)
        .get();
    },
  };
}

export type HandoffService = ReturnType<typeof createHandoffService>;
