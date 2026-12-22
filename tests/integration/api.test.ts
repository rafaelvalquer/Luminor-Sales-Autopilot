import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApiServer } from "../../src/api/server.js";
import { loadEnv } from "../../src/config/env.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

const OPERATOR_TOKEN = "test-operator-token-123";
const ADMIN_TOKEN = "test-admin-token-1234";
const operatorHeaders = { "x-operator-token": OPERATOR_TOKEN };
const adminHeaders = { "x-admin-token": ADMIN_TOKEN };

describe("API local (Fastify inject)", () => {
  let ctx: TestServices;
  let app: Awaited<ReturnType<typeof buildApiServer>>;

  beforeEach(async () => {
    ctx = createTestServices();
    const env = loadEnv({
      LUMINOR_OPERATOR_TOKEN: OPERATOR_TOKEN,
      LUMINOR_ADMIN_TOKEN: ADMIN_TOKEN,
    } as NodeJS.ProcessEnv);
    app = await buildApiServer({ services: ctx.services, env, logger: pino({ level: "silent" }) });
  });

  afterEach(async () => {
    await app.close();
    ctx.close();
  });

  it("responde health sem autenticação", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.ok).toBe(true);
    expect(body.automation.paused).toBe(false);
    expect(body.pixConfigured).toBe(true);
  });

  it("exige token nos endpoints internos", async () => {
    const denied = await app.inject({ method: "POST", url: "/internal/automation/pause", payload: {} });
    expect(denied.statusCode).toBe(401);

    const invalid = await app.inject({
      method: "POST",
      url: "/internal/automation/pause",
      headers: { "x-operator-token": "token-errado" },
      payload: {},
    });
    expect(invalid.statusCode).toBe(401);
  });

  it("separa autenticação operacional da administrativa", async () => {
    const statusOk = await app.inject({ method: "GET", url: "/internal/status", headers: operatorHeaders });
    expect(statusOk.statusCode).toBe(200);

    // Token administrativo não serve como operacional.
    const statusWrong = await app.inject({ method: "GET", url: "/internal/status", headers: adminHeaders });
    expect(statusWrong.statusCode).toBe(401);

    // Token operacional não confirma pagamento.
    const confirmWrong = await app.inject({
      method: "POST",
      url: "/internal/admin/payments/pay_x/confirm",
      headers: operatorHeaders,
      payload: {},
    });
    expect(confirmWrong.statusCode).toBe(401);

    // Token administrativo não pausa a operação.
    const pauseWrong = await app.inject({
      method: "POST",
      url: "/internal/automation/pause",
      headers: adminHeaders,
      payload: {},
    });
    expect(pauseWrong.statusCode).toBe(401);
  });

  it("pausa e retoma a automação com token operacional", async () => {
    const pause = await app.inject({
      method: "POST",
      url: "/internal/automation/pause",
      headers: operatorHeaders,
      payload: { reason: "teste" },
    });
    expect(pause.statusCode).toBe(200);
    expect(pause.json().paused).toBe(true);

    const status = await app.inject({ method: "GET", url: "/internal/status", headers: operatorHeaders });
    expect(status.statusCode).toBe(200);
    expect(status.json().automation.paused).toBe(true);

    const resume = await app.inject({
      method: "POST",
      url: "/internal/automation/resume",
      headers: operatorHeaders,
    });
    expect(resume.statusCode).toBe(200);
    expect(resume.json().paused).toBe(false);
  });

  it("nega endpoints internos quando os tokens não estão configurados", async () => {
    const env = loadEnv({} as NodeJS.ProcessEnv);
    const bare = await buildApiServer({ services: ctx.services, env, logger: pino({ level: "silent" }) });
    const response = await bare.inject({ method: "GET", url: "/internal/status", headers: operatorHeaders });
    expect(response.statusCode).toBe(503);
    await bare.close();
  });

  it("permite ao administrador configurar a chave PIX", async () => {
    const update = await app.inject({
      method: "PUT",
      url: "/internal/settings/pix",
      headers: adminHeaders,
      payload: { keyType: "EMAIL", key: "financeiro@luminor.test" },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json().key).toBe("financeiro@luminor.test");

    const settings = await app.inject({ method: "GET", url: "/internal/settings", headers: adminHeaders });
    expect(settings.json().pix).toMatchObject({
      keyType: "EMAIL",
      key: "financeiro@luminor.test",
      configured: true,
    });
  });

  it("confirma pagamento informado somente pelo endpoint administrativo", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Empresa API",
      phone: "11933332222",
      source: "teste",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const deal = ctx.services.deals.create({ leadId: lead.id, modality: "full" });
    ctx.services.deals.transition(deal.id, "proposal_sent");
    ctx.services.deals.transition(deal.id, "contract_signed");
    ctx.services.deals.transition(deal.id, "awaiting_payment");
    ctx.services.payments.registerInstructionsSent({ dealId: deal.id });
    const reported = ctx.services.payments.reportReceived({ dealId: deal.id, conversationId: conversation.id });

    const response = await app.inject({
      method: "POST",
      url: `/internal/admin/payments/${reported.payment.id}/confirm`,
      headers: adminHeaders,
      payload: { note: "Extrato conferido no teste" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe("confirmed");
    expect(ctx.services.deals.get(deal.id).paidCents).toBe(29_700);
  });

  it("assume e devolve atendimento entre humano e Codex", async () => {
    const lead = ctx.services.leads.upsert({ companyName: "Empresa Handoff", phone: "11922221111", source: "teste" });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);

    const assumed = await app.inject({
      method: "POST",
      url: `/internal/admin/conversations/${conversation.id}/assume`,
      headers: adminHeaders,
    });
    expect(assumed.statusCode).toBe(200);
    expect(assumed.json().status).toBe("human");

    const returned = await app.inject({
      method: "POST",
      url: `/internal/admin/conversations/${conversation.id}/return-to-codex`,
      headers: adminHeaders,
    });
    expect(returned.statusCode).toBe(200);
    expect(returned.json().status).toBe("open");
    expect(returned.json().assignedTo).toBe("codex");
  });

  it("permite ao administrador classificar e bloquear contatos", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Contato WhatsApp",
      phone: "11911112222",
      source: "whatsapp_inbound",
      classification: "unclassified",
    });
    const classified = await app.inject({
      method: "POST",
      url: `/internal/admin/leads/${lead.id}/classification`,
      headers: adminHeaders,
      payload: { classification: "business", note: "cliente" },
    });
    expect(classified.statusCode).toBe(200);
    expect(classified.json().classification).toBe("business");

    const blocked = await app.inject({
      method: "POST",
      url: `/internal/admin/leads/${lead.id}/codex-access`,
      headers: adminHeaders,
      payload: { blocked: true, reason: "teste" },
    });
    expect(blocked.statusCode).toBe(200);
    expect(blocked.json().codexAccessBlocked).toBe(true);
  });
});
