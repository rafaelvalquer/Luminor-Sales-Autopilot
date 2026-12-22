import { randomUUID } from "node:crypto";
import { ExternalServiceError } from "../../core/errors.js";
import type { Logger } from "../../logger.js";
import type { Services } from "../../services/app.js";
import type { CommunicationChannel } from "./channel.js";

export type WorkerRunOutcome = "idle" | "sent" | "cancelled" | "retried" | "uncertain" | "failed";

export interface OutboundWorkerOptions {
  services: Services;
  channel: CommunicationChannel;
  logger: Logger;
  workerId?: string;
  leaseMs?: number;
  intervalMs?: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Classificação conservadora de falha de envio:
 * - temporary: sabemos que não saiu (ex.: desconectado) → pode tentar de novo;
 * - definitive: não adianta tentar (ex.: número sem WhatsApp);
 * - unknown: pode ter saído → NUNCA reenviar sem reconciliação.
 */
export function classifySendFailure(error: unknown): "temporary" | "definitive" | "unknown" {
  if (error instanceof ExternalServiceError) {
    if (/n[ãa]o est[áa] conectado/i.test(error.message)) return "temporary";
    if (/n[úu]mero sem whatsapp/i.test(error.message)) return "definitive";
    return "unknown";
  }
  return "unknown";
}

/**
 * Worker de envio do WhatsApp. Consome `whatsapp.send_message` da fila persistente.
 * Lease único por worker, heartbeat periódico, revalidação antes do envio e
 * reconciliação obrigatória em resultados incertos.
 */
export function startOutboundWorker(options: OutboundWorkerOptions): {
  runOnce: () => Promise<WorkerRunOutcome>;
  stop: () => void;
} {
  const { services, channel, logger } = options;
  const workerId = options.workerId ?? `whatsapp-worker-${process.pid}-${randomUUID().slice(0, 8)}`;
  const leaseMs = options.leaseMs ?? 60_000;
  const intervalMs = options.intervalMs ?? 5_000;
  let busy = false;

  async function runOnce(): Promise<WorkerRunOutcome> {
    if (busy) return "idle";
    if (services.settings.getAutomationState().paused) return "idle";
    if (!channel.isReady()) return "idle";

    busy = true;
    let taskId: string | null = null;
    try {
      const task = services.tasks.claimNext(["whatsapp.send_message"], undefined, { workerId, leaseMs });
      if (!task) return "idle";
      taskId = task.id;

      let payload: { messageId?: string };
      try {
        payload = JSON.parse(task.payloadJson) as { messageId?: string };
      } catch {
        payload = {};
      }
      if (!payload.messageId) {
        services.tasks.fail(task.id, "Payload sem messageId", workerId);
        return "retried";
      }
      const messageId = payload.messageId;

      let context;
      try {
        context = services.conversations.validateOutboundSend(messageId);
      } catch (error) {
        const reason = errorMessage(error);
        services.conversations.cancelMessage(messageId, reason);
        services.tasks.complete(task.id, { outcome: "cancelled", reason }, workerId);
        return "cancelled";
      }

      let leaseLost = false;
      const heartbeatTimer = setInterval(
        () => {
          const beat = services.tasks.heartbeat(task.id, { workerId, leaseMs });
          if (!beat.ok) leaseLost = true;
        },
        Math.max(Math.floor(leaseMs / 3), 1_000),
      );
      heartbeatTimer.unref();

      try {
        // Revalidação imediatamente antes do envio (pode ter mudado durante o claim).
        try {
          context = services.conversations.validateOutboundSend(messageId);
        } catch (error) {
          const reason = errorMessage(error);
          services.conversations.cancelMessage(messageId, reason);
          services.tasks.complete(task.id, { outcome: "cancelled", reason }, workerId);
          return "cancelled";
        }

        if (leaseLost) {
          services.tasks.fail(task.id, "Lease perdido antes do envio", workerId);
          return "retried";
        }

        try {
          const sent = await channel.sendText({
            toE164: context.lead.phoneE164 ?? context.lead.whatsappId ?? "",
            chatId: context.conversation.externalChatId,
            text: context.message.body,
          });
          services.conversations.markMessageSent(messageId, sent.externalId);
          try {
            services.tasks.complete(task.id, { externalId: sent.externalId }, workerId);
          } catch (error) {
            // A mensagem saiu; o lease pode ter sido recuperado por outro worker.
            logger.warn({ err: error, taskId: task.id }, "Envio concluído, mas o lease já não pertencia ao worker");
          }
          return "sent";
        } catch (error) {
          const reason = errorMessage(error);
          const classification = classifySendFailure(error);

          if (classification === "definitive") {
            services.conversations.markMessageFailed(messageId, reason);
            services.tasks.complete(task.id, { outcome: "definitive_failure", reason }, workerId);
            return "failed";
          }

          if (classification === "temporary") {
            // Mensagem continua queued; a tarefa volta com backoff.
            services.tasks.fail(task.id, reason, workerId);
            return "retried";
          }

          // Resultado desconhecido: não reenviar. Pausa a conversa e pede reconciliação.
          services.conversations.markMessageUncertain(messageId, reason);
          services.conversations.pause(context.conversation.id, `Envio incerto: ${reason.slice(0, 200)}`);
          services.tasks.enqueue({
            type: "whatsapp.reconcile_send",
            payload: { messageId, error: reason.slice(0, 500) },
            priority: 95,
            dedupeKey: `whatsapp.reconcile:${messageId}`,
          });
          services.tasks.complete(task.id, { outcome: "uncertain", reason }, workerId);
          logger.warn({ err: error, taskId: task.id, messageId }, "Resultado de envio incerto: reconciliação necessária");
          return "uncertain";
        }
      } finally {
        clearInterval(heartbeatTimer);
      }
    } catch (error) {
      logger.error({ err: error }, "Erro inesperado no worker de WhatsApp");
      if (taskId) {
        try {
          services.tasks.fail(taskId, errorMessage(error), workerId);
        } catch (failError) {
          logger.error({ err: failError, taskId }, "Falha ao registrar erro da tarefa");
        }
      }
      return "retried";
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
