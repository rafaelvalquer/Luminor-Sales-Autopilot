import { and, eq } from "drizzle-orm";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { campaignLeads, campaigns } from "../../src/db/schema.js";
import { ingestWhatsAppMessage } from "../../src/integrations/whatsapp/ingestion.js";
import { startOutboundWorker } from "../../src/integrations/whatsapp/outbound-worker.js";
import type { ProspectCompany, ProspectingSource } from "../../src/integrations/prospecting/source.js";
import { createServices } from "../../src/services/app.js";
import { FakeCommunicationChannel } from "../helpers/fake-channel.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

const silentLogger = pino({ level: "silent" });

function fakeSource(companies: ProspectCompany[]): ProspectingSource & { calls: number } {
  const source = {
    id: "fake_source",
    label: "Fonte fake",
    requiresNetwork: false,
    calls: 0,
    async search(query: { limit: number }) {
      source.calls += 1;
      return companies.slice(0, query.limit);
    },
  };
  return source;
}

describe("contabilização de contatos reais", () => {
  let ctx: TestServices;
  let phoneSeq = 0;
  let mediaDir: string;

  beforeEach(() => {
    phoneSeq = 0;
    ctx = createTestServices();
    mediaDir = mkdtempSync(join(tmpdir(), "luminor-automation-"));
  });

  afterEach(() => {
    ctx.close();
    rmSync(mediaDir, { recursive: true, force: true });
  });

  function nextPhone(): string {
    phoneSeq += 1;
    return `1188888${String(phoneSeq).padStart(4, "0")}`;
  }

  function startCampaign(goal = 1, limits?: Record<string, number>) {
    return ctx.services.campaignRunner.start({
      name: `Campanha ${goal}`,
      targetCity: "Sorocaba",
      targetSegment: "padaria",
      goalConversations: goal,
      ...(limits ? { limits } : {}),
    });
  }

  function createLead(overrides: { phone?: string; authorized?: boolean } = {}) {
    return ctx.services.leads.upsert({
      companyName: `Empresa ${overrides.phone ?? nextPhone()}`,
      phone: overrides.phone ?? nextPhone(),
      source: "manual",
      contactAuthorized: overrides.authorized ?? true,
      consentSource: "teste",
    });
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

  function sendOutbound(leadId: string): string {
    const conversation = ctx.services.conversations.ensureConversation(leadId);
    const queued = ctx.services.conversations.queueReply({
      conversationId: conversation.id,
      body: "Olá! Preparei uma demonstração do site da sua empresa.",
    });
    ctx.services.conversations.beginSend(queued.message.id);
    ctx.services.conversations.markMessageSent(queued.message.id, `ext_${queued.message.id}`);
    ctx.services.tasks.complete(queued.task.id, { simulated: true });
    return queued.message.id;
  }

  function receive(leadId: string, body: string, externalId = `in_${Math.random()}`) {
    const result = ctx.services.conversations.ingestInbound({ leadId, externalId, body });
    if (!result.duplicate) {
      ctx.services.campaignRunner.recordInboundMessage({ leadId, messageId: result.message.id });
    }
    return result;
  }

  function seedAwaiting() {
    const { campaign } = startCampaign(1);
    const lead = createLead();
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    setStage(campaign.id, lead.id, "awaiting_response");
    sendOutbound(lead.id);
    return { campaign, lead };
  }

  it("resposta automática NÃO conta como contato", () => {
    const { campaign, lead } = seedAwaiting();
    receive(lead.id, "Olá! Esta é uma mensagem automática. Retornaremos em breve.");
    const progress = ctx.services.campaignRunner.progress(campaign.id);
    expect(progress.established).toBe(0);
    expect(progress.awaitingResponse).toBe(1);
  });

  it("ausência e bot NÃO contam como contato", () => {
    const { campaign, lead } = seedAwaiting();
    receive(lead.id, "Estou de férias, retorno em 10 dias.");
    receive(lead.id, "Sou um assistente virtual da empresa.");
    expect(ctx.services.campaignRunner.progress(campaign.id).established).toBe(0);
  });

  it("recusa não conta e encerra a abordagem como recusada", () => {
    const { campaign, lead } = seedAwaiting();
    receive(lead.id, "Não tenho interesse, obrigado.");
    const progress = ctx.services.campaignRunner.progress(campaign.id);
    expect(progress.established).toBe(0);
    expect(progress.refused).toBe(1);
    expect(progress.counts.refused).toBe(1);
  });

  it("opt-out marca do_not_contact e não conta", () => {
    const { campaign, lead } = seedAwaiting();
    receive(lead.id, "Pare de me mandar mensagens, por favor.");
    expect(ctx.services.leads.get(lead.id).doNotContact).toBe(true);
    expect(ctx.services.campaignRunner.progress(campaign.id).established).toBe(0);
    expect(ctx.services.campaignRunner.progress(campaign.id).counts.refused).toBe(1);
  });

  it("número inválido vira contato inválido e não conta", () => {
    const { campaign, lead } = seedAwaiting();
    receive(lead.id, "Este número não existe no WhatsApp.");
    const progress = ctx.services.campaignRunner.progress(campaign.id);
    expect(progress.established).toBe(0);
    expect(progress.invalidContacts).toBe(1);
    expect(progress.counts.invalid_contact).toBe(1);
  });

  it("sem resposta: reconcilia para aguardando e não estabelece conversa", () => {
    const { campaign } = startCampaign(1);
    const lead = createLead();
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    setStage(campaign.id, lead.id, "outreach_sent");
    sendOutbound(lead.id);
    const result = ctx.services.campaignRunner.sync(campaign.id);
    expect(result.advanced).toBeGreaterThan(0);
    const progress = ctx.services.campaignRunner.progress(campaign.id);
    expect(progress.established).toBe(0);
    expect(progress.awaitingResponse).toBe(1);
  });

  it("interesse humano estabelece a conversa uma única vez por empresa", () => {
    const { campaign, lead } = seedAwaiting();
    receive(lead.id, "Quanto custa o site?");
    expect(ctx.services.campaignRunner.progress(campaign.id).established).toBe(1);
    receive(lead.id, "Tenho interesse, pode me mandar mais informações.");
    receive(lead.id, "Gostei da demonstração!");
    const progress = ctx.services.campaignRunner.progress(campaign.id);
    expect(progress.established).toBe(1);
    expect(progress.counts.conversation_established).toBe(1);
  });

  it("mensagem duplicada pelo id externo não conta duas vezes", () => {
    const { campaign, lead } = seedAwaiting();
    const first = ctx.services.conversations.ingestInbound({ leadId: lead.id, externalId: "dup_1", body: "Quanto custa?" });
    ctx.services.campaignRunner.recordInboundMessage({ leadId: lead.id, messageId: first.message.id });
    const second = ctx.services.conversations.ingestInbound({ leadId: lead.id, externalId: "dup_1", body: "Quanto custa?" });
    expect(second.duplicate).toBe(true);
    expect(ctx.services.campaignRunner.progress(campaign.id).established).toBe(1);
  });

  it("resposta neutra é humana mas não estabelece conversa", () => {
    const { campaign, lead } = seedAwaiting();
    receive(lead.id, "Oi, tudo bem?");
    const progress = ctx.services.campaignRunner.progress(campaign.id);
    expect(progress.established).toBe(0);
    expect(progress.counts.human_response_received).toBe(1);
  });

  it("meta atingida encerra aquisição mas mantém negociações abertas", () => {
    const { campaign, lead } = seedAwaiting();
    receive(lead.id, "Tenho interesse, quanto fica?");
    const control = ctx.services.campaignRunner.control(campaign.id);
    expect(control.goal.goalReached).toBe(true);
    expect(control.status).toBe("goal_reached");
    expect(control.nextStep).toMatch(/não iniciar novas oportunidades/i);

    setStage(campaign.id, lead.id, "negotiating");
    const actions = ctx.services.campaignRunner.nextActions({ campaignId: campaign.id });
    expect(actions.actions.some((action) => action.leadId === lead.id)).toBe(true);
  });

  it("retoma a campanha a partir do checkpoint persistido em outro processo", () => {
    const { campaign, lead } = seedAwaiting();
    receive(lead.id, "Quanto custa?");
    const second = createServices({ db: ctx.handle.db });
    const progress = second.campaignRunner.progress(campaign.id);
    expect(progress.established).toBe(1);
    expect(second.campaignRunner.control(campaign.id).goal.goalReached).toBe(true);
  });

  it("pesquisa em lotes contínuos, deduplica e respeita os limites", async () => {
    const source = fakeSource([
      {
        source: "fake_source",
        sourceId: "1",
        companyName: "Padaria Sem Site",
        phone: "11777770001",
        city: "Sorocaba",
        segment: "padaria",
        evidence: {},
      },
      {
        source: "fake_source",
        sourceId: "2",
        companyName: "Padaria Sem Telefone",
        city: "Sorocaba",
        segment: "padaria",
        evidence: {},
      },
      {
        source: "fake_source",
        sourceId: "3",
        companyName: "Empresa Já Contatada",
        phone: "11777770003",
        city: "Sorocaba",
        segment: "padaria",
        evidence: {},
      },
    ]);
    ctx.close();
    ctx = createTestServices({ prospectingSources: [source] });
    const existing = ctx.services.leads.upsert({
      companyName: "Empresa Já Contatada",
      phone: "11777770003",
      source: "manual",
      contactAuthorized: true,
      consentSource: "teste",
    });
    sendOutbound(existing.id);

    const { campaign } = startCampaign(5, { maxSearches: 1 });
    const batch = await ctx.services.campaignRunner.nextBatch({ campaignId: campaign.id, limit: 10 });
    expect(batch.searched).toBe(true);
    expect(batch.status).toBe("completed");
    expect(batch.found).toBe(3);
    expect(batch.qualified).toBe(1);
    expect(batch.registered).toBe(1);
    expect(batch.addedToCampaign).toBe(1);
    expect(batch.duplicates).toBe(1);
    expect(batch.skipped).toBe(2); // sem telefone + duplicata já contatada

    const second = await ctx.services.campaignRunner.nextBatch({ campaignId: campaign.id, limit: 10 });
    expect(second.searched).toBe(false);
    expect(source.calls).toBe(1);
    const control = ctx.services.campaignRunner.control(campaign.id);
    expect(control.outcome).toBe("limits_reached");
    expect(control.outcomeReason).toMatch(/Limites atingidos/);
  });

  it("ingestão real do WhatsApp aciona o funil da campanha", async () => {
    const { campaign, lead } = seedAwaiting();
    await ingestWhatsAppMessage(
      { services: ctx.services, mediaDir },
      {
        externalId: "wamid.real.1",
        chatId: `${lead.phoneE164!.replace(/\D/g, "")}@c.us`,
        fromPhone: lead.phoneE164!,
        body: "Quanto custa o site? Tenho interesse.",
        timestamp: Date.now(),
        isGroup: false,
      },
    );
    expect(ctx.services.campaignRunner.progress(campaign.id).established).toBe(1);
  });

  it("primeiro contato: cria conversa, worker envia e campanha avança para aguardando", async () => {
    const { campaign } = startCampaign(1);
    ctx.services.settings.setOutreachAutonomy({ enabled: true, grantedBy: "Rafael" }, "test");
    const lead = createLead({ authorized: true });
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    ctx.services.whatsappVerification.recordCheck({ leadId: lead.id, phone: lead.phoneE164!, registered: true });
    setStage(campaign.id, lead.id, "demo_site_published");

    const outreach = ctx.services.conversations.startOutreach({
      leadId: lead.id,
      body: "Olá! Aqui é da Luminor Software. Preparei uma proposta de site para sua empresa. Posso te mostrar?",
    });
    expect(outreach.existing).toBe(false);
    expect(ctx.services.conversations.list({}).length).toBe(1); // conversa criada do zero

    const channel = new FakeCommunicationChannel();
    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      expect(await worker.runOnce()).toBe("sent");
    } finally {
      worker.stop();
    }
    expect(channel.sent[0]?.text).toMatch(/Luminor Software/);
    const message = ctx.services.conversations.listMessages(outreach.conversation.id)[0];
    expect(message?.status).toBe("sent");
    expect(message?.externalId).toBe("fake_out_1");

    const progress = ctx.services.campaignRunner.progress(campaign.id);
    expect(progress.counts.awaiting_response).toBe(1);
    expect(progress.established).toBe(0);
  });

  it("worker bloqueia nova abordagem quando o limite de volume da campanha foi atingido", async () => {
    const { campaign, lead } = seedAwaiting();
    ctx.services.ctx.db
      .update(campaigns)
      .set({ limitsJson: JSON.stringify({ limits: { maxOutreach: 1 } }) })
      .where(eq(campaigns.id, campaign.id))
      .run();

    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const queued = ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Follow-up" });
    const channel = new FakeCommunicationChannel();
    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      expect(await worker.runOnce()).toBe("cancelled");
    } finally {
      worker.stop();
    }
    expect(channel.sent).toHaveLength(0);
    expect(ctx.services.conversations.getMessageStatus(queued.message.id)).toBe("cancelled");
  });
});
