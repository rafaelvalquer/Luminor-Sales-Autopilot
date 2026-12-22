/**
 * Famílias de layout da Site Factory.
 * Cada família é uma receita de seções + variantes visuais. Os componentes são compartilhados,
 * mas a composição, a estrutura e o estilo mudam por segmento.
 */

export const SECTION_NAMES = [
  "hero",
  "stats",
  "services",
  "about",
  "differentiators",
  "portfolio",
  "gallery",
  "testimonials",
  "hours",
  "location",
  "faq",
  "cta",
  "contact",
] as const;

export type SectionName = (typeof SECTION_NAMES)[number];

export const HERO_VARIANTS = [
  "split",
  "reversed",
  "centered",
  "overlay",
  "compact",
  "editorial",
  "minimal",
  "poster",
] as const;
export type HeroVariant = (typeof HERO_VARIANTS)[number];

export const HEADER_VARIANTS = ["solid", "overlay", "centered", "minimal"] as const;
export type HeaderVariant = (typeof HEADER_VARIANTS)[number];

export const SERVICES_VARIANTS = ["cards", "rows", "features", "compact"] as const;
export const GALLERY_VARIANTS = ["masonry", "uniform", "strip", "feature"] as const;
export const ABOUT_VARIANTS = ["columns", "statement", "split"] as const;
export const TESTIMONIAL_VARIANTS = ["cards", "quote", "strip"] as const;
export const CTA_VARIANTS = ["band", "card", "split"] as const;
export const CONTACT_VARIANTS = ["form", "whatsapp", "split"] as const;
export const FOOTER_VARIANTS = ["columns", "minimal", "brand", "compact"] as const;
export const LOCATION_VARIANTS = ["split", "card"] as const;
export const HOURS_VARIANTS = ["table", "badges"] as const;
export const DIFFERENTIATOR_VARIANTS = ["dark", "light"] as const;
export const PORTFOLIO_VARIANTS = ["grid", "featured", "list"] as const;
export const STATS_VARIANTS = ["row", "cards"] as const;
export const FAQ_VARIANTS = ["accordion", "columns"] as const;
export const WHATSAPP_VARIANTS = ["float", "pill"] as const;

export interface LayoutVariants {
  header: HeaderVariant;
  hero: HeroVariant;
  services: (typeof SERVICES_VARIANTS)[number];
  gallery: (typeof GALLERY_VARIANTS)[number];
  about: (typeof ABOUT_VARIANTS)[number];
  testimonials: (typeof TESTIMONIAL_VARIANTS)[number];
  cta: (typeof CTA_VARIANTS)[number];
  contact: (typeof CONTACT_VARIANTS)[number];
  footer: (typeof FOOTER_VARIANTS)[number];
  location: (typeof LOCATION_VARIANTS)[number];
  hours: (typeof HOURS_VARIANTS)[number];
  differentiators: (typeof DIFFERENTIATOR_VARIANTS)[number];
  portfolio: (typeof PORTFOLIO_VARIANTS)[number];
  stats: (typeof STATS_VARIANTS)[number];
  faq: (typeof FAQ_VARIANTS)[number];
  whatsapp: (typeof WHATSAPP_VARIANTS)[number];
}

export interface LayoutFamily {
  id: string;
  label: string;
  description: string;
  segmentHints: string[];
  heroVariant: HeroVariant;
  sections: SectionName[];
  cardStyle: "rounded" | "square" | "soft";
  accentUsage: "bold" | "subtle";
  variants: LayoutVariants;
}

