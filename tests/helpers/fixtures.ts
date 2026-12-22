/** Fixtures compartilhadas de brand profile e conteúdo de site. */

export function brandFixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    companyName: { value: "Barbearia Alfa", source: "cadastro manual", confidence: "provided" },
    segment: { value: "barbearia", source: "cadastro manual", confidence: "provided" },
    logoPath: null,
    colors: { primary: "#1f2937", secondary: "#f59e0b", background: "#ffffff", text: "#111827" },
    typography: { heading: "Georgia", body: "Segoe UI" },
    style: "bold",
    productsServices: [{ value: "Corte masculino", source: "Instagram", confidence: "inferred" }],
    photos: [],
    openingHours: [{ label: "Seg-Sex", value: "09:00-19:00" }],
    social: {},
    differentiators: [],
    verifiedInfo: [],
    ...overrides,
  };
}

export function siteContentFixture(galleryPath?: string): Record<string, unknown> {
  return {
    hero: {
      title: "Seu estilo, no seu tempo",
      subtitle: "Cortes e barba com atendimento profissional.",
      ctaLabel: "Falar no WhatsApp",
    },
    about: { paragraphs: ["Atendimento próximo e profissional para toda a família."] },
    services: [{ name: "Corte masculino", description: "Tesoura e máquina", priceLabel: "R$ 60" }],
    differentiators: ["Hora marcada"],
    gallery: galleryPath ? [{ path: galleryPath, alt: "Fachada" }] : [],
    hours: [{ label: "Seg-Sex", value: "9h-19h" }],
    contact: { whatsapp: "11999999999", formEnabled: true },
    seo: {
      title: "Barbearia Alfa",
      description: "Cortes e barba com atendimento profissional.",
      keywords: ["barbearia"],
    },
  };
}
