import { and, desc, eq, type SQL } from "drizzle-orm";
import { BusinessRuleError, NotFoundError, ValidationError } from "../core/errors.js";
import { ID_PREFIX, newId } from "../core/ids.js";
import {
  canPublishDefinitively,
  isPaymentModality,
  quoteFor,
  type PaymentModality,
} from "../domain/business-rules.js";
import { assertDealTransition, type DealStage } from "../domain/pipeline.js";
import { deals, domains, leads, payments } from "../db/schema.js";
import { recordAudit, recordEvent } from "./audit.js";
import type { ServiceContext } from "./context.js";

export type DealRow = typeof deals.$inferSelect;

export interface CreateDealInput {
  leadId: string;
  campaignId?: string;
  modality?: PaymentModality;
}

export interface DealListFilter {
  leadId?: string;
  stage?: string;
  status?: string;
  limit?: number;
}

export interface TransitionDealOptions {
  reason?: string;
  requireDomain?: boolean;
  /** Quem executa a transição: codex (padrão) ou human/admin. */
  actor?: string;
}

export function createDealService(ctx: ServiceContext) {
  function get(dealId: string): DealRow {
    const row = ctx.db.select().from(deals).where(eq(deals.id, dealId)).get();
    if (!row) throw new NotFoundError("negócio", dealId);
    return row;
  }

  function confirmedPaidCents(dealId: string): number {
    const rows = ctx.db
      .select({ amount: payments.amountCents, confirmed: payments.confirmedAmountCents })
      .from(payments)
      .where(and(eq(payments.dealId, dealId), eq(payments.status, "confirmed")))
      .all();
    return rows.reduce((total, row) => total + (row.confirmed ?? row.amount), 0);
  }

  function domainStateFor(leadId: string): { domainConfigured: boolean; httpsValid: boolean } {
    const domain = ctx.db.select().from(domains).where(eq(domains.leadId, leadId)).get();
    return {
      domainConfigured: Boolean(domain && domain.status === "active"),
      httpsValid: Boolean(domain?.httpsValid),
    };
  }

  return {
    get,

    create(input: CreateDealInput): DealRow {
      const lead = ctx.db.select().from(leads).where(eq(leads.id, input.leadId)).get();
      if (!lead) throw new NotFoundError("lead", input.leadId);
      if (input.modality && !isPaymentModality(input.modality)) {
        throw new ValidationError(`Modalidade inválida: ${String(input.modality)}`);
      }
      const now = ctx.clock();
      const id = newId(ID_PREFIX.deal);
      const quote = input.modality ? quoteFor(input.modality) : null;
      ctx.db
        .insert(deals)
        .values({
          id,
          leadId: input.leadId,
          campaignId: input.campaignId ?? lead.campaignId,
          stage: "draft",
          modality: input.modality ?? null,
          totalCents: quote?.totalCents ?? 29_700,
          paidCents: 0,
          clientApprovedAt: null,
          status: "open",
          lostReason: null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      recordAudit(ctx, { actor: "codex", action: "deal.created", entityType: "deal", entityId: id, detail: { leadId: input.leadId, modality: input.modality ?? null } });
      recordEvent(ctx, { type: "deal.created", entityType: "deal", entityId: id, payload: { leadId: input.leadId } });
      return get(id);
    },

    list(filter: DealListFilter = {}): DealRow[] {
      const conditions: SQL[] = [];
      if (filter.leadId) conditions.push(eq(deals.leadId, filter.leadId));
      if (filter.stage) conditions.push(eq(deals.stage, filter.stage));
      if (filter.status) conditions.push(eq(deals.status, filter.status));
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
      const query = ctx.db.select().from(deals);
      const withWhere = conditions.length > 0 ? query.where(and(...conditions)) : query;
      return withWhere.orderBy(desc(deals.updatedAt)).limit(limit).all();
    },

    setModality(dealId: string, modality: PaymentModality): DealRow {
      const deal = get(dealId);
      if (!["draft", "proposal_sent", "negotiating"].includes(deal.stage)) {
        throw new BusinessRuleError("Modalidade só pode ser definida antes do contrato assinado.", { stage: deal.stage });
      }
      const quote = quoteFor(modality);
      ctx.db
        .update(deals)
        .set({ modality, totalCents: quote.totalCents, updatedAt: ctx.clock() })
        .where(eq(deals.id, dealId))
        .run();
      recordAudit(ctx, { actor: "codex", action: "deal.modality_set", entityType: "deal", entityId: dealId, detail: { modality, totalCents: quote.totalCents } });
      return get(dealId);
    },

    setClientApproval(dealId: string, approved: boolean, actor = "codex"): DealRow {
      const deal = get(dealId);
      if (!["client_review", "in_production"].includes(deal.stage)) {
        throw new BusinessRuleError("Aprovação do cliente só é registrada durante revisão/produção.", { stage: deal.stage });
      }
      ctx.db
        .update(deals)
        .set({ clientApprovedAt: approved ? ctx.clock() : null, updatedAt: ctx.clock() })
        .where(eq(deals.id, dealId))
        .run();
      recordAudit(ctx, { actor, action: approved ? "deal.client_approved" : "deal.client_approval_revoked", entityType: "deal", entityId: dealId });
      return get(dealId);
    },

    transition(dealId: string, to: DealStage, options: TransitionDealOptions = {}): DealRow {
      const deal = get(dealId);
      assertDealTransition(deal.stage as DealStage, to);
      const paid = confirmedPaidCents(dealId);

      if (to === "paid" && paid < deal.totalCents) {
        throw new BusinessRuleError("Pagamento integral não confirmado pelo gateway.", { paid, total: deal.totalCents });
      }
      if (to === "deposit_paid" && paid < 14_850) {
        throw new BusinessRuleError("Entrada não confirmada pelo gateway.", { paid });
      }
      if (to === "awaiting_balance") {
        if (deal.modality !== "deposit_balance") {
          throw new BusinessRuleError("Saldo só se aplica à modalidade entrada + saldo.");
        }
        if (!deal.clientApprovedAt) {
          throw new BusinessRuleError("Registre a aprovação do cliente antes de cobrar o saldo.");
        }
      }
      if (to === "paid_in_full" && paid < deal.totalCents) {
        throw new BusinessRuleError("Quitação integral não confirmada pelo gateway.", { paid, total: deal.totalCents });
      }
  if (to === "delivered") {
    const domainState = domainStateFor(deal.leadId);
    if (!domainState.domainConfigured || !domainState.httpsValid) {
      throw new BusinessRuleError("Entrega definitiva exige domínio configurado e HTTPS válido.", domainState);
    }
  }
  if (to === "published") {
        const domainState = domainStateFor(deal.leadId);
        const decision = canPublishDefinitively({
          modality: deal.modality && isPaymentModality(deal.modality) ? deal.modality : null,
          paidCents: paid,
          clientApproved: Boolean(deal.clientApprovedAt),
          requireDomain: options.requireDomain ?? true,
          domainConfigured: domainState.domainConfigured,
          httpsValid: domainState.httpsValid,
        });
        if (!decision.allowed) {
          throw new BusinessRuleError("Publicação definitiva bloqueada.", { reasons: decision.reasons });
        }
      }

      const cancelled = to === "cancelled";
      ctx.db
        .update(deals)
        .set({
          stage: to,
          status: cancelled ? "cancelled" : to === "delivered" ? "won" : deal.status,
          lostReason: cancelled ? (options.reason ?? deal.lostReason) : deal.lostReason,
          updatedAt: ctx.clock(),
        })
        .where(eq(deals.id, dealId))
        .run();

      recordAudit(ctx, {
        actor: options.actor ?? "codex",
        action: "deal.stage_changed",
        entityType: "deal",
        entityId: dealId,
        detail: { from: deal.stage, to, reason: options.reason ?? null },
      });
      recordEvent(ctx, { type: "deal.stage_changed", entityType: "deal", entityId: dealId, payload: { from: deal.stage, to } });
      return get(dealId);
    },

    confirmedPaidCents,
  };
}

export type DealService = ReturnType<typeof createDealService>;
