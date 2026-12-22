import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Services } from "../services/app.js";
import { registerBrandTools } from "./tools/brand.js";
import { registerCampaignTools } from "./tools/campaigns.js";
import { registerConversationTools } from "./tools/conversations.js";
import { registerLeadTools } from "./tools/leads.js";
import { registerNetlifyTools } from "./tools/netlify.js";
import { registerOpsTools } from "./tools/ops.js";
import { registerProspectingTools } from "./tools/prospecting.js";
import { registerSiteFactoryTools } from "./tools/site-factory.js";
import { registerSystemTools } from "./tools/system.js";
import { registerWhatsAppTools } from "./tools/whatsapp.js";

export interface McpServerDeps {
  services: Services;
  version?: string;
}

/**
 * Servidor MCP do Luminor. O Codex é o único consumidor.
 * Toda ferramenta: entrada Zod, erro estruturado, auditoria via serviço.
 */
export function createMcpServer(deps: McpServerDeps): McpServer {
  const server = new McpServer({
    name: "luminor-sales-autopilot",
    version: deps.version ?? "0.1.0",
  });
  registerSystemTools(server, deps.services);
  registerCampaignTools(server, deps.services);
  registerLeadTools(server, deps.services);
  registerProspectingTools(server, deps.services);
  registerBrandTools(server, deps.services);
  registerSiteFactoryTools(server, deps.services);
  registerNetlifyTools(server, deps.services);
  registerConversationTools(server, deps.services);
  registerWhatsAppTools(server, deps.services);
  registerOpsTools(server, deps.services);
  return server;
}
