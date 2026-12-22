import { ValidationError } from "../../core/errors.js";
import { normalizePhoneE164BR } from "../../core/phone.js";
import { assertSafePublicUrl } from "./website-analyzer.js";

/**
 * Enriquecimento de contato a partir de fontes públicas autorizadas:
 * site institucional da própria empresa (home e página de contato).
 *
 * Extrai apenas links explícitos de contato (tel:, wa.me, whatsapp:, mailto:)
 * e telefones anunciados junto de palavras como "WhatsApp"/"telefone".
 * HTML é dado não confiável: regex, nunca execução. Sem enumeração de números.
 */

export interface ContactEvidence {
  type: "whatsapp_link" | "phone_link" | "email_link" | "phone_text";
  value: string;
  sourceUrl: string;
}

export interface ExtractedContacts {
  phones: string[];
  whatsappPhones: string[];
  emails: string[];
  evidence: ContactEvidence[];
}

export interface WebsiteContactResult extends ExtractedContacts {
  url: string;
  finalUrl: string;
  phone: string | null;
  whatsappPhone: string | null;
  error: string | null;
  fetchedAt: number;
}

export interface WebsiteContactEnricher {
  enrich(url: string): Promise<WebsiteContactResult>;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function normalizeCandidate(raw: string): string | null {
  const cleaned = raw
    .replace(/^tel:/i, "")
    .replace(/^whatsapp:/i, "")
    .replace(/[^\d+()\s-]/g, " ")
    .trim();
  return normalizePhoneE164BR(cleaned);
}

/** Extração determinística de contatos explícitos do HTML. */
export function extractContactsFromHtml(html: string, sourceUrl: string): ExtractedContacts {
  const phones: string[] = [];
  const whatsappPhones: string[] = [];
  const emails: string[] = [];
  const evidence: ContactEvidence[] = [];

  const pushPhone = (raw: string, type: ContactEvidence["type"]) => {
    const phone = normalizeCandidate(raw);
    if (!phone) return;
    phones.push(phone);
    if (type === "whatsapp_link") whatsappPhones.push(phone);
    evidence.push({ type, value: phone, sourceUrl });
  };

  for (const match of html.matchAll(/(?:https?:)?\/\/(?:wa\.me|api\.whatsapp\.com)\/(?:send\/?\?phone=)?([\d+%\-() ]+)/gi)) {
    if (match[1]) pushPhone(decodeURIComponent(match[1]), "whatsapp_link");
  }
  for (const match of html.matchAll(/whatsapp:\/\/send\?phone=([\d+%\-() ]+)/gi)) {
    if (match[1]) pushPhone(decodeURIComponent(match[1]), "whatsapp_link");
  }
  for (const match of html.matchAll(/href=["']tel:([^"']+)["']/gi)) {
    if (match[1]) pushPhone(match[1], "phone_link");
  }
  for (const match of html.matchAll(/href=["']mailto:([^"'?>\s]+)/gi)) {
    if (match[1]) emails.push(decodeURIComponent(match[1]).toLowerCase());
  }
  for (const match of html.matchAll(
    /(?:whatsapp|whats|zap|telefone|tel\.?|celular|fone)[^\d+]{0,25}((?:\+?55[\s-]?)?\(?\d{2}\)?[\s-]?\d{4,5}[\s-]?\d{4})/gi,
  )) {
    if (match[1]) pushPhone(match[1], "phone_text");
  }

  return {
    phones: unique(phones),
    whatsappPhones: unique(whatsappPhones),
    emails: unique(emails),
    evidence,
  };
}

export interface WebsiteContactEnricherOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  userAgent?: string;
  now?: () => number;
  /** Páginas adicionais tentadas quando a home não traz contato. */
  contactPaths?: string[];
}

async function fetchPublicPage(
  fetchImpl: typeof fetch,
  rawUrl: string,
  options: { timeoutMs: number; maxBytes: number; userAgent: string },
): Promise<{ html: string; finalUrl: string; error: string | null }> {
  let url = assertSafePublicUrl(rawUrl);
  try {
    for (let redirects = 0; ; redirects += 1) {
      const response = await fetchImpl(url.toString(), {
        method: "GET",
        redirect: "manual",
        headers: { "user-agent": options.userAgent, accept: "text/html,application/xhtml+xml" },
        signal: AbortSignal.timeout(options.timeoutMs),
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) return { html: "", finalUrl: url.toString(), error: `HTTP ${response.status}` };
        if (redirects >= 3) throw new ValidationError("Muitos redirecionamentos.");
        url = assertSafePublicUrl(new URL(location, url).toString());
        continue;
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (!response.ok) return { html: "", finalUrl: url.toString(), error: `HTTP ${response.status}` };
      if (contentType && !contentType.includes("text/html") && !contentType.includes("text/plain")) {
        return { html: "", finalUrl: url.toString(), error: `Conteúdo não suportado: ${contentType}` };
      }
      const html = (await response.text().catch(() => "")).slice(0, options.maxBytes);
      return { html, finalUrl: url.toString(), error: null };
    }
  } catch (error) {
    return { html: "", finalUrl: url.toString(), error: error instanceof Error ? error.message : String(error) };
  }
}

export function createWebsiteContactEnricher(options: WebsiteContactEnricherOptions = {}): WebsiteContactEnricher {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8_000;
  const maxBytes = options.maxBytes ?? 400_000;
  const userAgent = options.userAgent ?? "LuminorContactResearch/0.1";
  const now = options.now ?? Date.now;
  const contactPaths = options.contactPaths ?? ["/contato", "/contact"];

  return {
    async enrich(rawUrl: string): Promise<WebsiteContactResult> {
      const base: WebsiteContactResult = {
        url: rawUrl,
        finalUrl: rawUrl,
        phones: [],
        whatsappPhones: [],
        emails: [],
        evidence: [],
        phone: null,
        whatsappPhone: null,
        error: null,
        fetchedAt: now(),
      };
      let url: URL;
      try {
        url = assertSafePublicUrl(rawUrl);
      } catch (error) {
        return { ...base, error: error instanceof Error ? error.message : String(error) };
      }

      const pages = [url.toString()];
      for (const path of contactPaths.slice(0, 2)) {
        try {
          pages.push(new URL(path, url).toString());
        } catch {
          /* ignora */
        }
      }

      const phones: string[] = [];
      const whatsappPhones: string[] = [];
      const emails: string[] = [];
      const evidence: ContactEvidence[] = [];
      let finalUrl = url.toString();
      let lastError: string | null = null;

      for (const page of pages) {
        const fetched = await fetchPublicPage(fetchImpl, page, { timeoutMs, maxBytes, userAgent });
        finalUrl = fetched.finalUrl;
        if (fetched.error) {
          lastError = fetched.error;
          continue;
        }
        const extracted = extractContactsFromHtml(fetched.html, fetched.finalUrl);
        phones.push(...extracted.phones);
        whatsappPhones.push(...extracted.whatsappPhones);
        emails.push(...extracted.emails);
        evidence.push(...extracted.evidence);
        if (extracted.phones.length > 0 || extracted.emails.length > 0) break;
      }

      const uniquePhones = unique(phones);
      const uniqueWhatsApp = unique(whatsappPhones);
      return {
        ...base,
        finalUrl,
        phones: uniquePhones,
        whatsappPhones: uniqueWhatsApp,
        emails: unique(emails),
        evidence,
        phone: uniquePhones[0] ?? null,
        whatsappPhone: uniqueWhatsApp[0] ?? null,
        error: uniquePhones.length === 0 && emails.length === 0 ? lastError : null,
      };
    },
  };
}
