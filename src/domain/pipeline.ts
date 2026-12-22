import { BusinessRuleError } from "../core/errors.js";

/**
 * Máquinas de estado comercial. Transições inválidas são bloqueadas.
 * O serviço que usa a máquina ainda valida condições de negócio (ex.: pagamento confirmado).
 */

export const LEAD_STATUSES = [
  "new",
  "qualified",
  "contacted",
  "engaged",
  "negotiating",
  "won",
  "lost",
  "do_not_contact",
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

const LEAD_TRANSITIONS: Record<LeadStatus, readonly LeadStatus[]> = {
  new: ["qualified", "lost", "do_not_contact"],
  qualified: ["contacted", "lost", "do_not_contact"],
  contacted: ["engaged", "lost", "do_not_contact"],
  engaged: ["negotiating", "lost", "do_not_contact"],
  negotiating: ["won", "lost", "do_not_contact"],
  won: ["do_not_contact"],
  lost: ["do_not_contact"],
  do_not_contact: [],
};

export function canTransitionLead(from: LeadStatus, to: LeadStatus): boolean {
  return LEAD_TRANSITIONS[from].includes(to);
}

export function assertLeadTransition(from: LeadStatus, to: LeadStatus): void {
  if (!canTransitionLead(from, to)) {
    throw new BusinessRuleError(`Transição de lead inválida: ${from} → ${to}`, {
      from,
      to,
      allowed: LEAD_TRANSITIONS[from],
    });
  }
}

export const DEAL_STAGES = [
  "draft",
  "proposal_sent",
  "negotiating",
  "contract_signed",
  "awaiting_payment",
  "deposit_paid",
  "paid",
  "in_production",
  "client_review",
  "awaiting_balance",
  "paid_in_full",
  "domain_setup",
  "published",
  "delivered",
  "cancelled",
] as const;

export type DealStage = (typeof DEAL_STAGES)[number];

const DEAL_TRANSITIONS: Record<DealStage, readonly DealStage[]> = {
  draft: ["proposal_sent", "cancelled"],
  proposal_sent: ["negotiating", "contract_signed", "cancelled"],
  negotiating: ["proposal_sent", "contract_signed", "cancelled"],
  contract_signed: ["awaiting_payment", "cancelled"],
  awaiting_payment: ["paid", "deposit_paid", "cancelled"],
  deposit_paid: ["in_production", "cancelled"],
  paid: ["in_production", "cancelled"],
  in_production: ["client_review", "cancelled"],
  client_review: ["awaiting_balance", "paid_in_full", "in_production", "cancelled"],
  awaiting_balance: ["paid_in_full", "cancelled"],
  paid_in_full: ["domain_setup", "published", "cancelled"],
  domain_setup: ["published", "cancelled"],
  published: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

export function canTransitionDeal(from: DealStage, to: DealStage): boolean {
  return DEAL_TRANSITIONS[from].includes(to);
}

export function assertDealTransition(from: DealStage, to: DealStage): void {
  if (!canTransitionDeal(from, to)) {
    throw new BusinessRuleError(`Transição de negócio inválida: ${from} → ${to}`, {
      from,
      to,
      allowed: DEAL_TRANSITIONS[from],
    });
  }
}

/** Estágios em que o negócio ainda está aberto. */
export function isOpenDealStage(stage: DealStage): boolean {
  return stage !== "delivered" && stage !== "cancelled";
}
