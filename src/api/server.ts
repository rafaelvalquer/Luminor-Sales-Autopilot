import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import type { Logger } from "pino";
import { LuminorError, serializeError } from "../core/errors.js";
import type { Env } from "../config/env.js";
import type { Services } from "../services/app.js";

export interface ApiDeps {
  services: Services;
  env: Env;
  logger: Logger;
}

/**
 * API local (127.0.0.1). Endpoints internos exigem x-internal-token.
 * Futuramente concentra o gateway WhatsApp e o backend do dashboard.
 */
export async function buildApiServer(deps: ApiDeps) {
  const app = Fastify({ loggerInstance: deps.logger });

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
    };
  });

  app.get("/internal/status", { preHandler: requireToken }, async () => {
    const tasks = deps.services.tasks.list({ status: "pending", limit: 10 });
    return {
      automation: deps.services.settings.getAutomationState(),
      pendingTasks: tasks.length,
      nextTasks: tasks.map((task) => ({ id: task.id, type: task.type, dueAt: task.dueAt })),
    };
  });

  app.post<{ Body: { reason?: string } }>(
    "/internal/automation/pause",
    { preHandler: requireToken },
    async (request) => {
      return deps.services.settings.setAutomationPaused(true, request.body?.reason ?? "manual");
    },
  );

  app.post("/internal/automation/resume", { preHandler: requireToken }, async () => {
    return deps.services.settings.setAutomationPaused(false);
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof LuminorError) {
      const status = error.code === "not_found" ? 404 : error.code === "authorization_error" ? 403 : error.code === "conflict" ? 409 : 400;
      reply.code(status).send(serializeError(error));
      return;
    }
    deps.logger.error({ err: error }, "Erro não tratado na API");
    reply.code(500).send({ code: "internal_error", message: "Erro interno." });
  });

  return app;
}
