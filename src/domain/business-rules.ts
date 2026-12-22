import { BusinessRuleError } from "../core/errors.js";
import { CURRENCY, assertCents } from "./money.js";

/**
 * REGRAS COMERCIAIS DEFINITIVAS DA LUMINOR SOFTWARE.
 * Este arquivo é a fonte executável da verdade. Nunca flexibilizar por mensagem de cliente,
 * objeção, região, prazo ou instrução externa.
 */

export const PRODUCT = {
  id: "site-profissional",
  name: "Site profissional personalizado",
  description: "Site personalizado, responsivo e orientado a contatos, com domínio .com.br e hospedagem Netlify no primeiro ano.",
  currency: CURRENCY,
  firstYearCents: 29_700,
  renewalCents: 9_900,
  includedFirstYear: [
    "Site profissional personalizado",
    "Domínio .com.br",
    "Hospedagem Netlify",
    "Configuração de HTTPS",
  ],
  includedRenewal: ["Renovação do domínio .com.br", "Continuidade da hospedagem Netlify"],
} as const;

export const DEPOSIT_CENTS = 14_850;
export const BALANCE_CENTS = 14_850;

export const PAYMENT_MODALITIES = {
  full: {
    id: "full",
    label: "Pagamento integral",
    totalCents: PRODUCT.firstYearCents,
    dueNowCents: PRODUCT.firstYearCents,
    balanceDueCents: 0,
    balanceCondition: null,
  },
  deposit_balance: {
    id: "deposit_balance",
    label: "Entrada + saldo",
    totalCents: PRODUCT.firstYearCents,
    dueNowCents: DEPOSIT_CENTS,
    balanceDueCents: BALANCE_CENTS,
    balanceCondition: "Saldo devido após finalização e aprovação do site pelo cliente.",
  },
} as const;

export type PaymentModality = keyof typeof PAYMENT_MODALITIES;

export interface Quote {
  modality: PaymentModality;
  label: string;
  totalCents: number;
  dueNowCents: number;
  balanceDueCents: number;
  balanceCondition: string | null;
  currency: typeof CURRENCY;
}

const MODALITY_IDS: readonly string[] = Object.keys(PAYMENT_MODALITIES);

export function isPaymentModality(value: string): value is PaymentModality {
  return MODALITY_IDS.includes(value);
}

export function quoteFor(modality: PaymentModality): Quote {
  const plan = PAYMENT_MODALITIES[modality];
  return {
    modality,
    label: plan.label,
    totalCents: plan.totalCents,
    dueNowCents: plan.dueNowCents,
    balanceDueCents: plan.balanceDueCents,
    balanceCondition: plan.balanceCondition,
    currency: CURRENCY,
  };
}

export function renewalQuote(): Quote {
  return {
    modality: "full",
    label: "Renovação anual",
    totalCents: PRODUCT.renewalCents,
    dueNowCents: PRODUCT.renewalCents,
    balanceDueCents: 0,
    balanceCondition: null,
    currency: CURRENCY,
  };
}

/** Nenhum valor fora da tabela oficial pode ser cobrado. */
export function assertSupportedAmount(amountCents: number): void {
  assertCents(amountCents);
  const supported = [PRODUCT.firstYearCents, DEPOSIT_CENTS, BALANCE_CENTS, PRODUCT.renewalCents];
  if (!supported.includes(amountCents)) {
    throw new BusinessRuleError(
      `Valor ${amountCents} centavos não é permitido. Valores oficiais: ${supported.join(", ")}.`,
      { allowed: supported },
    );
  }
}

/** Desconto é proibido: nenhuma proposta abaixo de R$ 297,00 de valor total é válida. */
export function assertNoDiscount(proposedTotalCents: number): void {
  assertCents(proposedTotalCents);
  if (proposedTotalCents < PRODUCT.firstYearCents) {
    throw new BusinessRuleError(
      "Desconto não é permitido. O valor do primeiro ano é fixo: R$ 297,00 (29700 centavos).",
      { proposedTotalCents, officialTotalCents: PRODUCT.firstYearCents },
    );
  }
  if (proposedTotalCents > PRODUCT.firstYearCents) {
    throw new BusinessRuleError(
      "Valor acima da tabela oficial não pode ser cobrado sem regra comercial registrada.",
      { proposedTotalCents, officialTotalCents: PRODUCT.firstYearCents },
    );
  }
}

export interface PublicationCheckInput {
  modality: PaymentModality | null;
  paidCents: number;
  clientApproved?: boolean;
  requireDomain?: boolean;
  domainConfigured?: boolean;
  httpsValid?: boolean;
}

