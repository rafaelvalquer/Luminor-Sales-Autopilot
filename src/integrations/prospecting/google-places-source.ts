import { ExternalServiceError } from "../../core/errors.js";
import type { ProspectCompany, ProspectQuery, ProspectingSource } from "./source.js";

/**
 * Fonte autorizada: Google Places API (Text Search - New).
 * Requer GOOGLE_PLACES_API_KEY; sem chave, falha de forma explícita.
 */

const DEFAULT_ENDPOINT = "https://places.googleapis.com/v1/places:searchText";
const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.nationalPhoneNumber",
  "places.websiteUri",
  "places.location",
  "places.googleMapsUri",
].join(",");

interface PlacesResponse {
  places?: Array<{
    id?: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    nationalPhoneNumber?: string;
    websiteUri?: string;
    location?: { latitude?: number; longitude?: number };
    googleMapsUri?: string;
  }>;
}

export interface GooglePlacesOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  endpoint?: string;
  timeoutMs?: number;
}

export function buildGooglePlacesRequestBody(query: ProspectQuery): Record<string, unknown> {
  const location = query.state ? `${query.city}, ${query.state}` : query.city;
  return {
    textQuery: `${query.segment} em ${location}`,
    maxResultCount: Math.min(Math.max(query.limit, 1), 20),
    languageCode: "pt-BR",
    regionCode: "BR",
  };
}

export function parseGooglePlacesResponse(payload: PlacesResponse, query: ProspectQuery): ProspectCompany[] {
  return (payload.places ?? [])
    .filter((place) => place.id && place.displayName?.text)
    .map((place) => ({
      source: "google_places",
      sourceId: place.id!,
      companyName: place.displayName!.text!,
      ...(place.nationalPhoneNumber ? { phone: place.nationalPhoneNumber } : {}),
      ...(place.websiteUri ? { websiteUrl: place.websiteUri } : {}),
      ...(place.formattedAddress ? { address: place.formattedAddress } : {}),
      city: query.city,
      ...(query.state ? { state: query.state } : {}),
      segment: query.segment,
      ...(place.location?.latitude !== undefined && place.location?.longitude !== undefined
        ? { lat: place.location.latitude, lon: place.location.longitude }
        : {}),
      ...(place.googleMapsUri ? { sourceUrl: place.googleMapsUri } : {}),
      evidence: { source: "google_places", placeId: place.id, query },
    }))
    .slice(0, query.limit);
}

export function createGooglePlacesProspectingSource(options: GooglePlacesOptions = {}): ProspectingSource {
  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
  const timeoutMs = options.timeoutMs ?? 20_000;

  return {
    id: "google_places",
    label: "Google Places API",
    requiresNetwork: true,
    async search(query: ProspectQuery): Promise<ProspectCompany[]> {
      if (!options.apiKey) {
        throw new ExternalServiceError(
          "google_places",
          "GOOGLE_PLACES_API_KEY não configurada. Defina no .env para usar esta fonte.",
        );
      }
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-Goog-Api-Key": options.apiKey,
          "X-Goog-FieldMask": FIELD_MASK,
        },
        body: JSON.stringify(buildGooglePlacesRequestBody(query)),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        throw new ExternalServiceError("google_places", `HTTP ${response.status} na consulta de prospecção.`);
      }
      const payload = (await response.json()) as PlacesResponse;
      return parseGooglePlacesResponse(payload, query);
    },
  };
}
