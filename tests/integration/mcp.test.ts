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
        "message_queue_reply",
        "deal_transition",
        "payment_create_charge",
        "audit_list",
      ]),
    );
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
});
