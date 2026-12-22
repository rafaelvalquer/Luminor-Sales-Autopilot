import { describe, expect, it } from "vitest";
import { normalizePhoneE164BR } from "../../src/core/phone.js";

describe("normalização de telefone BR", () => {
  it("normaliza formatos comuns", () => {
    expect(normalizePhoneE164BR("(11) 99999-9999")).toBe("+5511999999999");
    expect(normalizePhoneE164BR("11999999999")).toBe("+5511999999999");
    expect(normalizePhoneE164BR("5511999999999")).toBe("+5511999999999");
    expect(normalizePhoneE164BR("+55 11 3333-4444")).toBe("+551133334444");
  });

  it("rejeita números inválidos", () => {
    expect(normalizePhoneE164BR(null)).toBeNull();
    expect(normalizePhoneE164BR("")).toBeNull();
    expect(normalizePhoneE164BR("1234")).toBeNull();
    expect(normalizePhoneE164BR("0011999999999")).toBe("+5511999999999");
    expect(normalizePhoneE164BR("5510999999999")).toBeNull();
    expect(normalizePhoneE164BR("5521999999999")).toBe("+5521999999999");
  });
});
