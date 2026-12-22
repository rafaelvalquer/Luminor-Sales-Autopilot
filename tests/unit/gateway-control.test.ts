import { describe, expect, it } from "vitest";
import { createGatewayControlClient, gatewayControlFromEnv } from "../../src/integrations/whatsapp/gateway-control.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("controle local do gateway WhatsApp", () => {
  it("consulta status e gera a página de conexão com o token operacional", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith("/internal/whatsapp/status")) {
        return jsonResponse({
          enabled: true,
          state: "qr_required",
          qr: "qr-data",
          lastError: null,
          connectedAt: null,
          updatedAt: 1,
          workerRunning: true,
        });
      }
      return jsonResponse({ url: "http://127.0.0.1:4780/connect/whatsapp?token=abc", expiresAt: 123 });
    }) as typeof fetch;

    const client = createGatewayControlClient({ baseUrl: "http://127.0.0.1:4780/", operatorToken: "op-token", fetchImpl: fakeFetch });
    const status = await client.status();
    expect(status.state).toBe("qr_required");
    const page = await client.connectPage();
    expect(page.url).toContain("/connect/whatsapp?token=abc");

    expect(calls[0]?.url).toBe("http://127.0.0.1:4780/internal/whatsapp/status");
    expect((calls[0]?.init?.headers as Record<string, string>)["x-operator-token"]).toBe("op-token");
    expect(calls[1]?.init?.method).toBe("POST");
  });

  it("transforma falha HTTP em erro estruturado", async () => {
    const fakeFetch = (async () => new Response("unauthorized", { status: 401 })) as typeof fetch;
    const client = createGatewayControlClient({ baseUrl: "http://127.0.0.1:4780", operatorToken: "x", fetchImpl: fakeFetch });
    await expect(client.status()).rejects.toThrow(/HTTP 401/);
  });

  it("exige token operacional no ambiente", () => {
    expect(() => gatewayControlFromEnv({})).toThrow(/LUMINOR_OPERATOR_TOKEN/);
    const client = gatewayControlFromEnv({
      LUMINOR_OPERATOR_TOKEN: "token",
      LUMINOR_API_HOST: "0.0.0.0",
      LUMINOR_API_PORT: "4781",
    });
    expect(client).toBeTruthy();
  });
});
