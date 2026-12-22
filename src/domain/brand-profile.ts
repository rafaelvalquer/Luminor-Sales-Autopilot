import { z } from "zod";

/**
 * Brand Profile: identidade visual de uma empresa.
 * Todo dado factual carrega origem, evidência e confiança. Nada é inventado.
 */

export const CONFIDENCE_LEVELS = ["verified", "provided", "inferred", "unknown"] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

const sourcedString = z.object({
  value: z.string().min(1).max(2_000),
  source: z.string().min(1).max(300),
  evidence: z.string().max(2_000).optional(),
  confidence: z.enum(CONFIDENCE_LEVELS),
});

const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Cor deve ser hexadecimal no formato #RRGGBB");

export const BRAND_STYLES = [
  "modern",
  "classic",
  "rustic",
  "bold",
  "minimal",
  "playful",
  "elegant",
] as const;

export const brandProfileSchema = z.object({
  companyName: sourcedString,
  segment: sourcedString,
  logoPath: z.string().max(1_000).nullable().default(null),
  colors: z.object({
    primary: hexColor,
    secondary: hexColor,
    accent: hexColor.optional(),
    background: hexColor,
    text: hexColor,
  }),
  typography: z.object({
    heading: z.string().min(1).max(120),
    body: z.string().min(1).max(120),
  }),
  style: z.enum(BRAND_STYLES),
  positioning: sourcedString.optional(),
  targetAudience: sourcedString.optional(),
  productsServices: z.array(sourcedString).max(100).default([]),
  photos: z
    .array(
      z.object({
        path: z.string().min(1).max(1_000),
        alt: z.string().min(1).max(300),
        authorized: z.boolean(),
        source: z.string().min(1).max(300),
      }),
    )
    .max(100)
    .default([]),
  address: sourcedString.optional(),
  openingHours: z
    .array(z.object({ label: z.string().min(1).max(120), value: z.string().min(1).max(120) }))
    .max(20)
    .default([]),
  social: z
    .object({
      instagram: z.string().url().optional(),
      facebook: z.string().url().optional(),
      whatsapp: z.string().max(40).optional(),
    })
    .default({}),
  differentiators: z.array(sourcedString).max(50).default([]),
  verifiedInfo: z.array(sourcedString).max(100).default([]),
  notes: z.string().max(4_000).optional(),
});

export type BrandProfile = z.infer<typeof brandProfileSchema>;

export interface BrandProfileValidation {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

/** Validação semântica além do schema: avisa o que falta para um site de qualidade. */
export function validateBrandProfile(profile: BrandProfile): BrandProfileValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  const lowConfidence = [
    profile.companyName,
    profile.segment,
    ...(profile.positioning ? [profile.positioning] : []),
    ...(profile.targetAudience ? [profile.targetAudience] : []),
    ...profile.productsServices,
    ...profile.differentiators,
  ].filter((field) => field.confidence === "unknown");

  if (lowConfidence.length > 0) {
    warnings.push(`${lowConfidence.length} campo(s) com confiança "unknown": não serão usados como fato no site.`);
  }
  if (!profile.logoPath) warnings.push("Sem logomarca: o site usará monograma tipográfico.");
  if (!profile.photos.some((photo) => photo.authorized)) {
    warnings.push("Sem fotos autorizadas: usar elementos gráficos, nunca fotos falsas do estabelecimento.");
  }
  if (profile.photos.some((photo) => photo.authorized && !photo.source)) {
    errors.push("Foto autorizada precisa registrar a origem.");
  }
  if (profile.address?.confidence === "inferred") {
    warnings.push("Endereço inferido: confirme antes de publicar.");
  }
  if (profile.openingHours.length === 0) {
    warnings.push("Horário de funcionamento não informado.");
  }
  if (profile.colors.primary.toLowerCase() === profile.colors.text.toLowerCase()) {
    errors.push("Cor primária igual à cor de texto: contraste inválido.");
  }

  return { ok: errors.length === 0, errors, warnings };
}

/** Campos factuais que podem ir para o site: unknown nunca é renderizado como fato. */
export function isRenderableFact(field: { value: string; confidence: Confidence }): boolean {
  return field.confidence !== "unknown" && field.value.trim().length > 0;
}
