import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { brandFixture } from "../helpers/fixtures.js";
import { createTestServices, type TestServices } from "../helpers/test-services.js";

describe("brand intelligence (integração SQLite)", () => {
  let ctx: TestServices;

  beforeEach(() => {
    ctx = createTestServices();
  });

  afterEach(() => {
    ctx.close();
  });

  function createLead(name = "Barbearia Alfa") {
    return ctx.services.leads.upsert({ companyName: name, phone: "11999990000", source: "manual" });
  }

  it("cria, consulta e versiona o perfil visual", () => {
    const lead = createLead();
    const created = ctx.services.brand.upsert(lead.id, brandFixture());
    expect(created.row.version).toBe(1);
    expect(created.row.status).toBe("draft");

    const updated = ctx.services.brand.update(lead.id, { style: "minimal" });
    expect(updated.row.version).toBe(2);
    expect(updated.profile.style).toBe("minimal");
    expect(ctx.services.brand.get(lead.id)?.profile.style).toBe("minimal");
  });

  it("valida e libera o perfil para a fábrica de sites", () => {
    const lead = createLead();
    ctx.services.brand.upsert(lead.id, brandFixture());
    expect(() => ctx.services.brand.requireValidated(lead.id)).toThrow(/não validado/i);

    const validated = ctx.services.brand.validate(lead.id);
    expect(validated.row.status).toBe("validated");
    expect(ctx.services.brand.requireValidated(lead.id).profile.companyName.value).toBe("Barbearia Alfa");
  });

  it("rejeita perfil inválido (cor malformada e contraste)", () => {
    const lead = createLead();
    expect(() =>
      ctx.services.brand.upsert(
        lead.id,
        brandFixture({ colors: { primary: "azul", secondary: "#fff", background: "#fff", text: "#000" } }),
      ),
    ).toThrow(/inválido/);
    expect(() =>
      ctx.services.brand.upsert(
        lead.id,
        brandFixture({ colors: { primary: "#ffffff", secondary: "#000000", background: "#ffffff", text: "#ffffff" } }),
      ),
    ).toThrow(/contraste/);
  });

  it("avisa sobre fatos desconhecidos e fotos não autorizadas", () => {
    const lead = createLead();
    const result = ctx.services.brand.upsert(
      lead.id,
      brandFixture({
        positioning: { value: "Chute", source: "suposição", confidence: "unknown" },
        photos: [{ path: "data/media/x.jpg", alt: "Foto", authorized: false, source: "cliente" }],
      }),
    );
    expect(result.validation.warnings.join(" ")).toMatch(/unknown/);
    expect(result.validation.warnings.join(" ")).toMatch(/fotos autorizadas/);
  });

  it("exige lead existente", () => {
    expect(() => ctx.services.brand.upsert("lead_inexistente", brandFixture())).toThrow(/não encontrado/);
  });
});
