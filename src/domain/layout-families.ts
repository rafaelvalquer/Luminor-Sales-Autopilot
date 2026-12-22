/**
 * Famílias de layout da Site Factory.
 * Cada família é uma receita de seções + variante visual; os componentes são compartilhados
 * e combinados de forma diferente por segmento.
 */

export const SECTION_NAMES = [
  "hero",
  "services",
  "about",
  "differentiators",
  "gallery",
  "testimonials",
  "hours",
  "location",
  "cta",
  "contact",
] as const;

export type SectionName = (typeof SECTION_NAMES)[number];

export const HERO_VARIANTS = ["split", "centered", "overlay", "compact"] as const;
export type HeroVariant = (typeof HERO_VARIANTS)[number];

export interface LayoutFamily {
  id: string;
  label: string;
  description: string;
  segmentHints: string[];
  heroVariant: HeroVariant;
  sections: SectionName[];
  cardStyle: "rounded" | "square" | "soft";
  accentUsage: "bold" | "subtle";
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
  },
  {
    id: "clinica_odontologia",
    label: "Clínica e odontologia",
    description: "Clean e confiável, hierarquia clara de especialidades e agendamento.",
    segmentHints: ["clínica", "clinica", "dentista", "odontologia", "saúde", "saude"],
    heroVariant: "split",
    sections: ["hero", "services", "about", "differentiators", "testimonials", "hours", "location", "cta", "contact"],
    cardStyle: "rounded",
    accentUsage: "subtle",
  },
  {
    id: "oficina_automotiva",
    label: "Oficina automotiva",
    description: "Robusta e prática, serviços técnicos e contato rápido.",
    segmentHints: ["oficina", "auto center", "mecânica", "mecanica", "automotiva"],
    heroVariant: "overlay",
    sections: ["hero", "services", "differentiators", "about", "gallery", "hours", "location", "cta", "contact"],
    cardStyle: "square",
    accentUsage: "bold",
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
  },
  {
    id: "arquitetura_marcenaria",
    label: "Arquitetura e marcenaria",
    description: "Editorial e minimalista, portfólio como protagonista.",
    segmentHints: ["arquitetura", "marcenaria", "móveis", "moveis", "design de interiores"],
    heroVariant: "centered",
    sections: ["hero", "about", "gallery", "services", "differentiators", "testimonials", "location", "cta", "contact"],
    cardStyle: "square",
    accentUsage: "subtle",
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
  },
  {
    id: "corporativo",
    label: "Escritórios e empresas",
    description: "Sóbrio e institucional, autoridade e clareza.",
    segmentHints: ["advocacia", "contabilidade", "consultoria", "escritório", "escritorio", "empresa"],
    heroVariant: "compact",
    sections: ["hero", "services", "about", "differentiators", "testimonials", "location", "cta", "contact"],
    cardStyle: "rounded",
    accentUsage: "subtle",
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
