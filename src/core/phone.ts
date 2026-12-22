/**
 * Normalização de telefones brasileiros para E.164 (+55DDDNÚMERO).
 * Usado para deduplicação de leads e envio via WhatsApp.
 */
export function normalizePhoneE164BR(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  digits = digits.replace(/^0+/, "");
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }
  if (!digits.startsWith("55") || (digits.length !== 12 && digits.length !== 13)) {
    return null;
  }
  const ddd = Number(digits.slice(2, 4));
  if (ddd < 11 || ddd > 99) return null;
  return `+${digits}`;
}
