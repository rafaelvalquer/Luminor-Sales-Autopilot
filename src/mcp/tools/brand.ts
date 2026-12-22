import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Services } from "../../services/app.js";
import { runTool } from "../result.js";

const profileShape = z
  .record(z.unknown())
  .describe(
    "Objeto brand-profile: companyName/segment {value,source,confidence}, colors {primary,secondary,accent?,background,text} em #RRGGBB, typography {heading,body}, style, productsServices[], photos[{path,alt,authorized,source}], hours, social, differentiators[], verifiedInfo[].",
  );

export function registerBrandTools(server: McpServer, services: Services): void {
  server.registerTool(
    "brand_profile_upsert",
    {
      description:
        "Cria/substitui o perfil de identidade visual de um lead (nova versão, status draft). Cada fato exige origem e confiança; nada é inventado.",
      inputSchema: { leadId: z.string().min(1), profile: profileShape },
    },
    async ({ leadId, profile }) => runTool(() => services.brand.upsert(leadId, profile)),
  );

  server.registerTool(
    "brand_profile_update",
    {
      description: "Atualiza campos de topo do perfil visual (merge raso) e volta o status para draft.",
      inputSchema: { leadId: z.string().min(1), patch: z.record(z.unknown()) },
    },
    async ({ leadId, patch }) => runTool(() => services.brand.update(leadId, patch)),
  );

  server.registerTool(
    "brand_profile_get",
    {
      description: "Consulta o perfil visual do lead com avisos de validação.",
      inputSchema: { leadId: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    async ({ leadId }) => runTool(() => services.brand.get(leadId)),
  );

  server.registerTool(
    "brand_profile_validate",
    {
      description:
        "Valida o perfil visual (contraste, fatos sem confiança, fotos autorizadas). Só perfil validado pode gerar site.",
      inputSchema: { leadId: z.string().min(1) },
    },
    async ({ leadId }) => runTool(() => services.brand.validate(leadId)),
  );

  server.registerTool(
    "brand_profile_list",
    {
      description: "Lista perfis visuais por status.",
      inputSchema: {
        status: z.enum(["draft", "validated"]).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.brand.list(args)),
  );
}