const FAMILIES: LayoutFamily[] = [
  {
    id: "barbearia",
    label: "Barbearia",
    description: "Visual masculino e direto, hero dividido com serviços e provas sociais.",
    segmentHints: ["barbearia", "barbershop", "corte masculino"],
    heroVariant: "split",
    sections: ["hero", "services", "about", "differentiators", "gallery", "testimonials", "hours", "location", "cta", "contact"],
    cardStyle: "square",
    accentUsage: "bold",
    variants: {
      header: "solid",
      hero: "split",
      services: "rows",
      gallery: "masonry",
      about: "split",
      testimonials: "cards",
      cta: "band",
      contact: "split",
      footer: "columns",
      location: "split",
      hours: "table",
      differentiators: "dark",
      portfolio: "grid",
      stats: "row",
      faq: "accordion",
      whatsapp: "float",
    },
  },
  {
    id: "beleza_estetica",
    label: "Salão de beleza e estética",
    description: "Elegante e leve, hero centralizado, foco em serviços e galeria.",
    segmentHints: ["salão", "salao", "estética", "estetica", "cabelo", "unhas", "maquiagem"],
    heroVariant: "centered",
    sections: ["hero", "services", "gallery", "about", "differentiators", "testimonials", "hours", "location", "cta", "contact"],
    cardStyle: "soft",
    accentUsage: "subtle",
    variants: {
      header: "centered",
      hero: "centered",
      services: "cards",
      gallery: "uniform",
      about: "statement",
      testimonials: "quote",
      cta: "card",
      contact: "form",
      footer: "minimal",
      location: "card",
      hours: "badges",
      differentiators: "light",
      portfolio: "featured",
      stats: "cards",
      faq: "columns",
      whatsapp: "pill",
    },
  },
  {
    id: "clinica_odontologia",
    label: "Clínica e odontologia",
    description: "Clean e confiável, hierarquia clara de especialidades e agendamento.",
    segmentHints: ["clínica", "clinica", "dentista", "odontologia", "saúde", "saude"],
    heroVariant: "split",
    sections: ["hero", "stats", "services", "about", "differentiators", "testimonials", "faq", "hours", "location", "cta", "contact"],
    cardStyle: "rounded",
    accentUsage: "subtle",
    variants: {
      header: "solid",
      hero: "reversed",
      services: "features",
      gallery: "uniform",
      about: "columns",
      testimonials: "quote",
      cta: "split",
      contact: "form",
      footer: "columns",
      location: "split",
      hours: "table",
      differentiators: "light",
      portfolio: "grid",
      stats: "cards",
      faq: "accordion",
      whatsapp: "float",
    },
  },
  {
    id: "oficina_automotiva",
    label: "Oficina automotiva",
    description: "Robusta e prática, serviços técnicos e contato rápido.",
    segmentHints: ["oficina", "auto center", "mecânica", "mecanica", "automotiva"],
    heroVariant: "overlay",
    sections: ["hero", "services", "differentiators", "about", "gallery", "stats", "hours", "location", "cta", "contact"],
    cardStyle: "square",
    accentUsage: "bold",
    variants: {
      header: "overlay",
      hero: "overlay",
      services: "compact",
      gallery: "strip",
      about: "columns",
      testimonials: "cards",
      cta: "band",
      contact: "whatsapp",
      footer: "compact",
      location: "card",
      hours: "table",
      differentiators: "dark",
      portfolio: "list",
      stats: "row",
      faq: "accordion",
      whatsapp: "float",
    },
  },
  {
    id: "restaurante",
    label: "Restaurante e hamburgueria",
    description: "Apetite visual: hero com imagem/gradiente, cardápio e horários em destaque.",
    segmentHints: ["restaurante", "hamburgueria", "lanchonete", "pizzaria", "cafeteria", "comida"],
    heroVariant: "overlay",
    sections: ["hero", "about", "services", "gallery", "testimonials", "hours", "location", "cta", "contact"],
    cardStyle: "soft",
    accentUsage: "bold",
    variants: {
      header: "overlay",
      hero: "poster",
      services: "cards",
      gallery: "feature",
      about: "statement",
      testimonials: "strip",
      cta: "band",
      contact: "whatsapp",
      footer: "brand",
      location: "split",
      hours: "badges",
      differentiators: "dark",
      portfolio: "featured",
      stats: "row",
      faq: "columns",
      whatsapp: "pill",
    },
  },
  {
    id: "servicos_gerais",
    label: "Prestadores de serviços",
    description: "Objetivo e conversivo: problema → serviço → prova → contato.",
    segmentHints: ["serviços", "servicos", "elétrica", "eletrica", "hidráulica", "hidraulica", "pintura", "reforma"],
    heroVariant: "compact",
    sections: ["hero", "services", "differentiators", "about", "gallery", "hours", "location", "cta", "contact"],
    cardStyle: "rounded",
    accentUsage: "bold",
    variants: {
      header: "minimal",
      hero: "compact",
      services: "features",
      gallery: "uniform",
      about: "split",
      testimonials: "cards",
      cta: "split",
      contact: "whatsapp",
      footer: "minimal",
      location: "split",
      hours: "badges",
      differentiators: "light",
      portfolio: "list",
      stats: "row",
      faq: "accordion",
      whatsapp: "float",
    },
  },
  {
    id: "arquitetura_marcenaria",
    label: "Arquitetura e marcenaria",
    description: "Editorial e minimalista, portfólio como protagonista.",
    segmentHints: ["arquitetura", "marcenaria", "móveis", "moveis", "design de interiores"],
    heroVariant: "centered",
    sections: ["hero", "about", "portfolio", "gallery", "services", "differentiators", "testimonials", "location", "cta", "contact"],
    cardStyle: "square",
    accentUsage: "subtle",
    variants: {
      header: "minimal",
      hero: "editorial",
      services: "rows",
      gallery: "masonry",
      about: "statement",
      testimonials: "cards",
      cta: "card",
      contact: "split",
      footer: "brand",
      location: "card",
      hours: "badges",
      differentiators: "light",
      portfolio: "featured",
      stats: "cards",
      faq: "columns",
      whatsapp: "pill",
    },
  },
  {
    id: "petshop",
    label: "Pet shop e veterinária",
    description: "Acolhedor e divertido, sem infantilizar demais.",
    segmentHints: ["pet", "petshop", "veterinária", "veterinaria", "banho e tosa"],
    heroVariant: "split",
    sections: ["hero", "services", "gallery", "about", "differentiators", "testimonials", "hours", "location", "cta", "contact"],
    cardStyle: "soft",
    accentUsage: "bold",
    variants: {
      header: "centered",
      hero: "split",
      services: "cards",
      gallery: "strip",
      about: "split",
      testimonials: "strip",
      cta: "band",
      contact: "form",
      footer: "brand",
      location: "split",
      hours: "badges",
      differentiators: "light",
      portfolio: "grid",
      stats: "cards",
      faq: "accordion",
      whatsapp: "pill",
    },
  },
  {
    id: "corporativo",
    label: "Escritórios e empresas",
    description: "Sóbrio e institucional, autoridade e clareza.",
    segmentHints: ["advocacia", "contabilidade", "consultoria", "escritório", "escritorio", "empresa"],
    heroVariant: "compact",
    sections: ["hero", "stats", "services", "about", "differentiators", "testimonials", "faq", "location", "cta", "contact"],
    cardStyle: "rounded",
    accentUsage: "subtle",
    variants: {
      header: "solid",
      hero: "minimal",
      services: "rows",
      gallery: "uniform",
      about: "columns",
      testimonials: "quote",
      cta: "split",
      contact: "form",
      footer: "columns",
      location: "card",
      hours: "table",
      differentiators: "light",
      portfolio: "list",
      stats: "row",
      faq: "columns",
      whatsapp: "float",
    },
  },
  {
    id: "pousada_turismo",
    label: "Pousada e turismo",
    description: "Imersivo e acolhedor, galeria e localização em evidência.",
    segmentHints: ["pousada", "hotel", "turismo", "viagem", "hospedagem"],
    heroVariant: "overlay",
    sections: ["hero", "about", "gallery", "services", "differentiators", "testimonials", "hours", "location", "cta", "contact"],
    cardStyle: "soft",
    accentUsage: "subtle",
    variants: {
      header: "overlay",
      hero: "overlay",
      services: "cards",
      gallery: "feature",
      about: "split",
      testimonials: "cards",
      cta: "card",
      contact: "whatsapp",
      footer: "brand",
      location: "card",
      hours: "badges",
      differentiators: "dark",
      portfolio: "featured",
      stats: "cards",
      faq: "accordion",
      whatsapp: "pill",
    },
  },
];

