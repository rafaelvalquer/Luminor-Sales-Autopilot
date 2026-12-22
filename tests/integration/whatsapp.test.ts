import { eq } from "drizzle-orm";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExternalServiceError } from "../../src/core/errors.js";
import { conversations, tasks } from "../../src/db/schema.js";
import type { InboundWhatsAppMessage } from "../../src/integrations/whatsapp/channel.js";
import { ingestWhatsAppMessage } from "../../src/integrations/whatsapp/ingestion.js";
import { startOutboundWorker } from "../../src/integrations/whatsapp/outbound-worker.js";
import { FakeCommunicationChannel } from "../helpers/fake-channel.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

const silentLogger = pino({ level: "silent" });

function inbound(overrides: Partial<InboundWhatsAppMessage> = {}): InboundWhatsAppMessage {
  return {
    externalId: "wamid.1",
    chatId: "5511999999999@c.us",
    fromPhone: "+5511999999999",
    body: "Olá, tudo bem?",
    timestamp: Date.now(),
    isGroup: false,
    ...overrides,
  };
}

describe("gateway WhatsApp (ingestão + worker com canal fake)", () => {
  let ctx: TestServices;
  let mediaDir: string;

  beforeEach(() => {
    ctx = createTestServices();
    mediaDir = mkdtempSync(join(tmpdir(), "luminor-media-"));
  });

  afterEach(() => {
    ctx.close();
    rmSync(mediaDir, { recursive: true, force: true });
  });

  it("ingere mensagem de número desconhecido criando lead, conversa e histórico", async () => {
    const result = await ingestWhatsAppMessage({ services: ctx.services, mediaDir }, inbound());
    expect(result.ignored).toBeUndefined();
    const lead = ctx.services.leads.get(result.leadId!);
    expect(lead.phoneE164).toBe("+5511999999999");
    expect(lead.contactAuthorized).toBe(false);
    expect(lead.classification).toBe("unclassified");
    const conversation = ctx.services.conversations.getConversation(result.conversationId!);
    expect(conversation.externalChatId).toBe("5511999999999@c.us");
    expect(conversation.unreadCount).toBe(1);
  });

  it("deduplica mensagens repetidas pelo id externo", async () => {
    const first = await ingestWhatsAppMessage({ services: ctx.services, mediaDir }, inbound());
    const second = await ingestWhatsAppMessage({ services: ctx.services, mediaDir }, inbound());
    expect(second.duplicate).toBe(true);
    expect(ctx.services.conversations.listMessages(first.conversationId!)).toHaveLength(1);
  });

  it("ignora mensagens de grupo", async () => {
    const result = await ingestWhatsAppMessage(
      { services: ctx.services, mediaDir },
      inbound({ isGroup: true, chatId: "123456@g.us", fromPhone: null }),
    );
    expect(result.ignored).toBe("group");
  });

  it("armazena mídia recebida em disco", async () => {
    const result = await ingestWhatsAppMessage(
      { services: ctx.services, mediaDir },
      inbound({
        externalId: "wamid.media",
        media: { mimeType: "image/png", base64: Buffer.from("conteudo-fake").toString("base64") },
      }),
    );
    const message = ctx.services.conversations.listMessages(result.conversationId!)[0];
    expect(message?.mediaType).toBe("image/png");
    expect(message?.mediaPath).toBeTruthy();
    expect(existsSync(message!.mediaPath!)).toBe(true);
  });

  it("envia mensagem enfileirada e marca como enviada", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Cliente Zap",
      phone: "11988887777",
      whatsappId: "11988887777",
      source: "teste",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const queued = ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Olá cliente" });

    const channel = new FakeCommunicationChannel();
    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      expect(await worker.runOnce()).toBe("sent");
    } finally {
      worker.stop();
    }

    expect(channel.sent).toHaveLength(1);
    expect(channel.sent[0]?.text).toBe("Olá cliente");
    expect(ctx.services.tasks.get(queued.task.id)?.status).toBe("done");
    expect(ctx.services.conversations.listMessages(conversation.id)[0]?.status).toBe("sent");
    expect(ctx.services.conversations.getConversation(conversation.id).lastMessageAt).toBeTruthy();
  });

  it("revalida antes de enviar: conversa pausada cancela a mensagem", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Cliente Pausado",
      phone: "11977776666",
      source: "teste",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const queued = ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" });

    // Simula pausa externa que não passou pelo cancelamento do serviço.
    ctx.services.ctx.db
      .update(conversations)
      .set({ status: "paused" })
      .where(eq(conversations.id, conversation.id))
      .run();

    const channel = new FakeCommunicationChannel();
    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      expect(await worker.runOnce()).toBe("cancelled");
    } finally {
      worker.stop();
    }
    expect(channel.sent).toHaveLength(0);
    expect(ctx.services.conversations.listMessages(conversation.id)[0]?.status).toBe("cancelled");
    expect(ctx.services.tasks.get(queued.task.id)?.status).toBe("done");
  });

  it("trata falha temporária mantendo a mensagem na fila", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Cliente Falha Temporaria",
      phone: "11966665555",
      source: "teste",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const queued = ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" });

    const channel = new FakeCommunicationChannel();
    channel.nextError = new ExternalServiceError("whatsapp", "WhatsApp não está conectado.");
    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      expect(await worker.runOnce()).toBe("retried");
    } finally {
      worker.stop();
    }

    const task = ctx.services.tasks.get(queued.task.id);
    expect(task?.status).toBe("pending");
    expect(task?.attempts).toBe(1);
    expect(ctx.services.conversations.listMessages(conversation.id)[0]?.status).toBe("queued");
  });

  it("trata falha definitiva encerrando a mensagem", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Cliente Sem Zap",
      phone: "11955556666",
      source: "teste",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const queued = ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" });

    const channel = new FakeCommunicationChannel();
    channel.nextError = new ExternalServiceError("whatsapp", "Número sem WhatsApp: +5511999999999");
    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      expect(await worker.runOnce()).toBe("failed");
    } finally {
      worker.stop();
    }

    expect(ctx.services.tasks.get(queued.task.id)?.status).toBe("done");
    expect(ctx.services.conversations.listMessages(conversation.id)[0]?.status).toBe("failed");
  });

  it("marca resultado incerto, pausa a conversa e cria reconciliação", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Cliente Incerto",
      phone: "11944445555",
      source: "teste",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const queued = ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" });

    const channel = new FakeCommunicationChannel();
    channel.failNext = true; // erro genérico: não sabemos se saiu
    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      expect(await worker.runOnce()).toBe("uncertain");
    } finally {
      worker.stop();
    }

    expect(ctx.services.conversations.listMessages(conversation.id)[0]?.status).toBe("unknown");
    expect(ctx.services.conversations.getConversation(conversation.id).status).toBe("paused");
    expect(ctx.services.tasks.get(queued.task.id)?.status).toBe("done");
    expect(ctx.services.tasks.list({ type: "whatsapp.reconcile_send" })).toHaveLength(1);
  });

  it("reconcilia envio incerto como não enviado (reenfileira)", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Cliente Reconcile",
      phone: "11933334444",
      source: "teste",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const queued = ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" });

    const channel = new FakeCommunicationChannel();
    channel.failNext = true;
    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      await worker.runOnce();
    } finally {
      worker.stop();
    }

    const reconciled = ctx.services.conversations.reconcileSend({
      messageId: queued.message.id,
      resolution: "not_sent",
      actor: "human:test",
    });
    expect(reconciled.status).toBe("queued");
    const retryTasks = ctx.services.tasks
      .list({ type: "whatsapp.send_message" })
      .filter((task) => task.status === "pending");
    expect(retryTasks.length).toBeGreaterThan(0);
  });

  it("reconcilia mensagem interrompida durante o envio (nunca reenvia)", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Cliente Interrompido",
      phone: "11922223333",
      source: "teste",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const queued = ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" });

    // Estado persistido antes da chamada externa + processo morre.
    expect(ctx.services.conversations.beginSend(queued.message.id).started).toBe(true);
    ctx.services.ctx.db
      .update(tasks)
      .set({ status: "pending", lockedBy: null, leaseToken: null, leaseExpiresAt: null })
      .where(eq(tasks.id, queued.task.id))
      .run();

    const channel = new FakeCommunicationChannel();
    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      expect(await worker.runOnce()).toBe("uncertain");
    } finally {
      worker.stop();
    }

    expect(channel.sent).toHaveLength(0);
    const messages = ctx.services.conversations.listMessages(conversation.id);
    expect(messages[0]?.status).toBe("unknown");
    expect(ctx.services.conversations.getConversation(conversation.id).status).toBe("paused");
    expect(ctx.services.tasks.list({ type: "whatsapp.reconcile_send" })).toHaveLength(1);
  });

  it("não envia quando a automação está pausada", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Cliente Pausa Geral",
      phone: "11955554444",
      source: "teste",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const queued = ctx.services.conversations.queueReply({ conversationId: conversation.id, body: "Oi" });
    ctx.services.settings.setAutomationPaused(true, "teste");

    const channel = new FakeCommunicationChannel();
    const worker = startOutboundWorker({ services: ctx.services, channel, logger: silentLogger, intervalMs: 3_600_000 });
    try {
      expect(await worker.runOnce()).toBe("idle");
    } finally {
      worker.stop();
    }
    expect(channel.sent).toHaveLength(0);
    expect(ctx.services.tasks.get(queued.task.id)?.status).toBe("pending");
  });
});
