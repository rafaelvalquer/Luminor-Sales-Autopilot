import { readFileSync } from "node:fs";

export interface Sourced {
  value: string;
  source: string;
  confidence: "verified" | "provided" | "inferred" | "unknown";
  evidence?: string;
}

export interface BrandData {
  companyName: Sourced;
  segment: Sourced;
  logoPath: string | null;
  colors: { primary: string; secondary: string; accent?: string; background: string; text: string };
  typography: { heading: string; body: string };
  style: string;
  positioning?: Sourced;
  targetAudience?: Sourced;
  productsServices: Sourced[];
  address?: Sourced;
  openingHours: Array<{ label: string; value: string }>;
  social: { instagram?: string; facebook?: string; whatsapp?: string };
  differentiators: Sourced[];
}

export interface ContentData {
  hero: { title: string; subtitle?: string; ctaLabel: string; eyebrow?: string };
  about?: { title: string; paragraphs: string[] };
  services: Array<{ name: string; description?: string; priceLabel?: string }>;
  differentiators: string[];
  stats: Array<{ label: string; value: string }>;
  portfolio: Array<{ title: string; description?: string }>;
  faq: Array<{ question: string; answer: string }>;
  gallery: Array<{ path: string; alt: string }>;
  testimonials: Array<{ author: string; text: string; source: string }>;
  hours: Array<{ label: string; value: string }>;
  location?: { addressLine?: string; city?: string; mapsUrl?: string };
  contact: { whatsapp: string; email?: string; formEnabled: boolean };
  seo: { title: string; description: string; keywords: string[] };
}

export interface SiteData {
  siteId: string;
  buildId: string;
  environment: "demo" | "staging" | "production";
  demo: boolean;
  noindex: boolean;
  canonicalUrl: string | null;
  brand: BrandData;
  content: ContentData;
  layout: {
    family: string;
    heroVariant: "split" | "reversed" | "centered" | "overlay" | "compact" | "editorial" | "minimal" | "poster";
    sections: string[];
    cardStyle: "rounded" | "square" | "soft";
    accentUsage: "bold" | "subtle";
    variants: Record<string, string>;
  };
  media: {
    logo: string | null;
    gallery: Array<{ src: string; alt: string }>;
  };
}

export function loadSite(): SiteData {
  const path = process.env.SITE_DATA;
  if (!path) throw new Error("SITE_DATA não definido para o build do site.");
  return JSON.parse(readFileSync(path, "utf8")) as SiteData;
}

export function whatsappHref(site: SiteData, message?: string): string {
  const digits = site.content.contact.whatsapp.replace(/\D/g, "");
  const text = message ? `?text=${encodeURIComponent(message)}` : "";
  return `https://wa.me/${digits}${text}`;
}

export function monogram(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}
