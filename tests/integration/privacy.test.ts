import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { InboundWhatsAppMessage } from "../../src/integrations/whatsapp/channel.js";
import { ingestWhatsAppMessage } from "../../src/integrations/whatsapp/ingestion.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

describe("proteção de conversas pessoais", () => {
  let ctx: TestServices;
  let mediaDir: string;

  beforeEach(() => {
    ctx = createTestServices();
    mediaDir = mkdtempSync(join(tmpdir(), "luminor-privacy-"));
  });

  afterEach(() => {
    ctx.close();
    rmSync(mediaDir, { recursive: true, force: true });
  });

  function inbound(phone: string): InboundWhatsAppMessage {
    return {
      externalId: `wamid.${phone}`,
      chatId: `${phone}@c.us`,
      fromPhone: `+55${phone}`,
      body: "Oi",
      timestamp: Date.now(),
      isGroup: false,
    };
  }

  async function ingest(phone = "11999990000") {
    return ingestWhatsAppMessage({ services: ctx.services, mediaDir }, inbound(phone));
  }

  it("não trata contato desconhecido como lead comercial autorizado", async () => {
    const result = await ingest();
    const lead = ctx.services.leads.get(result.leadId!);
    expect(lead.classification).toBe("unclassified");
    expect(lead.contactAuthorized).toBe(false);
  });

  it("oculta do Codex conversas não classificadas", async () => {
    const result = await ingest();
    expect(ctx.services.conversations.list()).toHaveLength(0);
    expect(ctx.services.conversations.listAll()).toHaveLength(1);
    expect(() =>
      ctx.services.conversations.getContext({ conversationId: result.conversationId! }),
    ).toThrow(/negado/);
  });

  it("classificação business libera o acesso do Codex", async () => {
    const result = await ingest();
    ctx.services.leads.setClassification(result.leadId!, "business", "cliente comercial", "human:test");
    expect(ctx.services.conversations.list()).toHaveLength(1);
    const context = ctx.services.conversations.getContext({ conversationId: result.conversationId! });
    expect(context.messages).toHaveLength(1);
  });

  it("classificação personal bloqueia acesso e resposta", async () => {
    const result = await ingest();
    ctx.services.leads.setClassification(result.leadId!, "personal", "contato pessoal", "human:test");
    expect(ctx.services.conversations.list()).toHaveLength(0);
    expect(() =>
      ctx.services.conversations.getContext({ conversationId: result.conversationId! }),
    ).toThrow(/negado/);
    expect(() =>
      ctx.services.conversations.queueReply({ conversationId: result.conversationId!, body: "Oi" }),
    ).toThrow();
  });

  it("não responde contato não classificado mesmo com autorização registrada", async () => {
    const result = await ingest();
    ctx.services.leads.setContactAuthorization(result.leadId!, true, "teste");
    expect(() =>
      ctx.services.conversations.queueReply({ conversationId: result.conversationId!, body: "Oi" }),
    ).toThrow(/classificado|pessoal|bloqueado/);
  });

  it("bloqueio administrativo de acesso vale mesmo para lead business", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Empresa",
      phone: "11988887777",
      source: "manual",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    ctx.services.leads.setCodexAccess(lead.id, true, "pedido do cliente", "human:test");
    expect(ctx.services.conversations.list()).toHaveLength(0);
    expect(() =>
      ctx.services.conversations.getContext({ conversationId: conversation.id }),
    ).toThrow(/negado/);
  });

  it("resposta inbound de lead comercial registra consentimento da conversa", () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Cliente Comercial",
      phone: "11977770000",
      source: "manual",
      classification: "business",
    });
    expect(lead.contactAuthorized).toBe(false);
    ctx.services.conversations.ingestInbound({
      leadId: lead.id,
      externalId: "wamid.reply",
      body: "Oi, tenho interesse",
    });
    const updated = ctx.services.leads.get(lead.id);
    expect(updated.contactAuthorized).toBe(true);
    expect(updated.consentSource).toMatch(/WhatsApp/);
  });

  it("não registra consentimento para contato pessoal", () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Contato Pessoal",
      phone: "11966660000",
      source: "manual",
      classification: "personal",
    });
    ctx.services.conversations.ingestInbound({
      leadId: lead.id,
      externalId: "wamid.personal2",
      body: "Oi",
    });
    expect(ctx.services.leads.get(lead.id).contactAuthorized).toBe(false);
  });
});
