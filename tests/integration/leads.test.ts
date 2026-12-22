import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

describe("lead service (integração SQLite)", () => {
  let ctx: TestServices;

  beforeEach(() => {
    ctx = createTestServices();
  });

  afterEach(() => {
    ctx.close();
  });

  it("cria lead e deduplica por telefone normalizado", () => {
    const first = ctx.services.leads.upsert({
      companyName: "Padaria Pão Bom",
      phone: "(11) 99999-0000",
      city: "São Paulo",
      source: "manual",
    });
    const second = ctx.services.leads.upsert({
      companyName: "Padaria Pão Bom Ltda",
      phone: "11999990000",
      source: "google_maps",
    });
    expect(second.id).toBe(first.id);
    expect(second.companyName).toBe("Padaria Pão Bom Ltda");
    expect(ctx.services.leads.list()).toHaveLength(1);
  });

  it("deduplica por empresa + cidade quando não há telefone nem site", () => {
    const first = ctx.services.leads.upsert({ companyName: "Mercado Central", city: "Campinas", source: "manual" });
    const second = ctx.services.leads.upsert({ companyName: "Mercado Central", city: "Campinas", source: "indicacao" });
    expect(second.id).toBe(first.id);
  });

  it("não deduplica empresas diferentes", () => {
    const first = ctx.services.leads.upsert({ companyName: "Empresa A", source: "manual" });
    const second = ctx.services.leads.upsert({ companyName: "Empresa B", source: "manual" });
    expect(second.id).not.toBe(first.id);
  });

  it("não duplica ao enriquecer o mesmo lead com telefone depois", () => {
    const first = ctx.services.leads.upsert({ companyName: "Empresa X", city: "Campinas", source: "manual" });
    const enriched = ctx.services.leads.upsert({
      companyName: "Empresa X",
      city: "Campinas",
      phone: "11999990000",
      source: "import",
    });
    expect(enriched.id).toBe(first.id);
    expect(enriched.phoneE164).toBe("+5511999990000");
    expect(ctx.services.leads.list()).toHaveLength(1);
  });

  it("bloqueia transições inválidas do funil", () => {
    const lead = ctx.services.leads.upsert({ companyName: "Empresa", source: "manual" });
    expect(() => ctx.services.leads.updateStatus(lead.id, "won")).toThrow(/Transição/);
    expect(ctx.services.leads.updateStatus(lead.id, "qualified").status).toBe("qualified");
  });

  it("registra autorização e aplica do_not_contact de forma definitiva", () => {
    const lead = ctx.services.leads.upsert({ companyName: "Empresa", phone: "11999990000", source: "manual" });
    const authorized = ctx.services.leads.setContactAuthorization(lead.id, true, "cliente pediu contato");
    expect(authorized.contactAuthorized).toBe(true);
    expect(authorized.consentAt).not.toBeNull();

    ctx.services.leads.markDoNotContact(lead.id, "pediu para não receber mais");
    const blocked = ctx.services.leads.get(lead.id);
    expect(blocked.doNotContact).toBe(true);
    expect(blocked.contactAuthorized).toBe(false);
    expect(blocked.status).toBe("do_not_contact");
    expect(() => ctx.services.leads.setContactAuthorization(lead.id, true)).toThrow(/do_not_contact/);
  });

  it("calcula e persiste score com breakdown", () => {
    const lead = ctx.services.leads.upsert({
      companyName: "Empresa",
      phone: "11999990000",
      whatsappId: "11999990000",
      source: "manual",
      signals: { segmentFit: "high", cityFit: true },
    });
    expect(lead.leadScore).toBeGreaterThan(0);
    const breakdown = ctx.services.leads.getScoreBreakdown(lead.id);
    expect(breakdown.score).toBe(lead.leadScore);
    expect(breakdown.breakdown.length).toBeGreaterThan(0);
  });

  it("filtra por status e score mínimo", () => {
    const low = ctx.services.leads.upsert({ companyName: "Baixo", source: "manual" });
    const high = ctx.services.leads.upsert({
      companyName: "Alto",
      phone: "11999990000",
      whatsappId: "11999990000",
      source: "manual",
      signals: { segmentFit: "high", cityFit: true, contactAuthorized: true },
    });
    ctx.services.leads.updateStatus(low.id, "qualified");
    expect(ctx.services.leads.list({ status: "qualified" }).map((lead) => lead.id)).toEqual([low.id]);
    const filtered = ctx.services.leads.list({ minScore: high.leadScore });
    expect(filtered.some((lead) => lead.id === high.id)).toBe(true);
  });
});
