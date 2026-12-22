import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ValidationError } from "../../core/errors.js";
import { DEAL_STAGES } from "../../domain/pipeline.js";
import { listAudit } from "../../services/audit.js";
import type { Services } from "../../services/app.js";
import { runTool } from "../result.js";

const modalitySchema = z.enum(["full", "deposit_balance"]);
const paymentKindSchema = z.enum(["full", "deposit", "balance"]);

export function registerOpsTools(server: McpServer, services: Services): void {
  server.registerTool(
    "automation_get_status",
    {
      description: "Informa se a automação está pausada e o motivo. Pausa/retomada são controles humanos via API local.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => services.settings.getAutomationState()),
  );

  server.registerTool(
    "outreach_autonomy_status",
    {
      description:
        "Status da autorização OPERACIONAL do Rafael para o Codex iniciar abordagens sem aprovação individual (não é autorização do destinatário). Concessão/revogação é ação administrativa via API/painel.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => services.settings.getOutreachAutonomy()),
  );

  server.registerTool(
    "task_list",
    {
      description: "Lista tarefas da fila persistente (pendentes, executando, concluídas, com erro).",
      inputSchema: {
        status: z.enum(["pending", "running", "done", "failed", "cancelled"]).optional(),
        type: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.tasks.list(args)),
  );

  server.registerTool(
    "task_schedule_followup",
    {
      description: "Agenda um acompanhamento comercial para um lead em data futura (ISO 8601). Sobrevive a reinícios.",
      inputSchema: {
        leadId: z.string().min(1),
        dueAt: z.string().min(1).describe("Data/hora ISO 8601, ex.: 2026-12-23T14:00:00-03:00"),
        note: z.string().min(1).max(2_000),
      },
    },
    async ({ leadId, dueAt, note }) =>
      runTool(() => {
        const timestamp = Date.parse(dueAt);
        if (Number.isNaN(timestamp)) throw new ValidationError(`dueAt inválido: ${dueAt}`);
        return services.tasks.enqueue({
          type: "followup.contact",
          payload: { leadId, note },
          priority: 40,
          dueAt: timestamp,
          dedupeKey: `followup:${leadId}:${timestamp}`,
        });
      }),
  );

  server.registerTool(
    "task_cancel",
    {
      description: "Cancela uma tarefa pendente (ex.: acompanhamento que não faz mais sentido).",
      inputSchema: { taskId: z.string().min(1), reason: z.string().max(500).optional() },
    },
    async ({ taskId, reason }) => runTool(() => services.tasks.cancel(taskId, reason)),
  );

  server.registerTool(
    "deal_create",
    {
      description: "Cria um negócio (deal) para um lead, opcionalmente com a modalidade de pagamento definida.",
      inputSchema: {
        leadId: z.string().min(1),
        campaignId: z.string().optional(),
        modality: modalitySchema.optional(),
      },
    },
    async (args) => runTool(() => services.deals.create(args)),
  );

  server.registerTool(
    "deal_get",
    {
      description: "Detalhe de um negócio, incluindo pagamentos confirmados e pendentes.",
      inputSchema: { dealId: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    async ({ dealId }) =>
      runTool(() => ({
        deal: services.deals.get(dealId),
        financial: services.payments.status({ dealId }),
      })),
  );

  server.registerTool(
    "deal_list",
    {
      description: "Lista negócios por lead, estágio ou status.",
      inputSchema: {
        leadId: z.string().optional(),
        stage: z.enum(DEAL_STAGES).optional(),
        status: z.enum(["open", "won", "lost", "cancelled"]).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.deals.list(args)),
  );

  server.registerTool(
    "deal_set_modality",
    {
      description: "Define a modalidade de pagamento (integral ou entrada + saldo) antes do contrato.",
      inputSchema: { dealId: z.string().min(1), modality: modalitySchema },
    },
    async ({ dealId, modality }) => runTool(() => services.deals.setModality(dealId, modality)),
  );

  server.registerTool(
    "deal_transition",
    {
      description:
        "Avança o estágio do negócio. Bloqueios automáticos: pagamento não confirmado, saldo sem aprovação, publicação sem quitação integral.",
      inputSchema: {
        dealId: z.string().min(1),
        to: z.enum(DEAL_STAGES),
        reason: z.string().max(500).optional(),
        requireDomain: z.boolean().optional(),
      },
    },
    async ({ dealId, to, reason, requireDomain }) =>
      runTool(() => services.deals.transition(dealId, to, { reason, requireDomain })),
  );

  server.registerTool(
    "deal_set_client_approval",
    {
      description: "Registra (ou revoga) a aprovação do cliente pelo site durante revisão/produção.",
      inputSchema: { dealId: z.string().min(1), approved: z.boolean() },
    },
    async ({ dealId, approved }) => runTool(() => services.deals.setClientApproval(dealId, approved)),
  );

  server.registerTool(
    "payment_conditions_get",
    {
      description:
        "Condições de pagamento: preços oficiais em centavos, modalidades, renovação e chave PIX configurada localmente. Consulte antes de falar de valores.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => services.payments.conditions()),
  );

  server.registerTool(
    "payment_prepare_pix_message",
    {
      description:
        "Monta a mensagem de PIX (chave, valor, modalidade e aviso de confirmação manual). Não altera estado nem registra envio.",
      inputSchema: { dealId: z.string().min(1), kind: paymentKindSchema.optional() },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.payments.preparePixMessage(args)),
  );

  server.registerTool(
    "payment_instructions_sent",
    {
      description:
        "Registra que as instruções de PIX foram enviadas ao cliente e cria a cobrança esperada (status pending). Não confirma pagamento.",
      inputSchema: { dealId: z.string().min(1), kind: paymentKindSchema.optional() },
    },
    async (args) => runTool(() => services.payments.registerInstructionsSent(args)),
  );

  server.registerTool(
    "payment_report_received",
    {
      description:
        "Registra que o cliente INFORMOU pagamento (texto/comprovante). Muda o pagamento para reported, cria tarefa de confirmação manual, pausa respostas automáticas e transfere a conversa para o Rafael. NUNCA confirma recebimento.",
      inputSchema: {
        dealId: z.string().min(1),
        conversationId: z.string().optional(),
        amountCents: z.number().int().positive().optional(),
        note: z.string().max(2_000).optional(),
        proofPath: z.string().max(1_000).optional(),
        requestedChanges: z.array(z.string().max(300)).max(20).optional(),
      },
    },
    async (args) => runTool(() => services.payments.reportReceived(args)),
  );

  server.registerTool(
    "payment_status_get",
    {
      description:
        "Status financeiro de um negócio/lead: total, confirmado, informado pelo cliente e saldo restante. Confirmação é exclusiva do administrador.",
      inputSchema: { dealId: z.string().optional(), leadId: z.string().optional() },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.payments.status(args)),
  );

  server.registerTool(
    "balance_due_get",
    {
      description: "Consulta o saldo restante de um negócio em centavos.",
      inputSchema: { dealId: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    async ({ dealId }) => runTool(() => services.payments.balanceDue(dealId)),
  );

  server.registerTool(
    "sales_awaiting_confirmation_list",
    {
      description: "Lista vendas com pagamento informado pelo cliente aguardando confirmação manual do Rafael.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => runTool(() => services.payments.listAwaitingConfirmation()),
  );

  server.registerTool(
    "handoff_to_human",
    {
      description:
        "Transfere a conversa para o Rafael e pausa respostas automáticas. Use quando o cliente pedir humano, houver disputa ou o caso exigir decisão humana.",
      inputSchema: {
        conversationId: z.string().min(1),
        dealId: z.string().optional(),
        reason: z.string().min(3).max(500),
        requestedChanges: z.array(z.string().max(300)).max(20).optional(),
      },
    },
    async ({ conversationId, dealId, reason, requestedChanges }) =>
      runTool(() => {
        const conversation = services.conversations.getConversation(conversationId);
        return services.handoffs.create({
          conversationId,
          dealId,
          leadId: conversation.leadId,
          kind: "manual_request",
          reason,
          requestedChanges,
        });
      }),
  );

  server.registerTool(
    "handoff_summary_generate",
    {
      description:
        "Gera o resumo de transferência da venda: empresa, responsável, telefone, segmento, cidade, demonstração, histórico, valor, modalidade, valor informado, comprovante, alterações, pendências e próximas ações.",
      inputSchema: { conversationId: z.string().optional(), dealId: z.string().optional() },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.handoffs.generateSummary(args)),
  );

  server.registerTool(
    "audit_list",
    {
      description: "Consulta a trilha de auditoria (ações do Codex, administrador, sistema e gateway WhatsApp).",
      inputSchema: {
        entityType: z.string().max(60).optional(),
        entityId: z.string().max(120).optional(),
        action: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(500).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => listAudit(services.ctx, args)),
  );
}
