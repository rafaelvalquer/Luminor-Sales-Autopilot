import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CAMPAIGN_STAGES } from "../../domain/campaign-playbook.js";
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

  server.registerTool(
    "campaign_playbook_get",
    {
      description:
        "Playbook operacional completo da campanha (estágios, objetivo, ferramentas e regras). Consulte no início de cada campanha para não depender de instruções repetidas do Rafael.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => services.campaignRunner.playbook()),
  );

  server.registerTool(
    "campaign_start",
    {
      description:
        "Inicia o fluxo de uma campanha comercial (ex.: 30 oportunidades) com cidade, segmento e meta. Não envia mensagens nem autoriza contatos.",
      inputSchema: {
        name: z.string().min(3).max(120),
        targetCity: z.string().min(2).max(120),
        targetState: z.string().length(2).optional(),
        targetSegment: z.string().min(2).max(120),
        goalLeads: z.number().int().min(1).max(500).optional(),
        notes: z.string().max(2_000).optional(),
      },
    },
    async (args) => runTool(() => services.campaignRunner.start(args)),
  );

  server.registerTool(
    "campaign_add_leads",
    {
      description:
        "Vincula leads já registrados à campanha, criando o checkpoint inicial de cada um. Deduplica por campanha+lead.",
      inputSchema: {
        campaignId: z.string().min(1),
        leadIds: z.array(z.string().min(1)).min(1).max(100),
      },
    },
    async (args) => runTool(() => services.campaignRunner.addLeads(args)),
  );

  server.registerTool(
    "campaign_next_actions",
    {
      description:
        "Mostra o que fazer agora em cada lead da campanha (estágio, próximo estágio, checkpoint e ferramentas). Use para retomar após interrupção.",
      inputSchema: {
        campaignId: z.string().min(1),
        limit: z.number().int().min(1).max(50).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.campaignRunner.nextActions(args)),
  );

  server.registerTool(
    "campaign_checkpoint",
    {
      description:
        "Avança um lead para o próximo estágio da campanha SOMENTE com evidência real no banco (perfil, build, demo publicada, mensagem enviada, PIX, handoff...). Transições fora de ordem são recusadas.",
      inputSchema: {
        campaignId: z.string().min(1),
        leadId: z.string().min(1),
        stage: z.enum(CAMPAIGN_STAGES),
        evidence: z.record(z.unknown()).optional(),
        note: z.string().max(2_000).optional(),
      },
    },
    async (args) => runTool(() => services.campaignRunner.checkpoint(args)),
  );

  server.registerTool(
    "campaign_block_lead",
    {
      description:
        "Bloqueia um lead na campanha (falta de dado, erro externo, revisão humana). Ele sai da fila operacional até ser retomado.",
      inputSchema: {
        campaignId: z.string().min(1),
        leadId: z.string().min(1),
        reason: z.string().min(3).max(1_000),
      },
    },
    async (args) => runTool(() => services.campaignRunner.blockLead(args)),
  );

  server.registerTool(
    "campaign_resume_lead",
    {
      description: "Retoma um lead bloqueado, preservando o histórico de checkpoints.",
      inputSchema: {
        campaignId: z.string().min(1),
        leadId: z.string().min(1),
        note: z.string().max(1_000).optional(),
      },
    },
    async (args) => runTool(() => services.campaignRunner.resumeLead(args)),
  );

  server.registerTool(
    "campaign_progress",
    {
      description: "Progresso da campanha: meta, total, ativos, ganhos, perdidos e contagem por estágio.",
      inputSchema: { campaignId: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    async ({ campaignId }) => runTool(() => services.campaignRunner.progress(campaignId)),
  );

  server.registerTool(
    "negotiation_inbox",
    {
      description:
        "Caixa de retomada: conversas comerciais não lidas com resumo, estágio do negócio, demonstração, pendência de transferência, últimas mensagens e próxima ação sugerida. Use para 'verifique as mensagens e continue as negociações'.",
      inputSchema: { limit: z.number().int().min(1).max(50).optional() },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.campaignRunner.negotiationInbox(args)),
  );
}
