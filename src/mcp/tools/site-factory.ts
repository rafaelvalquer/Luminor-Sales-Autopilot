import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { listLayoutFamilies, segmentDesignBrief } from "../../domain/layout-families.js";
import type { Services } from "../../services/app.js";
import { runTool } from "../result.js";

export function registerSiteFactoryTools(server: McpServer, services: Services): void {
  server.registerTool(
    "layout_families_list",
    {
      description: "Lista as famílias de layout disponíveis (barbearia, clínica, restaurante, etc.) com seções e variante de hero.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => listLayoutFamilies()),
  );

  server.registerTool(
    "design_brief_get",
    {
      description:
        "Briefing de direção de arte para o segmento: postura visual, tipografia, paleta, movimentos de layout, direção de fotos, foco de conversão e o que evitar. Use antes de criar o site.",
      inputSchema: { segment: z.string().min(2).max(120) },
      annotations: { readOnlyHint: true },
    },
    async ({ segment }) => runTool(() => segmentDesignBrief(segment)),
  );

  server.registerTool(
    "site_create",
    {
      description:
        "Cria um projeto de site para um lead com perfil visual VALIDADO. O conteúdo é validado; a família de layout pode ser sugerida pelo segmento. O portão comercial exige WhatsApp viável e autorização registrada.",
      inputSchema: {
        leadId: z.string().min(1),
        name: z.string().min(2).max(160).optional(),
        templateFamily: z.string().max(60).optional(),
        content: z.record(z.unknown()),
        dealId: z.string().optional(),
        purpose: z.enum(["commercial_demo", "client_project", "authorized_other"]).optional(),
      },
    },
    async (args) => runTool(() => services.siteFactory.create(args)),
  );

  server.registerTool(
    "site_update_content",
    {
      description:
        "Aplica alterações solicitadas pelo cliente: valida o novo conteúdo, incrementa a versão e marca o build como pendente.",
      inputSchema: {
        siteId: z.string().min(1),
        content: z.record(z.unknown()),
        note: z.string().max(2_000).optional(),
      },
    },
    async ({ siteId, content, note }) => runTool(() => services.siteFactory.updateContent(siteId, content, note)),
  );

  server.registerTool(
    "site_generate",
    {
      description:
        "Executa o build Astro real do site no ambiente escolhido (demo/staging/production) e valida links, robôs, canonical e segredos. Em produção exige domínio registrado. Pode demorar.",
      inputSchema: {
        siteId: z.string().min(1),
        environment: z.enum(["demo", "staging", "production"]).optional(),
      },
    },
    async ({ siteId, environment }) =>
      runTool(() => services.siteFactory.generate(siteId, environment ? { environment } : {})),
  );

  server.registerTool(
    "site_builds_list",
    {
      description: "Lista os builds imutáveis de um site por ambiente e status.",
      inputSchema: {
        siteId: z.string().optional(),
        environment: z.enum(["demo", "staging", "production"]).optional(),
        status: z.enum(["building", "built", "failed", "quality_failed"]).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.siteFactory.listBuilds(args)),
  );

  server.registerTool(
    "site_get",
    {
      description: "Detalhe do projeto de site (status de build, versão, caminho de saída, deploy).",
      inputSchema: { siteId: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    async ({ siteId }) => runTool(() => services.siteFactory.get(siteId)),
  );

  server.registerTool(
    "site_list",
    {
      description: "Lista projetos de site por lead ou status de build.",
      inputSchema: {
        leadId: z.string().optional(),
        buildStatus: z.enum(["pending", "built", "failed", "quality_failed"]).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.siteFactory.list(args)),
  );
}
