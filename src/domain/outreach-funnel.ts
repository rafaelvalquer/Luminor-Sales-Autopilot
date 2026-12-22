/**
 * Funil de prospecção ativa orientado a CONVERSAS REAIS.
 *
 * A meta de uma campanha ("busque 30 clientes") conta apenas contatos que
 * chegaram a uma conversa comercial estabelecida com resposta humana
 * relevante. Empresas pesquisadas, telefones encontrados, mensagens enviadas
 * ou meramente entregues/lidas NÃO contam.
 *
 * Este módulo é puro: sem banco, sem rede, sem IA.
 */

export const OUTREACH_MAIN_STAGES = [
  "company_found",
  "company_qualified",
  "whatsapp_identified",
  "whatsapp_validated",
  "contact_authorized",
  "visual_identity_analyzed",
  "demo_site_created",
  "demo_site_validated",
  "demo_site_published",
  "outreach_sent",
  "awaiting_response",
  "human_response_received",
  "conversation_established",
  "negotiating",
  "proposal_accepted",
  "pix_sent",
  "payment_reported",
  "handoff_to_rafael",
  "sale_confirmed",
] as const;

export type OutreachMainStage = (typeof OUTREACH_MAIN_STAGES)[number];

/** Estados de exceção: recusa, falha, contato inválido e oportunidade descartada. */
export const OUTREACH_EXCEPTION_STAGES = ["refused", "failed", "invalid_contact", "discarded"] as const;

export type OutreachExceptionStage = (typeof OUTREACH_EXCEPTION_STAGES)[number];

export const OUTREACH_STAGES = [...OUTREACH_MAIN_STAGES, ...OUTREACH_EXCEPTION_STAGES] as const;

export type OutreachStage = (typeof OUTREACH_STAGES)[number];

/** Etapa que define a meta principal da campanha. */
export const OUTREACH_GOAL_STAGE: OutreachMainStage = "conversation_established";

const MAIN_INDEX = new Map<OutreachMainStage, number>(OUTREACH_MAIN_STAGES.map((stage, index) => [stage, index]));

export function isOutreachStage(value: string): value is OutreachStage {
  return (OUTREACH_STAGES as readonly string[]).includes(value);
}

export function isOutreachMainStage(value: string): value is OutreachMainStage {
  return (OUTREACH_MAIN_STAGES as readonly string[]).includes(value);
}

export function isOutreachExceptionStage(value: string): value is OutreachExceptionStage {
  return (OUTREACH_EXCEPTION_STAGES as readonly string[]).includes(value);
}

export function outreachStageIndex(stage: OutreachStage): number {
  return isOutreachMainStage(stage) ? (MAIN_INDEX.get(stage) ?? -1) : -1;
}

/** Etapa seguinte na cadeia principal (null no fim ou em exceção). */
export function nextOutreachStage(stage: OutreachStage): OutreachStage | null {
  if (!isOutreachMainStage(stage)) return null;
  const index = MAIN_INDEX.get(stage) ?? -1;
  return OUTREACH_MAIN_STAGES[index + 1] ?? null;
}

/**
 * Transições permitidas:
 * - avanço exato na cadeia principal;
 * - qualquer etapa principal (exceto venda confirmada) pode ir para uma exceção;
 * - exceções são terminais.
 */
export function canAdvanceOutreach(from: OutreachStage, to: OutreachStage): boolean {
  if (from === to) return false;
  if (isOutreachExceptionStage(to)) return from !== "sale_confirmed" && !isOutreachExceptionStage(from);
  if (isOutreachExceptionStage(from)) return false;
  return nextOutreachStage(from) === to;
}

export function isOutreachTerminal(stage: OutreachStage): boolean {
  return stage === "sale_confirmed" || isOutreachExceptionStage(stage);
}

/**
 * Conta para a meta? Uma conversa estabelecida continua contando mesmo que o
 * lead avance para negociação, PIX ou venda. Se depois for descartado/recusado,
 * a contagem histórica permanece via `establishedAt` persistido; esta função
 * responde apenas pela etapa atual.
 */
export function stageCountsAsEstablished(stage: OutreachStage): boolean {
  if (isOutreachExceptionStage(stage)) return false;
  return outreachStageIndex(stage) >= outreachStageIndex(OUTREACH_GOAL_STAGE);
}

/** O lead já passou (ou está) na etapa informada. */
export function hasReachedOutreachStage(current: OutreachStage, target: OutreachMainStage): boolean {
  if (!isOutreachMainStage(current)) return false;
  return outreachStageIndex(current) >= outreachStageIndex(target);
}

/** Mapeamento dos estágios legados do playbook para o funil novo (migração de dados). */
export const LEGACY_CAMPAIGN_STAGE_MAP: Record<string, OutreachStage> = {
  registered: "company_found",
  brand_profiled: "visual_identity_analyzed",
  brand_validated: "visual_identity_analyzed",
  site_created: "demo_site_created",
  site_built: "demo_site_validated",
  demo_published: "demo_site_published",
  outreach_prepared: "contact_authorized",
  outreach_sent: "outreach_sent",
  negotiating: "negotiating",
  pix_sent: "pix_sent",
  payment_reported: "payment_reported",
  handoff: "handoff_to_rafael",
  closed_won: "sale_confirmed",
  closed_lost: "discarded",
};

export function normalizeOutreachStage(value: string): OutreachStage | null {
  if (isOutreachStage(value)) return value;
  return LEGACY_CAMPAIGN_STAGE_MAP[value] ?? null;
}

export const OUTREACH_STAGE_LABELS: Record<OutreachStage, string> = {
  company_found: "Empresa encontrada",
  company_qualified: "Empresa qualificada",
  whatsapp_identified: "WhatsApp identificado",
  whatsapp_validated: "WhatsApp validado",
  contact_authorized: "Autorização comercial registrada",
  visual_identity_analyzed: "Identidade visual analisada",
  demo_site_created: "Site demonstrativo criado",
  demo_site_validated: "Site validado",
  demo_site_published: "Site publicado",
  outreach_sent: "Abordagem comercial enviada",
  awaiting_response: "Aguardando resposta",
  human_response_received: "Resposta humana recebida",
  conversation_established: "Conversa estabelecida",
  negotiating: "Negociação",
  proposal_accepted: "Proposta aceita",
  pix_sent: "PIX enviado",
  payment_reported: "Pagamento informado",
  handoff_to_rafael: "Transferência para Rafael",
  sale_confirmed: "Venda confirmada manualmente",
  refused: "Contato recusado",
  failed: "Falha",
  invalid_contact: "Contato inválido",
  discarded: "Oportunidade descartada",
};

export function outreachStageLabel(stage: OutreachStage): string {
  return OUTREACH_STAGE_LABELS[stage];
}

/** Etapas que representam aquisição (novas oportunidades) já encerrada. */
export function isAcquisitionClosedStage(stage: OutreachStage): boolean {
  return hasReachedOutreachStage(stage, "outreach_sent") || isOutreachExceptionStage(stage);
}
