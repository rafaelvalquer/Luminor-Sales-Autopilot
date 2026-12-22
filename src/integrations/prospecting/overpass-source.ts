import { ExternalServiceError } from "../../core/errors.js";
import type { ProspectCompany, ProspectQuery, ProspectingSource } from "./source.js";

/**
 * Fonte real autorizada: OpenStreetMap via Overpass API (pública, sem chave).
 * Uso educado: uma consulta por vez, User-Agent identificado e limite de resultados.
 */

const DEFAULT_ENDPOINT = "https://overpass-api.de/api/interpreter";
const DEFAULT_USER_AGENT = "LuminorSalesAutopilot/0.1 (uso interno; contato local)";

/** Mapeamento de segmentos comerciais comuns para tags OSM. */
const SEGMENT_TAGS: Record<string, string> = {
  restaurante: '["amenity"="restaurant"]',
  restaurant: '["amenity"="restaurant"]',
  lanchonete: '["amenity"="fast_food"]',
  padaria: '["shop"="bakery"]',
  cafe: '["amenity"="cafe"]',
  cafeteria: '["amenity"="cafe"]',
  clinica: '["amenity"="clinic"]',
  dentista: '["amenity"="dentist"]',
  odontologia: '["amenity"="dentist"]',
  advocacia: '["office"="lawyer"]',
  advogado: '["office"="lawyer"]',
  academia: '["leisure"="fitness_centre"]',
  salao: '["shop"="hairdresser"]',
  cabeleireiro: '["shop"="hairdresser"]',
  barbearia: '["shop"="hairdresser"]',
  pet: '["shop"="pet"]',
  petshop: '["shop"="pet"]',
  mercado: '["shop"="supermarket"]',
  farmacia: '["amenity"="pharmacy"]',
  hotel: '["tourism"="hotel"]',
  oficina: '["shop"="car_repair"]',
  imobiliaria: '["office"="estate_agent"]',
  contabilidade: '["office"="accountant"]',
};

function stripAccents(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function escapeOverpassString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** Segmento livre ou tag explícita (`amenity=cafe`) vira filtro Overpass seguro. */
export function resolveSegmentFilter(segment: string): string {
  const normalized = stripAccents(segment.trim().toLowerCase());
  const mapped = SEGMENT_TAGS[normalized];
  if (mapped) return mapped;
  if (/^[a-z_:]+=[a-z_]+$/.test(normalized)) {
    const [key, value] = normalized.split("=");
    return `["${key}"="${value}"]`;
  }
  return `["name"~"${escapeOverpassString(segment.trim())}",i]`;
}

export function buildOverpassQuery(query: ProspectQuery): string {
  const filter = resolveSegmentFilter(query.segment);
  const city = escapeOverpassString(query.city.trim());
  const limit = Math.min(Math.max(query.limit, 1), 50);
  return [
    "[out:json][timeout:25];",
    `area["name"="${city}"]["boundary"="administrative"]["admin_level"="8"]->.searchArea;`,
    `nwr${filter}(area.searchArea);`,
    `out tags ${limit};`,
  ].join("\n");
}

interface OverpassElement {
  type?: string;
  id?: number;
  tags?: Record<string, string>;
}

export function parseOverpassElements(
  payload: unknown,
  query: ProspectQuery,
  sourceId = "overpass",
): ProspectCompany[] {
  const elements = (payload as { elements?: unknown })?.elements;
  if (!Array.isArray(elements)) {
    throw new ExternalServiceError("overpass", "Resposta inesperada da Overpass API.");
  }
  const companies: ProspectCompany[] = [];
  const seen = new Set<string>();

  for (const raw of elements as OverpassElement[]) {
    const tags = raw.tags ?? {};
    const name = tags.name?.trim();
    if (!name || raw.id === undefined || !raw.type) continue;
    const key = `${name.toLowerCase()}|${tags.phone ?? tags["contact:phone"] ?? tags.website ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const street = [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(", ");
    const phone = tags.phone ?? tags["contact:phone"];
    const website = tags.website ?? tags["contact:website"];
    const instagram = tags["contact:instagram"] ?? tags.instagram;

    companies.push({
      source: sourceId,
      sourceId: `${raw.type}/${raw.id}`,
      companyName: name,
      ...(phone ? { phone } : {}),
      ...(website ? { websiteUrl: website } : {}),
      ...(instagram ? { instagramUrl: instagram } : {}),
      ...(street ? { address: street } : {}),
      city: tags["addr:city"] ?? query.city,
      ...(tags["addr:state"] ?? query.state ? { state: tags["addr:state"] ?? query.state } : {}),
      segment: query.segment,
      ...(tags.lat && tags.lon ? { lat: Number(tags.lat), lon: Number(tags.lon) } : {}),
      sourceUrl: `https://www.openstreetmap.org/${raw.type}/${raw.id}`,
      evidence: { osmType: raw.type, osmId: raw.id, tags, query },
    });
  }
  return companies.slice(0, query.limit);
}

export interface OverpassOptions {
  fetchImpl?: typeof fetch;
  endpoint?: string;
  /** Endpoints tentados em ordem (fallback). */
  endpoints?: string[];
  userAgent?: string;
  timeoutMs?: number;
  maxAttemptsPerEndpoint?: number;
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export function createOverpassProspectingSource(options: OverpassOptions = {}): ProspectingSource {
  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoints =
    options.endpoints ??
    [options.endpoint ?? DEFAULT_ENDPOINT, "https://overpass.kumi.systems/api/interpreter"];
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const maxAttemptsPerEndpoint = options.maxAttemptsPerEndpoint ?? 2;
  const backoffMs = options.backoffMs ?? 2_000;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolvePromise) => setTimeout(resolvePromise, ms)));

  return {
    id: "overpass",
    label: "OpenStreetMap (Overpass API)",
    requiresNetwork: true,
    async search(query: ProspectQuery): Promise<ProspectCompany[]> {
      const overpassQuery = buildOverpassQuery(query);
      let lastError: unknown = null;

      for (const endpoint of endpoints) {
        for (let attempt = 1; attempt <= maxAttemptsPerEndpoint; attempt += 1) {
          try {
            const response = await fetchImpl(endpoint, {
              method: "POST",
              headers: {
                "content-type": "application/x-www-form-urlencoded",
                "user-agent": userAgent,
              },
              body: new URLSearchParams({ data: overpassQuery }).toString(),
              signal: AbortSignal.timeout(timeoutMs),
            });
            if (!response.ok) {
              lastError = new ExternalServiceError(
                "overpass",
                `HTTP ${response.status} em ${endpoint} na consulta de prospecção.`,
              );
            } else {
              const payload = (await response.json()) as unknown;
              return parseOverpassElements(payload, query);
            }
          } catch (error) {
            lastError = error;
          }
          if (attempt < maxAttemptsPerEndpoint) await sleep(backoffMs * 2 ** (attempt - 1));
        }
      }

      throw lastError instanceof Error
        ? lastError
        : new ExternalServiceError("overpass", "Todas as fontes Overpass falharam.");
    },
  };
}
