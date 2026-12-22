import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { campaignLeads } from "../../src/db/schema.js";
import { brandFixture } from "../helpers/fixtures.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

describe("campanha comercial (checkpoints persistentes)", () => {
  let ctx: TestServices;

  beforeEach(() => {
    ctx = createTestServices();
  });

  afterEach(() => {
    ctx.close();
  });

  function startCampaign() {
    return ctx.services.campaignRunner.start({
      name: "Campanha 30",
      targetCity: "Campinas",
      targetSegment: "barbearia",
      goalLeads: 30,
    });
  }

  function createLeadWithBrand(validated = false) {
    const lead = ctx.services.leads.upsert({ companyName: "Barbearia Alfa", phone: "11999990000", source: "manual" });
    ctx.services.brand.upsert(lead.id, brandFixture());
    if (validated) ctx.services.brand.validate(lead.id);
    return lead;
  }

  it("inicia campanha e expõe o playbook", () => {
    const { campaign, playbook } = startCampaign();
    expect(campaign.goalLeads).toBe(30);
    expect(playbook.find((entry) => entry.stage === "registered")?.tools).toContain("brand_profile_upsert");
    expect(playbook.find((entry) => entry.stage === "demo_published")?.rules?.join(" ")).toMatch(/autorização/i);
  });

  it("adiciona leads e mostra próximas ações", () => {
    const { campaign } = startCampaign();
    const lead = createLeadWithBrand();
    const added = ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    expect(added.added).toEqual([lead.id]);
    const again = ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    expect(again.existing).toEqual([lead.id]);

    const actions = ctx.services.campaignRunner.nextActions({ campaignId: campaign.id });
    expect(actions.actions[0]).toMatchObject({ leadId: lead.id, stage: "registered", nextStage: "brand_profiled" });
  });

  it("recusa checkpoint sem evidência real", () => {
    const { campaign } = startCampaign();
    const lead = ctx.services.leads.upsert({ companyName: "Sem perfil", phone: "11999990001", source: "manual" });
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    expect(() =>
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "brand_profiled" }),
    ).toThrow(/Evidências ausentes/);
  });

  it("recusa pular estágios", () => {
    const { campaign } = startCampaign();
    const lead = createLeadWithBrand(true);
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    expect(() =>
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "brand_validated" }),
    ).toThrow(/Transição de campanha inválida/);
  });

  it("avança com evidência e persiste histórico", () => {
    const { campaign } = startCampaign();
    const lead = ctx.services.leads.upsert({ companyName: "Barbearia Alfa", phone: "11999990000", source: "manual" });
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    // A identidade visual é produzida DEPOIS da entrada na campanha.
    ctx.services.brand.upsert(lead.id, brandFixture());
    ctx.services.brand.validate(lead.id);

    const first = ctx.services.campaignRunner.checkpoint({
      campaignId: campaign.id,
      leadId: lead.id,
      stage: "brand_profiled",
      evidence: { brandProfile: true },
    });
    expect(first.advanced).toBe(true);
    const second = ctx.services.campaignRunner.checkpoint({
      campaignId: campaign.id,
      leadId: lead.id,
      stage: "brand_validated",
    });
    expect(second.advanced).toBe(true);

    const progress = ctx.services.campaignRunner.progress(campaign.id);
    expect(progress.counts.brand_validated).toBe(1);
    const actions = ctx.services.campaignRunner.nextActions({ campaignId: campaign.id });
    expect(actions.actions[0]?.checkpoint?.history).toHaveLength(3);
  });

  it("impede reutilizar evidência produzida antes da campanha", () => {
    let now = 1_000;
    ctx.close();
    ctx = createTestServices({ clock: () => now });

    const lead = ctx.services.leads.upsert({ companyName: "Evidência Antiga", phone: "11999990002", source: "manual" });
    ctx.services.brand.upsert(lead.id, brandFixture()); // antes da campanha

    now = 2_000;
    const { campaign } = startCampaign();
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });

    now = 2_100;
    expect(() =>
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "brand_profiled" }),
    ).toThrow(/Evidências ausentes/);

    ctx.services.brand.upsert(lead.id, brandFixture({ style: "minimal" }));
    expect(
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "brand_profiled" }).advanced,
    ).toBe(true);
  });

  it("conta a fila inteira independentemente da paginação e exclui atendimento humano", () => {
    const { campaign } = startCampaign();
    const ids: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      ids.push(
        ctx.services.leads.upsert({ companyName: `Lead ${index}`, phone: `1199999100${index}`, source: "manual" }).id,
      );
    }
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
    const lead = createLeadWithBrand();
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });

    ctx.services.campaignRunner.blockLead({ campaignId: campaign.id, leadId: lead.id, reason: "sem telefone" });
    const actions = ctx.services.campaignRunner.nextActions({ campaignId: campaign.id });
    expect(actions.blocked).toBe(1);
    expect(actions.actions).toHaveLength(0);
    expect(() =>
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "brand_profiled" }),
    ).toThrow(/bloqueado/);
    expect(ctx.services.campaignRunner.progress(campaign.id).blocked).toBe(1);

    ctx.services.campaignRunner.resumeLead({ campaignId: campaign.id, leadId: lead.id });
    expect(ctx.services.campaignRunner.nextActions({ campaignId: campaign.id }).actions).toHaveLength(1);
  });

  it("exige auditoria de envio das instruções PIX", () => {
    const { campaign } = startCampaign();
    const lead = createLeadWithBrand(true);
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });

    // Estado de negociação preparado (o foco do teste é a evidência financeira).
    ctx.services.ctx.db
      .update(campaignLeads)
      .set({
        stage: "negotiating",
        checkpointJson: JSON.stringify({ stage: "negotiating", evidence: {}, note: null, updatedAt: Date.now(), history: [] }),
      })
      .where(eq(campaignLeads.leadId, lead.id))
      .run();

    expect(() =>
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "pix_sent" }),
    ).toThrow(/Evidências ausentes/);

    const deal = ctx.services.deals.create({ leadId: lead.id, modality: "full" });
    ctx.services.payments.registerInstructionsSent({ dealId: deal.id });

    expect(
      ctx.services.campaignRunner.checkpoint({ campaignId: campaign.id, leadId: lead.id, stage: "pix_sent" }).advanced,
    ).toBe(true);
  });

  it("permite encerrar como perdido e remove das próximas ações", () => {
    const { campaign } = startCampaign();
    const lead = createLeadWithBrand();
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });
    const result = ctx.services.campaignRunner.checkpoint({
      campaignId: campaign.id,
      leadId: lead.id,
      stage: "closed_lost",
      note: "sem interesse",
    });
    expect(result.advanced).toBe(true);
    expect(ctx.services.campaignRunner.progress(campaign.id).lost).toBe(1);
    expect(ctx.services.campaignRunner.nextActions({ campaignId: campaign.id }).actions).toHaveLength(0);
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
