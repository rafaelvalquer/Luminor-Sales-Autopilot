import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import QRCode from "qrcode";
import { z } from "zod";
import type { Logger } from "pino";
import { LuminorError, serializeError } from "../core/errors.js";
import { normalizePhoneE164BR } from "../core/phone.js";
import { LEAD_CLASSIFICATIONS, type LeadClassification } from "../domain/contact-classification.js";
import type { Env } from "../config/env.js";
import type { Services } from "../services/app.js";
import { createAdminAuthorization } from "../services/admin-authorization.js";
import { listAudit, recordAudit } from "../services/audit.js";
import type { MaintenanceService } from "../services/maintenance.js";
import { PIX_KEY_TYPES } from "../services/settings.js";
import type { WhatsAppStatus } from "../integrations/whatsapp/channel.js";
import { renderAcquisitionPage } from "./acquisition-page.js";
import { renderConnectPage } from "./connect-page.js";

export interface WhatsAppControl {
  status(): WhatsAppStatus & { workerRunning: boolean };
  start(): Promise<void>;
  stop(): Promise<void>;
  isRegisteredNumber(phoneE164: string): Promise<boolean>;
  ownNumber(): string | null;
}

export interface ApiDeps {
  services: Services;
  env: Env;
  logger: Logger;
  whatsapp?: WhatsAppControl;
  maintenance?: MaintenanceService;
}

/**
 * API local (127.0.0.1). Endpoints internos exigem x-internal-token.
 * As ações administrativas NÃO são expostas via MCP: apenas esta API/painel.
 */
