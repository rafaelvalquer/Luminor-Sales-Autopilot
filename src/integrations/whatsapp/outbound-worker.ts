import { randomUUID } from "node:crypto";
import { ConflictError, ExternalServiceError } from "../../core/errors.js";
import type { Logger } from "../../logger.js";
import type { Services } from "../../services/app.js";
import type { LeaseRef } from "../../services/tasks.js";
import type { CommunicationChannel } from "./channel.js";

export type WorkerRunOutcome = "idle" | "sent" | "checked" | "cancelled" | "retried" | "uncertain" | "failed";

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
 * - lease único por aquisição (worker + token);
 * - estado "sending" persistido ANTES da chamada externa;
 * - após interrupção, a mensagem é reconciliada, nunca reenviada às cegas;
 * - heartbeat periódico e validação de propriedade em heartbeat/complete/fail.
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

  function safeComplete(taskId: string, detail: unknown, lease: LeaseRef | undefined): void {
    try {
      services.tasks.complete(taskId, detail, lease);
    } catch (error) {
      if (error instanceof ConflictError) {
        logger.warn({ err: error, taskId }, "Lease perdido ao concluir tarefa (worker antigo)");
        return;
      }
      throw error;
    }
  }

  function safeFail(taskId: string, reason: string, lease: LeaseRef | undefined): void {
    try {
      services.tasks.fail(taskId, reason, lease);
    } catch (error) {
      if (error instanceof ConflictError) {
        logger.warn({ err: error, taskId }, "Lease perdido ao falhar tarefa (worker antigo)");
        return;
      }
      throw error;
    }
  }

  function handleInterruptedSend(messageId: string, conversationId: string | undefined, taskId: string, lease: LeaseRef | undefined): WorkerRunOutcome {
    // Estado "sending" persistido + task recuperada = resultado desconhecido. Não reenviar.
    services.conversations.markMessageUncertain(
      messageId,
      "Interrupção durante envio: lease recuperado; resultado desconhecido.",
    );
    if (conversationId) {
      services.conversations.pause(conversationId, "Envio interrompido: reconciliar antes de retomar");
    }
    services.tasks.enqueue({
      type: "whatsapp.reconcile_send",
      payload: { messageId, error: "interrupção durante envio" },
      priority: 95,
      dedupeKey: `whatsapp.reconcile:${messageId}`,
    });
    safeComplete(taskId, { outcome: "uncertain_recovered" }, lease);
    return "uncertain";
  }

  async function runOnce(): Promise<WorkerRunOutcome> {
    if (busy) return "idle";
    if (services.settings.getAutomationState().paused) return "idle";
    if (!channel.isReady()) return "idle";

    busy = true;
    let taskId: string | null = null;
    try {
      const task = services.tasks.claimNext(["whatsapp.send_message", "whatsapp.check_number"], undefined, { workerId, leaseMs });
      if (!task) return "idle";
      taskId = task.id;
      const lease: LeaseRef | undefined = task.leaseToken
        ? { workerId, leaseToken: task.leaseToken }
        : undefined;

      let payload: { messageId?: string; conversationId?: string; leadId?: string; phone?: string };
      try {
        payload = JSON.parse(task.payloadJson) as typeof payload;
      } catch {
        payload = {};
      }

      // Verificação de canal: NUNCA conta como contato comercial.
      if (task.type === "whatsapp.check_number") {
        if (!payload.phone) {
          safeFail(task.id, "Payload sem phone", lease);
          return "retried";
        }
        try {
          const registered = await channel.isRegisteredNumber(payload.phone);
          services.whatsappVerification.recordCheck({
            leadId: payload.leadId ?? null,
            phone: payload.phone,
            registered,
            source: "channel",
          });
          safeComplete(task.id, { registered }, lease);
          return "checked";
        } catch (error) {
          const reason = errorMessage(error);
          services.whatsappVerification.recordCheck({
            leadId: payload.leadId ?? null,
            phone: payload.phone,
            registered: null,
            source: "channel",
            error: reason,
          });
          safeFail(task.id, reason, lease);
          return "retried";
        }
      }

      if (!payload.messageId) {
        safeFail(task.id, "Payload sem messageId", lease);
        return "retried";
      }
      const messageId = payload.messageId;

      // Se o processo morreu durante o envio, a mensagem ficou "sending". Reconcilia.
      const currentStatus = services.conversations.getMessageStatus(messageId);
      if (currentStatus === "sending") {
        return handleInterruptedSend(messageId, payload.conversationId, task.id, lease);
      }

      let context;
      try {
        context = services.conversations.validateOutboundSend(messageId);
      } catch (error) {
        const reason = errorMessage(error);
        services.conversations.cancelMessage(messageId, reason, { cancelTask: false });
        safeComplete(task.id, { outcome: "cancelled", reason }, lease);
        return "cancelled";
      }

      const campaignGate = services.campaignRunner.assertOutreachAllowed(context.lead.id);
      if (!campaignGate.allowed) {
        const reason = campaignGate.reason ?? "Limite da campanha atingido.";
        services.conversations.cancelMessage(messageId, reason, { cancelTask: false });
        safeComplete(task.id, { outcome: "cancelled", reason }, lease);
        return "cancelled";
      }

      const begun = services.conversations.beginSend(messageId);
      if (!begun.started) {
        safeComplete(task.id, { outcome: "cancelled", status: begun.status }, lease);
        return "cancelled";
      }

      let leaseLost = false;
      const heartbeatTimer = setInterval(
        () => {
          const beat = services.tasks.heartbeat(task.id, { workerId, leaseToken: lease?.leaseToken, leaseMs });
          if (!beat.ok) leaseLost = true;
        },
        Math.max(Math.floor(leaseMs / 3), 1_000),
      );
      heartbeatTimer.unref();

      try {
        if (leaseLost) {
          services.conversations.requeueMessage(messageId, "Lease perdido antes do envio");
          safeFail(task.id, "Lease perdido antes do envio", lease);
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
            services.campaignRunner.recordOutboundSent({ leadId: context.lead.id, messageId });
          } catch (campaignError) {
            // A mensagem já saiu: falha de bookkeeping da campanha não pode virar "incerto".
            logger.warn({ err: campaignError, messageId }, "Falha ao atualizar funil da campanha após envio");
          }
          safeComplete(task.id, { externalId: sent.externalId }, lease);
          return "sent";
        } catch (error) {
          const reason = errorMessage(error);
          const classification = classifySendFailure(error);

          if (classification === "definitive") {
            services.conversations.markMessageFailed(messageId, reason);
            const phone = context.lead.phoneE164 ?? context.lead.whatsappId;
            if (phone) {
              services.whatsappVerification.recordCheck({
                leadId: context.lead.id,
                phone,
                registered: false,
                source: "send_failure",
                error: reason,
              });
            }
            safeComplete(task.id, { outcome: "definitive_failure", reason }, lease);
            return "failed";
          }

          if (classification === "temporary") {
            services.conversations.requeueMessage(messageId, reason);
            safeFail(task.id, reason, lease);
            return "retried";
          }

          services.conversations.markMessageUncertain(messageId, reason);
          services.conversations.pause(context.conversation.id, `Envio incerto: ${reason.slice(0, 200)}`);
          services.tasks.enqueue({
            type: "whatsapp.reconcile_send",
            payload: { messageId, error: reason.slice(0, 500) },
            priority: 95,
            dedupeKey: `whatsapp.reconcile:${messageId}`,
          });
          safeComplete(task.id, { outcome: "uncertain", reason }, lease);
          logger.warn({ err: error, taskId: task.id, messageId }, "Resultado de envio incerto: reconciliação necessária");
          return "uncertain";
        }
      } finally {
        clearInterval(heartbeatTimer);
      }
    } catch (error) {
      logger.error({ err: error }, "Erro inesperado no worker de WhatsApp");
      if (taskId) safeFail(taskId, errorMessage(error), undefined);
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
