/**
 * Lead Score 0–100 determinístico.
 * Mede o potencial comercial de uma empresa para o produto "site profissional personalizado".
 * Nenhuma inferência de IA aqui: apenas sinais objetivos ponderados.
 */

export interface LeadSignals {
  hasWebsite: boolean;
  /** Só é considerado quando hasWebsite = true. */
  websiteOutdated?: boolean;
  hasPhone: boolean;
  hasWhatsApp: boolean;
  /** Canal efetivamente verificado no WhatsApp (distingue de "apenas identificado"). */
  whatsappValidated?: boolean;
  /** Número confirmado como inválido/sem WhatsApp. */
  whatsappInvalid?: boolean;
  hasEmail?: boolean;
  hasInstagram?: boolean;
  hasGoogleBusiness?: boolean;
  segmentFit?: "high" | "medium" | "low" | "unknown";
  cityFit?: boolean;
  reviewCount?: number;
  contactAuthorized?: boolean;
}

export interface ScoreFactor {
  factor: string;
  points: number;
  maxPoints: number;
  reason: string;
}

export interface LeadScoreResult {
  score: number;
  band: "hot" | "warm" | "cold";
  breakdown: ScoreFactor[];
}

const MAX_SCORE = 100;

export function scoreLead(signals: LeadSignals): LeadScoreResult {
  const factors: ScoreFactor[] = [];

  // Presença digital fraca = alta oportunidade.
  if (!signals.hasWebsite) {
    factors.push({ factor: "digital_presence", points: 30, maxPoints: 30, reason: "Sem site próprio identificado." });
  } else if (signals.websiteOutdated) {
    factors.push({ factor: "digital_presence", points: 12, maxPoints: 30, reason: "Site existente desatualizado." });
  } else {
    factors.push({ factor: "digital_presence", points: 0, maxPoints: 30, reason: "Site existente aparentemente moderno." });
  }

  factors.push({
    factor: "phone",
    points: signals.hasPhone && !signals.whatsappInvalid ? 15 : 0,
    maxPoints: 15,
    reason: signals.whatsappInvalid
      ? "Telefone identificado, mas sem WhatsApp válido."
      : signals.hasPhone
        ? "Telefone identificado."
        : "Sem telefone.",
  });

  const whatsappPoints = signals.whatsappInvalid ? 0 : signals.whatsappValidated ? 15 : signals.hasWhatsApp ? 8 : 0;
  factors.push({
    factor: "whatsapp",
    points: whatsappPoints,
    maxPoints: 15,
    reason: signals.whatsappInvalid
      ? "Número inválido no WhatsApp."
      : signals.whatsappValidated
        ? "WhatsApp validado no provedor."
        : signals.hasWhatsApp
          ? "WhatsApp identificado, ainda não validado."
          : "WhatsApp não identificado.",
  });

  factors.push({
    factor: "google_business",
    points: signals.hasGoogleBusiness ? 10 : 0,
    maxPoints: 10,
    reason: signals.hasGoogleBusiness ? "Perfil no Google Business." : "Sem perfil no Google Business.",
  });

  const segmentPoints =
    signals.segmentFit === "high" ? 10 : signals.segmentFit === "medium" ? 6 : signals.segmentFit === "low" ? 2 : 0;
  factors.push({
    factor: "segment_fit",
    points: segmentPoints,
    maxPoints: 10,
    reason: `Aderência do segmento: ${signals.segmentFit ?? "unknown"}.`,
  });

  factors.push({
    factor: "instagram",
    points: signals.hasInstagram ? 5 : 0,
    maxPoints: 5,
    reason: signals.hasInstagram ? "Instagram identificado." : "Sem Instagram.",
  });

  factors.push({
    factor: "city_fit",
    points: signals.cityFit ? 5 : 0,
    maxPoints: 5,
    reason: signals.cityFit ? "Cidade dentro da meta." : "Cidade fora da meta.",
  });

  const reviews = signals.reviewCount ?? 0;
  const reviewPoints = reviews >= 20 ? 5 : reviews >= 5 ? 3 : reviews >= 1 ? 1 : 0;
  factors.push({
    factor: "reviews",
    points: reviewPoints,
    maxPoints: 5,
    reason: `${reviews} avaliação(ões) pública(s).`,
  });

  factors.push({
    factor: "contact_authorization",
    points: signals.contactAuthorized ? 5 : 0,
    maxPoints: 5,
    reason: signals.contactAuthorized ? "Contato autorizado registrado." : "Contato ainda não autorizado.",
  });

  const raw = factors.reduce((total, factor) => total + factor.points, 0);
  const score = Math.max(0, Math.min(MAX_SCORE, raw));
  const band = score >= 70 ? "hot" : score >= 40 ? "warm" : "cold";
  return { score, band, breakdown: factors };
}
