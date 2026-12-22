import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAdminAuthorization, type AdminAuthorization } from "../../src/services/admin-authorization.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

const ADMIN_TOKEN = "test-admin-token-123456";

function adminAuth(actor = "human:test"): AdminAuthorization {
  return createAdminAuthorization({ actor, token: ADMIN_TOKEN, expectedToken: ADMIN_TOKEN });
}

describe("financeiro PIX manual (integração SQLite)", () => {
  let ctx: TestServices;

  beforeEach(() => {
    ctx = createTestServices();
  });

  afterEach(() => {
    ctx.close();
  });

  function setup(modality: "full" | "deposit_balance") {
    const lead = ctx.services.leads.upsert({
      companyName: "Empresa PIX",
      phone: "11999990000",
      source: "manual",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const deal = ctx.services.deals.create({ leadId: lead.id, modality });
    ctx.services.deals.transition(deal.id, "proposal_sent");
    ctx.services.deals.transition(deal.id, "contract_signed");
    ctx.services.deals.transition(deal.id, "awaiting_payment");
    return { lead, conversation, deal: ctx.services.deals.get(deal.id) };
  }

  it("expõe condições de pagamento com a chave PIX local", () => {
    const conditions = ctx.services.payments.conditions();
    expect(conditions.pix).toEqual({ keyType: "PHONE", key: "+5511999999999", configured: true });
    expect(conditions.product.firstYearCents).toBe(29_700);
    expect(conditions.rules.join(" ")).toMatch(/Rafael/);
    expect(conditions.rules.join(" ")).toMatch(/desconto/i);
  });

  it("não permite preparar PIX sem chave configurada", () => {
    const bare = createTestServices({ pixKey: "" });
    try {
      const lead = bare.services.leads.upsert({ companyName: "Sem PIX", source: "manual" });
      const deal = bare.services.deals.create({ leadId: lead.id, modality: "full" });
      expect(() => bare.services.payments.preparePixMessage({ dealId: deal.id })).toThrow(/Chave PIX/);
    } finally {
      bare.close();
    }
  });

  it("prepara mensagem PIX com valores oficiais sem alterar estado", () => {
    const { deal } = setup("full");
    const message = ctx.services.payments.preparePixMessage({ dealId: deal.id });
    expect(message.text).toContain("+5511999999999");
    expect(message.text).toContain("R$ 297,00");
    expect(message.text).toMatch(/manualmente/);
    expect(ctx.services.payments.list({ dealId: deal.id })).toHaveLength(0);
  });

  it("registra envio de instruções de forma idempotente", () => {
    const { deal } = setup("full");
    const first = ctx.services.payments.registerInstructionsSent({ dealId: deal.id });
    expect(first.payment.status).toBe("pending");
    expect(first.payment.amountCents).toBe(29_700);
    const second = ctx.services.payments.registerInstructionsSent({ dealId: deal.id });
    expect(second.payment.id).toBe(first.payment.id);
  });

  it("registra pagamento informado e transfere para humano sem confirmar dinheiro", () => {
    const { deal, conversation } = setup("full");
    ctx.services.payments.registerInstructionsSent({ dealId: deal.id });
    const result = ctx.services.payments.reportReceived({
      dealId: deal.id,
      conversationId: conversation.id,
      note: "Fiz o pix",
      proofPath: "data/proofs/comprovante.png",
    });

    expect(result.payment.status).toBe("reported");
    expect(result.payment.confirmedAt).toBeNull();
    expect(ctx.services.deals.get(deal.id).paidCents).toBe(0);
    expect(result.task.type).toBe("payment.confirm_manual");

    const conversationAfter = ctx.services.conversations.getConversation(conversation.id);
    expect(conversationAfter.status).toBe("human");
    expect(conversationAfter.assignedTo).toBe("human");

    expect(result.summary.companyName).toBe("Empresa PIX");
    expect(result.summary.proofReceived).toBe(true);
    expect(result.summary.pendingItems.join(" ")).toMatch(/Confirmar manualmente/);

    expect(() =>
      ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" }),
    ).toThrow(/humano/);

    // Segundo informe atualiza a mesma transferência e não duplica tarefas.
    const again = ctx.services.payments.reportReceived({ dealId: deal.id, conversationId: conversation.id });
    expect(again.handoff.id).toBe(result.handoff.id);
    expect(ctx.services.handoffs.list()).toHaveLength(1);
    expect(ctx.services.tasks.list({ type: "payment.confirm_manual" })).toHaveLength(1);
  });

  it("administrador confirma o recebimento e o negócio avança", () => {
    const { deal, conversation } = setup("full");
    ctx.services.payments.registerInstructionsSent({ dealId: deal.id });
    const reported = ctx.services.payments.reportReceived({ dealId: deal.id, conversationId: conversation.id });

    const confirmed = ctx.services.payments.adminConfirmPayment({
      paymentId: reported.payment.id,
      authorization: adminAuth(),
      note: "Extrato conferido",
    });
    expect(confirmed.status).toBe("confirmed");
    expect(confirmed.confirmedAmountCents).toBe(29_700);
    expect(confirmed.confirmedBy).toBe("human:test");

    const dealAfter = ctx.services.deals.get(deal.id);
    expect(dealAfter.paidCents).toBe(29_700);
    expect(dealAfter.stage).toBe("paid");
    expect(ctx.services.handoffs.get(reported.handoff.id).status).toBe("accepted");
  });

  it("administrador rejeita a confirmação sem quitar o negócio", () => {
    const { deal, conversation } = setup("full");
    ctx.services.payments.registerInstructionsSent({ dealId: deal.id });
    const reported = ctx.services.payments.reportReceived({ dealId: deal.id, conversationId: conversation.id });

    const rejected = ctx.services.payments.adminRejectPayment({
      paymentId: reported.payment.id,
      reason: "Comprovante ilegível",
      authorization: adminAuth(),
    });
    expect(rejected.status).toBe("rejected");
    expect(ctx.services.deals.get(deal.id).paidCents).toBe(0);
    expect(ctx.services.tasks.list({ type: "payment.rejection_followup" })).toHaveLength(1);
  });

  it("processa entrada e saldo com confirmação manual", () => {
    const { deal, conversation } = setup("deposit_balance");
    const deposit = ctx.services.payments.registerInstructionsSent({ dealId: deal.id, kind: "deposit" });
    expect(deposit.payment.amountCents).toBe(14_850);

    const reportedDeposit = ctx.services.payments.reportReceived({ dealId: deal.id, conversationId: conversation.id });
    ctx.services.payments.adminConfirmPayment({ paymentId: reportedDeposit.payment.id, authorization: adminAuth() });

    let dealAfter = ctx.services.deals.get(deal.id);
    expect(dealAfter.paidCents).toBe(14_850);
    expect(dealAfter.stage).toBe("deposit_paid");
    expect(ctx.services.payments.balanceDue(deal.id).balanceDueCents).toBe(14_850);

    ctx.services.deals.transition(deal.id, "in_production");
    ctx.services.deals.transition(deal.id, "client_review");
    ctx.services.deals.setClientApproval(deal.id, true);
    ctx.services.deals.transition(deal.id, "awaiting_balance");
    ctx.services.conversations.returnToCodex(conversation.id, "human:test");

    const balance = ctx.services.payments.registerInstructionsSent({ dealId: deal.id, kind: "balance" });
    expect(balance.payment.amountCents).toBe(14_850);

    const reportedBalance = ctx.services.payments.reportReceived({ dealId: deal.id, conversationId: conversation.id });
    ctx.services.payments.adminConfirmPayment({ paymentId: reportedBalance.payment.id, authorization: adminAuth() });

    dealAfter = ctx.services.deals.get(deal.id);
    expect(dealAfter.paidCents).toBe(29_700);
    expect(dealAfter.stage).toBe("paid_in_full");
  });

  it("bloqueia registro de saldo sem aprovação do cliente", () => {
    const { deal } = setup("deposit_balance");
    expect(() =>
      ctx.services.payments.adminRegisterBalancePayment({ dealId: deal.id, authorization: adminAuth() }),
    ).toThrow(/provação/i);
  });

  it("lista vendas aguardando confirmação", () => {
    const { deal, conversation } = setup("full");
    ctx.services.payments.registerInstructionsSent({ dealId: deal.id });
    ctx.services.payments.reportReceived({ dealId: deal.id, conversationId: conversation.id });
    const awaiting = ctx.services.payments.listAwaitingConfirmation();
    expect(awaiting).toHaveLength(1);
    expect(awaiting[0]?.companyName).toBe("Empresa PIX");
    expect(awaiting[0]?.reportedCents).toBe(29_700);
  });

  it("bloqueia confirmação administrativa sem autorização humana válida", () => {
    const { deal, conversation } = setup("full");
    ctx.services.payments.registerInstructionsSent({ dealId: deal.id });
    const reported = ctx.services.payments.reportReceived({ dealId: deal.id, conversationId: conversation.id });
    expect(() =>
      ctx.services.payments.adminConfirmPayment({
        paymentId: reported.payment.id,
        authorization: {} as never,
      }),
    ).toThrow(/autoriza/i);
    expect(ctx.services.payments.getPayment(reported.payment.id).status).toBe("reported");
    expect(ctx.services.deals.get(deal.id).paidCents).toBe(0);
  });

  it("exige domínio e HTTPS na publicação e entrega definitivas", () => {
    const { deal, conversation } = setup("full");
    ctx.services.payments.registerInstructionsSent({ dealId: deal.id });
    const reported = ctx.services.payments.reportReceived({ dealId: deal.id, conversationId: conversation.id });
    ctx.services.payments.adminConfirmPayment({ paymentId: reported.payment.id, authorization: adminAuth() });

    ctx.services.deals.transition(deal.id, "in_production");
    ctx.services.deals.transition(deal.id, "client_review");
    ctx.services.deals.transition(deal.id, "paid_in_full");

    expect(() => ctx.services.deals.transition(deal.id, "published")).toThrow(/Publicação definitiva bloqueada/);

    const domain = ctx.services.domains.register({
      leadId: conversation.leadId,
      fqdn: "empresa-pix.com.br",
      actor: "human:test",
    });
    ctx.services.domains.linkNetlify(domain.id, true, "human:test");
    ctx.services.domains.setHttpsValid(domain.id, true, "human:test");

    expect(ctx.services.deals.transition(deal.id, "published").stage).toBe("published");
    expect(ctx.services.deals.transition(deal.id, "delivered").stage).toBe("delivered");
  });
});
