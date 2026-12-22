import { z } from "zod";

/**
 * Conteúdo textual e midiático de um site gerado.
 * Regras: nada de depoimentos/avaliações/preços inventados; campos opcionais não aparecem se ausentes.
 */

export const siteContentSchema = z.object({
  hero: z.object({
    title: z.string().min(3).max(160),
    subtitle: z.string().max(400).optional(),
    ctaLabel: z.string().min(2).max(60).default("Falar no WhatsApp"),
    eyebrow: z.string().max(80).optional(),
  }),
  about: z
    .object({
      title: z.string().min(2).max(120).default("Sobre nós"),
      paragraphs: z.array(z.string().min(10).max(2_000)).min(1).max(10),
    })
    .optional(),
  services: z
    .array(
      z.object({
        name: z.string().min(2).max(120),
        description: z.string().max(600).optional(),
        priceLabel: z.string().max(80).optional(),
      }),
    )
    .max(40)
    .default([]),
  differentiators: z.array(z.string().min(2).max(200)).max(20).default([]),
  stats: z
    .array(z.object({ label: z.string().min(1).max(60), value: z.string().min(1).max(40) }))
    .max(8)
    .default([]),
  portfolio: z
    .array(
      z.object({
        title: z.string().min(1).max(120),
        description: z.string().max(500).optional(),
      }),
    )
    .max(24)
    .default([]),
  faq: z
    .array(z.object({ question: z.string().min(3).max(300), answer: z.string().min(3).max(2_000) }))
    .max(20)
    .default([]),
  gallery: z
    .array(
      z.object({
        path: z.string().min(1).max(1_000),
        alt: z.string().min(1).max(300),
      }),
    )
    .max(40)
    .default([]),
  /** Somente depoimentos reais, com fonte. Nunca inventar. */
  testimonials: z
    .array(
      z.object({
        author: z.string().min(1).max(120),
        text: z.string().min(5).max(1_000),
        source: z.string().min(2).max(300),
      }),
    )
    .max(20)
    .default([]),
  hours: z
    .array(z.object({ label: z.string().min(1).max(80), value: z.string().min(1).max(120) }))
    .max(14)
    .default([]),
  location: z
    .object({
      addressLine: z.string().max(300).optional(),
      city: z.string().max(120).optional(),
      mapsUrl: z.string().url().optional(),
    })
    .optional(),
  contact: z.object({
    whatsapp: z.string().min(8).max(40),
    email: z.string().email().optional(),
    formEnabled: z.boolean().default(true),
  }),
  seo: z.object({
    title: z.string().min(3).max(70),
    description: z.string().min(10).max(160),
    keywords: z.array(z.string().max(60)).max(20).default([]),
  }),
  notes: z.string().max(2_000).optional(),
});

export type SiteContent = z.infer<typeof siteContentSchema>;

export interface ContentValidation {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

/** Checagens editoriais além do schema. */
export function validateSiteContent(content: SiteContent): ContentValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (content.services.length === 0 && content.about === undefined) {
    errors.push("Site precisa de serviços ou seção sobre.");
  }
  if (content.testimonials.some((testimonial) => !testimonial.source.trim())) {
    errors.push("Depoimento sem fonte registrada.");
  }
  if (content.gallery.length > 0 && content.gallery.every((image) => !image.alt.trim())) {
    warnings.push("Galeria sem textos alternativos.");
  }
  if (content.hero.subtitle && content.hero.subtitle.length > 240) {
    warnings.push("Subtítulo do hero muito longo para mobile.");
  }
  if (!content.seo.keywords.length) {
    warnings.push("SEO sem palavras-chave.");
  }
  return { ok: errors.length === 0, errors, warnings };
}

export function whatsappLink(phone: string, message?: string): string {
  const digits = phone.replace(/\D/g, "");
  const text = message ? `?text=${encodeURIComponent(message)}` : "";
  return `https://wa.me/${digits}${text}`;
}
