/**
 * Classificação de contatos do WhatsApp.
 * O Codex só acessa conversas comerciais (business / existing_client) não bloqueadas.
 * Conversas pessoais ou não classificadas ficam restritas ao administrador.
 */

export const LEAD_CLASSIFICATIONS = ["business", "existing_client", "unclassified", "personal"] as const;
export type LeadClassification = (typeof LEAD_CLASSIFICATIONS)[number];

export function isLeadClassification(value: string): value is LeadClassification {
  return (LEAD_CLASSIFICATIONS as readonly string[]).includes(value);
}

/**
 * Acesso do Codex: apenas operação comercial autorizada.
 */
export function isCodexAccessible(classification: string, codexAccessBlocked: boolean): boolean {
  if (codexAccessBlocked) return false;
  return classification === "business" || classification === "existing_client";
}

/**
 * Resposta REATIVA (inbound) exige consentimento E classificação comercial.
 *
 * IMPORTANTE: esta não é a regra de primeira abordagem. Para iniciar contato
 * ativo use `canInitiateOutreach` do Outreach Policy Engine
 * (`src/domain/outreach-policy.ts`), que também avalia autonomia operacional,
 * canal WhatsApp, duplicidade, limites e campanha. Não use canAutoReply como
 * abstração única para todas as modalidades de comunicação.
 */
export function canAutoReply(classification: string, contactAuthorized: boolean): boolean {
  return contactAuthorized && isCodexAccessible(classification, false);
}
