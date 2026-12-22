import { eq, sql } from "drizzle-orm";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getBusinessRulesSnapshot } from "../../domain/business-rules.js";
import { conversations, leads, tasks } from "../../db/schema.js";
import type { Services } from "../../services/app.js";
import { runTool } from "../result.js";

export function registerSystemTools(server: McpServer, services: Services): void {
  server.registerTool(
    "system_health",
    {
      description:
        "Estado do Luminor Sales Autopilot: banco, contagens, pausa da automação e versão. Use antes de iniciar uma sessão de trabalho.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () =>
      runTool(() => {
        const db = services.ctx.db;
        return {
          ok: true,
          version: "0.1.0",
          time: new Date(services.ctx.clock()).toISOString(),
          database: "sqlite (WAL)",
          automation: services.settings.getAutomationState(),
          counts: {
            leads: db.select({ n: sql<number>`count(*)` }).from(leads).get()?.n ?? 0,
            conversations: db.select({ n: sql<number>`count(*)` }).from(conversations).get()?.n ?? 0,
            tasksPending:
              db.select({ n: sql<number>`count(*)` }).from(tasks).where(eq(tasks.status, "pending")).get()?.n ?? 0,
          },
        };
      }),
  );

  server.registerTool(
    "business_rules_get",
    {
      description:
        "Regras comerciais definitivas (produto, preços em centavos, modalidades, renovação e proibições). Consulte antes de negociar.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => getBusinessRulesSnapshot()),
  );
}