export const LAYOUT_FAMILIES: Readonly<Record<string, LayoutFamily>> = Object.fromEntries(
  FAMILIES.map((family) => [family.id, family]),
);

export const DEFAULT_LAYOUT_FAMILY = "servicos_gerais";

export function listLayoutFamilies(): LayoutFamily[] {
  return FAMILIES;
}

export function getLayoutFamily(id: string): LayoutFamily {
  const family = LAYOUT_FAMILIES[id];
  if (!family) {
    throw new Error(`Família de layout desconhecida: ${id}. Disponíveis: ${Object.keys(LAYOUT_FAMILIES).join(", ")}`);
  }
  return family;
}

/** Sugere a família mais próxima pelo segmento (sempre revisável pelo Codex). */
export function suggestLayoutFamily(segment: string | null | undefined): LayoutFamily {
  if (!segment) return LAYOUT_FAMILIES[DEFAULT_LAYOUT_FAMILY]!;
  const normalized = segment
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  for (const family of FAMILIES) {
    if (family.segmentHints.some((hint) => normalized.includes(hint.normalize("NFD").replace(/[\u0300-\u036f]/g, "")))) {
      return family;
    }
  }
  return LAYOUT_FAMILIES[DEFAULT_LAYOUT_FAMILY]!;
}

