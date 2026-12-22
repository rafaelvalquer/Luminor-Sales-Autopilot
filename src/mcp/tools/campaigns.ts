import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Services } from "../../services/app.js";
import { runTool } from "../result.js";

export function registerCampaignTools(server: McpServer, services: Services): void {
  server.registerTool(
    "campaign_create",
    {
      description:
        "Cria uma campanha comercial (cidade/segmento/meta) para organizar a prospecção de oportunidades.",
      inputSchema: {
        name: z.string().min(3).max(120),
        targetCity: z.string().min(2).max(120).optional(),
        targetState: z.string().length(2).optional(),
        targetSegment: z.string().min(2).max(120).optional(),
        goalLeads: z.number().int().min(0).max(10_000).optional(),
        notes: z.string().max(2_000).optional(),
      },
    },
    async (args) => runTool(() => services.campaigns.create(args)),
  );

  server.registerTool(
    "campaign_list",
    {
      description: "Lista campanhas comerciais registradas.",
      inputSchema: {
        status: z.enum(["active", "paused", "archived"]).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.campaigns.list(args)),
  );
}
