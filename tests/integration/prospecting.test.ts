import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ProspectingSource } from "../../src/integrations/prospecting/source.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

const fakeSource: ProspectingSource = {
  id: "fake_source",
  label: "Fonte fake de teste",
  requiresNetwork: false,
  async search() {
    return [
      {
        source: "fake_source",
        sourceId: "1",
        companyName: "Empresa Sem Site",
        phone: "11999990001",
        city: "Campinas",
        segment: "padaria",
        evidence: { origem: "teste" },
      },
      {
        source: "fake_source",
        sourceId: "2",
        companyName: "Empresa Com Site Antigo",
        phone: "11999990002",
        websiteUrl: "https://antigo.example.com",
        city: "Campinas",
        segment: "padaria",
        evidence: { origem: "teste" },
      },
    ];
  },
};

const websiteFetch = (async () =>
  new Response("<html><head><title>Site Antigo</title></head><body>© 2018</body></html>", {
    status: 200,
    headers: { "content-type": "text/html" },
  })) as typeof fetch;

describe("prospecção real (integração com fonte fake)", () => {
  let ctx: TestServices;

  beforeEach(() => {
    ctx = createTestServices({ prospectingSources: [fakeSource], websiteFetch });
  });

  afterEach(() => {
    ctx.close();
  });

  it("lista fontes disponíveis", () => {
    expect(ctx.services.prospecting.listSources()).toEqual([
      { id: "fake_source", label: "Fonte fake de teste", requiresNetwork: false },
    ]);
  });

  it("pesquisa, analisa presença digital e pontua sem gravar leads", async () => {
    const result = await ctx.services.prospecting.search({ city: "Campinas", segment: "padaria", limit: 10 });
    expect(result.candidates).toHaveLength(2);
    const withSite = result.candidates.find((candidate) => candidate.companyName === "Empresa Com Site Antigo");
    expect(withSite?.digitalPresence?.hasViewportMeta).toBe(false);
    expect(withSite?.digitalPresence?.outdatedSignals.length).toBeGreaterThan(0);
    expect(withSite?.score.score).toBeGreaterThan(0);
    const withoutSite = result.candidates.find((candidate) => candidate.companyName === "Empresa Sem Site");
    expect(withoutSite?.signals.hasWebsite).toBe(false);
    expect(ctx.services.leads.list()).toHaveLength(0);
  });

  it("registra candidatos no CRM e deduplica no segundo registro", async () => {
    const search = await ctx.services.prospecting.search({ city: "Campinas", segment: "padaria" });
    const first = ctx.services.prospecting.register({ candidates: search.candidates });
    expect(first.results.every((result) => result.status === "created")).toBe(true);

    const second = ctx.services.prospecting.register({ candidates: search.candidates });
    expect(second.results.every((result) => result.status === "merged")).toBe(true);
    expect(ctx.services.leads.list()).toHaveLength(2);

    const lead = ctx.services.leads.findByPhone("11999990001");
    expect(lead?.source).toBe("fake_source");
    expect(lead?.contactAuthorized).toBe(false);
  });

  it("sinaliza duplicidade já existente na pesquisa", async () => {
    ctx.services.leads.upsert({ companyName: "Já Existe", phone: "11999990001", source: "manual" });
    const search = await ctx.services.prospecting.search({ city: "Campinas", segment: "padaria" });
    const duplicate = search.candidates.find((candidate) => candidate.companyName === "Empresa Sem Site");
    expect(duplicate?.duplicateOf?.companyName).toBe("Já Existe");
    expect(search.duplicates).toBe(1);
  });

  it("rejeita fonte desconhecida", async () => {
    await expect(
      ctx.services.prospecting.search({ city: "Campinas", segment: "padaria", source: "inexistente" }),
    ).rejects.toThrow(/Fonte desconhecida/);
  });

  it("completa telefone e e-mail a partir do site institucional quando a fonte não traz contato", async () => {
    ctx.close();
    const source: ProspectingSource = {
      id: "site_only",
      label: "Fonte sem telefone",
      requiresNetwork: false,
      async search() {
        return [
          {
            source: "site_only",
            sourceId: "1",
            companyName: "Empresa Só Site",
            websiteUrl: "https://empresa.example.com",
            city: "Campinas",
            segment: "padaria",
            evidence: { origem: "teste" },
          },
        ];
      },
    };
    const fetchWithContact = (async () =>
      new Response(
        '<html><head><title>Empresa</title></head><body><a href="https://wa.me/5511966665555">WhatsApp</a><a href="mailto:contato@empresa.com.br">Email</a></body></html>',
        { status: 200, headers: { "content-type": "text/html" } },
      )) as typeof fetch;
    ctx = createTestServices({ prospectingSources: [source], websiteFetch: fetchWithContact });

    const result = await ctx.services.prospecting.search({ city: "Campinas", segment: "padaria" });
    expect(result.candidates[0]?.phone).toBe("+5511966665555");
    expect(result.candidates[0]?.email).toBe("contato@empresa.com.br");
    expect(result.candidates[0]?.evidence.contactEnrichment).toBeTruthy();
  });
});
