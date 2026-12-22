import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { gatewayControlFromEnv } from "../../integrations/whatsapp/gateway-control.js";
import type { Services } from "../../services/app.js";
import { runTool } from "../result.js";

export function registerWhatsAppTools(server: McpServer, services: Services): void {
  server.registerTool(
    "whatsapp_gateway_status",
    {
      description:
        "Status do gateway WhatsApp local (sessão, QR pendente, erro). Use antes de iniciar uma campanha para saber se a sessão está conectada.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => gatewayControlFromEnv().status()),
  );

  server.registerTool(
    "whatsapp_connect_page",
    {
      description:
        "Gera o link local da página de conexão do WhatsApp (QR Code auto-atualizável). Abra o link no navegador e escaneie com o celular do Rafael quando a sessão não estiver conectada.",
      inputSchema: {},
    },
    async () => runTool(() => gatewayControlFromEnv().connectPage()),
  );

  server.registerTool(
    "whatsapp_validate_number",
    {
      description:
        "Agenda a verificação real do número comercial no WhatsApp (feita pelo worker com a sessão local). Existir WhatsApp NÃO autoriza contato nem conta como contato comercial.",
      inputSchema: { leadId: z.string().min(1) },
    },
    async ({ leadId }) => runTool(() => services.whatsappVerification.requestCheck({ leadId })),
  );

  server.registerTool(
    "whatsapp_contact_state",
    {
      description:
        "Diferencia telefone encontrado, inválido, WhatsApp não verificado/disponível, contato autorizado, mensagem enviada/entregue/lida, resposta recebida, conversa estabelecida, recusa e negociação iniciada.",
      inputSchema: { leadId: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    async ({ leadId }) => runTool(() => services.whatsappVerification.getState({ leadId })),
  );

  server.registerTool(
    "whatsapp_check_history",
    {
      description: "Histórico auditável de verificações de número do lead (nunca são contatos comerciais).",
      inputSchema: { leadId: z.string().min(1), limit: z.number().int().min(1).max(100).optional() },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.whatsappVerification.history(args)),
  );
}
