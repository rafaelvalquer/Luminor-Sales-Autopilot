import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
    const lead = createLeadWithBrand(true);
    ctx.services.campaignRunner.addLeads({ campaignId: campaign.id, leadIds: [lead.id] });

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
