import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CAMPAIGN_STAGES } from "../../domain/campaign-playbook.js";
import { RESPONSE_KINDS } from "../../domain/response-classification.js";
import type { Services } from "../../services/app.js";
import { runTool } from "../result.js";

const limitsSchema = z
  .object({
    maxSearches: z.number().int().positive().optional(),
    maxCompanies: z.number().int().positive().optional(),
    maxOutreach: z.number().int().positive().optional(),
    maxAttemptsPerLead: z.number().int().positive().optional(),
    maxDurationMs: z.number().int().positive().optional(),
  })
  .optional();

export function registerCampaignTools(server: McpServer, services: Services): void {
  server.registerTool(
    "campaign_create",
    {
      description:
        "Cria uma campanha comercial (cidade/segmento/meta de CONVERSAS) para organizar prospecção, contato e negociação.",
      inputSchema: {
        name: z.string().min(3).max(120),
        targetCity: z.string().min(2).max(120).optional(),
        targetState: z.string().length(2).optional(),
        targetSegment: z.string().min(2).max(120).optional(),
        goalConversations: z.number().int().min(0).max(10_000).optional(),
        limits: limitsSchema,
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
        status: z.string().max(40).optional(),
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
        "Playbook operacional completo (funil de 19 etapas + exceções, objetivo, ferramentas e regras). Consulte no início de cada campanha.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => services.campaignRunner.playbook()),
  );

  server.registerTool(
    "campaign_start",
    {
      description:
        "Inicia uma campanha. A meta é de CONVERSAS COMERCIAIS ESTABELECIDAS (resposta humana relevante), nunca de empresas encontradas ou mensagens enviadas. GoalLeads é alias legado interpretado como conversas. NÃO envia mensagens nem autoriza contatos.",
      inputSchema: {
        name: z.string().min(3).max(120),
        targetCity: z.string().min(2).max(120),
        targetState: z.string().length(2).optional(),
        targetSegment: z.string().min(2).max(120),
        goalConversations: z.number().int().min(1).max(500).optional(),
        goalLeads: z.number().int().min(1).max(500).optional().describe("alias legado: interpretado como meta de conversas"),
        limits: limitsSchema,
        cities: z.array(z.string().min(2).max(120)).max(50).optional(),
        segments: z.array(z.string().min(2).max(120)).max(50).optional(),
        sources: z.array(z.string().max(60)).max(20).optional(),
        notes: z.string().max(2_000).optional(),
      },
    },
    async (args) => runTool(() => services.campaignRunner.start(args)),
  );

  server.registerTool(
    "campaign_set_goal",
    {
      description: "Atualiza a meta de conversas estabelecidas de uma campanha existente.",
      inputSchema: { campaignId: z.string().min(1), goalConversations: z.number().int().min(0).max(10_000) },
    },
    async ({ campaignId, goalConversations }) =>
      runTool(() => services.campaigns.setGoal(campaignId, goalConversations)),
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
        "Mostra o que fazer agora em cada lead da campanha (etapa, próxima etapa, checkpoint e ferramentas). Use para retomar após interrupção.",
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
        "Avança um lead no funil SOMENTE com evidência real no banco (WhatsApp validado, autorização, perfil, build, demo publicada, mensagem enviada, resposta humana, PIX, handoff...). Transições fora de ordem são recusadas.",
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
    "campaign_sync",
    {
      description:
        "Reconcilia a campanha com o banco: processa respostas pendentes, atualiza estágios e decide meta/limites. Use ao retomar após reinício.",
      inputSchema: { campaignId: z.string().min(1) },
    },
    async ({ campaignId }) => runTool(() => services.campaignRunner.sync(campaignId)),
  );

  server.registerTool(
    "campaign_record_response",
    {
      description:
        "Revisa manualmente a classificação de uma resposta recebida (humana relevante, neutra, recusa, automática, ausência, bot, número inválido, opt-out) e aplica o efeito no funil. Use após ler o contexto.",
      inputSchema: {
        leadId: z.string().min(1),
        messageId: z.string().optional(),
        kind: z.enum(RESPONSE_KINDS),
        note: z.string().max(1_000).optional(),
      },
    },
    async (args) => runTool(() => services.campaignRunner.recordInboundMessage(args)),
  );

  server.registerTool(
    "campaign_control",
    {
      description:
        "Ponto de decisão da campanha: meta de conversas, estabelecidas, restantes, aguardando resposta, descartadas, limites usados e próximo passo (continuar pesquisando ou processar respostas).",
      inputSchema: { campaignId: z.string().min(1) },
    },
    async ({ campaignId }) => runTool(() => services.campaignRunner.control(campaignId)),
  );

  server.registerTool(
    "campaign_next_batch",
    {
      description:
        "Executa um lote controlado de prospecção contínua: pesquisa empresas em cidade/segmento/fonte, filtra duplicadas e sem telefone, prioriza maior Lead Score (sem site/presença fraca), registra no CRM e adiciona à campanha. Registra o lote para retomada e limites.",
      inputSchema: {
        campaignId: z.string().min(1),
        limit: z.number().int().min(1).max(50).optional(),
        city: z.string().min(2).max(120).optional(),
        segment: z.string().min(2).max(120).optional(),
        source: z.string().max(60).optional(),
        minScore: z.number().int().min(0).max(100).optional(),
        autoRegister: z.boolean().optional(),
      },
    },
    async (args) => runTool(() => services.campaignRunner.nextBatch(args)),
  );

  server.registerTool(
    "campaign_report",
    {
      description:
        "Relatório completo separando prospecção, contato, conversa estabelecida, negociação e venda: taxa de resposta, conversão, receita potencial e confirmada, recusas, inválidos, entregues/lidos etc.",
      inputSchema: { campaignId: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    async ({ campaignId }) => runTool(() => services.campaignRunner.report(campaignId)),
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
      description:
        "Progresso da campanha: meta de conversas, estabelecidas, restantes, aguardando resposta, descartadas, limites e contagem por etapa do funil.",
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
