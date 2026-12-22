import pino from "pino";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApiServer } from "../../src/api/server.js";
import { loadEnv } from "../../src/config/env.js";
import { createMaintenanceService } from "../../src/services/maintenance.js";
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

  it("página de aquisição registra consentimento explícito e cria lead elegível", async () => {
    const page = await app.inject({ method: "GET", url: "/pedir-demonstracao" });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("Peça sua demonstração");

    const response = await app.inject({
      method: "POST",
      url: "/public/demo-request",
      payload: {
        companyName: "Padaria Pão Quente",
        contactName: "Maria",
        phone: "(19) 98888-7777",
        city: "Campinas - SP",
        segment: "padaria",
        interest: "não tenho site",
        consent: true,
      },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { protocol: string; leadId: string };
    expect(body.protocol).toMatch(/^LUM-/);
    const lead = ctx.services.leads.get(body.leadId);
    expect(lead.contactAuthorized).toBe(true);
    expect(lead.consentSource).toContain("luminor-demo-form-v1");
    expect(lead.classification).toBe("business");
    const evidence = JSON.parse(lead.evidenceJson) as { acquisition: { consentVersion: string; consentText: string } };
    expect(evidence.acquisition.consentVersion).toBe("luminor-demo-form-v1");
    expect(evidence.acquisition.consentText).toMatch(/Autorizo a Luminor/);
  });

  it("recusa pedido sem consentimento, com telefone inválido ou honeypot", async () => {
    const withoutConsent = await app.inject({
      method: "POST",
      url: "/public/demo-request",
      payload: { companyName: "Sem Consentimento", phone: "11999999999", city: "Campinas", segment: "padaria" },
    });
    expect(withoutConsent.statusCode).toBe(400);

    const invalidPhone = await app.inject({
      method: "POST",
      url: "/public/demo-request",
      payload: { companyName: "Telefone Ruim", phone: "123", city: "Campinas", segment: "padaria", consent: true },
    });
    expect(invalidPhone.statusCode).toBe(400);

    const honeypot = await app.inject({
      method: "POST",
      url: "/public/demo-request",
      payload: {
        companyName: "Bot",
        phone: "11999999999",
        city: "Campinas",
        segment: "padaria",
        consent: true,
        website_confirm: "preenchido",
      },
    });
    expect(honeypot.statusCode).toBe(200);
    expect(ctx.services.leads.findByPhone("11999999999")).toBeNull();
  });

  it("importa contatos com autorização verificável e protege DNC/privacidade", async () => {
    const dnc = ctx.services.leads.upsert({ companyName: "Já Recusou", phone: "11955550009", source: "manual" });
    ctx.services.leads.markDoNotContact(dnc.id, "pedido do cliente");
    const personal = ctx.services.leads.upsert({
      companyName: "Contato Pessoal",
      phone: "11955550010",
      source: "manual",
      classification: "personal",
    });

    const response = await app.inject({
      method: "POST",
      url: "/internal/admin/contacts/import",
      headers: adminHeaders,
      payload: {
        contacts: [
          {
            companyName: "Indicação A",
            phone: "11955550001",
            city: "Campinas",
            segment: "padaria",
            source: "indicacao",
            consentSource: "indicação do cliente X",
            consentText: "Autorizo contato pelo WhatsApp",
            consentAt: "2026-12-01T10:00:00-03:00",
          },
          {
            companyName: "Indicação A (duplicada)",
            phone: "11955550001",
            source: "indicacao",
            consentSource: "indicação do cliente X",
          },
          { companyName: "Recusou", phone: dnc.phoneE164!, source: "base_autorizada", consentSource: "lista antiga" },
          { companyName: "Pessoal", phone: personal.phoneE164!, source: "base_autorizada", consentSource: "lista antiga" },
          { companyName: "Telefone inválido", phone: "123", source: "base_autorizada", consentSource: "lista" },
        ],
      },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { created: number; merged: number; skipped: number; batchId: string };
    expect(body.created).toBe(1);
    expect(body.merged).toBe(1);
    expect(body.skipped).toBe(3);
    expect(body.batchId).toMatch(/^imp_/);

    const lead = ctx.services.leads.findByPhone("11955550001")!;
    expect(lead.contactAuthorized).toBe(true);
    expect(lead.consentSource).toBe("indicação do cliente X");
    expect(lead.consentAt).toBe(Date.parse("2026-12-01T10:00:00-03:00"));
    expect(lead.classification).toBe("business");
    const evidence = JSON.parse(lead.evidenceJson) as { contactImport: { batchId: string; consentText: string } };
    expect(evidence.contactImport.batchId).toBe(body.batchId);
    expect(evidence.contactImport.consentText).toBe("Autorizo contato pelo WhatsApp");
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

  it("expõe agregações reais do dashboard", async () => {
    const lead = ctx.services.leads.upsert({ companyName: "Empresa Painel", phone: "11912345678", source: "teste" });

    const overview = await app.inject({ method: "GET", url: "/internal/admin/overview", headers: adminHeaders });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().totalLeads).toBe(1);

    const leads = await app.inject({ method: "GET", url: "/internal/admin/leads?search=Painel", headers: adminHeaders });
    expect(leads.json()[0].id).toBe(lead.id);

    const diagnostics = await app.inject({ method: "GET", url: "/internal/admin/diagnostics", headers: adminHeaders });
    expect(diagnostics.json().configured.adminToken).toBe(true);
    expect(diagnostics.json().env.LUMINOR_DB_PATH).toBeTruthy();
  });

  it("permite ao administrador ver conversa pessoal sem liberá-la ao Codex", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Contato Pessoal",
      phone: "11955550000",
      source: "whatsapp_inbound",
      classification: "personal",
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    ctx.services.conversations.ingestInbound({ leadId: lead.id, externalId: "wamid.personal", body: "Mensagem pessoal" });

    expect(() => ctx.services.conversations.getContext({ conversationId: conversation.id })).toThrow(/negado/);

    const response = await app.inject({
      method: "GET",
      url: `/internal/admin/conversations/${conversation.id}/context`,
      headers: adminHeaders,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().messages[0].body).toBe("Mensagem pessoal");

    const denied = await app.inject({
      method: "GET",
      url: `/internal/admin/conversations/${conversation.id}/context`,
      headers: operatorHeaders,
    });
    expect(denied.statusCode).toBe(401);
  });

  it("expõe página local de conexão do WhatsApp com token efêmero", async () => {
    const disabled = await app.inject({
      method: "POST",
      url: "/internal/whatsapp/connect-page",
      headers: operatorHeaders,
    });
    expect(disabled.statusCode).toBe(409);

    const whatsapp = {
      status: () => ({
        state: "qr_required" as const,
        qr: "2@teste",
        lastError: null,
        connectedAt: null,
        updatedAt: Date.now(),
        workerRunning: true,
      }),
      start: async () => {},
      stop: async () => {},
      isRegisteredNumber: async (phone: string) => phone.endsWith("9999"),
      ownNumber: () => "+5511999999999",
    };
    const withWhats = await buildApiServer({
      services: ctx.services,
      env: loadEnv({ LUMINOR_OPERATOR_TOKEN: OPERATOR_TOKEN, LUMINOR_ADMIN_TOKEN: ADMIN_TOKEN } as NodeJS.ProcessEnv),
      logger: pino({ level: "silent" }),
      whatsapp,
    });

    const created = await withWhats.inject({
      method: "POST",
      url: "/internal/whatsapp/connect-page",
      headers: operatorHeaders,
    });
    expect(created.statusCode).toBe(200);
    const token = new URL(created.json().url).searchParams.get("token")!;

    const page = await withWhats.inject({ method: "GET", url: `/connect/whatsapp?token=${token}` });
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-type"]).toContain("text/html");
    expect(page.body).toContain("Conectar o WhatsApp");

    const status = await withWhats.inject({ method: "GET", url: `/connect/whatsapp/status?token=${token}` });
    expect(status.json().state).toBe("qr_required");
    expect(status.json().qrDataUrl).toMatch(/^data:image\/png;base64,/);

    const numbers = await withWhats.inject({
      method: "POST",
      url: "/internal/whatsapp/check-numbers",
      headers: operatorHeaders,
      payload: { phones: ["+5511999999999", "+5511888888888"] },
    });
    expect(numbers.json().results).toEqual([
      { phone: "+5511999999999", registered: true },
      { phone: "+5511888888888", registered: false },
    ]);

    const account = await withWhats.inject({
      method: "GET",
      url: "/internal/whatsapp/account",
      headers: operatorHeaders,
    });
    expect(account.json()).toEqual({ enabled: true, number: "+5511999999999", masked: "+5511****9999" });

    const denied = await withWhats.inject({ method: "GET", url: "/connect/whatsapp?token=invalido" });
    expect(denied.statusCode).toBe(403);
    await withWhats.close();
  });

  it("executa backup consistente pela API de manutenção", async () => {
    const dir = mkdtempSync(join(tmpdir(), "luminor-backups-"));
    try {
      const maintenance = createMaintenanceService({ sqlite: ctx.handle.sqlite, backupsDir: dir });
      const withMaintenance = await buildApiServer({
        services: ctx.services,
        env: loadEnv({ LUMINOR_OPERATOR_TOKEN: OPERATOR_TOKEN, LUMINOR_ADMIN_TOKEN: ADMIN_TOKEN } as NodeJS.ProcessEnv),
        logger: pino({ level: "silent" }),
        maintenance,
      });
      const response = await withMaintenance.inject({
        method: "POST",
        url: "/internal/admin/maintenance/backup",
        headers: adminHeaders,
      });
      expect(response.statusCode).toBe(200);
      expect(existsSync(response.json().path)).toBe(true);

      const list = await withMaintenance.inject({
        method: "GET",
        url: "/internal/admin/maintenance/backups",
        headers: adminHeaders,
      });
      expect(list.json()).toHaveLength(1);
      await withMaintenance.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
