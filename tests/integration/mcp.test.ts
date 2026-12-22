import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMcpServer } from "../../src/mcp/server.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

function parseToolResult(result: unknown): unknown {
  const content = (result as { content?: Array<{ type: string; text?: string }> }).content ?? [];
  const text = content.find((item) => item.type === "text")?.text ?? "{}";
  return JSON.parse(text);
}

describe("servidor MCP (transporte em memória)", () => {
  let ctx: TestServices;
  let client: Client;
  let server: McpServer;

  beforeEach(async () => {
    ctx = createTestServices();
    server = createMcpServer({ services: ctx.services });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "vitest", version: "0.0.0" });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  });

  afterEach(async () => {
    await client.close();
    await server.close();
    ctx.close();
  });

  it("expõe as ferramentas centrais", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "system_health",
        "business_rules_get",
        "lead_upsert",
        "lead_list",
        "prospect_search",
        "prospect_register",
        "message_queue_reply",
        "conversation_start_outreach",
        "outreach_autonomy_status",
        "deal_transition",
        "payment_conditions_get",
        "payment_prepare_pix_message",
        "payment_report_received",
        "handoff_to_human",
        "balance_due_get",
        "sales_awaiting_confirmation_list",
        "audit_list",
        "campaign_start",
        "campaign_control",
        "campaign_next_batch",
        "campaign_report",
        "campaign_sync",
        "campaign_record_response",
        "whatsapp_validate_number",
        "whatsapp_contact_state",
        "whatsapp_gateway_status",
        "whatsapp_connect_page",
      ]),
    );
    // Ações administrativas e confirmação financeira NUNCA são expostas ao Codex.
    for (const forbidden of [
      "payment_create_charge",
      "payment_sync_status",
      "payment_confirm",
      "admin_confirm_payment",
    ]) {
      expect(names).not.toContain(forbidden);
    }
    expect(names.filter((name) => name.startsWith("admin_"))).toEqual([]);
  });

  it("registra pagamento informado via MCP e transfere para humano", async () => {
    const lead = ctx.services.leads.upsert({
      companyName: "MCP PIX",
      phone: "11944443333",
      source: "teste",
      contactAuthorized: true,
    });
    const conversation = ctx.services.conversations.ensureConversation(lead.id);
    const deal = ctx.services.deals.create({ leadId: lead.id, modality: "full" });
    ctx.services.deals.transition(deal.id, "proposal_sent");
    ctx.services.deals.transition(deal.id, "contract_signed");
    ctx.services.deals.transition(deal.id, "awaiting_payment");

    const result = parseToolResult(
      await client.callTool({
        name: "payment_report_received",
        arguments: { dealId: deal.id, conversationId: conversation.id, note: "pix feito" },
      }),
    ) as { payment: { status: string }; handoff: { id: string }; summary: { pendingItems: string[] } };

    expect(result.payment.status).toBe("reported");
    expect(result.handoff.id).toBeTruthy();
    expect(result.summary.pendingItems.length).toBeGreaterThan(0);
    expect(ctx.services.conversations.getConversation(conversation.id).status).toBe("human");
  });

  it("executa lead_upsert e lead_list", async () => {
    const created = parseToolResult(
      await client.callTool({
        name: "lead_upsert",
        arguments: { companyName: "Loja MCP", phone: "11955554444", source: "teste" },
      }),
    ) as { id: string; companyName: string };
    expect(created.companyName).toBe("Loja MCP");

    const list = parseToolResult(await client.callTool({ name: "lead_list", arguments: {} })) as Array<{ id: string }>;
    expect(list.map((lead) => lead.id)).toContain(created.id);
  });

  it("expõe regras comerciais com preços em centavos", async () => {
    const rules = parseToolResult(
      await client.callTool({ name: "business_rules_get", arguments: {} }),
    ) as { product: { firstYearCents: number }; renewalCents: number };
    expect(rules.product.firstYearCents).toBe(29_700);
    expect(rules.renewalCents).toBe(9_900);
  });

  it("retorna erro estruturado ao violar regra", async () => {
    const result = await client.callTool({
      name: "message_queue_reply",
      arguments: { conversationId: "conv_inexistente", body: "Oi" },
    });
    expect(result.isError).toBe(true);
    const error = parseToolResult(result) as { code: string };
    expect(error.code).toBe("not_found");
  });

  it("health reporta contagens do banco", async () => {
    const health = parseToolResult(
      await client.callTool({ name: "system_health", arguments: {} }),
    ) as { ok: boolean; counts: { leads: number } };
    expect(health.ok).toBe(true);
    expect(health.counts.leads).toBe(0);
  });

  it("interpreta 'busque 30 clientes' como meta de 30 conversas e expõe controle/relatório", async () => {
    const started = parseToolResult(
      await client.callTool({
        name: "campaign_start",
        arguments: { name: "Buscar 30 clientes", targetCity: "Campinas", targetSegment: "barbearia", goalLeads: 30 },
      }),
    ) as { campaign: { id: string; goalConversations: number }; goal: number };
    expect(started.goal).toBe(30);
    expect(started.campaign.goalConversations).toBe(30);

    const control = parseToolResult(
      await client.callTool({ name: "campaign_control", arguments: { campaignId: started.campaign.id } }),
    ) as { goal: { goal: number; established: number }; nextStep: string };
    expect(control.goal.goal).toBe(30);
    expect(control.goal.established).toBe(0);
    expect(control.nextStep).toBeTruthy();

    const report = parseToolResult(
      await client.callTool({ name: "campaign_report", arguments: { campaignId: started.campaign.id } }),
    ) as { conversations: { established: number } };
    expect(report.conversations.established).toBe(0);
  });
});
