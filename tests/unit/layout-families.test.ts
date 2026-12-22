import { describe, expect, it } from "vitest";
import {
  countLayoutVariations,
  getLayoutFamily,
  listLayoutFamilies,
  SECTION_NAMES,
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
});
