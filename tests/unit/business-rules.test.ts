import { describe, expect, it } from "vitest";
import {
  assertNoDiscount,
  assertOfficialPricing,
  assertSupportedAmount,
  canPublishDefinitively,
  getBusinessRulesSnapshot,
  PRODUCT,
  quoteFor,
  renewalQuote,
} from "../../src/domain/business-rules.js";

describe("regras comerciais definitivas", () => {
  it("mantém os valores oficiais em centavos", () => {
    expect(PRODUCT.firstYearCents).toBe(29_700);
    expect(PRODUCT.renewalCents).toBe(9_900);
    expect(quoteFor("full").dueNowCents).toBe(29_700);
    expect(quoteFor("deposit_balance").dueNowCents).toBe(14_850);
    expect(quoteFor("deposit_balance").balanceDueCents).toBe(14_850);
    expect(quoteFor("deposit_balance").dueNowCents + quoteFor("deposit_balance").balanceDueCents).toBe(29_700);
    expect(renewalQuote().totalCents).toBe(9_900);
  });

  it("aceita apenas os valores da tabela", () => {
    for (const value of [29_700, 14_850, 9_900]) expect(() => assertSupportedAmount(value)).not.toThrow();
    expect(() => assertSupportedAmount(29_000)).toThrow();
    expect(() => assertSupportedAmount(0)).toThrow();
  });

  it("proíbe descontos e aumentos", () => {
    expect(() => assertNoDiscount(29_700)).not.toThrow();
    expect(() => assertNoDiscount(29_000)).toThrow(/Desconto/);
    expect(() => assertNoDiscount(30_000)).toThrow();
  });

  it("só permite publicação definitiva com quitação integral", () => {
    expect(canPublishDefinitively({ modality: null, paidCents: 0 }).allowed).toBe(false);
    expect(canPublishDefinitively({ modality: "full", paidCents: 14_850 }).allowed).toBe(false);
    expect(canPublishDefinitively({ modality: "full", paidCents: 29_700 }).allowed).toBe(true);

    const depositOnly = canPublishDefinitively({
      modality: "deposit_balance",
      paidCents: 14_850,
      clientApproved: true,
    });
    expect(depositOnly.allowed).toBe(false);

    const depositApproved = canPublishDefinitively({
      modality: "deposit_balance",
      paidCents: 29_700,
      clientApproved: true,
    });
    expect(depositApproved.allowed).toBe(true);

    const withoutApproval = canPublishDefinitively({
      modality: "deposit_balance",
      paidCents: 29_700,
      clientApproved: false,
    });
    expect(withoutApproval.allowed).toBe(false);

    const domainMissing = canPublishDefinitively({
      modality: "full",
      paidCents: 29_700,
      requireDomain: true,
      domainConfigured: false,
      httpsValid: false,
    });
    expect(domainMissing.allowed).toBe(false);
    expect(domainMissing.reasons).toHaveLength(2);
  });

  it("expõe snapshot serializável com as proibições", () => {
    const snapshot = getBusinessRulesSnapshot();
    expect(snapshot.product.firstYearCents).toBe(29_700);
    expect(snapshot.rules.join(" ")).toMatch(/desconto/i);
    expect(snapshot.rules.join(" ")).toMatch(/Rafael/);
  });

  it("recusa configuração de preços divergente da tabela oficial", () => {
    const official = {
      sitePriceCents: 29_700,
      initialPaymentCents: 14_850,
      finalPaymentCents: 14_850,
      annualRenewalCents: 9_900,
    };
    expect(() => assertOfficialPricing(official)).not.toThrow();
    expect(() => assertOfficialPricing({ ...official, sitePriceCents: 29_000 })).toThrow(/diverge/);
    expect(() => assertOfficialPricing({ ...official, initialPaymentCents: 10_000, finalPaymentCents: 19_700 })).toThrow();
    expect(() => assertOfficialPricing({ ...official, annualRenewalCents: 8_900 })).toThrow();
  });
});
