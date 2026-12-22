import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Services } from "../../services/app.js";
import { runTool } from "../result.js";

export function registerNetlifyTools(server: McpServer, services: Services): void {
  server.registerTool(
    "netlify_account_overview",
    {
      description:
        "Lista os sites Netlify acessíveis com o token atual e informa o que a API pública expõe sobre custos/consumo.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () =>
      runTool(async () => ({
        sites: await services.netlify.listSites(),
        usage: services.netlify.usage(),
      })),
  );

  server.registerTool(
    "site_publish_demo",
    {
      description:
        "Publica a demonstração do site no Netlify (noindex, proposta não oficial). Exige build concluído. Cria o projeto Netlify se necessário.",
      inputSchema: { siteId: z.string().min(1) },
    },
    async ({ siteId }) => runTool(() => services.netlify.publishDemo(siteId)),
  );

  server.registerTool(
    "site_publish_staging",
    {
      description:
        "Publica o build STAGING no Netlify para aprovação do cliente (noindex, sem aviso de demonstração comercial).",
      inputSchema: { siteId: z.string().min(1) },
    },
    async ({ siteId }) => runTool(() => services.netlify.publishStaging(siteId)),
  );

  server.registerTool(
    "site_publish_production",
    {
      description:
        "Publica o site definitivo no Netlify. Bloqueado sem quitação integral confirmada, aprovação (quando aplicável), domínio ativo e HTTPS.",
      inputSchema: { siteId: z.string().min(1), dealId: z.string().optional() },
    },
    async ({ siteId, dealId }) => runTool(() => services.netlify.publishProduction({ siteId, ...(dealId ? { dealId } : {}) })),
  );

  server.registerTool(
    "site_deploy_status",
    {
      description: "Consulta o estado do projeto Netlify e do certificado SSL/HTTPS do site.",
      inputSchema: { siteId: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    async ({ siteId }) => runTool(() => services.netlify.status(siteId)),
  );

  server.registerTool(
    "site_rollback",
    {
      description: "Restaura um deploy anterior do site no Netlify (rollback auditado).",
      inputSchema: { siteId: z.string().min(1), deployId: z.string().min(1) },
    },
    async ({ siteId, deployId }) => runTool(() => services.netlify.rollback(siteId, deployId)),
  );

  server.registerTool(
    "site_set_domain",
    {
      description: "Configura o domínio próprio no Netlify. O domínio precisa estar registrado no CRM.",
      inputSchema: { siteId: z.string().min(1), domain: z.string().min(4).max(253) },
    },
    async ({ siteId, domain }) => runTool(() => services.netlify.setDomain(siteId, domain)),
  );

  server.registerTool(
    "site_validate_https",
    {
      description: "Consulta o certificado do Netlify e, se válido, registra HTTPS no domínio do CRM.",
      inputSchema: { siteId: z.string().min(1) },
    },
    async ({ siteId }) => runTool(() => services.netlify.validateHttps(siteId)),
  );
}
