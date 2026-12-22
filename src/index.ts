import "dotenv/config";
import { buildApiServer } from "./api/server.js";
import { loadEnv } from "./config/env.js";
import { openDatabase } from "./db/client.js";
import { createLogger } from "./logger.js";
import { createServices } from "./services/app.js";

const env = loadEnv();
const logger = createLogger({ level: env.LOG_LEVEL });
const handle = openDatabase({ path: env.LUMINOR_DB_PATH });
const services = createServices({
  db: handle.db,
  automationPausedByDefault: env.LUMINOR_AUTOMATION_PAUSED,
  pixKeyType: env.PIX_KEY_TYPE,
  ...(env.PIX_KEY ? { pixKey: env.PIX_KEY } : {}),
});

const app = await buildApiServer({ services, env, logger });
await app.listen({ host: env.LUMINOR_API_HOST, port: env.LUMINOR_API_PORT });
logger.info(
  { host: env.LUMINOR_API_HOST, port: env.LUMINOR_API_PORT, db: env.LUMINOR_DB_PATH },
  "Luminor Sales Autopilot API iniciada",
);

const shutdown = async (signal: string): Promise<void> => {
  logger.info({ signal }, "Encerrando...");
  try {
    await app.close();
  } finally {
    handle.close();
    process.exit(0);
  }
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
