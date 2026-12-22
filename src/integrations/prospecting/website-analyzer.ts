import { isIP } from "node:net";
import { ValidationError } from "../../core/errors.js";

/**
 * Análise de presença digital de um site público.
 * HTML é tratado como dado não confiável: apenas regex, nunca execução.
 */

export interface WebsiteStyleSignals {
  /** Cores encontradas no HTML/CSS, ordenadas por frequência. */
  colors: Array<{ value: string; count: number }>;
  /** Famílias tipográficas declaradas (CSS ou Google Fonts). */
  fonts: string[];
  /** Ícone/og:image resolvido como URL absoluta. */
  logoUrl: string | null;
  socialLinks: { instagram?: string; facebook?: string; whatsapp?: string };
  hasWhatsAppLink: boolean;
  hasContactForm: boolean;
}

export interface WebsiteAnalysis {
  url: string;
  finalUrl: string;
  reachable: boolean;
  statusCode: number | null;
  https: boolean;
  title: string | null;
  platform: string | null;
  hasViewportMeta: boolean;
  outdatedSignals: string[];
  modernSignals: string[];
  styleSignals: WebsiteStyleSignals;
  error: string | null;
  elapsedMs: number;
  fetchedAt: number;
}

export interface WebsiteAnalyzer {
  analyze(url: string): Promise<WebsiteAnalysis>;
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    return true;
  }
  const version = isIP(host);
  if (version === 4) {
    const parts = host.split(".").map(Number);
    const a = parts[0] ?? 0;
    const b = parts[1] ?? 0;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    return false;
  }
  if (version === 6) {
    if (host === "::1" || host === "::") return true;
    if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return true;
    return false;
  }
  return false;
}

