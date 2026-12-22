import "dotenv/config";
import { buildApiServer } from "./api/server.js";
import { loadEnv } from "./config/env.js";
import { openDatabase } from "./db/client.js";
import { createDefaultProspectingSources } from "./integrations/prospecting/defaults.js";
import { createWhatsAppRuntime } from "./integrations/whatsapp/runtime.js";
import { createLogger } from "./logger.js";
import { createMaintenanceService } from "./services/maintenance.js";
import { createServices } from "./services/app.js";

const env = loadEnv();
const logger = createLogger({ level: env.LOG_LEVEL });
const handle = openDatabase({ path: env.LUMINOR_DB_PATH });
const services = createServices({
  db: handle.db,
  automationPausedByDefault: env.LUMINOR_AUTOMATION_PAUSED,
  outreachAutonomyEnabledByDefault: env.OUTREACH_AUTONOMY_ENABLED,
  pixKeyType: env.PIX_KEY_TYPE,
  ...(env.PIX_KEY ? { pixKey: env.PIX_KEY } : {}),
  prospectingSources: createDefaultProspectingSources({
    ...(env.GOOGLE_PLACES_API_KEY ? { googlePlacesApiKey: env.GOOGLE_PLACES_API_KEY } : {}),
    ...(env.PROSPECT_USER_AGENT ? { userAgent: env.PROSPECT_USER_AGENT } : {}),
  }),
  netlify: { token: env.NETLIFY_AUTH_TOKEN },
});
const whatsapp = env.WHATSAPP_ENABLED ? createWhatsAppRuntime({ services, logger, env }) : undefined;
const maintenance = createMaintenanceService({
  sqlite: handle.sqlite,
  backupsDir: "backups",
  clock: () => Date.now(),
});

const app = await buildApiServer({ services, env, logger, maintenance, ...(whatsapp ? { whatsapp } : {}) });
await app.listen({ host: env.LUMINOR_API_HOST, port: env.LUMINOR_API_PORT });
logger.info(
  { host: env.LUMINOR_API_HOST, port: env.LUMINOR_API_PORT, db: env.LUMINOR_DB_PATH, whatsapp: Boolean(whatsapp) },
  "Luminor Sales Autopilot API iniciada",
);

if (whatsapp) {
  void whatsapp.start().catch((error: unknown) => logger.error({ err: error }, "Falha ao iniciar o WhatsApp"));
}

const shutdown = async (signal: string): Promise<void> => {
  logger.info({ signal }, "Encerrando...");
  try {
    await whatsapp?.stop();
    await app.close();
  } finally {
    handle.close();
    process.exit(0);
  }
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
