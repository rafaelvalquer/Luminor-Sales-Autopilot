import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startOutboundWorker } from "../../src/integrations/whatsapp/outbound-worker.js";
import { FakeCommunicationChannel } from "../helpers/fake-channel.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

const silentLogger = pino({ level: "silent" });

describe("verificação de WhatsApp e estados de contato", () => {
  let ctx: TestServices;

  beforeEach(() => {
    ctx = createTestServices();
  });

  afterEach(() => {
    ctx.close();
  });

  function createLead(phone = "11977776666") {
    return ctx.services.leads.upsert({
      companyName: "Empresa Verificada",
      phone,
      source: "manual",
      contactAuthorized: false,
    });
  }

  it("verifica o número pelo worker e diferencia canal de contato", async () => {
    const lead = createLead();
    const requested = ctx.services.whatsappVerification.requestCheck({ leadId: lead.id });
    expect(requested.taskId).toBeTruthy();
    expect(requested.state).toBe("unverified");

    const channel = new FakeCommunicationChannel();
    channel.registeredNumbers.add(lead.phoneE164!);
    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      expect(await worker.runOnce()).toBe("checked");
    } finally {
      worker.stop();
    }

    const state = ctx.services.whatsappVerification.getState({ leadId: lead.id });
    expect(state.channel).toBe("available");
    expect(state.states.whatsappAvailable).toBe(true);
    expect(state.states.messageSent).toBe(false);
    expect(state.states.conversationEstablished).toBe(false);
    expect(ctx.services.whatsappVerification.history({ leadId: lead.id })).toHaveLength(1);
    // Verificação nunca cria conversa nem contato comercial.
    expect(state.conversationId).toBeUndefined();
    expect(ctx.services.leads.get(lead.id).whatsappStatus).toBe("available");
  });

  it("marca número inválido sem contar como contato", async () => {
    const lead = createLead("11966665555");
    ctx.services.whatsappVerification.requestCheck({ leadId: lead.id });
    const channel = new FakeCommunicationChannel(); // número não registrado
    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      await worker.runOnce();
    } finally {
      worker.stop();
    }
    const state = ctx.services.whatsappVerification.getState({ leadId: lead.id });
    expect(state.channel).toBe("invalid");
    expect(state.states.phoneInvalid).toBe(true);
    expect(state.states.conversationEstablished).toBe(false);
    expect(ctx.services.leads.get(lead.id).whatsappStatus).toBe("invalid");
  });

  it("registra entrega e leitura de forma monotônica (nunca regride)", () => {
    const lead = createLead("11955554444");
    ctx.services.leads.setContactAuthorization(lead.id, true, "teste");
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const queued = ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Olá" });
    ctx.services.conversations.beginSend(queued.message.id);
    const sent = ctx.services.conversations.markMessageSent(queued.message.id, "ext_ack_1");
    expect(sent.deliveryStatus).toBe("sent");

    expect(ctx.services.conversations.markDeliveryAck("ext_ack_1", 3)?.deliveryStatus).toBe("delivered");
    expect(ctx.services.conversations.markDeliveryAck("ext_ack_1", 4)?.deliveryStatus).toBe("read");
    // Ack antigo não rebaixa.
    expect(ctx.services.conversations.markDeliveryAck("ext_ack_1", 2)?.deliveryStatus).toBe("read");
    expect(ctx.services.conversations.markDeliveryAck("inexistente", 4)).toBeNull();
  });

  it("estado de contato reflete autorização, envio e resposta", () => {
    const lead = createLead("11944443333");
    ctx.services.leads.setContactAuthorization(lead.id, true, "teste");
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const queued = ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Olá" });
    ctx.services.conversations.beginSend(queued.message.id);
    ctx.services.conversations.markMessageSent(queued.message.id, "ext_state_1");
    ctx.services.conversations.ingestInbound({ leadId: lead.id, externalId: "in_state_1", body: "Quanto custa?" });

    const state = ctx.services.whatsappVerification.getState({ leadId: lead.id });
    expect(state.states.contactAuthorized).toBe(true);
    expect(state.states.messageSent).toBe(true);
    expect(state.states.responseReceived).toBe(true);
    expect(state.states.conversationEstablished).toBe(true);
    expect(state.primary).toBe("conversation_established");
  });
});
