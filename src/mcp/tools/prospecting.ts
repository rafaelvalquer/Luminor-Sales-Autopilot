import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Services } from "../../services/app.js";
import { runTool } from "../result.js";

const signalsSchema = z
  .object({
    hasWebsite: z.boolean().optional(),
    websiteOutdated: z.boolean().optional(),
    hasPhone: z.boolean().optional(),
    hasWhatsApp: z.boolean().optional(),
    whatsappValidated: z.boolean().optional(),
    whatsappInvalid: z.boolean().optional(),
    hasEmail: z.boolean().optional(),
    hasInstagram: z.boolean().optional(),
    hasGoogleBusiness: z.boolean().optional(),
    segmentFit: z.enum(["high", "medium", "low", "unknown"]).optional(),
    cityFit: z.boolean().optional(),
    reviewCount: z.number().int().min(0).optional(),
    contactAuthorized: z.boolean().optional(),
  })
  .optional();

const candidateSchema = z.object({
  companyName: z.string().min(1).max(200),
  source: z.string().min(1).max(60),
  sourceId: z.string().min(1).max(200),
  phone: z.string().max(40).nullish(),
  email: z.string().email().max(200).nullish(),
  websiteUrl: z.string().url().nullish(),
  instagramUrl: z.string().url().nullish(),
  city: z.string().max(120).nullish(),
  state: z.string().length(2).nullish(),
  segment: z.string().max(120).nullish(),
  sourceUrl: z.string().url().nullish(),
  evidence: z.record(z.unknown()).optional(),
  signals: signalsSchema,
  digitalPresence: z
    .object({
      url: z.string(),
      finalUrl: z.string(),
      reachable: z.boolean(),
      statusCode: z.number().nullable(),
      https: z.boolean(),
      title: z.string().nullable(),
      platform: z.string().nullable(),
      hasViewportMeta: z.boolean(),
      outdatedSignals: z.array(z.string()),
      modernSignals: z.array(z.string()),
      styleSignals: z.object({
        colors: z.array(z.object({ value: z.string(), count: z.number() })),
        fonts: z.array(z.string()),
        logoUrl: z.string().nullable(),
        socialLinks: z.object({
          instagram: z.string().optional(),
          facebook: z.string().optional(),
          whatsapp: z.string().optional(),
        }),
        hasWhatsAppLink: z.boolean(),
        hasContactForm: z.boolean(),
      }),
      error: z.string().nullable(),
      elapsedMs: z.number(),
      fetchedAt: z.number(),
    })
    .nullish(),
});

export function registerProspectingTools(server: McpServer, services: Services): void {
  server.registerTool(
    "prospect_sources_list",
    {
      description: "Lista fontes de prospecção disponíveis (ex.: OpenStreetMap/Overpass, Google Places).",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => services.prospecting.listSources()),
  );

  server.registerTool(
    "prospect_search",
    {
      description:
        "Pesquisa empresas reais em cidade/segmento, analisa presença digital, calcula Lead Score e sinaliza duplicidades. Não grava leads: use prospect_register depois de revisar.",
      inputSchema: {
        city: z.string().min(2).max(120),
        state: z.string().length(2).optional(),
        segment: z.string().min(2).max(120),
        limit: z.number().int().min(1).max(50).optional(),
        source: z.string().max(60).optional().describe("id da fonte; omita para usar a primeira disponível"),
      },
    },
    async (args) => runTool(() => services.prospecting.search(args)),
  );

  server.registerTool(
    "prospect_analyze_website",
    {
      description:
        "Analisa um site público: HTTPS, responsividade, plataforma, sinais de site antigo/moderno. Bloqueia hosts locais/privados.",
      inputSchema: { url: z.string().url().max(2_000) },
      annotations: { readOnlyHint: true },
    },
    async ({ url }) => runTool(() => services.prospecting.analyzeWebsite(url)),
  );

  server.registerTool(
    "prospect_register",
    {
      description:
        "Registra no CRM as oportunidades selecionadas (até 30), deduplicando por telefone/site/empresa+cidade. Não registra consentimento de contato por padrão.",
      inputSchema: {
        candidates: z.array(candidateSchema).min(1).max(30),
        campaignId: z.string().optional(),
        contactAuthorized: z.boolean().optional(),
        consentSource: z.string().max(200).optional(),
      },
    },
    async (args) => runTool(() => services.prospecting.register(args)),
  );
}
