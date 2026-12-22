import { describe, expect, it } from "vitest";
import { assertSafePublicUrl, createWebsiteAnalyzer } from "../../src/integrations/prospecting/website-analyzer.js";

describe("análise de presença digital", () => {
  it("bloqueia hosts privados, locais e esquemas perigosos", () => {
    for (const url of [
      "http://localhost:3000",
      "http://127.0.0.1",
      "http://192.168.0.1/admin",
      "http://10.0.0.5",
      "http://172.20.0.1",
      "file:///C:/Windows",
      "ftp://example.com",
      "http://user:pass@example.com",
      "http://servico.local",
    ]) {
      expect(() => assertSafePublicUrl(url), url).toThrow();
    }
    expect(assertSafePublicUrl("https://example.com.br").hostname).toBe("example.com.br");
  });

  it("detecta site moderno", async () => {
    const fetchImpl = (async () =>
      new Response(
        "<html><head><title>Empresa X</title><meta name='viewport' content='width=device-width'><meta property='og:title' content='X'></head></html>",
        { status: 200, headers: { "content-type": "text/html" } },
      )) as typeof fetch;
    const analyzer = createWebsiteAnalyzer({ fetchImpl, now: () => 1_700_000_000_000 });
    const result = await analyzer.analyze("https://example.com");
    expect(result.reachable).toBe(true);
    expect(result.hasViewportMeta).toBe(true);
    expect(result.modernSignals).toContain("HTTPS.");
    expect(result.outdatedSignals).toHaveLength(0);
  });

  it("detecta sinais de site antigo", async () => {
    const html =
      "<html><head><title>Antigo</title><meta name='generator' content='WordPress 4.0'></head><body>© 2019</body></html>";
    const fetchImpl = (async () =>
      new Response(html, { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch;
    const analyzer = createWebsiteAnalyzer({ fetchImpl, now: () => new Date("2026-06-01").getTime() });
    const result = await analyzer.analyze("http://example.com");
    expect(result.platform).toBe("WordPress");
    expect(result.hasViewportMeta).toBe(false);
    expect(result.outdatedSignals.join(" ")).toMatch(/viewport/);
    expect(result.outdatedSignals.join(" ")).toMatch(/HTTPS/);
    expect(result.outdatedSignals.join(" ")).toMatch(/Copyright antigo \(2019\)/);
  });

  it("não segue redirecionamento para host privado", async () => {
    const fetchImpl = (async (url: string | URL | Request) => {
      if (String(url).includes("public")) {
        return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin" } });
      }
      return new Response("x", { status: 200 });
    }) as typeof fetch;
    const analyzer = createWebsiteAnalyzer({ fetchImpl });
    const result = await analyzer.analyze("https://public.example.com");
    expect(result.reachable).toBe(false);
    expect(result.error).toMatch(/bloqueado/);
  });

  it("captura falha de rede sem quebrar", async () => {
    const fetchImpl = (async () => {
      throw new Error("ECONNREFUSED");
    }) as typeof fetch;
    const result = await createWebsiteAnalyzer({ fetchImpl }).analyze("https://example.com");
    expect(result.reachable).toBe(false);
    expect(result.error).toContain("ECONNREFUSED");
  });

  it("não processa HTML além do limite configurado", async () => {
    const html = `<html><title>${"x".repeat(1_000)}</title></html>`;
    const fetchImpl = (async () =>
      new Response(html, { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch;
    const result = await createWebsiteAnalyzer({ fetchImpl, maxBytes: 50 }).analyze("https://example.com");
    expect(result.title).toBeNull();
  });

  it("extrai pistas de identidade visual: cores, fontes, logo e canais", async () => {
    const html = `<html><head>
      <title>Studio Aurora</title>
      <link rel="icon" href="/favicon.png" />
      <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600&family=Inter&display=swap" rel="stylesheet" />
      <style>
        :root { --primary: #7c2d5b; --soft: #e7b4c9; --bg: #fffafc; }
        body { font-family: "Nunito Sans", sans-serif; color: #2a1a22; }
        .btn { background: #7c2d5b; }
      </style>
    </head><body>
      <a href="https://instagram.com/studioaurora">Instagram</a>
      <a href="https://wa.me/5511999998888">WhatsApp</a>
      <form><input name="nome" /><button>Enviar</button></form>
    </body></html>`;
    const fetchImpl = (async () =>
      new Response(html, { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch;
    const result = await createWebsiteAnalyzer({ fetchImpl }).analyze("https://studio.example.com");

    expect(result.styleSignals.colors[0]?.value).toBe("#7c2d5b");
    expect(result.styleSignals.colors[0]?.count).toBeGreaterThanOrEqual(2);
    expect(result.styleSignals.fonts).toEqual(expect.arrayContaining(["Playfair Display", "Inter", "Nunito Sans"]));
    expect(result.styleSignals.logoUrl).toBe("https://studio.example.com/favicon.png");
    expect(result.styleSignals.socialLinks.instagram).toContain("instagram.com/studioaurora");
    expect(result.styleSignals.socialLinks.whatsapp).toContain("wa.me/5511999998888");
    expect(result.styleSignals.hasWhatsAppLink).toBe(true);
    expect(result.styleSignals.hasContactForm).toBe(true);
  });
});
