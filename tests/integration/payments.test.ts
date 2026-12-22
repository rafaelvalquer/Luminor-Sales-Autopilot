import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

describe("pagamentos (integração com gateway fake)", () => {
  let ctx: TestServices;

  beforeEach(() => {
    ctx = createTestServices();
  });

  afterEach(() => {
    ctx.close();
  });

  function createDealAtAwaitingPayment(modality: "full" | "deposit_balance") {
    const lead = ctx.services.leads.upsert({
      companyName: "Empresa Pagante",
      phone: "11999990000",
      source: "manual",
      contactAuthorized: true,
    });
    const created = ctx.services.deals.create({ leadId: lead.id, modality });
    ctx.services.deals.transition(created.id, "proposal_sent");
    ctx.services.deals.transition(created.id, "contract_signed");
    ctx.services.deals.transition(created.id, "awaiting_payment");
    return { lead, deal: ctx.services.deals.get(created.id) };
  }

  it("cria cobrança idempotente por negócio e tipo", async () => {
    const { deal } = createDealAtAwaitingPayment("full");
    const first = await ctx.services.payments.createCharge({ dealId: deal.id, kind: "full" });
    expect(first.replayed).toBe(false);
    expect(first.payment.amountCents).toBe(29_700);
    expect(first.payment.status).toBe("pending");
    const second = await ctx.services.payments.createCharge({ dealId: deal.id, kind: "full" });
    expect(second.replayed).toBe(true);
    expect(second.payment.id).toBe(first.payment.id);
  });

  it("confirma somente com valor correto e avança o negócio", async () => {
    const { deal } = createDealAtAwaitingPayment("full");
    const { payment } = await ctx.services.payments.createCharge({ dealId: deal.id, kind: "full" });
    ctx.gateway.markPaid(payment.externalId!);
    const synced = await ctx.services.payments.syncStatus(payment.id);
    expect(synced.changed).toBe(true);
    expect(synced.payment.status).toBe("confirmed");
    expect(synced.payment.confirmedBy).toBe("gateway");
    const updated = ctx.services.deals.get(deal.id);
    expect(updated.paidCents).toBe(29_700);
    expect(updated.stage).toBe("paid");
  });

  it("não confirma com valor divergente e abre tarefa de revisão", async () => {
    const { deal } = createDealAtAwaitingPayment("full");
    const { payment } = await ctx.services.payments.createCharge({ dealId: deal.id, kind: "full" });
    const result = ctx.services.payments.confirmFromVerifiedGatewayEvent({
      gatewayEventId: "evt_mismatch",
      externalId: payment.externalId!,
      amountCents: 100,
    });
    expect(result.outcome).toBe("amount_mismatch");
    expect(ctx.services.payments.getPayment(payment.id).status).toBe("pending");
    expect(ctx.services.tasks.list({ type: "payment.review_mismatch" })).toHaveLength(1);
    expect(ctx.services.deals.get(deal.id).paidCents).toBe(0);
  });

  it("ignora evento de pagamento desconhecido", () => {
    const result = ctx.services.payments.confirmFromVerifiedGatewayEvent({
      gatewayEventId: "evt_unknown",
      externalId: "nao_existe",
      amountCents: 29_700,
    });
    expect(result.outcome).toBe("unknown_payment");
  });

  it("processa entrada e saldo da modalidade parcelada", async () => {
    const { deal } = createDealAtAwaitingPayment("deposit_balance");
    const deposit = await ctx.services.payments.createCharge({ dealId: deal.id, kind: "deposit" });
    ctx.gateway.markPaid(deposit.payment.externalId!);
    await ctx.services.payments.syncStatus(deposit.payment.id);
    let updated = ctx.services.deals.get(deal.id);
    expect(updated.paidCents).toBe(14_850);
    expect(updated.stage).toBe("deposit_paid");

    ctx.services.deals.transition(deal.id, "in_production");
    ctx.services.deals.transition(deal.id, "client_review");
    ctx.services.deals.setClientApproval(deal.id, true);
    ctx.services.deals.transition(deal.id, "awaiting_balance");

    const balance = await ctx.services.payments.createCharge({ dealId: deal.id, kind: "balance" });
    ctx.gateway.markPaid(balance.payment.externalId!);
    await ctx.services.payments.syncStatus(balance.payment.id);
    updated = ctx.services.deals.get(deal.id);
    expect(updated.paidCents).toBe(29_700);
    expect(updated.stage).toBe("paid_in_full");
  });

  it("bloqueia cobrança de saldo sem aprovação", async () => {
    const { deal } = createDealAtAwaitingPayment("deposit_balance");
    await expect(
      ctx.services.payments.createCharge({ dealId: deal.id, kind: "balance" }),
    ).rejects.toThrow(/aprovação/);
  });

  it("bloqueia publicação definitiva sem quitação", () => {
    const { deal } = createDealAtAwaitingPayment("full");
    expect(() => ctx.services.deals.transition(deal.id, "paid")).toThrow(/não confirmado/);
  });
});