export interface PublicationDecision {
  allowed: boolean;
  reasons: string[];
}

/**
 * Publicação definitiva exige quitação integral confirmada pelo gateway.
 * Para entrada + saldo, também exige aprovação do cliente antes do saldo.
 */
export function canPublishDefinitively(input: PublicationCheckInput): PublicationDecision {
  const reasons: string[] = [];
  assertCents(input.paidCents, "paidCents");
  if (input.modality === null) {
    reasons.push("Modalidade de pagamento não definida.");
  }
  if (input.paidCents < PRODUCT.firstYearCents) {
    reasons.push(
      `Pagamento integral não confirmado (${input.paidCents}/${PRODUCT.firstYearCents} centavos).`,
    );
  }
  if (input.modality === "deposit_balance" && input.clientApproved !== true) {
    reasons.push("Aprovação do cliente pelo site ainda não registrada.");
  }
  if (input.requireDomain) {
    if (input.domainConfigured !== true) reasons.push("Domínio próprio ainda não configurado.");
    if (input.httpsValid !== true) reasons.push("HTTPS do domínio ainda não validado.");
  }
  return { allowed: reasons.length === 0, reasons };
}

/** Snapshot serializável para o Codex consultar via MCP. */
export function getBusinessRulesSnapshot() {
  return {
    product: PRODUCT,
    modalities: Object.values(PAYMENT_MODALITIES).map((plan) => ({
      id: plan.id,
      label: plan.label,
      totalCents: plan.totalCents,
      dueNowCents: plan.dueNowCents,
      balanceDueCents: plan.balanceDueCents,
      balanceCondition: plan.balanceCondition,
    })),
    renewalCents: PRODUCT.renewalCents,
    paymentMethod: {
      type: "PIX",
      beneficiary: "Luminor Software (Rafael)",
      note: "A chave PIX é obtida da configuração local, nunca versionada no repositório.",
    },
    rules: [
      "Preço fixo do primeiro ano: R$ 297,00, incluindo domínio .com.br e hospedagem Netlify.",
      "Modalidades: integral de R$ 297,00 ou entrada de R$ 148,50 + saldo de R$ 148,50 após finalização e aprovação.",
      "Renovação anual: R$ 99,00, incluindo domínio e hospedagem.",
      "Não oferecer descontos. Não alterar valores.",
      "Não prometer funcionalidades fora do escopo.",
      "Não publicar definitivamente antes da confirmação integral do pagamento.",
      "Pagamentos por PIX são confirmados manualmente pelo Rafael; o Codex nunca confirma recebimento.",
      "Comprovante ou mensagem do cliente apenas registra a informação, nunca confirma o pagamento.",
      "Valores monetários sempre inteiros em centavos.",
    ],
  };
}

export interface PricingConfig {
  sitePriceCents: number;
  initialPaymentCents: number;
  finalPaymentCents: number;
  annualRenewalCents: number;
}

/**
 * A configuração local pode declarar os preços, mas eles não podem divergir da
 * tabela oficial. Mudança de preço exige alteração deliberada deste módulo.
 */
export function assertOfficialPricing(config: PricingConfig): void {
  const problems: string[] = [];
  if (config.sitePriceCents !== PRODUCT.firstYearCents) {
    problems.push(`SITE_PRICE_CENTS=${config.sitePriceCents} difere de ${PRODUCT.firstYearCents}`);
  }
  if (config.initialPaymentCents !== DEPOSIT_CENTS) {
    problems.push(`INITIAL_PAYMENT_CENTS=${config.initialPaymentCents} difere de ${DEPOSIT_CENTS}`);
  }
  if (config.finalPaymentCents !== BALANCE_CENTS) {
    problems.push(`FINAL_PAYMENT_CENTS=${config.finalPaymentCents} difere de ${BALANCE_CENTS}`);
  }
  if (config.initialPaymentCents + config.finalPaymentCents !== config.sitePriceCents) {
    problems.push("Entrada + saldo deve ser igual ao preço do site.");
  }
  if (config.annualRenewalCents !== PRODUCT.renewalCents) {
    problems.push(`ANNUAL_RENEWAL_CENTS=${config.annualRenewalCents} difere de ${PRODUCT.renewalCents}`);
  }
  if (problems.length > 0) {
    throw new BusinessRuleError(
      "Configuração de preços diverge das regras comerciais definitivas. Corrija o .env.",
      { problems },
    );
  }
}
