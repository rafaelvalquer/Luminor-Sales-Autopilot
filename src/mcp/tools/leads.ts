import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { LEAD_STATUSES } from "../../domain/pipeline.js";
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

export function registerLeadTools(server: McpServer, services: Services): void {
  server.registerTool(
    "lead_upsert",
    {
      description:
        "Cria ou atualiza uma oportunidade comercial. Deduplica por telefone/WhatsApp, site ou empresa+cidade. Registra origem, evidências e consentimento. Retorna o lead consolidado.",
      inputSchema: {
        companyName: z.string().min(1).max(200),
        source: z.string().min(1).max(120),
        campaignId: z.string().optional(),
        contactName: z.string().max(120).optional(),
        phone: z.string().max(40).optional(),
        whatsappId: z.string().max(40).optional(),
        email: z.string().email().optional(),
        city: z.string().max(120).optional(),
        state: z.string().length(2).optional(),
        segment: z.string().max(120).optional(),
        websiteUrl: z.string().url().optional(),
        instagramUrl: z.string().url().optional(),
        googleBusinessUrl: z.string().url().optional(),
        sourceUrl: z.string().url().optional(),
        evidence: z.record(z.unknown()).optional(),
        notes: z.string().max(4_000).optional(),
        contactAuthorized: z.boolean().optional(),
        consentSource: z.string().max(200).optional(),
        signals: signalsSchema,
      },
    },
    async (args) => runTool(() => services.leads.upsert(args)),
  );

  server.registerTool(
    "lead_get",
    {
      description: "Detalhe de um lead, incluindo score e flags de consentimento/do_not_contact.",
      inputSchema: { leadId: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    async ({ leadId }) => runTool(() => services.leads.get(leadId)),
  );

  server.registerTool(
    "lead_list",
    {
      description: "Lista leads por status, score mínimo, campanha ou busca textual, ordenados por potencial.",
      inputSchema: {
        status: z.enum(LEAD_STATUSES).optional(),
        minScore: z.number().int().min(0).max(100).optional(),
        campaignId: z.string().optional(),
        search: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(200).optional(),
        offset: z.number().int().min(0).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.leads.list(args)),
  );

  server.registerTool(
    "lead_update_status",
    {
      description:
        "Avança o lead no funil comercial (new → qualified → contacted → engaged → negotiating → won/lost). Transições inválidas são bloqueadas.",
      inputSchema: {
        leadId: z.string().min(1),
        to: z.enum(LEAD_STATUSES),
      },
    },
    async ({ leadId, to }) => runTool(() => services.leads.updateStatus(leadId, to)),
  );

  server.registerTool(
    "lead_set_contact_authorization",
    {
      description:
        "Registra ou revoga autorização de contato. Sem autorização registrada, nenhuma mensagem pode ser enviada. Bloqueado para leads do_not_contact.",
      inputSchema: {
        leadId: z.string().min(1),
        authorized: z.boolean(),
        source: z.string().max(200).optional(),
      },
    },
    async ({ leadId, authorized, source }) =>
      runTool(() => services.leads.setContactAuthorization(leadId, authorized, source)),
  );

  server.registerTool(
    "lead_mark_do_not_contact",
    {
      description:
        "Marca o lead como do_not_contact (recusa, opt-out, bloqueio) e pausa as conversas. Irreversível por ferramenta: reautorização exige intervenção humana auditada.",
      inputSchema: {
        leadId: z.string().min(1),
        reason: z.string().min(3).max(500),
      },
    },
    async ({ leadId, reason }) => runTool(() => services.leads.markDoNotContact(leadId, reason)),
  );

  server.registerTool(
    "lead_recompute_score",
    {
      description:
        "Recalcula o Lead Score 0–100 com sinais adicionais (site, avaliações, aderência de segmento/cidade). Retorna o breakdown por fator.",
      inputSchema: { leadId: z.string().min(1), signals: signalsSchema },
    },
    async ({ leadId, signals }) =>
      runTool(() => services.leads.recomputeScore(leadId, signals ?? {})),
  );
}