/** Contagem documentada de variações visuais distintas disponíveis. */
export function countLayoutVariations(): number {
  return (
    HEADER_VARIANTS.length +
    HERO_VARIANTS.length +
    SERVICES_VARIANTS.length +
    GALLERY_VARIANTS.length +
    ABOUT_VARIANTS.length +
    TESTIMONIAL_VARIANTS.length +
    CTA_VARIANTS.length +
    CONTACT_VARIANTS.length +
    FOOTER_VARIANTS.length +
    LOCATION_VARIANTS.length +
    HOURS_VARIANTS.length +
    DIFFERENTIATOR_VARIANTS.length +
    PORTFOLIO_VARIANTS.length +
    STATS_VARIANTS.length +
    FAQ_VARIANTS.length +
    WHATSAPP_VARIANTS.length
  );
}

// ---------------------------------------------------------------------------
// Direção de arte por segmento (o Codex usa como briefing, não como template).
// ---------------------------------------------------------------------------

export interface SegmentDesignBrief {
  segment: string;
  family: string;
  artDirection: string;
  typography: { heading: string; body: string; notes: string };
  paletteMood: string[];
  layoutMoves: string[];
  photoDirection: string;
  conversionFocus: string[];
  avoid: string[];
}

const DESIGN_BRIEFS: Array<{ key: string; brief: SegmentDesignBrief }> = [
  {
    key: "barbearia",
    brief: {
      segment: "Barbearia",
      family: "barbearia",
      artDirection: "Masculino, premium e editorial: madeira, couro, metal escuro e um acento quente. Parece uma marca de bairro sofisticada, não um template.",
      typography: { heading: "Condensada forte (Oswald, Bebas Neue, Archivo Black)", body: "Inter ou Barlow", notes: "Títulos grandes em caixa alta; corpo curto e legível. Evite fonte manuscrita." },
      paletteMood: ["preto/carvão", "marrom couro", "dourado/âmbar discreto", "off-white"],
      layoutMoves: ["hero assimétrico com retrato do barbeiro", "serviços em lista numerada com preço", "galeria em faixa", "prova social em destaque"],
      photoDirection: "Retratos reais do profissional, detalhes de navalha, barba e ambiente. Luz lateral quente.",
      conversionFocus: ["agendamento pelo WhatsApp", "localização", "horários", "serviço + preço"],
      avoid: ["gradiente roxo genérico", "ícones de tesoura repetidos", "fundo branco sem textura"],
    },
  },
  {
    key: "clinica",
    brief: {
      segment: "Clínica e odontologia",
      family: "clinica_odontologia",
      artDirection: "Clean, confiável e acolhedor. Muito espaço em branco, verde/azul suaves e detalhes humanos. Sofisticação sem frieza hospitalar.",
      typography: { heading: "Sora, Fraunces ou Playfair Display", body: "Inter ou Source Sans 3", notes: "Hierarquia clara; nada de condensadas agressivas." },
      paletteMood: ["branco quente", "verde profundo", "azul suave", "areia"],
      layoutMoves: ["hero com equipe ou ambiente", "especialidades em cards claros", "bloco de credibilidade", "agendamento sempre visível"],
      photoDirection: "Ambiente real, equipe com jaleco, atendimento acolhedor. Sem banco de imagens histriônico.",
      conversionFocus: ["agendar avaliação", "especialidades verificadas", "endereço", "convênios quando confirmados"],
      avoid: ["dentes 3D genéricos", "azul-clínica saturado", "promessas de resultado sem respaldo"],
    },
  },
  {
    key: "restaurante",
    brief: {
      segment: "Restaurante e hamburgueria",
      family: "restaurante",
      artDirection: "Gastronômico e sensorial: fotografia grande, tipografia com personalidade, cor de apetite (vinho, brasa, amarelo) e ritmo editorial.",
      typography: { heading: "Fraunces, Playfair Display ou DM Serif", body: "Work Sans ou Inter", notes: "Serifada expressiva no título; corpo discreto." },
      paletteMood: ["vinho/bordô", "brasa/laranja", "mostarda", "creme"],
      layoutMoves: ["hero poster com prato em destaque", "cardápio em seções", "galeria apetitosa", "horários e reserva em faixa"],
      photoDirection: "Pratos reais autorizados, close em textura, ambiente iluminado quente.",
      conversionFocus: ["pedido/reserva", "cardápio", "horários", "localização"],
      avoid: ["fotos de comida de banco de imagens", "cardápio ilegível", "excesso de fontes"],
    },
  },
  {
    key: "oficina",
    brief: {
      segment: "Oficina automotiva",
      family: "oficina_automotiva",
      artDirection: "Robusto, técnico e direto: grafite, amarelo sinalização, fotos reais de oficina e números de confiança.",
      typography: { heading: "Barlow Condensed ou Archivo", body: "Barlow ou Inter", notes: "Condensada transmite força; use caixa alta com moderação." },
      paletteMood: ["grafite", "amarelo sinalização", "aço", "branco"],
      layoutMoves: ["hero com foto da oficina e faixa de contato", "serviços técnicos em blocos", "garantia e orçamento em destaque", "localização com mapa"],
      photoDirection: "Oficina real, ferramentas, carros em serviço, equipe trabalhando.",
      conversionFocus: ["orçamento rápido", "serviços", "garantia", "endereço/horário"],
      avoid: ["carro esportivo de banco de imagens", "visual de concessionária", "promessas sem garantia"],
    },
  },
  {
    key: "salao",
    brief: {
      segment: "Salão de beleza e estética",
      family: "beleza_estetica",
      artDirection: "Elegante, leve e autoral: off-white, nude, rosa queimado ou verde suave. Muito respiro, tipografia com caráter e portfólio protagonista.",
      typography: { heading: "Playfair Display, Cormorant ou Fraunces", body: "Nunito Sans, Karla ou Inter", notes: "Contraste entre display delicada e corpo legível." },
      paletteMood: ["off-white", "nude", "rosa queimado", "verde sálvia", "dourado fosco"],
      layoutMoves: ["hero centrado com respiro", "serviços em cards suaves", "portfólio antes/depois", "depoimento em destaque"],
      photoDirection: "Resultados reais autorizados, ambiente, detalhes de cabelo/unha, luz natural.",
      conversionFocus: ["agendamento", "portfólio", "serviços", "localização"],
      avoid: ["rosa choque", "brilhos excessivos", "fotos de banco de imagens"],
    },
  },
];

