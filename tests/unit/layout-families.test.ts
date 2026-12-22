import { describe, expect, it } from "vitest";
import {
  countLayoutVariations,
  getLayoutFamily,
  listLayoutFamilies,
  SECTION_NAMES,
  segmentDesignBrief,
  suggestLayoutFamily,
} from "../../src/domain/layout-families.js";

describe("biblioteca visual de layouts", () => {
  it("mantém dez famílias com seções válidas", () => {
    const families = listLayoutFamilies();
    expect(families).toHaveLength(10);
    for (const family of families) {
      expect(family.sections.length).toBeGreaterThan(5);
      for (const section of family.sections) expect(SECTION_NAMES).toContain(section);
    }
  });

  it("oferece pelo menos 50 variações visuais distintas", () => {
    expect(countLayoutVariations()).toBeGreaterThanOrEqual(50);
  });

  it("sugere a família pelo segmento", () => {
    expect(suggestLayoutFamily("barbearia").id).toBe("barbearia");
    expect(suggestLayoutFamily("clínica odontológica").id).toBe("clinica_odontologia");
    expect(suggestLayoutFamily("restaurante japonês").id).toBe("restaurante");
    expect(suggestLayoutFamily("segmento desconhecido").id).toBe("servicos_gerais");
  });

  it("rejeita família desconhecida", () => {
    expect(() => getLayoutFamily("nao_existe")).toThrow(/desconhecida/);
  });

  it("fornece briefing de direção de arte específico por segmento", () => {
    const barbearia = segmentDesignBrief("barbearia");
    expect(barbearia.family).toBe("barbearia");
    expect(barbearia.typography.heading).toMatch(/Condensada/i);
    expect(barbearia.conversionFocus.join(" ")).toMatch(/agendamento/i);

    const clinica = segmentDesignBrief("clínica odontológica");
    expect(clinica.family).toBe("clinica_odontologia");
    expect(clinica.avoid.join(" ")).toMatch(/dentes 3D/i);

    expect(segmentDesignBrief("hamburgueria").family).toBe("restaurante");
    expect(segmentDesignBrief("oficina mecânica").family).toBe("oficina_automotiva");
    expect(segmentDesignBrief("salão de beleza").family).toBe("beleza_estetica");
    expect(segmentDesignBrief("segmento sem guia").segment).toBe("Genérico");
  });
});
