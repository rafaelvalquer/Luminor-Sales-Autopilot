import type { Env } from "../../config/env.js";
import type { Logger } from "../../logger.js";
import type { Services } from "../../services/app.js";
import type { WhatsAppStatus } from "./channel.js";
import { ingestWhatsAppMessage } from "./ingestion.js";
import { startOutboundWorker } from "./outbound-worker.js";
import { createWhatsAppWebJsChannel } from "./whatsapp-webjs-channel.js";

export interface WhatsAppRuntime {
  start(): Promise<void>;
  stop(): Promise<void>;
  status(): WhatsAppStatus & { enabled: true; workerRunning: boolean };
}

export interface WhatsAppRuntimeDeps {
  services: Services;
  logger: Logger;
  env: Env;
}

/**
 * Sobe o gateway WhatsApp no processo local (independente do Codex):
 * sessão persistida, ingestão no SQLite e worker de envio.
 */
export function createWhatsAppRuntime(deps: WhatsAppRuntimeDeps): WhatsAppRuntime {
  const channel = createWhatsAppWebJsChannel({
    sessionPath: deps.env.WHATSAPP_SESSION_PATH,
    ...(deps.env.WHATSAPP_CHROMIUM_PATH ? { chromiumPath: deps.env.WHATSAPP_CHROMIUM_PATH } : {}),
    logger: deps.logger,
  });

  const worker = startOutboundWorker({
    services: deps.services,
    channel,
    logger: deps.logger,
    intervalMs: deps.env.WHATSAPP_WORKER_INTERVAL_MS,
  });

  channel.onInbound(async (message) => {
    try {
      const result = await ingestWhatsAppMessage(
        { services: deps.services, mediaDir: deps.env.WHATSAPP_MEDIA_PATH },
        message,
      );
      if (!result.ignored) {
        deps.logger.info({ ...result }, "Mensagem do WhatsApp registrada");
      }
    } catch (error) {
      deps.logger.error({ err: error }, "Falha ao ingerir mensagem do WhatsApp");
    }
  });

  return {
    start: () => channel.start(),
    stop: async () => {
      worker.stop();
      await channel.stop();
    },
    status: () => ({ ...channel.status(), enabled: true, workerRunning: true }),
  };
}
