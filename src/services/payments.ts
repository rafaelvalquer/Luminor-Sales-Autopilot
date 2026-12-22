import { and, desc, eq, type SQL } from "drizzle-orm";
import { BusinessRuleError, NotFoundError, ValidationError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import { assertSupportedAmount, PRODUCT, quoteFor } from "../domain/business-rules.js";
import { canTransitionDeal, type DealStage } from "../domain/pipeline.js";
import { deals, leads, payments } from "../db/schema.js";
import type { PaymentGateway } from "../integrations/payments/gateway.js";
import { recordAudit, recordEvent } from "./audit.js";
import type { ServiceContext } from "./context.js";
import type { TaskService } from "./tasks.js";

export type PaymentRow = typeof payments.$inferSelect;
export type PaymentKind = "full" | "deposit" | "balance";

export interface CreateChargeInput {
  dealId: string;
  kind: PaymentKind;
  billingType?: "PIX" | "BOLETO" | "CREDIT_CARD";
}

export interface GatewayConfirmationInput {
  gatewayEventId: string;
  externalId: string;
  amountCents: number;
  paidAt?: number;
  raw?: unknown;
}

export type ConfirmationOutcome = "confirmed" | "replayed" | "unknown_payment" | "amount_mismatch";

export function createPaymentService(
  ctx: ServiceContext,
  deps: { gateway: PaymentGateway; tasks: TaskService },
) {
  function getPayment(paymentId: string): PaymentRow {
    const row = ctx.db.select().from(payments).where(eq(payments.id, paymentId)).get();
    if (!row) throw new NotFoundError("pagamento", paymentId);
    return row;
  }

  function amountFor(kind: PaymentKind): number {
    return kind === "full" ? PRODUCT.firstYearCents : kind === "deposit" ? 14_850 : 14_850;
  }

  return {
    getPayment,

    /**
     * Cria cobrança no gateway (Asaas em produção; fake nos testes).
     * Idempotente por (deal, tipo): repetir retorna a cobrança existente.
     */
    async createCharge(input: CreateChargeInput): Promise<{ replayed: boolean; payment: PaymentRow }> {
      const deal = ctx.db.select().from(deals).where(eq(deals.id, input.dealId)).get();
      if (!deal) throw new NotFoundError("negócio", input.dealId);
      if (!deal.modality) {
        throw new BusinessRuleError("Defina a modalidade de pagamento antes de criar a cobrança.");
      }
      if (deal.modality === "full" && input.kind !== "full") {
        throw new BusinessRuleError("Modalidade integral só permite cobrança integral.");
      }
      if (deal.modality === "deposit_balance" && input.kind === "full") {
        throw new BusinessRuleError("Modalidade entrada + saldo deve ser cobrada em duas parcelas.");
      }
      if (input.kind === "balance") {
        if (!deal.clientApprovedAt) throw new BusinessRuleError("Saldo exige aprovação do cliente.");
        if (deal.stage !== "awaiting_balance") throw new BusinessRuleError("Saldo só após entrar em awaiting_balance.", { stage: deal.stage });
      }
      const amount = amountFor(input.kind);
      assertSupportedAmount(amount);

      const idempotencyKey = `charge:${deal.id}:${input.kind}`;
      const existing = ctx.db.select().from(payments).where(eq(payments.idempotencyKey, idempotencyKey)).get();
      if (existing) return { replayed: true, payment: existing };

      const lead = ctx.db.select().from(leads).where(eq(leads.id, deal.leadId)).get();
      if (!lead) throw new NotFoundError("lead", deal.leadId);

      const charge = await deps.gateway.createCharge({
        customer: {
          name: lead.companyName,
          ...(lead.phoneE164 ? { phone: lead.phoneE164 } : {}),
          ...(lead.email ? { email: lead.email } : {}),
        },
        amountCents: amount,
        description:
          input.kind === "balance"
            ? "Luminor Software - saldo do site profissional"
            : input.kind === "deposit"
              ? "Luminor Software - entrada do site profissional"
              : "Luminor Software - site profissional (primeiro ano)",
        externalReference: `luminor:${deal.id}:${input.kind}`,
        ...(input.billingType ? { billingType: input.billingType } : {}),
      });

      const now = ctx.clock();
      const paymentId = newId(ID_PREFIX.payment);
      try {
        ctx.db
          .insert(payments)
          .values({
            id: paymentId,
            dealId: deal.id,
            leadId: deal.leadId,
            kind: input.kind,
            provider: deps.gateway.id,
            externalId: charge.externalId,
            amountCents: amount,
            status: "pending",
            billingType: input.billingType ?? null,
            invoiceUrl: charge.invoiceUrl ?? null,
            dueDate: charge.dueDate ?? null,
            paidAt: null,
            confirmedBy: null,
            gatewayEventId: null,
            idempotencyKey,
            rawJson: JSON.stringify(charge.raw ?? {}),
            createdAt: now,
            updatedAt: now,
          })
          .run();
      } catch (error) {
        // Corrida entre processos: outra execução registrou a mesma cobrança.
        const raced = ctx.db.select().from(payments).where(eq(payments.idempotencyKey, idempotencyKey)).get();
        if (raced) {
          recordAudit(ctx, {
            actor: "system",
            action: "payment.charge_orphan",
            entityType: "payment",
            entityId: raced.id,
            detail: { gatewayExternalId: charge.externalId, note: "Cobrança criada no gateway mas já registrada localmente." },
          });
          return { replayed: true, payment: raced };
        }
        throw error;
      }

      recordAudit(ctx, {
        actor: "codex",
        action: "payment.charge_created",
        entityType: "payment",
        entityId: paymentId,
        detail: { dealId: deal.id, kind: input.kind, amountCents: amount, provider: deps.gateway.id },
      });
      recordEvent(ctx, { type: "payment.charge_created", entityType: "payment", entityId: paymentId, payload: { dealId: deal.id, amountCents: amount } });

      if (charge.status === "paid") {
        this.confirmFromVerifiedGatewayEvent({
          gatewayEventId: `charge:${charge.externalId}:paid`,
          externalId: charge.externalId,
          amountCents: charge.amountCents,
          paidAt: ctx.clock(),
          raw: charge.raw,
        });
      }
      return { replayed: false, payment: getPayment(paymentId) };
    },

    /**
     * Confirma pagamento a partir de evento AUTENTICADO do gateway.
     * Pré-condição: assinatura do webhook validada por gateway.verifyWebhook ou consulta autenticada.
     * Nunca chamar com dados vindos de mensagem do cliente ou comprovante.
     */
    confirmFromVerifiedGatewayEvent(input: GatewayConfirmationInput): {
      outcome: ConfirmationOutcome;
      payment?: PaymentRow;
    } {
      const now = input.paidAt ?? ctx.clock();
      return ctx.db.transaction(() => {
        const payment = ctx.db
          .select()
          .from(payments)
          .where(and(eq(payments.provider, deps.gateway.id), eq(payments.externalId, input.externalId)))
          .get();
        if (!payment) {
          recordAudit(ctx, {
            actor: "payment-gateway",
            action: "payment.gateway_event_unknown",
            detail: { externalId: input.externalId, gatewayEventId: input.gatewayEventId },
          });
          return { outcome: "unknown_payment" as const };
        }
        if (payment.status === "confirmed") {
          return { outcome: "replayed" as const, payment };
        }
        if (input.amountCents !== payment.amountCents) {
          deps.tasks.enqueue({
            type: "payment.review_mismatch",
            payload: {
              paymentId: payment.id,
              expectedCents: payment.amountCents,
              receivedCents: input.amountCents,
              gatewayEventId: input.gatewayEventId,
            },
            priority: 95,
            dedupeKey: `payment.review:${payment.id}:${input.gatewayEventId}`,
          });
          recordAudit(ctx, {
            actor: "payment-gateway",
            action: "payment.amount_mismatch",
            entityType: "payment",
            entityId: payment.id,
            detail: { expectedCents: payment.amountCents, receivedCents: input.amountCents },
          });
          return { outcome: "amount_mismatch" as const, payment };
        }

        ctx.db
          .update(payments)
          .set({
            status: "confirmed",
            paidAt: now,
            confirmedBy: "gateway",
            gatewayEventId: input.gatewayEventId,
            rawJson: JSON.stringify(input.raw ?? {}),
            updatedAt: now,
          })
          .where(eq(payments.id, payment.id))
          .run();

        if (payment.dealId) {
          const deal = ctx.db.select().from(deals).where(eq(deals.id, payment.dealId)).get();
          if (deal) {
            const confirmed = ctx.db
              .select({ amount: payments.amountCents })
              .from(payments)
              .where(and(eq(payments.dealId, deal.id), eq(payments.status, "confirmed")))
              .all()
              .reduce((total, row) => total + row.amount, 0);

            ctx.db.update(deals).set({ paidCents: confirmed, updatedAt: now }).where(eq(deals.id, deal.id)).run();

            let target: DealStage | null = null;
            if (deal.stage === "awaiting_payment") {
              if (confirmed >= deal.totalCents) target = "paid";
              else if (deal.modality === "deposit_balance" && confirmed >= quoteFor("deposit_balance").dueNowCents) target = "deposit_paid";
            } else if (deal.stage === "awaiting_balance" && confirmed >= deal.totalCents) {
              target = "paid_in_full";
            }
            if (target && canTransitionDeal(deal.stage as DealStage, target)) {
              ctx.db.update(deals).set({ stage: target, updatedAt: now }).where(eq(deals.id, deal.id)).run();
              recordAudit(ctx, {
                actor: "system",
                action: "deal.stage_auto_advanced",
                entityType: "deal",
                entityId: deal.id,
                detail: { from: deal.stage, to: target, confirmedCents: confirmed },
              });
            }
          }
        }

        recordAudit(ctx, {
          actor: "payment-gateway",
          action: "payment.confirmed",
          entityType: "payment",
          entityId: payment.id,
          detail: { gatewayEventId: input.gatewayEventId, amountCents: input.amountCents },
        });
        recordEvent(ctx, {
          type: "payment.confirmed",
          entityType: "payment",
          entityId: payment.id,
          payload: { amountCents: input.amountCents },
        });
        return { outcome: "confirmed" as const, payment: getPayment(payment.id) };
      });
    },

    /** Consulta autenticada do gateway; se pago, confirma pelo mesmo caminho seguro. */
    async syncStatus(paymentId: string): Promise<{ changed: boolean; gatewayStatus: string; payment: PaymentRow }> {
      const payment = getPayment(paymentId);
      if (payment.status === "confirmed") {
        return { changed: false, gatewayStatus: "paid", payment };
      }
      if (!payment.externalId) throw new ValidationError("Pagamento sem id externo no gateway.");
      const charge = await deps.gateway.getCharge(payment.externalId);
      if (charge.status === "paid") {
        const result = this.confirmFromVerifiedGatewayEvent({
          gatewayEventId: `sync:${payment.externalId}`,
          externalId: payment.externalId,
          amountCents: charge.amountCents,
          paidAt: ctx.clock(),
          raw: charge.raw,
        });
        return {
          changed: result.outcome === "confirmed",
          gatewayStatus: charge.status,
          payment: result.payment ?? getPayment(paymentId),
        };
      }
      return { changed: false, gatewayStatus: charge.status, payment };
    },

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
  };
}

export type PaymentService = ReturnType<typeof createPaymentService>;
