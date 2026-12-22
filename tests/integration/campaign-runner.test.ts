import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { campaignLeads } from "../../src/db/schema.js";
import { brandFixture, siteContentFixture } from "../helpers/fixtures.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

describe("campanha comercial (funil orientado a conversas reais)", () => {
  let ctx: TestServices;
  let phoneSeq = 0;

  beforeEach(() => {
    phoneSeq = 0;
    ctx = createTestServices();
  });

  afterEach(() => {
    ctx.close();
  });

  function nextPhone(): string {
    phoneSeq += 1;
    return `1199999${String(phoneSeq).padStart(4, "0")}`;
  }

  function startCampaign(goal = 30, limits?: Record<string, number>) {
    return ctx.services.campaignRunner.start({
      name: `Campanha ${goal}`,
      targetCity: "Campinas",
      targetSegment: "barbearia",
      goalConversations: goal,
      ...(limits ? { limits } : {}),
    });
  }

  function createLead(overrides: { phone?: string; authorized?: boolean; companyName?: string } = {}) {
    const phone = overrides.phone ?? nextPhone();
    return ctx.services.leads.upsert({
      companyName: overrides.companyName ?? `Empresa ${phone}`,
      phone,
      source: "manual",
      contactAuthorized: overrides.authorized ?? false,
      ...(overrides.authorized ? { consentSource: "teste" } : {}),
    });
  }

  function setStage(campaignId: string, leadId: string, stage: string, establishedAt?: number) {
    ctx.services.ctx.db
      .update(campaignLeads)
      .set({
        stage,
        checkpointJson: JSON.stringify({
          stage,
          evidence: {},
          note: null,
          updatedAt: Date.now(),
          history: [{ stage, at: Date.now() }],
        }),
        ...(establishedAt ? { establishedAt } : {}),
        updatedAt: Date.now(),
      })
      .where(and(eq(campaignLeads.campaignId, campaignId), eq(campaignLeads.leadId, leadId)))
      .run();
  }

  function sendOutbound(leadId: string, body = "Olá! Conheça a demonstração do seu site."): string {
    const conversation = ctx.services.conversations.ensureConversation(leadId);
    const queued = ctx.services.conversations.queueReply({ conversationId: conversation.id, body });
    ctx.services.conversations.beginSend(queued.message.id);
    ctx.services.conversations.markMessageSent(queued.message.id, `ext_${queued.message.id}`);
    return queued.message.id;
  }

  function receiveInbound(leadId: string, body: string, externalId = `in_${Date.now()}_${Math.random()}`) {
    const result = ctx.services.conversations.ingestInbound({ leadId, externalId, body });
    return result.message;
  }

  it("inicia campanha interpretando a meta como conversas e expõe o playbook", () => {
    const { campaign, playbook, goal } = startCampaign(30);
    expect(goal).toBe(30);
    expect(campaign.goalConversations).toBe(30);
    expect(campaign.goalKind).toBe("conversations");
    expect(playbook.find((entry) => entry.stage === "company_found")?.tools).toContain("campaign_next_batch");
    expect(playbook.find((entry) => entry.stage === "demo_site_created")?.rules?.join(" ")).toMatch(/autorização/i);
  });

  it("adiciona leads com deduplicação por campanha", () => {
    const { campaign } = startCampaign();
    const lead = createLead();
    expect(ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] }).added).toEqual([lead.id]);
    expect(ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] }).existing).toEqual([lead.id]);
    const actions = ctx.services.campaignRunner.nextActions({ campaignId: campaign.id });
    expect(actions.actions[0]).toMatchObject({ leadId: lead.id, stage: "company_found", nextStage: "company_qualified" });
  });

  it("recusa checkpoint sem evidência real", () => {
    const { campaign } = startCampaign();
    const lead = createLead();
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "company_qualified" });
    ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "whatsapp_identified" });
    expect(() =>
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "whatsapp_validated" }),
    ).toThrow(/Evidências ausentes/);
  });

  it("recusa pular etapas", () => {
    const { campaign } = startCampaign();
    const lead = createLead();
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    expect(() =>
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "contact_authorized" }),
    ).toThrow(/Transição de campanha inválida/);
  });

  it("avança com WhatsApp validado e autorização registrada (evidências reais)", () => {
    const { campaign } = startCampaign();
    const lead = createLead();
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    const advance = (stage: Parameters<typeof ctx.services.campaignRunner.checkpoint>[0]["stage"]) =>
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage });

    advance("company_qualified");
    advance("whatsapp_identified");
    ctx.services.whatsappVerification.recordCheck({ leadId: lead.id, phone: lead.phoneE164!, registered: true });
    advance("whatsapp_validated");
    ctx.services.leads.setContactAuthorization(lead.id, true, "cliente autorizou por telefone");
    advance("contact_authorized");

    const progress = ctx.services.campaignRunner.progress(campaign.id);
    expect(progress.counts.contact_authorized).toBe(1);
    expect(progress.established).toBe(0);
  });

  it("não reutiliza evidência produzida antes da campanha", () => {
    let now = 1_000;
    ctx.close();
    ctx = createTestServices({ clock: () => now });
    const lead = createLead();
    ctx.services.brand.upsert(lead.id, brandFixture());
    ctx.services.brand.validate(lead.id);

    now = 2_000;
    const { campaign } = startCampaign();
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    setStage(campaign.id, lead.id, "contact_authorized");

    now = 2_100;
    expect(() =>
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "visual_identity_analyzed" }),
    ).toThrow(/Evidências ausentes/);

    now = 2_200;
    ctx.services.brand.upsert(lead.id, brandFixture({ style: "minimal" }));
    expect(
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "visual_identity_analyzed" })
        .advanced,
    ).toBe(true);
  });

  it("conta a fila inteira independentemente da paginação e exclui atendimento humano", () => {
    const { campaign } = startCampaign();
    const ids = [createLead(), createLead(), createLead()].map((lead) => lead.id);
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: ids });

    const page = ctx.services.campaignRunner.nextActions({ campaignId: campaign.id, limit: 1 });
    expect(page.remaining).toBe(3);
    expect(page.actions).toHaveLength(1);
    expect(page.codexQueue).toBe(3);

    const conversation = ctx.services.conversations.ensureConversation(ids[0]!);
    ctx.services.conversations.handoffToHuman(conversation.id, "teste");
    const after = ctx.services.campaignRunner.nextActions({ campaignId: campaign.id, limit: 1 });
    expect(after.waitingHuman).toBe(1);
    expect(after.codexQueue).toBe(2);
  });

  it("bloqueia e retoma lead preservando o checkpoint", () => {
    const { campaign } = startCampaign();
    const lead = createLead();
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });

    ctx.services.campaignRunner.blockLead({ campaignId: campaign.id, leadId: lead.id, reason: "sem telefone" });
    const actions = ctx.services.campaignRunner.nextActions({ campaignId: campaign.id });
    expect(actions.blocked).toBe(1);
    expect(actions.actions).toHaveLength(0);
    expect(() =>
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "company_qualified" }),
    ).toThrow(/bloqueado/);
    expect(ctx.services.campaignRunner.progress(campaign.id).blocked).toBe(1);

    ctx.services.campaignRunner.resumeLead({ campaignId: campaign.id, leadId: lead.id });
    expect(ctx.services.campaignRunner.nextActions({ campaignId: campaign.id }).actions).toHaveLength(1);
  });

  it("exige auditoria de envio das instruções PIX", () => {
    const { campaign } = startCampaign();
    const lead = createLead({ authorized: true });
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    setStage(campaign.id, lead.id, "proposal_accepted");

    expect(() =>
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "pix_sent" }),
    ).toThrow(/Evidências ausentes/);

    const deal = ctx.services.deals.create({ leadId: lead.id, modality: "full" });
    ctx.services.payments.registerInstructionsSent({ dealId: deal.id });
    expect(
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "pix_sent" }).advanced,
    ).toBe(true);
  });

  it("permite encerrar como descartado e remove das próximas ações", () => {
    const { campaign } = startCampaign();
    const lead = createLead();
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    const result = ctx.services.campaignRunner.checkpoint({
      campaignId: campaign.id,
      leadId: lead.id,
      stage: "discarded",
      note: "empresa encerrada",
    });
    expect(result.advanced).toBe(true);
    expect(ctx.services.campaignRunner.progress(campaign.id).lost).toBe(1);
    expect(ctx.services.campaignRunner.nextActions({ campaignId: campaign.id }).actions).toHaveLength(0);
  });

  it("bloqueia desenvolvimento de site antes de WhatsApp validado e autorização", () => {
    const { campaign } = startCampaign();
    const lead = createLead({ authorized: false });
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    ctx.services.brand.upsert(lead.id, brandFixture());
    ctx.services.brand.validate(lead.id);
    expect(() =>
      ctx.services.siteFactory.create({
        leadId: lead.id,
        content: siteContentFixture(),
      }),
    ).toThrow(/valide o WhatsApp/i);
  });

  it("libera desenvolvimento de site após autorização registrada", () => {
    const { campaign } = startCampaign();
    const lead = createLead({ authorized: true });
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    setStage(campaign.id, lead.id, "contact_authorized");
    ctx.services.whatsappVerification.recordCheck({ leadId: lead.id, phone: lead.phoneE164!, registered: true });
    ctx.services.brand.upsert(lead.id, brandFixture());
    ctx.services.brand.validate(lead.id);
    const site = ctx.services.siteFactory.create({ leadId: lead.id, content: siteContentFixture() });
    expect(site.leadId).toBe(lead.id);
  });

  it("sugere resposta honesta de identidade na caixa de retomada", () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Cliente Perguntou Identidade",
      phone: "11988886666",
      source: "whatsapp_inbound",
      classification: "business",
      contactAuthorized: true,
    });
    ctx.services.conversations.ensureConversation(lead.id);
    ctx.services.conversations.ingestInbound({ leadId: lead.id, externalId: "wamid.identity", body: "É você, Rafael?" });

    const inbox = ctx.services.campaignRunner.negotiationInbox();
    expect(inbox).toHaveLength(1);
    expect(inbox[0]?.identityDisclosure?.kind).toBe("is_rafael");
    expect(inbox[0]?.suggestedAction).toMatch(/identidade/i);
    expect(inbox[0]?.suggestedAction).toMatch(/automa/i);
    expect(inbox[0]?.suggestedAction).not.toMatch(/aqui é o Rafael/i);
  });

  it("negotiation inbox agrega conversas comerciais não lidas", () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Cliente Interessado",
      phone: "11988887777",
      source: "whatsapp_inbound",
      classification: "business",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    ctx.services.conversations.ingestInbound({ leadId: lead.id, externalId: "wamid.1", body: "Oi, tenho interesse" });

    const inbox = ctx.services.campaignRunner.negotiationInbox();
    expect(inbox).toHaveLength(1);
    expect(inbox[0]?.conversationId).toBe(conversation.id);
    expect(inbox[0]?.recentMessages[0]?.body).toBe("Oi, tenho interesse");
    expect(inbox[0]?.suggestedAction).toBeTruthy();
  });
});
