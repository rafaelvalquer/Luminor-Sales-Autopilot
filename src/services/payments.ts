import { and, desc, eq, inArray, type SQL } from "drizzle-orm";
import { BusinessRuleError, NotFoundError, ValidationError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import { assertSupportedAmount, quoteFor, PRODUCT, getBusinessRulesSnapshot } from "../domain/business-rules.js";
import { formatBRL } from "../domain/money.js";
import { canTransitionDeal, type DealStage } from "../domain/pipeline.js";
import { conversations, deals, leads, payments } from "../db/schema.js";
import { assertAdminAuthorization, type AdminAuthorization } from "./admin-authorization.js";
import { recordAudit, recordEvent } from "./audit.js";
import type { ServiceContext } from "./context.js";
import type { HandoffService, HandoffSummary } from "./handoffs.js";
import { maskPixKey, type PixConfig, type SettingsService } from "./settings.js";
import type { TaskService } from "./tasks.js";

export type PaymentRow = typeof payments.$inferSelect;
export type PaymentKind = "full" | "deposit" | "balance";
export type PaymentStatus = "pending" | "reported" | "confirmed" | "rejected" | "cancelled";

export interface ReportReceivedInput {
  dealId: string;
  conversationId?: string;
  amountCents?: number;
  note?: string;
  proofPath?: string;
  requestedChanges?: string[];
}

export interface AdminConfirmInput {
  paymentId: string;
  receivedAmountCents?: number;
  authorization: AdminAuthorization;
  note?: string;
}

function pixKeyLabel(keyType: PixConfig["keyType"]): string {
  return {
    PHONE: "telefone",
    EMAIL: "e-mail",
    CPF: "CPF",
    CNPJ: "CNPJ",
    RANDOM: "chave aleatória",
  }[keyType];
}

export function createPaymentService(
  ctx: ServiceContext,
  deps: { tasks: TaskService; handoffs: HandoffService; settings: SettingsService },
) {
  function getPayment(paymentId: string): PaymentRow {
    const row = ctx.db.select().from(payments).where(eq(payments.id, paymentId)).get();
    if (!row) throw new NotFoundError("pagamento", paymentId);
    return row;
  }

  function getDeal(dealId: string) {
    const row = ctx.db.select().from(deals).where(eq(deals.id, dealId)).get();
    if (!row) throw new NotFoundError("negócio", dealId);
    return row;
  }

  function amountFor(kind: PaymentKind): number {
    if (kind === "full") return PRODUCT.firstYearCents;
    return quoteFor("deposit_balance").dueNowCents;
  }

  function confirmedCentsForDeal(dealId: string): number {
    return ctx.db
      .select({ amount: payments.amountCents, confirmed: payments.confirmedAmountCents })
      .from(payments)
      .where(and(eq(payments.dealId, dealId), eq(payments.status, "confirmed")))
      .all()
      .reduce((total, row) => total + (row.confirmed ?? row.amount), 0);
  }

  function requirePix(): PixConfig & { key: string } {
    const pix = deps.settings.getPixConfig();
    if (!pix.key) {
      throw new BusinessRuleError(
        "Chave PIX não configurada. O administrador deve definir no painel local ou no .env.",
      );
    }
    return pix as PixConfig & { key: string };
  }

  function nextKindForDeal(deal: typeof deals.$inferSelect): PaymentKind {
    if (deal.stage === "awaiting_balance") return "balance";
    if (deal.modality === "deposit_balance") return "deposit";
    return "full";
  }

  function validateKindForDeal(deal: typeof deals.$inferSelect, kind: PaymentKind): void {
    if (deal.modality === "full" && kind !== "full") {
      throw new BusinessRuleError("Modalidade integral só permite cobrança integral.");
    }
    if (deal.modality === "deposit_balance" && kind === "full") {
      throw new BusinessRuleError("Modalidade entrada + saldo deve ser cobrada em duas parcelas.");
    }
    if (kind === "balance") {
      if (deal.modality !== "deposit_balance") throw new BusinessRuleError("Saldo só existe na modalidade entrada + saldo.");
      if (!deal.clientApprovedAt) throw new BusinessRuleError("Saldo exige aprovação do cliente.");
      if (deal.stage !== "awaiting_balance") {
        throw new BusinessRuleError("Saldo só pode ser cobrado no estágio awaiting_balance.", { stage: deal.stage });
      }
    }
  }

  /** Garante a linha de cobrança esperada (idempotente por negócio + tipo). */
  function ensurePendingPayment(deal: typeof deals.$inferSelect, kind: PaymentKind): PaymentRow {
    const idempotencyKey = `payment:${deal.id}:${kind}`;
    const existing = ctx.db.select().from(payments).where(eq(payments.idempotencyKey, idempotencyKey)).get();
    if (existing) return existing;
    const amount = amountFor(kind);
    assertSupportedAmount(amount);
    const now = ctx.clock();
    const id = newId(ID_PREFIX.payment);
    ctx.db
      .insert(payments)
      .values({
        id,
        dealId: deal.id,
        leadId: deal.leadId,
        kind,
        method: "pix",
        amountCents: amount,
        reportedAmountCents: null,
        confirmedAmountCents: null,
        status: "pending",
        dueDate: null,
        reportedAt: null,
        reportedNote: null,
        proofPath: null,
        confirmedAt: null,
        confirmedBy: null,
        rejectedAt: null,
        rejectedBy: null,
        rejectionReason: null,
        idempotencyKey,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
    return ctx.db.select().from(payments).where(eq(payments.idempotencyKey, idempotencyKey)).get()!;
  }

  function preparePixMessage(input: { dealId: string; kind?: PaymentKind }) {
    const deal = getDeal(input.dealId);
    if (!deal.modality) {
      throw new BusinessRuleError("Defina a modalidade de pagamento antes de enviar instruções.");
    }
    const pix = requirePix();
    const kind = input.kind ?? nextKindForDeal(deal);
    validateKindForDeal(deal, kind);
    const amount = amountFor(kind);
    const lines = [
      "Pagamento via PIX - Luminor Software",
      `Chave PIX (${pixKeyLabel(pix.keyType)}): ${pix.key}`,
      `Valor: ${formatBRL(amount)}`,
    ];
    if (deal.modality === "deposit_balance") {
      lines.push(`Entrada: ${formatBRL(quoteFor("deposit_balance").dueNowCents)}`);
      lines.push(`Saldo após finalização e aprovação: ${formatBRL(quoteFor("deposit_balance").balanceDueCents)}`);
    }
    lines.push("Depois de pagar, envie o comprovante por aqui. A confirmação é feita manualmente pela equipe da Luminor.");
    return {
      dealId: deal.id,
      kind,
      amountCents: amount,
      amount: formatBRL(amount),
      pix: { keyType: pix.keyType, key: pix.key },
      text: lines.join("\n"),
    };
  }

  function syncDealAfterConfirmation(dealId: string, now: number): void {
    const deal = getDeal(dealId);
    const confirmed = confirmedCentsForDeal(dealId);
    ctx.db.update(deals).set({ paidCents: confirmed, updatedAt: now }).where(eq(deals.id, dealId)).run();

    let target: DealStage | null = null;
    if (deal.stage === "awaiting_payment") {
      if (confirmed >= deal.totalCents) target = "paid";
      else if (deal.modality === "deposit_balance" && confirmed >= quoteFor("deposit_balance").dueNowCents) target = "deposit_paid";
    } else if (deal.stage === "awaiting_balance" && confirmed >= deal.totalCents) {
      target = "paid_in_full";
    }
    if (target && canTransitionDeal(deal.stage as DealStage, target)) {
      ctx.db.update(deals).set({ stage: target, updatedAt: now }).where(eq(deals.id, dealId)).run();
      recordAudit(ctx, {
        actor: "system",
        action: "deal.stage_auto_advanced",
        entityType: "deal",
        entityId: dealId,
        detail: { from: deal.stage, to: target, confirmedCents: confirmed },
      });
    }
  }

  /** Confirmação MANUAL (somente administrador). Nunca exposta via MCP. */
  function confirmPaymentInternal(paymentId: string, receivedAmountCents: number | undefined, actor: string, note?: string): PaymentRow {
    const payment = getPayment(paymentId);
    if (payment.status === "confirmed") return payment;
    if (!["pending", "reported"].includes(payment.status)) {
      throw new BusinessRuleError("Pagamento não está aguardando confirmação.", { status: payment.status });
    }
    const received = receivedAmountCents ?? payment.reportedAmountCents ?? payment.amountCents;
    if (!Number.isSafeInteger(received) || received <= 0) {
      throw new ValidationError("Valor recebido deve ser inteiro positivo em centavos.");
    }
    const now = ctx.clock();
    ctx.db
      .update(payments)
      .set({
        status: "confirmed",
        confirmedAmountCents: received,
        confirmedAt: now,
        confirmedBy: actor,
        updatedAt: now,
      })
      .where(eq(payments.id, paymentId))
      .run();

    if (payment.dealId) {
      syncDealAfterConfirmation(payment.dealId, now);
      const handoff = deps.handoffs.pendingForDeal(payment.dealId);
      if (handoff && handoff.status === "pending") deps.handoffs.accept(handoff.id, actor);
    }

    recordAudit(ctx, {
      actor,
      action: "payment.confirmed_manually",
      entityType: "payment",
      entityId: paymentId,
      detail: {
        expectedCents: payment.amountCents,
        reportedCents: payment.reportedAmountCents,
        receivedCents: received,
        note: note ?? null,
      },
    });
    recordEvent(ctx, {
      type: "payment.confirmed_manually",
      entityType: "payment",
      entityId: paymentId,
      payload: { receivedCents: received, actor },
    });
    return getPayment(paymentId);
  }

  function listAwaitingConfirmation() {
    const rows = ctx.db
      .select({ payment: payments, deal: deals, lead: leads })
      .from(payments)
      .innerJoin(deals, eq(payments.dealId, deals.id))
      .innerJoin(leads, eq(deals.leadId, leads.id))
      .where(eq(payments.status, "reported"))
      .orderBy(desc(payments.reportedAt))
      .all();
    return rows.map(({ payment, deal, lead }) => ({
      paymentId: payment.id,
      dealId: deal.id,
      leadId: lead.id,
      companyName: lead.companyName,
      phone: lead.phoneE164 ?? lead.whatsappId,
      stage: deal.stage,
      modality: deal.modality,
      expectedCents: payment.amountCents,
      reportedCents: payment.reportedAmountCents ?? payment.amountCents,
      reportedAmount: formatBRL(payment.reportedAmountCents ?? payment.amountCents),
      proofReceived: Boolean(payment.proofPath),
      reportedAt: payment.reportedAt,
      note: payment.reportedNote,
    }));
  }

  return {
    getPayment,

    conditions() {
      const pix = deps.settings.getPixConfig();
      return {
        ...getBusinessRulesSnapshot(),
        pix: {
          keyType: pix.keyType,
          key: pix.key,
          configured: pix.configured,
        },
      };
    },

    preparePixMessage,

    /** Registra que as instruções de pagamento foram enviadas ao cliente. */
    registerInstructionsSent(input: { dealId: string; kind?: PaymentKind }) {
      return ctx.db.transaction(() => {
        const deal = getDeal(input.dealId);
        if (!deal.modality) throw new BusinessRuleError("Defina a modalidade antes de registrar instruções.");
        const kind = input.kind ?? nextKindForDeal(deal);
        validateKindForDeal(deal, kind);
        const payment = ensurePendingPayment(deal, kind);
        const message = preparePixMessage({ dealId: deal.id, kind });
        recordAudit(ctx, {
          actor: "codex",
          action: "payment.instructions_sent",
          entityType: "payment",
          entityId: payment.id,
          detail: { dealId: deal.id, kind, amountCents: payment.amountCents, pixKeyMasked: maskPixKey(message.pix.key) },
        });
        return { payment, message };
      });
    },

    /**
     * Registra que o cliente INFORMOU um pagamento (texto ou comprovante).
     * Não confirma dinheiro: cria handoff humano, pausa respostas automáticas e abre tarefa.
     */
    reportReceived(input: ReportReceivedInput) {
      return ctx.db.transaction(() => {
        const deal = getDeal(input.dealId);
        const confirmed = confirmedCentsForDeal(deal.id);
        const remaining = deal.totalCents - confirmed;
        if (remaining <= 0) throw new BusinessRuleError("Negócio já está quitado.");

        const conversation = input.conversationId
          ? ctx.db.select().from(conversations).where(eq(conversations.id, input.conversationId)).get()
          : ctx.db
              .select()
              .from(conversations)
              .where(eq(conversations.leadId, deal.leadId))
              .orderBy(desc(conversations.lastMessageAt))
              .limit(1)
              .get();
        if (!conversation) throw new NotFoundError("conversa", input.conversationId ?? deal.leadId);

        let payment = ctx.db
          .select()
          .from(payments)
          .where(and(eq(payments.dealId, deal.id), inArray(payments.status, ["pending", "reported"])))
          .orderBy(desc(payments.createdAt))
          .limit(1)
          .get();
        if (!payment) payment = ensurePendingPayment(deal, nextKindForDeal(deal));

        // Valor padrão = valor esperado da cobrança aberta (nunca o total restante por suposição).
        const reportedAmount = input.amountCents ?? payment.reportedAmountCents ?? payment.amountCents;
        if (!Number.isSafeInteger(reportedAmount) || reportedAmount <= 0) {
          throw new ValidationError("Valor informado deve ser inteiro positivo em centavos.");
        }

        const now = ctx.clock();
        ctx.db
          .update(payments)
          .set({
            status: "reported",
            reportedAmountCents: reportedAmount,
            reportedAt: now,
            reportedNote: input.note ?? payment.reportedNote,
            proofPath: input.proofPath ?? payment.proofPath,
            updatedAt: now,
          })
          .where(eq(payments.id, payment.id))
          .run();

        const task = deps.tasks.enqueue({
          type: "payment.confirm_manual",
          payload: {
            paymentId: payment.id,
            dealId: deal.id,
            reportedCents: reportedAmount,
            conversationId: conversation.id,
          },
          priority: 100,
          dedupeKey: `payment.confirm:${payment.id}`,
        });

        const existingHandoff = deps.handoffs.pendingForDeal(deal.id);
        const summaryInput = {
          leadId: deal.leadId,
          dealId: deal.id,
          conversationId: conversation.id,
          reportedPaymentId: payment.id,
          requestedChanges: input.requestedChanges,
          reason: input.note ?? "Cliente informou pagamento via PIX",
        };
        const handoff = existingHandoff
          ? deps.handoffs.refreshSummary(existingHandoff.id, summaryInput)
          : deps.handoffs.record({
              conversationId: conversation.id,
              dealId: deal.id,
              leadId: deal.leadId,
              kind: "payment_report",
              reason: summaryInput.reason,
              requestedChanges: input.requestedChanges,
              reportedPaymentId: payment.id,
            });

        recordAudit(ctx, {
          actor: "codex",
          action: "payment.reported_by_customer",
          entityType: "payment",
          entityId: payment.id,
          detail: {
            dealId: deal.id,
            reportedCents: reportedAmount,
            expectedCents: payment.amountCents,
            proofReceived: Boolean(input.proofPath ?? payment.proofPath),
            handoffId: handoff.id,
            taskId: task.id,
          },
        });
        recordEvent(ctx, {
          type: "payment.reported_by_customer",
          entityType: "payment",
          entityId: payment.id,
          payload: { dealId: deal.id, reportedCents: reportedAmount },
        });

        return {
          payment: getPayment(payment.id),
          task,
          handoff,
          summary: JSON.parse(handoff.summaryJson) as HandoffSummary,
        };
      });
    },

    status(input: { dealId?: string; leadId?: string } = {}) {
      const deal = input.dealId
        ? getDeal(input.dealId)
        : input.leadId
          ? ctx.db.select().from(deals).where(eq(deals.leadId, input.leadId)).orderBy(desc(deals.updatedAt)).limit(1).get()
          : undefined;
      if (!deal) {
        return { awaitingConfirmation: this.listAwaitingConfirmation() };
      }
      const rows = ctx.db.select().from(payments).where(eq(payments.dealId, deal.id)).orderBy(desc(payments.createdAt)).all();
      const confirmed = confirmedCentsForDeal(deal.id);
      const reported = rows
        .filter((row) => row.status === "reported")
        .reduce((total, row) => total + (row.reportedAmountCents ?? row.amountCents), 0);
      return {
        deal,
        modalityLabel:
          deal.modality === "full" ? "Pagamento integral" : deal.modality === "deposit_balance" ? "Entrada + saldo" : null,
        totalCents: deal.totalCents,
        confirmedCents: confirmed,
        reportedCents: reported,
        balanceDueCents: Math.max(deal.totalCents - confirmed, 0),
        total: formatBRL(deal.totalCents),
        confirmed: formatBRL(confirmed),
        reported: formatBRL(reported),
        balanceDue: formatBRL(Math.max(deal.totalCents - confirmed, 0)),
        payments: rows,
      };
    },

    balanceDue(dealId: string) {
      const deal = getDeal(dealId);
      const confirmed = confirmedCentsForDeal(dealId);
      return {
        dealId,
        stage: deal.stage,
        modality: deal.modality,
        totalCents: deal.totalCents,
        confirmedCents: confirmed,
        balanceDueCents: Math.max(deal.totalCents - confirmed, 0),
        balanceDue: formatBRL(Math.max(deal.totalCents - confirmed, 0)),
      };
    },

    listAwaitingConfirmation,

    list(filter: { dealId?: string; leadId?: string; status?: string; limit?: number } = {}): PaymentRow[] {
      const conditions: SQL[] = [];
      if (filter.dealId) conditions.push(eq(payments.dealId, filter.dealId));
      if (filter.leadId) conditions.push(eq(payments.leadId, filter.leadId));
      if (filter.status) conditions.push(eq(payments.status, filter.status));
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
      const query = ctx.db.select().from(payments);
      const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
      return withWhere.orderBy(desc(payments.createdAt)).limit(limit).all();
    },

    // ---- Ações administrativas (API/painel; NUNCA registradas no MCP) ----

    adminConfirmPayment(input: AdminConfirmInput): PaymentRow {
      assertAdminAuthorization(input.authorization);
      return ctx.db.transaction(() =>
        confirmPaymentInternal(
          input.paymentId,
          input.receivedAmountCents,
          input.authorization.actor,
          input.note,
        ),
      );
    },

    adminRejectPayment(input: {
      paymentId: string;
      reason: string;
      authorization: AdminAuthorization;
    }): PaymentRow {
      assertAdminAuthorization(input.authorization);
      const actor = input.authorization.actor;
      return ctx.db.transaction(() => {
        const payment = getPayment(input.paymentId);
        if (!["pending", "reported"].includes(payment.status)) {
          throw new BusinessRuleError("Pagamento não está aguardando análise.", { status: payment.status });
        }
        const now = ctx.clock();
        ctx.db
          .update(payments)
          .set({
            status: "rejected",
            rejectedAt: now,
            rejectedBy: actor,
            rejectionReason: input.reason,
            updatedAt: now,
          })
          .where(eq(payments.id, payment.id))
          .run();
        deps.tasks.enqueue({
          type: "payment.rejection_followup",
          payload: { paymentId: payment.id, dealId: payment.dealId, reason: input.reason },
          priority: 90,
          dedupeKey: `payment.rejection:${payment.id}`,
        });
        recordAudit(ctx, {
          actor,
          action: "payment.rejected_manually",
          entityType: "payment",
          entityId: payment.id,
          detail: { reason: input.reason },
        });
        return getPayment(payment.id);
      });
    },

    /** Registro administrativo do saldo recebido (após aprovação do cliente). */
    adminRegisterBalancePayment(input: {
      dealId: string;
      amountCents?: number;
      authorization: AdminAuthorization;
      note?: string;
    }): PaymentRow {
      assertAdminAuthorization(input.authorization);
      return ctx.db.transaction(() => {
        const deal = getDeal(input.dealId);
        if (deal.modality !== "deposit_balance") {
          throw new BusinessRuleError("Saldo só existe na modalidade entrada + saldo.");
        }
        if (!deal.clientApprovedAt) throw new BusinessRuleError("Aprovação do cliente pendente.");
        const payment = ensurePendingPayment(deal, "balance");
        const received = input.amountCents ?? Math.max(deal.totalCents - confirmedCentsForDeal(deal.id), 0);
        return confirmPaymentInternal(payment.id, received, input.authorization.actor, input.note);
      });
    },
  };
}

export type PaymentService = ReturnType<typeof createPaymentService>;
