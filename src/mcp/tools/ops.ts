import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ValidationError } from "../../core/errors.js";
import { DEAL_STAGES } from "../../domain/pipeline.js";
import { listAudit } from "../../services/audit.js";
import type { Services } from "../../services/app.js";
import { runTool } from "../result.js";

const modalitySchema = z.enum(["full", "deposit_balance"]);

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
      description: "Detalhe de um negócio.",
      inputSchema: { dealId: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    async ({ dealId }) => runTool(() => services.deals.get(dealId)),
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
    async ({ dealId, approved }) =>
      runTool(() => services.deals.setClientApproval(dealId, approved)),
  );

  server.registerTool(
    "payment_create_charge",
    {
      description:
        "Cria cobrança no gateway financeiro para o negócio (integral, entrada ou saldo). Idempotente por negócio/tipo. Sem gateway configurado, retorna erro claro.",
      inputSchema: {
        dealId: z.string().min(1),
        kind: z.enum(["full", "deposit", "balance"]),
        billingType: z.enum(["PIX", "BOLETO", "CREDIT_CARD"]).optional(),
      },
    },
    async (args) => runTool(() => services.payments.createCharge(args)),
  );

  server.registerTool(
    "payment_sync_status",
    {
      description:
        "Consulta autenticada do gateway e, se pago, confirma o pagamento pelo mesmo caminho seguro do webhook. Nunca confirma por mensagem/comprovante.",
      inputSchema: { paymentId: z.string().min(1) },
    },
    async ({ paymentId }) => runTool(() => services.payments.syncStatus(paymentId)),
  );

  server.registerTool(
    "payment_list",
    {
      description: "Lista cobranças por negócio, lead ou status.",
      inputSchema: {
        dealId: z.string().optional(),
        leadId: z.string().optional(),
        status: z.enum(["pending", "confirmed", "refunded", "cancelled"]).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => runTool(() => services.payments.list(args)),
  );

  server.registerTool(
    "audit_list",
    {
      description: "Consulta a trilha de auditoria (ações do Codex, gateway, sistema e humano).",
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
