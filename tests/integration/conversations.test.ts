import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

describe("conversas e mensagens (integração SQLite)", () => {
  let ctx: TestServices;

  beforeEach(() => {
    ctx = createTestServices();
  });

  afterEach(() => {
    ctx.close();
  });

  function createAuthorizedLead() {
    return ctx.services.leads.upsert({
      companyName: "Clínica Sorriso",
      phone: "11988887777",
      whatsappId: "11988887777",
      source: "manual",
      contactAuthorized: true,
      consentSource: "lead pediu orçamento",
    });
  }

  it("armazena mensagem recebida sanitizada e deduplica por externalId", () => {
    const lead = createAuthorizedLead();
    const first = ctx.services.conversations.ingestInbound({
      leadId: lead.id,
      externalId: "wamid.001",
      body: "Bom dia!\r\nQuanto custa o site?\u0000",
    });
    expect(first.duplicate).toBe(false);
    expect(first.message.body).toBe("Bom dia!\nQuanto custa o site?");
    expect(first.conversation.unreadCount).toBe(1);

    const second = ctx.services.conversations.ingestInbound({
      leadId: lead.id,
      externalId: "wamid.001",
      body: "Bom dia!\r\nQuanto custa o site?\u0000",
    });
    expect(second.duplicate).toBe(true);
    expect(second.message.id).toBe(first.message.id);
    expect(ctx.services.conversations.getConversation(first.conversation.id).unreadCount).toBe(1);
  });

  it("marca do_not_contact e pausa ao detectar pedido de interrupção", () => {
    const lead = createAuthorizedLead();
    const result = ctx.services.conversations.ingestInbound({
      leadId: lead.id,
      externalId: "wamid.optout",
      body: "Pare de me mandar mensagens, por favor",
    });
    expect(result.optOut).toBe(true);
    const updatedLead = ctx.services.leads.get(lead.id);
    expect(updatedLead.doNotContact).toBe(true);
    expect(updatedLead.contactAuthorized).toBe(false);
    expect(ctx.services.conversations.getConversation(result.conversation.id).status).toBe("paused");
    expect(() =>
      ctx.services.conversations.queueReply({ conversationId: result.conversation.id, body: "Ok" }),
    ).toThrow(/do_not_contact/);
  });

  it("bloqueia envio sem autorização de contato", () => {
    const lead = ctx.services.leads.upsert({ companyName: "Sem consentimento", phone: "11977776666", source: "manual" });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    expect(() =>
      ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Olá" }),
    ).toThrow(/não autorizado/);
  });

  it("enfileira resposta autorizada como tarefa do gateway", () => {
    const lead = createAuthorizedLead();
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const { message, task } = ctx.services.conversations.queueReply({
      conversationId: conversation.id,
      body: "Olá! Podemos conversar sobre o site?",
    });
    expect(message.status).toBe("queued");
    expect(message.direction).toBe("outbound");
    expect(task.type).toBe("whatsapp.send_message");
    expect(task.status).toBe("pending");

    const sent = ctx.services.conversations.markMessageSent(message.id, "wamid.out.001");
    expect(sent.status).toBe("sent");
    expect(sent.externalId).toBe("wamid.out.001");
  });

  it("bloqueia envio com conversa pausada", () => {
    const lead = createAuthorizedLead();
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    ctx.services.conversations.pause(conversation.id, "intervenção humana");
    expect(() =>
      ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" }),
    ).toThrow(/pausada/);
    ctx.services.conversations.resume(conversation.id);
    expect(ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" }).message.status).toBe("queued");
  });

  it("transfere para atendimento humano e devolve ao Codex", () => {
    const lead = createAuthorizedLead();
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const human = ctx.services.conversations.handoffToHuman(conversation.id, "cliente pediu uma pessoa");
    expect(human.status).toBe("human");
    expect(human.assignedTo).toBe("human");
    expect(() =>
      ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" }),
    ).toThrow(/humano/);

    const returned = ctx.services.conversations.returnToCodex(conversation.id, "human:test");
    expect(returned.status).toBe("open");
    expect(returned.assignedTo).toBe("codex");
    expect(ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" }).message.status).toBe("queued");
  });

  it("recupera contexto com histórico e nota de confiança", () => {
    const lead = createAuthorizedLead();
    ctx.services.conversations.ingestInbound({ leadId: lead.id, externalId: "wamid.ctx", body: "Mensagem do cliente" });
    const context = ctx.services.conversations.getContext({ leadId: lead.id });
    expect(context.lead.id).toBe(lead.id);
    expect(context.messages).toHaveLength(1);
    expect(context.messages[0]?.untrusted).toBe(true);
    expect(context.contentTrustNote).toMatch(/não confiável/);
  });
});
