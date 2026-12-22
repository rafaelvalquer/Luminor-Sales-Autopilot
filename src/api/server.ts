import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import type { Logger } from "pino";
import { LuminorError, serializeError } from "../core/errors.js";
import type { Env } from "../config/env.js";
import type { Services } from "../services/app.js";
import { PIX_KEY_TYPES } from "../services/settings.js";

export interface ApiDeps {
  services: Services;
  env: Env;
  logger: Logger;
}

/**
 * API local (127.0.0.1). Endpoints internos exigem x-internal-token.
 * As ações administrativas NÃO são expostas via MCP: apenas esta API/painel.
 */
export async function buildApiServer(deps: ApiDeps) {
  const app = Fastify({ loggerInstance: deps.logger });
  const actor = `human:${deps.env.LUMINOR_OPERATOR_NAME}`;

  const requireToken = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (!deps.env.LUMINOR_INTERNAL_TOKEN) {
      reply.code(503).send({ error: "internal_token_not_configured", message: "Defina LUMINOR_INTERNAL_TOKEN no .env." });
      return;
    }
    const token = request.headers["x-internal-token"];
    if (typeof token !== "string" || token !== deps.env.LUMINOR_INTERNAL_TOKEN) {
      reply.code(401).send({ error: "unauthorized" });
      return;
    }
  };

  app.get("/health", async () => {
    const automation = deps.services.settings.getAutomationState();
    return {
      ok: true,
      service: "luminor-sales-autopilot",
      version: "0.1.0",
      database: "ok",
      automation,
      pixConfigured: deps.services.settings.getPixConfig().configured,
    };
  });

  app.get("/internal/status", { preHandler: requireToken }, async () => {
    const tasks = deps.services.tasks.list({ status: "pending", limit: 10 });
    return {
      automation: deps.services.settings.getAutomationState(),
      pendingTasks: tasks.length,
      nextTasks: tasks.map((task) => ({ id: task.id, type: task.type, dueAt: task.dueAt })),
      awaitingPaymentConfirmation: deps.services.payments.listAwaitingConfirmation().length,
      pendingHandoffs: deps.services.handoffs.list({ status: "pending", limit: 200 }).length,
    };
  });

  app.post<{ Body: { reason?: string } }>(
    "/internal/automation/pause",
    { preHandler: requireToken },
    async (request) => deps.services.settings.setAutomationPaused(true, request.body?.reason ?? "manual"),
  );

  app.post("/internal/automation/resume", { preHandler: requireToken }, async () =>
    deps.services.settings.setAutomationPaused(false),
  );

  // ---- Configuração (PIX editável pelo painel) ----

  app.get("/internal/settings", { preHandler: requireToken }, async () => ({
    automation: deps.services.settings.getAutomationState(),
    pix: deps.services.settings.getPixConfig(),
  }));

  app.put<{ Body: { keyType?: string; key?: string } }>(
    "/internal/settings/pix",
    { preHandler: requireToken },
    async (request) => {
      const keyType = request.body?.keyType;
      const key = request.body?.key;
      if (!keyType || !(PIX_KEY_TYPES as readonly string[]).includes(keyType)) {
        return { error: "invalid_key_type", allowed: PIX_KEY_TYPES };
      }
      if (!key) return { error: "missing_key" };
      return deps.services.settings.setPixConfig({
        keyType: keyType as (typeof PIX_KEY_TYPES)[number],
        key,
      });
    },
  );

  // ---- Financeiro manual (somente administrador) ----

  app.get<{ Querystring: { status?: string } }>(
    "/internal/admin/payments",
    { preHandler: requireToken },
    async (request) => deps.services.payments.list({ status: request.query.status }),
  );

  app.get("/internal/admin/payments/awaiting-confirmation", { preHandler: requireToken }, async () =>
    deps.services.payments.listAwaitingConfirmation(),
  );

  app.post<{ Params: { paymentId: string }; Body: { receivedAmountCents?: number; note?: string } }>(
    "/internal/admin/payments/:paymentId/confirm",
    { preHandler: requireToken },
    async (request) =>
      deps.services.payments.adminConfirmPayment({
        paymentId: request.params.paymentId,
        receivedAmountCents: request.body?.receivedAmountCents,
        actor,
        note: request.body?.note,
      }),
  );

  app.post<{ Params: { paymentId: string }; Body: { reason?: string } }>(
    "/internal/admin/payments/:paymentId/reject",
    { preHandler: requireToken },
    async (request) =>
      deps.services.payments.adminRejectPayment({
        paymentId: request.params.paymentId,
        reason: request.body?.reason ?? "Rejeitado pelo administrador",
        actor,
      }),
  );

  // ---- Transferências de atendimento ----

  app.get<{ Querystring: { status?: string } }>(
    "/internal/admin/handoffs",
    { preHandler: requireToken },
    async (request) => deps.services.handoffs.list({ status: request.query.status }),
  );

  app.post<{ Params: { handoffId: string } }>(
    "/internal/admin/handoffs/:handoffId/accept",
    { preHandler: requireToken },
    async (request) => deps.services.handoffs.accept(request.params.handoffId, actor),
  );

  app.post<{ Params: { handoffId: string } }>(
    "/internal/admin/handoffs/:handoffId/return",
    { preHandler: requireToken },
    async (request) => deps.services.handoffs.returnToCodex(request.params.handoffId, actor),
  );

  app.post<{ Params: { conversationId: string } }>(
    "/internal/admin/conversations/:conversationId/assume",
    { preHandler: requireToken },
    async (request) =>
      deps.services.conversations.handoffToHuman(
        request.params.conversationId,
        "Atendimento assumido pelo administrador",
        actor,
      ),
  );

  app.post<{ Params: { conversationId: string } }>(
    "/internal/admin/conversations/:conversationId/return-to-codex",
    { preHandler: requireToken },
    async (request) => deps.services.conversations.returnToCodex(request.params.conversationId, actor),
  );

  // ---- Contratação, publicação e domínios ----

  app.post<{ Params: { dealId: string }; Body: { amountCents?: number; note?: string } }>(
    "/internal/admin/deals/:dealId/balance-payment",
    { preHandler: requireToken },
    async (request) =>
      deps.services.payments.adminRegisterBalancePayment({
        dealId: request.params.dealId,
        amountCents: request.body?.amountCents,
        actor,
        note: request.body?.note,
      }),
  );

  app.post<{ Params: { dealId: string }; Body: { requireDomain?: boolean; reason?: string } }>(
    "/internal/admin/deals/:dealId/publish",
    { preHandler: requireToken },
    async (request) =>
      deps.services.deals.transition(request.params.dealId, "published", {
        actor,
        requireDomain: request.body?.requireDomain ?? false,
        reason: request.body?.reason ?? "Publicação aprovada pelo administrador",
      }),
  );

  app.post<{ Params: { dealId: string } }>(
    "/internal/admin/deals/:dealId/finalize",
    { preHandler: requireToken },
    async (request) =>
      deps.services.deals.transition(request.params.dealId, "delivered", {
        actor,
        reason: "Contratação finalizada pelo administrador",
      }),
  );

  app.get<{ Querystring: { leadId?: string } }>(
    "/internal/admin/domains",
    { preHandler: requireToken },
    async (request) => deps.services.domains.list({ leadId: request.query.leadId }),
  );

  app.post<{ Body: { leadId?: string; fqdn?: string; registrar?: string; expiresAt?: string; notes?: string } }>(
    "/internal/admin/domains",
    { preHandler: requireToken },
    async (request) => {
      const { leadId, fqdn, registrar, expiresAt, notes } = request.body ?? {};
      if (!leadId || !fqdn) return { error: "leadId e fqdn são obrigatórios" };
      const expiresAtMs = expiresAt ? Date.parse(expiresAt) : undefined;
      if (expiresAt && Number.isNaN(expiresAtMs)) return { error: "expiresAt inválido (use ISO 8601)" };
      return deps.services.domains.register({
        leadId,
        fqdn,
        registrar,
        expiresAt: expiresAtMs,
        notes,
        actor,
      });
    },
  );

  app.post<{ Params: { domainId: string }; Body: { dueAt?: string } }>(
    "/internal/admin/domains/:domainId/renewal",
    { preHandler: requireToken },
    async (request) => {
      const dueAt = request.body?.dueAt ? Date.parse(request.body.dueAt) : Number.NaN;
      if (Number.isNaN(dueAt)) return { error: "dueAt inválido (use ISO 8601)" };
      return deps.services.domains.scheduleRenewal({
        domainId: request.params.domainId,
        dueAt,
        actor,
      });
    },
  );

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof LuminorError) {
      const status =
        error.code === "not_found"
          ? 404
          : error.code === "authorization_error"
            ? 403
            : error.code === "conflict"
              ? 409
              : 400;
      reply.code(status).send(serializeError(error));
      return;
    }
    deps.logger.error({ err: error }, "Erro não tratado na API");
    reply.code(500).send({ code: "internal_error", message: "Erro interno." });
  });

  return app;
}
