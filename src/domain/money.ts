import { ValidationError } from "../core/errors.js";

/**
 * Dinheiro SEMPRE em centavos inteiros. Nenhuma regra de negócio usa float.
 */
export const CURRENCY = "BRL" as const;

export function assertCents(value: number, label = "valor"): asserts value is number {
  if (!Number.isSafeInteger(value)) {
    throw new ValidationError(`${label} deve ser inteiro em centavos, recebido: ${String(value)}`);
  }
}

export function assertNonNegativeCents(value: number, label = "valor"): void {
  assertCents(value, label);
  if (value < 0) {
    throw new ValidationError(`${label} não pode ser negativo: ${value}`);
  }
}

/** Formata centavos como moeda brasileira: 29700 → "R$ 297,00". */
export function formatBRL(cents: number): string {
  assertCents(cents);
  const negative = cents < 0;
  const absolute = Math.abs(cents);
  const reais = Math.floor(absolute / 100);
  const centavos = String(absolute % 100).padStart(2, "0");
  const grouped = reais.toLocaleString("pt-BR");
  return `${negative ? "-" : ""}R$ ${grouped},${centavos}`;
}

/** Converte texto monetário brasileiro em centavos: "R$ 1.234,56" → 123456. */
export function parseBRLToCents(input: string): number {
  const cleaned = input.replace(/[\s\u00a0]/g, "").replace(/^R\$/i, "");
  if (cleaned.length === 0) {
    throw new ValidationError("Valor monetário vazio");
  }
  if (!/^-?\d{1,3}(\.\d{3})*(,\d{1,2})?$|^-?\d+(,\d{1,2})?$/.test(cleaned)) {
    throw new ValidationError(`Valor monetário inválido: "${input}"`);
  }
  const normalized = cleaned.includes(",")
    ? cleaned.replaceAll(".", "").replace(",", ".")
    : cleaned;
  const asNumber = Number(normalized);
  if (!Number.isFinite(asNumber)) {
    throw new ValidationError(`Valor monetário inválido: "${input}"`);
  }
  const cents = Math.round(asNumber * 100);
  if (Math.abs(cents - asNumber * 100) > 1e-6) {
    throw new ValidationError(`Valor com mais de duas casas decimais: "${input}"`);
  }
  return cents;
}

export function sumCents(values: readonly number[]): number {
  return values.reduce((total, value) => {
    assertCents(value);
    return total + value;
  }, 0);
}
