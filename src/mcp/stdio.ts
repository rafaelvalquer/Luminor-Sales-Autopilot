#!/usr/bin/env node
import "dotenv/config";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadEnv } from "../config/env.js";
import { openDatabase } from "../db/client.js";
import { createDefaultProspectingSources } from "../integrations/prospecting/defaults.js";
import { createServices } from "../services/app.js";
import { createMcpServer } from "./server.js";

/**
 * Entrada MCP via stdio, usada pelo Codex.
 * IMPORTANTE: nada pode ser escrito em stdout além do protocolo; logs vão para stderr.
 */
const env = loadEnv();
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
const server = createMcpServer({ services });
const transport = new StdioServerTransport();

await server.connect(transport);

let shuttingDown = false;
const shutdown = async (): Promise<void> => {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    await server.close();
  } finally {
    handle.close();
    process.exit(0);
  }
};

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