/** Bloqueia esquemas perigosos, credenciais embutidas e hosts locais/privados (SSRF). */
export function assertSafePublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ValidationError(`URL inválida: ${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ValidationError("Somente URLs http/https são permitidas.");
  }
  if (url.username || url.password) {
    throw new ValidationError("URL com credenciais embutidas não é permitida.");
  }
  if (isPrivateHost(url.hostname)) {
    throw new ValidationError(`Host local/privado bloqueado: ${url.hostname}`);
  }
  return url;
}

function detectPlatform(html: string, generator: string | null): string | null {
  const haystack = `${generator ?? ""} ${html}`.toLowerCase();
  if (haystack.includes("wordpress") || haystack.includes("wp-content")) return "WordPress";
  if (haystack.includes("wix.com") || haystack.includes("wixstatic")) return "Wix";
  if (haystack.includes("shopify")) return "Shopify";
  if (haystack.includes("webflow")) return "Webflow";
  if (haystack.includes("squarespace")) return "Squarespace";
  if (haystack.includes("canva")) return "Canva";
  return null;
}

const EMPTY_STYLE_SIGNALS: WebsiteStyleSignals = {
  colors: [],
  fonts: [],
  logoUrl: null,
  socialLinks: {},
  hasWhatsAppLink: false,
  hasContactForm: false,
};

/**
 * Extrai pistas de identidade visual do HTML público da própria empresa:
 * cores, tipografia, logo/ícone e canais sociais. Apenas regex sobre dados não confiáveis.
 */
export function extractStyleSignals(html: string, finalUrl: string): WebsiteStyleSignals {
  const colorCounts = new Map<string, number>();
  for (const match of html.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    let value = `#${match[1]!.toLowerCase()}`;
    if (value.length === 4) {
      const [r, g, b] = [value[1]!, value[2]!, value[3]!];
      value = `#${r}${r}${g}${g}${b}${b}`;
    }
    colorCounts.set(value, (colorCounts.get(value) ?? 0) + 1);
  }
  const colors = [...colorCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([value, count]) => ({ value, count }));

  const fonts = new Set<string>();
  for (const match of html.matchAll(/font-family\s*:\s*([^;}{]+)/gi)) {
    const first = match[1]!.split(",")[0]!.replace(/["']/g, "").trim();
    if (first && first.length < 60 && !/^(inherit|initial|unset|sans-serif|serif|monospace)$/i.test(first)) {
      fonts.add(first);
    }
  }
  for (const match of html.matchAll(/fonts\.googleapis\.com\/css2?\?([^"']+)/gi)) {
    for (const family of decodeURIComponent(match[1]!).matchAll(/family=([^&]+)/g)) {
      const name = family[1]!.split(":")[0]!.replace(/\+/g, " ").trim();
      if (name) fonts.add(name);
    }
  }

  function absolute(href: string): string | null {
    try {
      return new URL(href, finalUrl).toString();
    } catch {
      return null;
    }
  }

  const iconHref =
    /<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["']/i.exec(html)?.[1] ??
    /<link[^>]+href=["']([^"']+)["'][^>]+rel=["'][^"']*icon/i.exec(html)?.[1];
  const ogImage =
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ??
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i.exec(html)?.[1];
  const logoUrl = iconHref ? absolute(iconHref) : ogImage ? absolute(ogImage) : null;

  const socialLinks: WebsiteStyleSignals["socialLinks"] = {};
  for (const match of html.matchAll(/href=["']([^"']+)["']/gi)) {
    const href = match[1]!;
    if (!socialLinks.instagram && /instagram\.com\//i.test(href)) {
      const resolved = absolute(href);
      if (resolved) socialLinks.instagram = resolved;
    }
    if (!socialLinks.facebook && /facebook\.com\//i.test(href)) {
      const resolved = absolute(href);
      if (resolved) socialLinks.facebook = resolved;
    }
    if (!socialLinks.whatsapp && /(wa\.me|api\.whatsapp\.com)/i.test(href)) {
      const resolved = absolute(href);
      if (resolved) socialLinks.whatsapp = resolved;
    }
  }

  return {
    colors,
    fonts: [...fonts].slice(0, 10),
    logoUrl,
    socialLinks,
    hasWhatsAppLink: Boolean(socialLinks.whatsapp) || /(wa\.me|api\.whatsapp\.com|whatsapp:)/i.test(html),
    hasContactForm: /<form[\s>]/i.test(html) && /<(input|textarea)[\s>]/i.test(html),
  };
}

export interface WebsiteAnalyzerOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  now?: () => number;
  userAgent?: string;
}

export function createWebsiteAnalyzer(options: WebsiteAnalyzerOptions = {}): WebsiteAnalyzer {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBytes = options.maxBytes ?? 512_000;
  const now = options.now ?? Date.now;
  const userAgent = options.userAgent ?? "LuminorSiteAnalyzer/0.1";

  async function analyze(rawUrl: string): Promise<WebsiteAnalysis> {
    const started = now();
    let url = assertSafePublicUrl(rawUrl);

    const base = (patch: Partial<WebsiteAnalysis>): WebsiteAnalysis => ({
      url: rawUrl,
      finalUrl: url.toString(),
      reachable: false,
      statusCode: null,
      https: url.protocol === "https:",
      title: null,
      platform: null,
      hasViewportMeta: false,
      outdatedSignals: [],
      modernSignals: [],
      styleSignals: { ...EMPTY_STYLE_SIGNALS, socialLinks: {} },
      error: null,
      elapsedMs: now() - started,
      fetchedAt: now(),
      ...patch,
    });

    let response: Response | null = null;
    try {
      for (let redirects = 0; ; redirects += 1) {
        response = await fetchImpl(url.toString(), {
          method: "GET",
          redirect: "manual",
          headers: { "user-agent": userAgent, accept: "text/html,application/xhtml+xml" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers.get("location");
          if (!location) break;
          if (redirects >= 3) throw new ValidationError("Muitos redirecionamentos.");
          url = assertSafePublicUrl(new URL(location, url).toString());
          continue;
        }
        break;
      }
    } catch (error) {
      return base({ error: error instanceof Error ? error.message : String(error) });
    }

    if (!response) return base({ error: "Sem resposta." });

    const contentType = response.headers.get("content-type") ?? "";
    let html = "";
    if (contentType === "" || contentType.includes("text/html") || contentType.includes("text/plain")) {
      const raw = await response.text().catch(() => "");
      html = raw.slice(0, maxBytes);
    }

    const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim().slice(0, 300) ?? null;
    const hasViewportMeta = /<meta[^>]+name=["']viewport["']/i.test(html);
    const generator =
      /<meta[^>]+name=["']generator["'][^>]*content=["']([^"']+)/i.exec(html)?.[1] ??
      /<meta[^>]+content=["']([^"']+)["'][^>]*name=["']generator["']/i.exec(html)?.[1] ??
      null;
    const platform = detectPlatform(html, generator);

    const outdatedSignals: string[] = [];
    if (!hasViewportMeta) outdatedSignals.push("Sem meta viewport (provável site não responsivo).");
    if (url.protocol === "http:") outdatedSignals.push("Sem HTTPS.");
    if (platform === "WordPress") outdatedSignals.push("WordPress detectado; verificar tema e atualizações.");
    if (platform === "Wix" || platform === "Squarespace") outdatedSignals.push(`Plataforma de template (${platform}).`);
    const copyright = /©\s*(\d{4})/.exec(html);
    if (copyright) {
      const year = Number(copyright[1]);
      const currentYear = new Date(now()).getFullYear();
      if (year < currentYear - 1) outdatedSignals.push(`Copyright antigo (${year}).`);
    }

    const modernSignals: string[] = [];
    if (hasViewportMeta) modernSignals.push("Meta viewport presente.");
    if (url.protocol === "https:") modernSignals.push("HTTPS.");
    if (html.includes("og:title")) modernSignals.push("Open Graph configurado.");
    if (now() - started < 1_500) modernSignals.push("Resposta rápida.");

    return base({
      reachable: response.ok,
      statusCode: response.status,
      https: url.protocol === "https:",
      title,
      platform,
      hasViewportMeta,
      outdatedSignals,
      modernSignals,
      styleSignals: extractStyleSignals(html, url.toString()),
      error: response.ok ? null : `HTTP ${response.status}`,
    });
  }

  return { analyze };
}