const DEFAULT_DESIGN_BRIEF: SegmentDesignBrief = {
  segment: "Genérico",
  family: DEFAULT_LAYOUT_FAMILY,
  artDirection: "Profissional, contemporâneo e específico da marca: escolha tipografia com caráter, paleta coerente e um layout com hierarquia clara.",
  typography: { heading: "Archivo ou Sora", body: "Inter", notes: "Uma display + uma família de corpo; no máximo duas." },
  paletteMood: ["cor primária da marca", "neutro quente", "acento discreto"],
  layoutMoves: ["hero com proposta clara", "serviços com benefício", "prova social real", "CTA de contato visível"],
  photoDirection: "Fotos reais autorizadas da empresa; se não houver, use composição tipográfica honesta.",
  conversionFocus: ["clareza da oferta", "contato", "localização", "horários"],
  avoid: ["template genérico", "excesso de gradientes", "informações inventadas"],
};

function normalizeSegment(segment: string): string {
  return segment
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Briefing de direção de arte para o segmento (sempre revisável pelo Codex). */
export function segmentDesignBrief(segment: string | null | undefined): SegmentDesignBrief {
  if (!segment) return DEFAULT_DESIGN_BRIEF;
  const normalized = normalizeSegment(segment);
  for (const entry of DESIGN_BRIEFS) {
    if (normalized.includes(entry.key)) return entry.brief;
  }
  // Aliases comuns.
  if (/(dentista|odonto)/.test(normalized)) return DESIGN_BRIEFS.find((entry) => entry.key === "clinica")!.brief;
  if (/(hamburg|lanchon|pizza|cafe)/.test(normalized)) return DESIGN_BRIEFS.find((entry) => entry.key === "restaurante")!.brief;
  if (/(cabelo|unha|maquiagem|estetica)/.test(normalized)) return DESIGN_BRIEFS.find((entry) => entry.key === "salao")!.brief;
  if (/(mecanic|auto)/.test(normalized)) return DESIGN_BRIEFS.find((entry) => entry.key === "oficina")!.brief;
  return DEFAULT_DESIGN_BRIEF;
}
