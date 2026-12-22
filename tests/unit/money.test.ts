import { describe, expect, it } from "vitest";
import { formatBRL, parseBRLToCents, sumCents, assertCents } from "../../src/domain/money.js";

describe("money (centavos inteiros)", () => {
  it("formata centavos como BRL", () => {
    expect(formatBRL(29_700)).toBe("R$ 297,00");
    expect(formatBRL(14_850)).toBe("R$ 148,50");
    expect(formatBRL(9_900)).toBe("R$ 99,00");
    expect(formatBRL(123_456)).toBe("R$ 1.234,56");
    expect(formatBRL(0)).toBe("R$ 0,00");
  });

  it("converte texto monetário brasileiro para centavos", () => {
    expect(parseBRLToCents("R$ 297,00")).toBe(29_700);
    expect(parseBRLToCents("297,00")).toBe(29_700);
    expect(parseBRLToCents("1.234,56")).toBe(123_456);
    expect(parseBRLToCents("99")).toBe(9_900);
    expect(parseBRLToCents("148,50")).toBe(14_850);
  });

  it("rejeita valores inválidos", () => {
    expect(() => parseBRLToCents("")).toThrow();
    expect(() => parseBRLToCents("abc")).toThrow();
    expect(() => parseBRLToCents("12,345")).toThrow();
    expect(() => assertCents(1.5)).toThrow();
    expect(() => assertCents(Number.NaN)).toThrow();
  });

  it("soma apenas inteiros", () => {
    expect(sumCents([14_850, 14_850])).toBe(29_700);
    expect(() => sumCents([1, 0.5])).toThrow();
  });
});
