import type { Logger } from "../../logger.js";
import type { Services } from "../../services/app.js";
import type { CommunicationChannel } from "./channel.js";

export type WorkerRunOutcome = "idle" | "sent" | "cancelled" | "retried";

export interface OutboundWorkerOptions {
  services: Services;
  channel: CommunicationChannel;
  logger: Logger;
  workerId?: string;
  leaseMs?: number;
  intervalMs?: number;
}

/**
 * Worker de envio do WhatsApp. Consome `whatsapp.send_message` da fila persistente.
 * Antes de enviar, revalida autorização, DNC, pausa e status da conversa.
 */
export function startOutboundWorker(options: OutboundWorkerOptions): {
  runOnce: () => Promise<WorkerRunOutcome>;
  stop: () => void;
} {
  const { services, channel, logger } = options;
  const workerId = options.workerId ?? `whatsapp-worker-${process.pid}`;
  const leaseMs = options.leaseMs ?? 60_000;
  const intervalMs = options.intervalMs ?? 5_000;
  let busy = false;

  async function runOnce(): Promise<WorkerRunOutcome> {
    if (busy) return "idle";
    if (services.settings.getAutomationState().paused) return "idle";
    if (!channel.isReady()) return "idle";
    busy = true;
    try {
      const task = services.tasks.claimNext(["whatsapp.send_message"], undefined, { workerId, leaseMs });
      if (!task) return "idle";

      let payload: { messageId?: string };
      try {
        payload = JSON.parse(task.payloadJson) as { messageId?: string };
      } catch {
        payload = {};
      }
      if (!payload.messageId) {
        services.tasks.fail(task.id, "Payload sem messageId");
        return "retried";
      }

      let context;
      try {
        context = services.conversations.validateOutboundSend(payload.messageId);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        services.conversations.cancelMessage(payload.messageId, reason);
        services.tasks.complete(task.id, { outcome: "cancelled", reason });
        return "cancelled";
      }

      // Pode ter sido pausada entre o claim e o envio.
      if (services.settings.getAutomationState().paused) {
        services.tasks.fail(task.id, "Automação pausada durante o envio");
        return "retried";
      }

      const beat = services.tasks.heartbeat(task.id, { workerId, leaseMs });
      if (!beat.ok) {
        services.tasks.fail(task.id, `Heartbeat falhou: ${beat.reason}`);
        return "retried";
      }

      try {
        const sent = await channel.sendText({
          toE164: context.lead.phoneE164 ?? context.lead.whatsappId ?? "",
          chatId: context.conversation.externalChatId,
          text: context.message.body,
        });
        services.conversations.markMessageSent(payload.messageId, sent.externalId);
        services.tasks.complete(task.id, { externalId: sent.externalId });
        return "sent";
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        services.conversations.markMessageFailed(payload.messageId, reason);
        services.tasks.fail(task.id, reason);
        logger.warn({ err: error, taskId: task.id }, "Falha ao enviar mensagem pelo WhatsApp");
        return "retried";
      }
    } finally {
      busy = false;
    }
  }

  const timer = setInterval(() => {
    void runOnce();
  }, intervalMs);
  timer.unref();

  return { runOnce, stop: () => clearInterval(timer) };
}
