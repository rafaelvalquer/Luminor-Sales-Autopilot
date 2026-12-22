import { describe, expect, it } from "vitest";
import {
  createWebsiteContactEnricher,
  extractContactsFromHtml,
} from "../../src/integrations/prospecting/contact-extractor.js";

const HTML = `
<html><body>
  <a href="https://wa.me/5511999998888">Fale no WhatsApp</a>
  <a href="tel:+551133334444">Ligue</a>
  <a href="mailto:Contato@Empresa.com.br?subject=Orçamento">E-mail</a>
  <p>WhatsApp: (11) 98888-7777</p>
</body></html>`;

describe("enriquecimento de contato pelo site institucional", () => {
  it("extrai links explícitos de WhatsApp, telefone e e-mail", () => {
    const contacts = extractContactsFromHtml(HTML, "https://empresa.example.com");
    expect(contacts.phones).toContain("+5511999998888");
    expect(contacts.phones).toContain("+551133334444");
    expect(contacts.phones).toContain("+5511988887777");
    expect(contacts.whatsappPhones).toContain("+5511999998888");
    expect(contacts.emails).toContain("contato@empresa.com.br");
    expect(contacts.evidence.every((item) => item.sourceUrl === "https://empresa.example.com")).toBe(true);
  });

  it("ignora números sem DDD válido e não enumera nada", () => {
    const contacts = extractContactsFromHtml('<a href="tel:0800">0800</a>', "https://x.example.com");
    expect(contacts.phones).toHaveLength(0);
  });

  it("busca a página de contato quando a home não traz contato", async () => {
    const calls: string[] = [];
    const fakeFetch = (async (url: string | URL | Request) => {
      calls.push(String(url));
      const html = String(url).endsWith("/contato")
        ? '<a href="https://wa.me/5511977776666">WhatsApp</a>'
        : "<html><body>Bem-vindo</body></html>";
      return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
    }) as typeof fetch;

    const enricher = createWebsiteContactEnricher({ fetchImpl: fakeFetch });
    const result = await enricher.enrich("https://empresa.example.com");
    expect(result.phone).toBe("+5511977776666");
    expect(result.whatsappPhone).toBe("+5511977776666");
    expect(calls.some((url) => url.endsWith("/contato"))).toBe(true);
  });

  it("bloqueia host local (SSRF) sem fazer requisição", async () => {
    let called = false;
    const fakeFetch = (async () => {
      called = true;
      return new Response("");
    }) as typeof fetch;
    const enricher = createWebsiteContactEnricher({ fetchImpl: fakeFetch });
    const result = await enricher.enrich("http://127.0.0.1:8080");
    expect(result.error).toBeTruthy();
    expect(called).toBe(false);
  });
});