export async function buildApiServer(deps: ApiDeps) {
  const app = Fastify({ loggerInstance: deps.logger });
  const actor = `human:${deps.env.LUMINOR_OPERATOR_NAME}`;

  // Token efêmero da página local de conexão do WhatsApp (nunca o token operacional).
  const connectSessions = new Map<string, number>();
  const CONNECT_TTL_MS = 30 * 60_000;
  function connectTokenValid(token: string | undefined): boolean {
    if (!token) return false;
    const expiresAt = connectSessions.get(token);
    if (!expiresAt) return false;
    if (expiresAt < Date.now()) {
      connectSessions.delete(token);
      return false;
    }
    return true;
  }

  // Dashboard compilado (se existir) e artefatos dos sites gerados.
  const dashboardDist = resolve("dashboard/dist");
  if (existsSync(dashboardDist)) {
    await app.register(fastifyStatic, { root: dashboardDist, prefix: "/" });
  }
  const artifactsRoot = resolve("sites-out");
  if (existsSync(artifactsRoot)) {
    await app.register(fastifyStatic, { root: artifactsRoot, prefix: "/artifacts/", decorateReply: false });
  }

  const headerValue = (request: FastifyRequest, name: string): string | undefined => {
    const value = request.headers[name];
    return typeof value === "string" ? value : undefined;
  };

  /**
   * Autenticação separada:
   * - operacional (x-operator-token): status, pausa/retomada;
   * - administrativa (x-admin-token): dinheiro, atendimento, configurações, publicação.
   */
  const requireToken = (kind: "operator" | "admin") =>
    async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
      const expected = kind === "admin" ? deps.env.LUMINOR_ADMIN_TOKEN : deps.env.LUMINOR_OPERATOR_TOKEN;
      if (!expected) {
        reply.code(503).send({
          error: `${kind}_token_not_configured`,
          message: `Defina ${kind === "admin" ? "LUMINOR_ADMIN_TOKEN" : "LUMINOR_OPERATOR_TOKEN"} no .env.`,
        });
        return;
      }
      const token = headerValue(request, kind === "admin" ? "x-admin-token" : "x-operator-token");
      if (!token || token !== expected) {
        reply.code(401).send({ error: "unauthorized" });
        return;
      }
    };

  const requireOperator = requireToken("operator");
  const requireAdmin = requireToken("admin");

  const adminAuthorization = (request: FastifyRequest) =>
    createAdminAuthorization({
      actor,
      token: headerValue(request, "x-admin-token"),
      expectedToken: deps.env.LUMINOR_ADMIN_TOKEN,
    });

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

  app.get("/internal/status", { preHandler: requireOperator }, async () => {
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
    { preHandler: requireOperator },
    async (request) => deps.services.settings.setAutomationPaused(true, request.body?.reason ?? "manual"),
  );

  app.post("/internal/automation/resume", { preHandler: requireOperator }, async () =>
    deps.services.settings.setAutomationPaused(false),
  );

  // ---- Gateway WhatsApp (sessão local, independente do Codex) ----

  app.get("/internal/whatsapp/status", { preHandler: requireOperator }, async () =>
    deps.whatsapp
      ? deps.whatsapp.status()
      : {
          enabled: false,
          state: "stopped",
          qr: null,
          lastError: null,
          connectedAt: null,
          updatedAt: Date.now(),
          workerRunning: false,
        },
  );

  /** Conta conectada (para homologação segura no próprio número). */
  app.get("/internal/whatsapp/account", { preHandler: requireOperator }, async () => {
    const number = deps.whatsapp?.ownNumber() ?? null;
    const masked = number ? `${number.slice(0, 5)}****${number.slice(-4)}` : null;
    return { enabled: Boolean(deps.whatsapp), number, masked };
  });

  app.post("/internal/whatsapp/start", { preHandler: requireOperator }, async (_request, reply) => {
    if (!deps.whatsapp) {
      reply.code(409).send({ error: "whatsapp_disabled" });
      return;
    }
    await deps.whatsapp.start();
    return deps.whatsapp.status();
  });

  app.post("/internal/whatsapp/stop", { preHandler: requireOperator }, async (_request, reply) => {
    if (!deps.whatsapp) {
      reply.code(409).send({ error: "whatsapp_disabled" });
      return;
    }
    await deps.whatsapp.stop();
    return deps.whatsapp.status();
  });

  /** Gera a página local de conexão (token efêmero, sem expor o token operacional). */
  app.post("/internal/whatsapp/connect-page", { preHandler: requireOperator }, async (_request, reply) => {
    if (!deps.whatsapp) {
      reply.code(409).send({ error: "whatsapp_disabled" });
      return;
    }
    await deps.whatsapp.start();
    const token = randomUUID();
    const expiresAt = Date.now() + CONNECT_TTL_MS;
    connectSessions.set(token, expiresAt);
    const host = deps.env.LUMINOR_API_HOST === "0.0.0.0" ? "127.0.0.1" : deps.env.LUMINOR_API_HOST;
    return { url: `http://${host}:${deps.env.LUMINOR_API_PORT}/connect/whatsapp?token=${token}`, expiresAt };
  });

  app.post<{ Body: { phones?: string[] } }>(
    "/internal/whatsapp/check-numbers",
    { preHandler: requireOperator },
    async (request, reply) => {
      if (!deps.whatsapp) {
        reply.code(409).send({ error: "whatsapp_disabled" });
        return;
      }
      const phones = (request.body?.phones ?? []).slice(0, 20);
      const results: Array<{ phone: string; registered: boolean | null; error?: string }> = [];
      for (const phone of phones) {
        try {
          const registered = await deps.whatsapp.isRegisteredNumber(phone);
          deps.services.whatsappVerification.recordExternalCheck({ phone, registered, source: "api" });
          results.push({ phone, registered });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          results.push({ phone, registered: null, error: message });
        }
      }
      return { results };
    },
  );

  app.get<{ Querystring: { token?: string } }>("/connect/whatsapp", async (request, reply) => {
    if (!connectTokenValid(request.query.token)) {
      reply.code(403).type("text/html; charset=utf-8");
      return "<!doctype html><meta charset='utf-8'><h1>Link inválido ou expirado</h1><p>Gere um novo link pelo Codex ou pelo painel.</p>";
    }
    reply.type("text/html; charset=utf-8").header("cache-control", "no-store");
    return renderConnectPage(request.query.token!);
  });

  app.get<{ Querystring: { token?: string } }>("/connect/whatsapp/status", async (request, reply) => {
    if (!connectTokenValid(request.query.token)) {
      reply.code(403).send({ error: "invalid_token" });
      return;
    }
    if (!deps.whatsapp) {
      return { enabled: false, state: "stopped", qrDataUrl: null, connectedAt: null, lastError: null };
    }
    const status = deps.whatsapp.status();
    const qrDataUrl = status.qr
      ? await QRCode.toDataURL(status.qr, { margin: 1, width: 300 }).catch(() => null)
      : null;
    reply.header("cache-control", "no-store");
    return {
      enabled: true,
      state: status.state,
      qrDataUrl,
      connectedAt: status.connectedAt,
      lastError: status.lastError,
    };
  });

  // ---- Aquisição de interessados com consentimento explícito ----

  const acquisitionHits = new Map<string, number[]>();
  const DEMO_REQUEST_WINDOW_MS = 3_600_000;
  const DEMO_REQUEST_MAX_PER_WINDOW = 5;
  const CONSENT_VERSION = "luminor-demo-form-v1";
  const CONSENT_TEXT =
    "Autorizo a Luminor Software a entrar em contato comigo pelo WhatsApp sobre esta demonstração gratuita de site. Entendo que posso pedir para parar a qualquer momento.";

  function acquisitionRateLimited(ip: string): boolean {
    const now = Date.now();
    const hits = (acquisitionHits.get(ip) ?? []).filter((at) => now - at < DEMO_REQUEST_WINDOW_MS);
    if (hits.length >= DEMO_REQUEST_MAX_PER_WINDOW) {
      acquisitionHits.set(ip, hits);
      return true;
    }
    hits.push(now);
    acquisitionHits.set(ip, hits);
    return false;
  }

  app.get("/pedir-demonstracao", async (_request, reply) => {
    reply.type("text/html; charset=utf-8").header("cache-control", "no-store");
    return renderAcquisitionPage();
  });

  const demoRequestSchema = z.object({
    companyName: z.string().trim().min(2).max(200),
    contactName: z.string().trim().max(120).optional(),
    phone: z.string().trim().min(8).max(40),
    city: z.string().trim().min(2).max(120),
    segment: z.string().trim().min(2).max(120),
    websiteUrl: z.string().trim().max(500).optional(),
    interest: z.string().trim().max(1_000).optional(),
    consent: z.literal(true),
    website_confirm: z.string().max(100).optional(),
  });

  app.post("/public/demo-request", async (request, reply) => {
    if (acquisitionRateLimited(request.ip)) {
      reply.code(429).send({ ok: false, message: "Muitas solicitações em pouco tempo. Tente novamente mais tarde." });
      return;
    }
    const parsed = demoRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      reply.code(400).send({
        ok: false,
        message: "Preencha empresa, WhatsApp, cidade, segmento e marque a autorização de contato.",
        issues: parsed.error.issues.map((issue) => issue.path.join(".")),
      });
      return;
    }
    const input = parsed.data;
    // Honeypot: bots recebem resposta neutra, nada é gravado.
    if (input.website_confirm && input.website_confirm.trim().length > 0) {
      return { ok: true, protocol: "LUM-RECEBIDO" };
    }
    const phone = normalizePhoneE164BR(input.phone);
    if (!phone) {
      reply.code(400).send({ ok: false, message: "WhatsApp inválido. Use DDD + número." });
      return;
    }

    const protocol = `LUM-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const ipHash = createHash("sha256").update(request.ip).digest("hex").slice(0, 16);
    const existing = deps.services.leads.findByPhone(phone);
    const blockedFromAuthorization = existing
      ? existing.classification === "personal" || existing.codexAccessBlocked || existing.doNotContact
      : false;
    const classification =
      !existing || existing.classification === "unclassified" ? ("business" as const) : undefined;

    const lead = deps.services.leads.upsert({
      companyName: input.companyName,
      ...(input.contactName ? { contactName: input.contactName } : {}),
      phone,
      whatsappId: phone,
      city: input.city,
      segment: input.segment,
      ...(input.websiteUrl ? { websiteUrl: input.websiteUrl } : {}),
      ...(classification ? { classification } : {}),
      source: "luminor_acquisition_page",
      evidence: {
        acquisition: {
          protocol,
          consentVersion: CONSENT_VERSION,
          consentText: CONSENT_TEXT,
          consentedAt: deps.services.ctx.clock(),
          ipHash,
          interest: input.interest ?? null,
          userAgent: headerValue(request, "user-agent")?.slice(0, 300) ?? null,
        },
      },
      notes: `Pedido de demonstração gratuita ${protocol}. Interesse: ${input.interest ?? "não informado"}.`,
      ...(blockedFromAuthorization
        ? {}
        : { contactAuthorized: true, consentSource: `${CONSENT_VERSION}:${protocol}` }),
    });

    recordAudit(deps.services.ctx, {
      actor: "acquisition-page",
      action: "acquisition.demo_requested",
      entityType: "lead",
      entityId: lead.id,
      detail: {
        protocol,
        consentVersion: CONSENT_VERSION,
        consentRecorded: !blockedFromAuthorization,
        existing: Boolean(existing),
      },
    });

    // Resposta neutra: não expõe do_not_contact, bloqueio ou classificação interna.
    return { ok: true, protocol, leadId: lead.id, message: "Recebemos seu pedido. A Luminor vai te chamar no WhatsApp." };
  });

  const contactImportSchema = z.object({
    contacts: z
      .array(
        z.object({
          companyName: z.string().trim().min(2).max(200),
          phone: z.string().trim().min(1).max(40),
          contactName: z.string().trim().max(120).optional(),
          city: z.string().trim().max(120).optional(),
          segment: z.string().trim().max(120).optional(),
          websiteUrl: z.string().trim().max(500).optional(),
          /** Origem do contato: indicacao, cliente_existente, base_autorizada, formulario... */
          source: z.string().trim().min(2).max(120),
          consentSource: z.string().trim().min(3).max(200),
          consentText: z.string().trim().max(2_000).optional(),
          /** ISO 8601 ou epoch ms da autorização original. */
          consentAt: z.union([z.string(), z.number()]).optional(),
        }),
      )
      .min(1)
      .max(100),
  });

  /** Importa contatos com autorização verificável (indicações, clientes, bases autorizadas). */
  app.post("/internal/admin/contacts/import", { preHandler: requireAdmin }, async (request, reply) => {
    const parsed = contactImportSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      reply.code(400).send({
        ok: false,
        message: "Contatos inválidos.",
        issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
      });
      return;
    }
    const batchId = `imp_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`;
    const results: Array<{ phone: string; status: "created" | "merged" | "skipped"; leadId?: string; reason?: string }> = [];

    for (const contact of parsed.data.contacts) {
      const phone = normalizePhoneE164BR(contact.phone);
      if (!phone) {
        results.push({ phone: contact.phone, status: "skipped", reason: "invalid_phone" });
        continue;
      }
      const existing = deps.services.leads.findByPhone(phone);
      if (existing?.doNotContact) {
        results.push({ phone, status: "skipped", reason: "do_not_contact" });
        continue;
      }
      if (existing && (existing.classification === "personal" || existing.codexAccessBlocked)) {
        results.push({ phone, status: "skipped", reason: "privacy_block" });
        continue;
      }
      const consentAtRaw = contact.consentAt;
      const consentAt =
        typeof consentAtRaw === "number"
          ? consentAtRaw
          : typeof consentAtRaw === "string"
            ? Date.parse(consentAtRaw)
            : undefined;
      if (consentAt !== undefined && Number.isNaN(consentAt)) {
        results.push({ phone, status: "skipped", reason: "invalid_consent_date" });
        continue;
      }
      const classification =
        !existing || existing.classification === "unclassified" ? ("business" as const) : undefined;
      const priorImport = existing
        ? (JSON.parse(existing.evidenceJson) as { contactImport?: { consentText?: string | null; consentAt?: number } })
            .contactImport
        : undefined;
      const lead = deps.services.leads.upsert({
        companyName: contact.companyName,
        ...(contact.contactName ? { contactName: contact.contactName } : {}),
        phone,
        whatsappId: phone,
        ...(contact.city ? { city: contact.city } : {}),
        ...(contact.segment ? { segment: contact.segment } : {}),
        ...(contact.websiteUrl ? { websiteUrl: contact.websiteUrl } : {}),
        ...(classification ? { classification } : {}),
        source: contact.source,
        contactAuthorized: true,
        consentSource: contact.consentSource,
        ...(consentAt !== undefined ? { consentAt } : {}),
        evidence: {
          contactImport: {
            batchId,
            source: contact.source,
            consentSource: contact.consentSource,
            consentText: contact.consentText ?? priorImport?.consentText ?? null,
            consentAt: consentAt ?? priorImport?.consentAt ?? deps.services.ctx.clock(),
            importedAt: deps.services.ctx.clock(),
            importedBy: actor,
          },
        },
        notes: `Contato importado (${contact.source}) no lote ${batchId}.`,
      });
      results.push({ phone, status: existing ? "merged" : "created", leadId: lead.id });
    }

    const created = results.filter((result) => result.status === "created").length;
    const merged = results.filter((result) => result.status === "merged").length;
    const skipped = results.filter((result) => result.status === "skipped").length;
    recordAudit(deps.services.ctx, {
      actor,
      action: "contacts.imported",
      detail: { batchId, created, merged, skipped, total: results.length },
    });
    return { ok: true, batchId, created, merged, skipped, results };
  });

  // ---- Configuração (PIX editável pelo painel) ----

  app.get("/internal/settings", { preHandler: requireAdmin }, async () => ({
    automation: deps.services.settings.getAutomationState(),
    pix: deps.services.settings.getPixConfig(),
    outreachAutonomy: deps.services.settings.getOutreachAutonomy(),
  }));

  app.get("/internal/admin/outreach/autonomy", { preHandler: requireAdmin }, async () =>
    deps.services.settings.getOutreachAutonomy(),
  );

  app.put<{ Body: { enabled?: boolean; maxPerHour?: number; maxPerDay?: number } }>(
    "/internal/admin/outreach/autonomy",
    { preHandler: requireAdmin },
    async (request) => {
      if (typeof request.body?.enabled !== "boolean") return { error: "enabled (boolean) é obrigatório" };
      return deps.services.settings.setOutreachAutonomy(
        {
          enabled: request.body.enabled,
          ...(request.body.maxPerHour !== undefined ? { maxPerHour: request.body.maxPerHour } : {}),
          ...(request.body.maxPerDay !== undefined ? { maxPerDay: request.body.maxPerDay } : {}),
          grantedBy: actor,
        },
        actor,
      );
    },
  );

  app.put<{ Body: { keyType?: string; key?: string } }>(
    "/internal/settings/pix",
    { preHandler: requireAdmin },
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
    { preHandler: requireAdmin },
    async (request) => deps.services.payments.list({ status: request.query.status }),
  );

  app.get("/internal/admin/payments/awaiting-confirmation", { preHandler: requireAdmin }, async () =>
    deps.services.payments.listAwaitingConfirmation(),
  );

  app.post<{ Params: { paymentId: string }; Body: { receivedAmountCents?: number; note?: string } }>(
    "/internal/admin/payments/:paymentId/confirm",
    { preHandler: requireAdmin },
    async (request) =>
      deps.services.payments.adminConfirmPayment({
        paymentId: request.params.paymentId,
        receivedAmountCents: request.body?.receivedAmountCents,
        authorization: adminAuthorization(request),
        note: request.body?.note,
      }),
  );

  app.post<{ Params: { paymentId: string }; Body: { reason?: string } }>(
    "/internal/admin/payments/:paymentId/reject",
    { preHandler: requireAdmin },
    async (request) =>
      deps.services.payments.adminRejectPayment({
        paymentId: request.params.paymentId,
        reason: request.body?.reason ?? "Rejeitado pelo administrador",
        authorization: adminAuthorization(request),
      }),
  );

  // ---- Transferências de atendimento ----

  app.get<{ Querystring: { status?: string } }>(
    "/internal/admin/handoffs",
    { preHandler: requireAdmin },
    async (request) => deps.services.handoffs.list({ status: request.query.status }),
  );

  app.post<{ Params: { handoffId: string } }>(
    "/internal/admin/handoffs/:handoffId/accept",
    { preHandler: requireAdmin },
    async (request) => deps.services.handoffs.accept(request.params.handoffId, actor),
  );

  app.post<{ Params: { handoffId: string } }>(
    "/internal/admin/handoffs/:handoffId/return",
    { preHandler: requireAdmin },
    async (request) => deps.services.handoffs.returnToCodex(request.params.handoffId, actor),
  );

  app.post<{ Params: { conversationId: string } }>(
    "/internal/admin/conversations/:conversationId/assume",
    { preHandler: requireAdmin },
    async (request) =>
      deps.services.conversations.handoffToHuman(
        request.params.conversationId,
        "Atendimento assumido pelo administrador",
        actor,
      ),
  );

  app.post<{ Params: { conversationId: string } }>(
    "/internal/admin/conversations/:conversationId/return-to-codex",
    { preHandler: requireAdmin },
    async (request) => deps.services.conversations.returnToCodex(request.params.conversationId, actor),
  );

  // ---- Classificação de contatos e privacidade ----

  app.get<{ Querystring: { classification?: string; status?: string; blocked?: string; limit?: string } }>(
    "/internal/admin/conversations",
    { preHandler: requireAdmin },
    async (request) => {
      const blocked = request.query.blocked === undefined ? undefined : request.query.blocked === "true";
      return deps.services.conversations.listAll({
        classification: request.query.classification,
        status: request.query.status,
        ...(blocked === undefined ? {} : { blocked }),
        ...(request.query.limit ? { limit: Number(request.query.limit) } : {}),
      });
    },
  );

  app.post<{ Params: { leadId: string }; Body: { classification?: string; note?: string } }>(
    "/internal/admin/leads/:leadId/classification",
    { preHandler: requireAdmin },
    async (request) => {
      const classification = request.body?.classification;
      if (!classification || !(LEAD_CLASSIFICATIONS as readonly string[]).includes(classification)) {
        return { error: "invalid_classification", allowed: LEAD_CLASSIFICATIONS };
      }
      return deps.services.leads.setClassification(
        request.params.leadId,
        classification as LeadClassification,
        request.body?.note,
        actor,
      );
    },
  );

  app.post<{ Params: { leadId: string }; Body: { blocked?: boolean; reason?: string } }>(
    "/internal/admin/leads/:leadId/codex-access",
    { preHandler: requireAdmin },
    async (request) => {
      if (typeof request.body?.blocked !== "boolean") {
        return { error: "blocked (boolean) é obrigatório" };
      }
      return deps.services.leads.setCodexAccess(
        request.params.leadId,
        request.body.blocked,
        request.body?.reason,
        actor,
      );
    },
  );

  // ---- Dashboard: agregações e telas ----

  app.get("/internal/admin/overview", { preHandler: requireAdmin }, async () =>
    deps.services.overview.snapshot(),
  );

  app.get<{ Querystring: { status?: string; search?: string; classification?: string; limit?: string; offset?: string } }>(
    "/internal/admin/leads",
    { preHandler: requireAdmin },
    async (request) =>
      deps.services.leads.list({
        status: request.query.status,
        search: request.query.search,
        classification: request.query.classification,
        ...(request.query.limit ? { limit: Number(request.query.limit) } : {}),
        ...(request.query.offset ? { offset: Number(request.query.offset) } : {}),
      }),
  );

  app.get("/internal/admin/campaigns", { preHandler: requireAdmin }, async () =>
    deps.services.campaigns.list({ limit: 200 }).map((campaign) => deps.services.campaignRunner.progress(campaign.id)),
  );

  app.get<{ Params: { campaignId: string } }>(
    "/internal/admin/campaigns/:campaignId/report",
    { preHandler: requireAdmin },
    async (request) => deps.services.campaignRunner.report(request.params.campaignId),
  );

  app.get<{ Params: { campaignId: string } }>(
    "/internal/admin/campaigns/:campaignId/control",
    { preHandler: requireAdmin },
    async (request) => deps.services.campaignRunner.control(request.params.campaignId),
  );

  app.post<{ Params: { campaignId: string }; Body: { status?: string } }>(
    "/internal/admin/campaigns/:campaignId/status",
    { preHandler: requireAdmin },
    async (request) => {
      const allowed = ["active", "paused", "goal_reached", "limits_reached", "archived"] as const;
      const status = request.body?.status;
      if (!status || !(allowed as readonly string[]).includes(status)) {
        return { error: "invalid_status", allowed };
      }
      return deps.services.campaigns.updateStatus(
        request.params.campaignId,
        status as (typeof allowed)[number],
      );
    },
  );

  app.get("/internal/admin/sites", { preHandler: requireAdmin }, async () =>
    deps.services.siteFactory.list({ limit: 200 }).map((site) => ({
      site,
      builds: deps.services.siteFactory.listBuilds({ siteId: site.id, limit: 10 }),
    })),
  );

  app.get("/internal/admin/renewals", { preHandler: requireAdmin }, async () =>
    deps.services.domains.listRenewals({ limit: 200 }),
  );

  app.get<{ Params: { conversationId: string }; Querystring: { messageLimit?: string } }>(
    "/internal/admin/conversations/:conversationId/context",
    { preHandler: requireAdmin },
    async (request) =>
      deps.services.conversations.getContextForAdmin({
        conversationId: request.params.conversationId,
        ...(request.query.messageLimit ? { messageLimit: Number(request.query.messageLimit) } : {}),
      }),
  );

  app.get<{ Querystring: { limit?: string } }>(
    "/internal/admin/audit",
    { preHandler: requireAdmin },
    async (request) =>
      listAudit(deps.services.ctx, {
        ...(request.query.limit ? { limit: Number(request.query.limit) } : {}),
      }),
  );

  app.get("/internal/admin/reference-sites", { preHandler: requireAdmin }, async () =>
    readReferenceSites(),
  );

  app.get("/internal/admin/diagnostics", { preHandler: requireAdmin }, async () => ({    env: {
      LUMINOR_ENV: deps.env.LUMINOR_ENV,
      LUMINOR_DB_PATH: deps.env.LUMINOR_DB_PATH,
      LUMINOR_API_HOST: deps.env.LUMINOR_API_HOST,
      LUMINOR_API_PORT: deps.env.LUMINOR_API_PORT,
    },
    configured: {
      operatorToken: Boolean(deps.env.LUMINOR_OPERATOR_TOKEN),
      adminToken: Boolean(deps.env.LUMINOR_ADMIN_TOKEN),
      netlifyToken: Boolean(deps.env.NETLIFY_AUTH_TOKEN),
      pixKey: deps.services.settings.getPixConfig().configured,
      googlePlaces: Boolean(deps.env.GOOGLE_PLACES_API_KEY),
    },
    automation: deps.services.settings.getAutomationState(),
    whatsapp: deps.whatsapp ? deps.whatsapp.status() : null,
    siteFactoryInstalled: existsSync(resolve("site-factory/node_modules/astro")),
    dashboardBuilt: existsSync(resolve("dashboard/dist")),
  }));

  app.get("/internal/admin/maintenance/backups", { preHandler: requireAdmin }, async (_request, reply) => {
    if (!deps.maintenance) {
      reply.code(503).send({ error: "maintenance_unavailable" });
      return;
    }
    return deps.maintenance.listBackups();
  });

  app.post("/internal/admin/maintenance/backup", { preHandler: requireAdmin }, async (_request, reply) => {
    if (!deps.maintenance) {
      reply.code(503).send({ error: "maintenance_unavailable" });
      return;
    }
    const result = await deps.maintenance.backup();
    recordAudit(deps.services.ctx, { actor, action: "maintenance.backup_created", detail: { path: result.path } });
    return result;
  });

  // ---- Contratação, publicação e domínios ----

  app.post<{ Params: { dealId: string }; Body: { amountCents?: number; note?: string } }>(
    "/internal/admin/deals/:dealId/balance-payment",
    { preHandler: requireAdmin },
    async (request) =>
      deps.services.payments.adminRegisterBalancePayment({
        dealId: request.params.dealId,
        amountCents: request.body?.amountCents,
        authorization: adminAuthorization(request),
        note: request.body?.note,
      }),
  );

  app.post<{ Params: { dealId: string }; Body: { requireDomain?: boolean; reason?: string } }>(
    "/internal/admin/deals/:dealId/publish",
    { preHandler: requireAdmin },
    async (request) =>
      deps.services.deals.transition(request.params.dealId, "published", {
        actor,
        requireDomain: request.body?.requireDomain ?? false,
        reason: request.body?.reason ?? "Publicação aprovada pelo administrador",
      }),
  );

  app.post<{ Params: { dealId: string } }>(
    "/internal/admin/deals/:dealId/finalize",
    { preHandler: requireAdmin },
    async (request) =>
      deps.services.deals.transition(request.params.dealId, "delivered", {
        actor,
        reason: "Contratação finalizada pelo administrador",
      }),
  );

  app.get<{ Querystring: { leadId?: string } }>(
    "/internal/admin/domains",
    { preHandler: requireAdmin },
    async (request) => deps.services.domains.list({ leadId: request.query.leadId }),
  );

  app.post<{ Body: { leadId?: string; fqdn?: string; registrar?: string; expiresAt?: string; notes?: string } }>(
    "/internal/admin/domains",
    { preHandler: requireAdmin },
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
    { preHandler: requireAdmin },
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

interface ReferenceManifestEntry {
  family: string;
  label: string;
  outputPath: string;
}

/** Metadados dos 10 sites de referência gerados localmente (se existirem). */
function readReferenceSites(): Array<{
  family: string;
  label: string;
  demoUrl: string;
  desktopScreenshot: string | null;
  mobileScreenshot: string | null;
}> {
  const manifestPath = resolve("sites-out/reference/manifest.json");
  if (!existsSync(manifestPath)) return [];
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as ReferenceManifestEntry[];
  const root = resolve("sites-out");
  const screenshots = resolve("sites-out/reference/screenshots");

  return manifest.map((entry) => {
    const relativePath = relative(root, resolve(entry.outputPath)).replaceAll("\\", "/");
    const desktop = join(screenshots, `${entry.family}-desktop.png`);
    const mobile = join(screenshots, `${entry.family}-mobile.png`);
    return {
      family: entry.family,
      label: entry.label,
      demoUrl: `/artifacts/${relativePath}/index.html`,
      desktopScreenshot: existsSync(desktop) ? `/artifacts/reference/screenshots/${entry.family}-desktop.png` : null,
      mobileScreenshot: existsSync(mobile) ? `/artifacts/reference/screenshots/${entry.family}-mobile.png` : null,
    };
  });
}
