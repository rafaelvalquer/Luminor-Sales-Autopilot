import { and, eq } from "drizzle-orm";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { campaignLeads } from "../../src/db/schema";
import { startOutboundWorker } from "../../src/integrations/whatsapp/outbound-worker.js";
import { createServices } from "../../src/services/app.js";
import { FakeCommunicationChannel } from "../helpers/fake-channel.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

const silentLogger = pino({ level: "silent" });

/**
 * Campanha integrada CONTROLADA (fonte/canal fake) com 36 leads.
 * Não é homologação real: comprova o comportamento do orquestrador,
 * a contabilização e a continuidade após falhas e reinício.
 */
describe("campanha integrada de 30 conversas (controlada)", () => {
  let ctx: TestServices;
  let channel: FakeCommunicationChannel;
  let phoneSeq = 0;

  beforeEach(() => {
    phoneSeq = 0;
    ctx = createTestServices();
    channel = new FakeCommunicationChannel();
    ctx.services.settings.setOutreachAutonomy(
      { enabled: true, grantedBy: "Rafael", maxPerHour: 100, maxPerDay: 500 },
      "test",
    );
  });

  afterEach(() => {
    ctx.close();
  });

  function nextPhone(): string {
    phoneSeq += 1;
    return `1166666${String(phoneSeq).padStart(4, "0")}`;
  }

  function createLead(kind: "interested" | "auto" | "refuser" | "unauthorized" | "invalid" | "dnc") {
    const phone = nextPhone();
    const lead = ctx.services.leads.upsert({
      companyName: `Empresa ${kind} ${phone}`,
      phone,
      whatsappId: phone,
      source: "manual",
      contactAuthorized: kind !== "unauthorized",
      consentSource: kind !== "unauthorized" ? "teste controlado" : undefined,
    });
    if (kind !== "unauthorized") {
      ctx.services.whatsappVerification.recordCheck({
        leadId: lead.id,
        phone: lead.phoneE164!,
        registered: kind !== "invalid",
      });
    }
    if (kind === "dnc") ctx.services.leads.markDoNotContact(lead.id, "pediu para não contatar");
    return lead;
  }

  function setStage(campaignId: string, leadId: string, stage: string) {
    ctx.services.ctx.db
      .update(campaignLeads)
      .set({
        stage,
        checkpointJson: JSON.stringify({ stage, evidence: {}, note: null, updatedAt: Date.now(), history: [] }),
        updatedAt: Date.now(),
      })
      .where(and(eq(campaignLeads.campaignId, campaignId), eq(campaignLeads.leadId, leadId)))
      .run();
  }

  function receive(leadId: string, body: string, externalId = `in_${Math.random()}`) {
    const result = ctx.services.conversations.ingestInbound({ leadId, externalId, body });
    if (!result.duplicate) ctx.services.campaignRunner.recordInboundMessage({ leadId, messageId: result.message.id });
    return result;
  }

  it("processa 36 leads, continua após inválidos, conta 30 conversas e retoma após reinício", async () => {
    const { campaign } = ctx.services.campaignRunner.start({
      name: "Busque 30 clientes (controlado)",
      targetCity: "Campinas",
      targetSegment: "barbearia",
      goalConversations: 30,
      limits: { maxOutreach: 80, maxAttemptsPerLead: 3 },
    });

    const leads = [
      ...Array.from({ length: 30 }, () => createLead("interested")),
      createLead("auto"),
      createLead("refuser"),
      createLead("refuser"),
      createLead("unauthorized"),
      createLead("invalid"),
      createLead("dnc"),
    ];
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: leads.map((lead) => lead.id) });
    for (const lead of leads.slice(0, 33)) setStage(campaign.id, lead.id, "demo_site_published");

    const items = leads.map((lead) => ({
      leadId: lead.id,
      body: `Olá! Aqui é da Luminor Software. Preparei uma proposta de site para ${lead.companyName}. Posso te mostrar?`,
    }));
    const first = ctx.services.campaignRunner.outreachBatch({ items: items.slice(0, 20) });
    const second = ctx.services.campaignRunner.outreachBatch({ items: items.slice(20) });
    const results = [...first.results, ...second.results];
    expect(results.filter((result) => result.ok)).toHaveLength(33);
    expect(results.filter((result) => !result.ok)).toHaveLength(3);
    const failures = [...first.failures, ...second.failures];
    expect(failures.some((failure) => failure.recorded.some((row) => row.outcome === "awaiting_consent"))).toBe(true);
    expect(failures.some((failure) => failure.recorded.some((row) => row.outcome === "invalid_contact"))).toBe(true);
    expect(failures.some((failure) => failure.recorded.some((row) => row.outcome === "refused"))).toBe(true);

    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      let sent = 0;
      for (let i = 0; i < 60; i += 1) {
        const outcome = await worker.runOnce();
        if (outcome === "idle") break;
        if (outcome === "sent") sent += 1;
      }
      expect(sent).toBe(33);
    } finally {
      worker.stop();
    }
    expect(channel.sent).toHaveLength(33);

    // Interesse humano: 30 conversas. Duplicidade em uma delas não conta duas vezes.
    for (const lead of leads.slice(0, 30)) receive(lead.id, "Quanto custa o site? Tenho interesse.");
    receive(leads[0]!.id, "Quanto custa o site? Tenho interesse.", "dup_fixed");
    receive(leads[0]!.id, "Quanto custa o site? Tenho interesse.", "dup_fixed"); // duplicada pelo externalId
    receive(leads[30]!.id, "Olá! Esta é uma resposta automática. Retornaremos em breve.");
    receive(leads[31]!.id, "Não tenho interesse, obrigado.");
    receive(leads[32]!.id, "Não tenho interesse, obrigado.");

    const progress = ctx.services.campaignRunner.progress(campaign.id);
    expect(progress.established).toBe(30);
    expect(progress.goal.goalReached).toBe(true);
    expect(progress.refused).toBeGreaterThanOrEqual(3); // 2 recusas + DNC
    expect(progress.invalidContacts).toBe(1);
    expect(progress.blocked).toBe(1); // aguardando consentimento

    const control = ctx.services.campaignRunner.control(campaign.id);
    expect(control.status).toBe("goal_reached");
    expect(control.goal.shouldSearchMore).toBe(false);

    // Reinício: outro contêiner de serviços sobre o mesmo SQLite.
    const secondProcess = createServices({ db: ctx.handle.db });
    expect(secondProcess.campaignRunner.progress(campaign.id).established).toBe(30);
    expect(secondProcess.campaignRunner.sync(campaign.id).advanced).toBeGreaterThanOrEqual(0);

    // Meta atingida NÃO encerra negociação existente.
    setStage(campaign.id, leads[0]!.id, "negotiating");
    const actions = ctx.services.campaignRunner.nextActions({ campaignId: campaign.id, limit: 50 });
    expect(actions.actions.some((action) => action.leadId === leads[0]!.id)).toBe(true);

    // Pagamento informado transfere para Rafael e para a negociação automatizada.
    const conversation = ctx.services.conversations.ensureConversation(leads[0]!.id);
    const deal = ctx.services.deals.create({ leadId: leads[0]!.id, modality: "full" });
    ctx.services.deals.transition(deal.id, "proposal_sent");
    ctx.services.deals.transition(deal.id, "contract_signed");
    ctx.services.deals.transition(deal.id, "awaiting_payment");
    ctx.services.payments.registerInstructionsSent({ dealId: deal.id });
    const reported = ctx.services.payments.reportReceived({ dealId: deal.id, conversationId: conversation.id, note: "pix enviado" });
    expect(reported.payment.status).toBe("reported");
    expect(ctx.services.conversations.getConversation(conversation.id).status).toBe("human");
    expect(ctx.services.handoffs.list({ status: "pending" }).length).toBeGreaterThanOrEqual(1);

    // Após reinício/reaplicação, a primeira abordagem não é duplicada.
    const duplicateAttempt = ctx.services.campaignRunner.outreachBatch({
      items: [{ leadId: leads[1]!.id, body: "Nova tentativa indevida" }],
    });
    expect(duplicateAttempt.results[0]?.ok).toBe(false);
    if (duplicateAttempt.results[0] && !duplicateAttempt.results[0].ok) {
      expect(duplicateAttempt.results[0].code).toBe("prior_outreach_exists");
    }
  }, 120_000);
});
